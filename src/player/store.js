// store.js
//
// Player state and the audio wiring. Written in an explicit, ES5-friendly
// style: var, function expressions, explicit property access and async/await
// instead of promise chains.

import { defineStore } from 'pinia'
import {
  shuffle,
  shuffled,
  shuffleUpcomingQueue,
  trackListEquals,
  formatArtists,
  sleep
} from '@/shared/utils'
import {
  audio,
  storedReplayGainMode,
  ReplayGainMode
} from '@/player/audio'
import {
  loadCrossfadeSettings,
  clampCrossfadeDuration
} from './crossfade'
import { saveSession } from './session'
import { isIosWebKit } from './audioStability'
import {
  resolveSwitchCrossfadeDuration,
  runPrebufferedSwitch
} from './prebuffer'
import { connectClient, activeRemoteDevice } from './connect'

// ---------------------------------------------------------------------------
// Clean up keys that are no longer used
// ---------------------------------------------------------------------------

localStorage.removeItem('player.mute')
localStorage.removeItem('queue')
localStorage.removeItem('queueIndex')

// ---------------------------------------------------------------------------
// Module-level singletons
// ---------------------------------------------------------------------------

/** Browser MediaSession API (undefined on unsupported browsers). */
var mediaSession = navigator.mediaSession

/**
 * In-flight radio extension (if any). Shared so that two near-simultaneous
 * triggers never start two fetches.
 */
var extending = null

// MediaSession requires a non-zero playback rate; 1 = normal speed.
var mediaSessionProgressRate = 1
var initialCrossfade = loadCrossfadeSettings()
var manualSwitchToken = 0

/**
 * Execute a manual playlist/track switch with pre-buffering when audio is already playing.
 *
 * @param {object} store - Player store instance.
 * @param {Track|null} targetTrack - Track to load.
 * @param {Function} applyQueueFn - Synchronous callback that updates queue/queueIndex.
 * @returns {Promise<boolean>} True when committed, false when cancelled.
 */
async function executePrebufferedSwitch(store, targetTrack, applyQueueFn) {
  return await runPrebufferedSwitch({
    nextToken: function() {
      manualSwitchToken += 1
      return manualSwitchToken
    },
    isCurrentToken: function(token) {
      return token === manualSwitchToken
    },
    isPlaying: store.isPlaying,
    hasCurrentTrack: !!store.track,
    targetUrl: targetTrack ? targetTrack.url : '',
    prebufferFn: function(url) {
      return audio.prebufferTrackUrl(url)
    },
    cancelPrebufferFn: function() {
      audio.cancelPrebuffer()
    },
    getCrossfadeDuration: function() {
      return resolveSwitchCrossfadeDuration({
        isIos: isIosWebKit(),
        crossfadeEnabled: store.crossfadeEnabled,
        crossfadeDuration: store.crossfadeDuration,
        defaultSwitchSec: 2
      })
    },
    commitAndLoad: async function(loadOptions) {
      var token = ++transitionToken
      store.inTransition = true
      applyQueueFn()

      try {
        await store.loadTrack(loadOptions)
        if (token === transitionToken) {
          store.inTransition = false
        }
      } catch (error) {
        if (token === transitionToken) {
          store.inTransition = false
        }
        throw error
      }
    },
    onBufferingChange: function(buffering, token) {
      if (token === manualSwitchToken) {
        store.isBuffering = !!buffering
      }
    }
  })
}

/**
 * @typedef {import('@/shared/api').Track} Track
 * @typedef {import('@/shared/api').MediaImage} MediaImage
 */

/**
 * Import the radio store and extend the queue. The in-flight promise is
 * shared through `extending` so near-simultaneous triggers reuse it.
 *
 * @param {Track} track
 * @returns {Promise<boolean>}
 */
async function extendRadioQueue(track) {
  var result

  try {
    // Dynamic import keeps the player store free of a static dependency
    // on the radio store (they are mutually dependent).
    var module = await import('./radio')
    result = await module.useRadioStore().extendQueue(track)
  } catch (error) {
    console.warn('[Radio] queue extension failed', error)
    result = false
  }

  extending = null
  return result
}

// ---------------------------------------------------------------------------
// Pinia store
// ---------------------------------------------------------------------------

var transitionToken = 0

export var usePlayerStore = defineStore('player', {
  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  state: function() {
    return {
      /** Ordered list of tracks in the current playback queue. */
      queue: [],

      /** Index of the currently playing track within queue (-1 = nothing). */
      queueIndex: -1,

      /** Duration of the current track in seconds. */
      duration: 0.0,

      /** Current playback position in seconds. */
      currentTime: 0.0,

      /** Active ReplayGain normalisation mode. */
      replayGainMode: storedReplayGainMode,

      /** Whether the stereo width stage is active. */
      stereoWidthEnabled: localStorage.getItem('player.stereoWidth') === 'true',

      /** Whether crossfade between tracks is enabled. */
      crossfadeEnabled: initialCrossfade.enabled,

      /** Crossfade duration in seconds (1-12). */
      crossfadeDuration: initialCrossfade.duration,

      /** Whether the queue loops back to the beginning. */
      repeat: (localStorage.getItem('player.repeatMode') || (localStorage.getItem('player.repeat') === 'true' ? 'all' : 'off')) !== 'off',

      /** Repeat mode: 'off', 'all', or 'one'. */
      repeatMode: localStorage.getItem('player.repeatMode') || (localStorage.getItem('player.repeat') === 'true' ? 'all' : 'off'),

      /** Whether the queue was shuffled when loaded. */
      shuffle: localStorage.getItem('player.shuffle') === 'true',

      /** Master volume (0-1). */
      volume: 1.0,

      /** True while the audio element is actively playing. */
      isPlaying: false,

      /** True while pre-buffering or waiting on network audio data. */
      isBuffering: false,

      /** True once the current track has been scrobbled. */
      scrobbled: false,

      /**
       * Incremented every time a play has been reported to the server.
       * Views that show server-side stats (Discover) watch it, because the
       * play is now counted when the track ends, not mid-track.
       */
      scrobbleCount: 0,

      /** True while skipping next/back. */
      inTransition: false,

      /**
       * Why playback is currently paused:
       * - 'user'   explicit user action (or takeover): never auto-resume
       * - 'device' output device disappeared: resume when one is added
       * - 'system' OS/browser interruption: resume when visible again
       * - null     not paused (playing, loading, buffering...)
       * The initial value blocks auto-resume before the first explicit play.
       * @type {'user'|'device'|'system'|null}
       */
      pauseOrigin: 'user',

      /** Timestamp (ms) of the last takeover by another device. */
      takeoverAt: 0
    }
  },

  // -------------------------------------------------------------------------
  // Getters
  // -------------------------------------------------------------------------
  getters: {
    /** Currently active track, or null when the queue is empty. */
    track: function() {
      if (this.queue && this.queueIndex !== -1) {
        return this.queue[this.queueIndex]
      }

      return null
    },

    /** The track that will play after the current one. */
    nextTrack: function() {
      if (!this.queue || !this.queue.length) {
        return null
      }

      if (this.repeatMode === 'one') {
        return this.track
      }

      // On the last track with repeat off there is no next track.
      if (!this.hasNext && !this.repeat) {
        return null
      }

      return this.queue[(this.queueIndex + 1) % this.queue.length]
    },

    /** Shorthand for the current track ID. */
    trackId: function() {
      if (this.track) {
        return this.track.id
      }

      return null
    },

    /** Whether player controls are targeting a remote Connect device. */
    isRemoteControl: function() {
      return !!activeRemoteDevice.value
    },

    /** Track shown in UI (remote device track when controlling remotely, else local). */
    activeTrack: function() {
      if (activeRemoteDevice.value) {
        return activeRemoteDevice.value.track
      }
      return this.track
    },

    /** Playing flag shown in UI (remote or local). */
    activeIsPlaying: function() {
      if (activeRemoteDevice.value) {
        return !!activeRemoteDevice.value.isPlaying
      }
      return this.isPlaying
    },

    /** Buffering flag shown in UI (local only). */
    activeIsBuffering: function() {
      if (activeRemoteDevice.value) {
        return false
      }
      return this.isBuffering
    },

    /** Playback position shown in UI (remote or local). */
    activeCurrentTime: function() {
      if (activeRemoteDevice.value) {
        return Number(activeRemoteDevice.value.currentTime) || 0
      }
      return this.currentTime
    },

    /** Track duration shown in UI (remote or local). */
    activeDuration: function() {
      if (activeRemoteDevice.value) {
        return Number(activeRemoteDevice.value.duration) || 0
      }
      return this.duration
    },

    /** Volume shown in UI (remote or local). */
    activeVolume: function() {
      if (activeRemoteDevice.value) {
        return activeRemoteDevice.value.volume != null
          ? Number(activeRemoteDevice.value.volume)
          : 1
      }
      return this.volume
    },

    /** Current playback position clamped to [0, duration]. */
    progress: function() {
      if (this.duration > 0) {
        return Math.min(this.currentTime, this.duration)
      }

      return 0
    },

    /** True when there is at least one more track after the current one. */
    hasNext: function() {
      return !!this.queue && this.queueIndex < this.queue.length - 1
    },

    /** True when the current track is not the first in the queue. */
    hasPrevious: function() {
      return this.queueIndex > 0
    }
  },

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  actions: {
    /** Append tracks to the end of the queue as-is. */
    appendTracks: function(tracks) {
      if (!tracks.length) {
        return
      }

      this.queue.push.apply(this.queue, tracks)
      this.saveQueue()
    },

    /**
     * Ask the radio store to enqueue more tracks when the current track is
     * the last one and repeat is off.
     *
     * @returns {Promise<void>}
     */
    ensureNextTrack: async function() {
      if (this.hasNext || this.repeat) {
        return
      }

      var track = this.track

      if (!track) {
        return
      }

      if (!extending) {
        extending = extendRadioQueue(track)
      }

      // The caller only needs to know the attempt finished.
      await extending
    },

    /**
     * Load the current queue track into the audio controller.
     *
     * @param {Object} [options]
     * @param {boolean} [options.fade]
     * @param {boolean} [options.paused]
     * @returns {Promise<void>}
     */
    loadTrack: async function(options) {
      var settings = options || {}
      var track = this.track

      if (!track) {
        return
      }

      var nextTrack = this.nextTrack
      var nextUrl = undefined

      if (nextTrack) {
        nextUrl = nextTrack.url
      }

      var loadOptions = {
        url: track.url,
        replayGain: track.replayGain,
        nextUrl: nextUrl
      }

      if (settings.fade !== undefined) {
        loadOptions.fade = settings.fade
      }

      if (settings.paused !== undefined) {
        loadOptions.paused = settings.paused
      }

      if (settings.crossfade !== undefined) {
        loadOptions.crossfade = settings.crossfade
      }

      await audio.loadTrack(loadOptions)
    },

    /**
     * Replace the queue with tracks and start from the first track.
     *
     * @param {Track[]} tracks
     * @returns {Promise<void>}
     */
    playNow: async function(tracks) {
      this.setShuffle(false)
      await this.playTrackList(tracks, 0)
    },

    /**
     * Replace the queue with a shuffled version and start playing.
     *
     * @param {Track[]} tracks
     * @returns {Promise<void>}
     */
    shuffleNow: async function(tracks) {
      this.setShuffle(true)
      await this.playTrackList(tracks)
    },

    /**
     * Jump to a queue position without replacing the queue.
     *
     * @param {number} index
     * @returns {Promise<void>}
     */
    playTrackListIndex: async function(index, options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('playTrackListIndex', { index: index })
        return
      }

      var self = this
      var targetTrack = this.queue && this.queue[index] ? this.queue[index] : null

      await executePrebufferedSwitch(this, targetTrack, function() {
        self.setQueueIndex(index)
      })
    },

    /**
     * Replace the queue (unless unchanged) and start playback.
     *
     * @param {Track[]} tracks
     * @param {number} [index]
     * @param {Object} [options]
     * @returns {Promise<void>}
     */
    playTrackList: async function(tracks, index, options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('playTrackList', { tracks: tracks, index: index })
        return
      }

      var self = this
      var list = tracks

      if (index == null) {
        index = this.shuffle ? Math.floor(Math.random() * list.length) : 0
      }

      if (this.shuffle) {
        list = list.slice()
        shuffle(list, index)
        index = 0
      }

      var targetTrack = list && list[index] ? list[index] : null

      await executePrebufferedSwitch(this, targetTrack, function() {
        if (!trackListEquals(self.queue || [], list)) {
          self.setQueue(list)
        }

        self.setQueueIndex(index)
      })
    },

    /** Resume playback. */
    play: async function(options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('play')
        return
      }

      await audio.resume()
      await audio.play()
    },

    /** Pause playback because the user asked for it. */
    pause: async function(options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('pause')
        return
      }

      this.pauseOrigin = 'user'
      await audio.pause()
    },

    /**
     * Pause because the output device disappeared. Unlike pause(), this
     * allows playback to resume when an output device comes back.
     */
    interrupt: async function() {
      this.pauseOrigin = 'device'
      await audio.pause()
    },

    /** Stop playback and clear the pipeline. */
    stop: async function() {
      this.pauseOrigin = 'user'

      await audio.stop()
      this.setMediaSessionPosition(this.duration, 0)
      this.setMediaSessionState('none')
    },

    /** Toggle between play and pause. */
    playPause: async function(options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('togglePlay')
        return
      }

      if (this.isPlaying) {
        await this.pause()
        return
      }

      await this.play()
    },

    /** Alias for playPause. */
    togglePlay: async function(options) {
      return await this.playPause(options)
    },

    /**
     * Advance to the next track.
     *
     * @param {boolean} [fade]
     * @param {number} [crossfadeDuration]
     * @param {Object} [options]
     * @returns {Promise<void>}
     */
    next: async function(fade, crossfadeDuration, options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('next')
        return
      }

      var useFade = fade !== false

      if (this.hasNext || this.repeat) {
        manualSwitchToken += 1
        audio.cancelPrebuffer()
        this.isBuffering = false

        var token = ++transitionToken
        this.inTransition = true
        this.setQueueIndex(this.queueIndex + 1)

        try {
          await this.loadTrack({
            fade: useFade,
            crossfade: crossfadeDuration
          })

          if (token === transitionToken) {
            this.inTransition = false
          }

          await sleep(200)

          if (token === transitionToken) {
            this.setMediaSessionPosition()
            this.setMediaSessionState()
          }
        } catch (error) {
          if (token === transitionToken) {
            this.inTransition = false
          }
          throw error
        }

        return
      }

      return this.processQueueEnd()
    },

    /**
     * Go back to the previous track, or restart the current one after 3s.
     *
     * @returns {Promise<void>}
     */
    back: async function(options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('prev')
        return
      }

      if (this.currentTime > 3) {
        return this.seek(0, options)
      }

      manualSwitchToken += 1
      audio.cancelPrebuffer()
      this.isBuffering = false

      var token = ++transitionToken
      this.inTransition = true
      this.setQueueIndex(this.queueIndex - 1)

      try {
        await this.loadTrack({ fade: true })

        if (token === transitionToken) {
          this.inTransition = false
        }

        await sleep(200)

        if (token === transitionToken) {
          this.setMediaSessionPosition()
          this.setMediaSessionState()
        }
      } catch (error) {
        if (token === transitionToken) {
          this.inTransition = false
        }
        throw error
      }
    },

    /**
     * Seek to an absolute position in seconds.
     *
     * @param {number} position
     * @returns {Promise<void>}
     */
    seek: async function(position, options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('seek', { time: position })
        return
      }

      await audio.seek(position)
      await sleep(200)
      this.setMediaSessionPosition()
      this.setMediaSessionState()
    },

    /**
     * Restore the play queue from the server.
     *
     * @returns {Promise<void>}
     */
    loadQueue: async function() {
      var queue = await this.api.getPlayQueue()

      if (!queue.tracks) {
        return
      }

      this.setQueue(queue.tracks)
      this.setQueueIndex(queue.currentTrack)

      if (!this.track) {
        return
      }

      await this.loadTrack({ fade: true, paused: true })
      await this.seek(queue.currentTrackPosition)
    },

    /**
     * Persist the queue; the session decides whether this device may write.
     *
     * @param {Object} [options]
     * @returns {Promise<void>}
     */
    saveQueue: async function(options) {
      await saveSession(options)
    },

    /**
     * Restart the queue from index 0 without changing the track list.
     *
     * @returns {Promise<void>}
     */
    resetQueue: async function() {
      if (!this.queue.length || !this.track || !this.track.url) {
        this.setQueueIndex(-1)
        return
      }

      this.setQueueIndex(0)

      if (!this.track) {
        return
      }

      await this.loadTrack({ fade: true, paused: true })
    },

    /**
     * Remove all tracks except the currently playing one.
     *
     * @returns {Promise<void>}
     */
    clearQueue: async function() {
      if (!this.queue.length) {
        return
      }

      if (this.queue.length > 1) {
        this.setQueue([this.queue[this.queueIndex]])
        this.setQueueIndex(0)
        this.saveQueue()
        return
      }

      this.setQueue([])
      this.setQueueIndex(-1)

      await this.stop()
      this.saveQueue()
    },

    /**
     * Update the MediaSession scrubber position.
     *
     * @param {number} [duration]
     * @param {number} [position]
     * @returns {void}
     */
    setMediaSessionPosition: function(duration, position) {
      if (!navigator.mediaSession) {
        return
      }

      var total = this.duration
      var current = this.currentTime

      if (duration != null) {
        total = duration
      }

      if (position != null) {
        current = position
      }

      // The spec requires a finite, strictly positive duration and a
      // position within [0, duration].
      if (!isFinite(total) || total <= 0) {
        return
      }

      if (!isFinite(current) || current < 0) {
        current = 0
      }

      current = Math.min(current, total)

      try {
        navigator.mediaSession.setPositionState({
          duration: total,
          playbackRate: mediaSessionProgressRate,
          position: current
        })
      } catch (error) {
        console.warn('[MediaSession] setPositionState failed', error)
      }
    },

    /**
     * Update the MediaSession playback state.
     *
     * @param {string} [state]
     * @returns {void}
     */
    setMediaSessionState: function(state) {
      var value = state

      if (!value) {
        if (this.isPlaying) {
          value = 'playing'
        } else {
          value = 'paused'
        }
      }

      if (navigator.mediaSession) {
        navigator.mediaSession.playbackState = value
      }
    },

    /**
     * Append tracks to the end of the queue.
     *
     * @param {Track[]} tracks
     * @returns {void}
     */
    addToQueue: function(tracks) {
      var lastTrack = null

      if (this.queue && this.queue.length > 0) {
        lastTrack = this.queue[this.queue.length - 1]
      }

      if (tracks.length === 1 && lastTrack && tracks[0].id === lastTrack.id) {
        return
      }

      var list = tracks

      if (this.shuffle) {
        list = shuffled(tracks)
      }

      if (this.queue) {
        this.queue.push.apply(this.queue, list)
      }

      this.saveQueue()
    },

    /**
     * Insert tracks immediately after the current position.
     *
     * @param {Track[]} tracks
     * @returns {void}
     */
    setNextInQueue: function(tracks) {
      var nextTrack = this.nextTrack

      if (tracks.length === 1 && nextTrack && tracks[0].id === nextTrack.id) {
        return
      }

      var list = tracks

      if (this.shuffle) {
        list = shuffled(tracks)
      }

      if (this.queue) {
        this.queue.splice.apply(this.queue, [this.queueIndex + 1, 0].concat(list))
      }

      this.saveQueue()
    },

    /**
     * Remove a track at the given queue index.
     *
     * @param {number} index
     * @returns {Promise<void>}
     */
    removeFromQueue: async function(index) {
      var wasCurrent = index === this.queueIndex

      this.queue = this.queue.filter(function(track, position) {
        return position !== index
      })

      if (index < this.queueIndex) {
        this.queueIndex -= 1
      }

      if (!wasCurrent) {
        this.saveQueue()
        return
      }

      if (this.queue.length === 0) {
        this.queueIndex = -1
        await this.stop()
        this.saveQueue()
        return
      }

      this.inTransition = true
      this.setQueueIndex(Math.min(this.queueIndex, this.queue.length - 1))

      var load = Promise.resolve()

      if (this.track && this.isPlaying) {
        load = this.loadTrack({ fade: true })
      }

      try {
        await load
        this.inTransition = false
        this.saveQueue()
      } catch (error) {
        this.inTransition = false
        throw error
      }
    },

    /** Re-shuffle only upcoming tracks after queueIndex, keeping history and current track intact. */
    shuffleQueue: function() {
      if (!this.queue || this.queue.length === 0) {
        return
      }

      this.queue = shuffleUpcomingQueue(this.queue, this.queueIndex)
      this.saveQueue()
    },

    /** Cycle through ReplayGain modes and persist the choice. */
    toggleReplayGain: function() {
      var mode = (this.replayGainMode + 1) % ReplayGainMode._Length
      this.setReplayGainMode(mode)
    },

    /**
     * Set the ReplayGain mode and persist it.
     *
     * @param {number} mode
     * @returns {void}
     */
    setReplayGainMode: function(mode) {
      audio.setReplayGainMode(mode)
      this.replayGainMode = mode
      localStorage.setItem('player.replayGainMode', String(mode))
    },

    /** Toggle the stereo width stage and persist the choice. */
    toggleStereoWidth: function() {
      this.stereoWidthEnabled = !this.stereoWidthEnabled
      audio.setStereoWidthEnabled(this.stereoWidthEnabled)
      localStorage.setItem('player.stereoWidth', String(this.stereoWidthEnabled))
    },

    /** Toggle crossfade and persist the choice. */
    toggleCrossfade: function() {
      this.crossfadeEnabled = !this.crossfadeEnabled
      audio.setCrossfadeEnabled(this.crossfadeEnabled)
      localStorage.setItem('player.crossfadeEnabled', String(this.crossfadeEnabled))
    },

    /**
     * Set crossfade duration in seconds (1-12) and persist it.
     *
     * @param {number} seconds
     * @returns {void}
     */
    setCrossfadeDuration: function(seconds) {
      this.crossfadeDuration = clampCrossfadeDuration(seconds)
      localStorage.setItem('player.crossfadeDuration', String(this.crossfadeDuration))
    },

    /** Cycle repeat mode: off -> all -> one -> off. */
    toggleRepeat: function() {
      var order = ['off', 'all', 'one']
      var currentIdx = order.indexOf(this.repeatMode)
      var nextMode = order[(currentIdx + 1) % order.length]

      this.repeatMode = nextMode
      this.repeat = nextMode !== 'off'
      localStorage.setItem('player.repeatMode', nextMode)
      localStorage.setItem('player.repeat', String(this.repeat))
    },

    /** Toggle shuffle mode. */
    toggleShuffle: function() {
      this.setShuffle(!this.shuffle)
    },

    /**
     * Set master volume and persist it.
     *
     * @param {number} volume
     * @returns {void}
     */
    setVolume: function(volume, options) {
      if (!(options && options.localOnly) && activeRemoteDevice.value) {
        connectClient.sendRemoteCommand('setVolume', { volume: volume })
        return
      }

      audio.setVolume(volume)
      this.volume = volume
      localStorage.setItem('player.volume', String(volume))
    },

    /**
     * Set the shuffle flag and persist it.
     *
     * @param {boolean} toggle
     * @returns {void}
     */
    setShuffle: function(toggle) {
      this.shuffle = toggle
      localStorage.setItem('player.shuffle', String(toggle))
    },

    /**
     * Replace the queue and reset the index.
     *
     * @param {Track[]} queue
     * @returns {void}
     */
    setQueue: function(queue) {
      this.queue = queue
      this.queueIndex = -1
    },

    /**
     * Retry the radio extension when the queue ends, then restart or fall back.
     *
     * @returns {Promise<void>}
     */
    processQueueEnd: async function() {
      if (!this.track || !this.track.url) {
        return
      }

      await this.ensureNextTrack()

      if (this.hasNext) {
        await this.next(false)
        return
      }

      await this.resetQueue()
    },

    /**
     * Update lock-screen / notification metadata.
     *
     * @param {string} [trackTitle]
     * @param {string} [trackArtist]
     * @param {string} [trackAlbum]
     * @returns {void}
     */
    updateMediaSession: function(trackTitle, trackArtist, trackAlbum) {
      var track = this.track

      if (!track) {
        return
      }

      var title = 'Loading ...'

      if (trackTitle != null) {
        title = trackTitle
      } else if (track.title != null) {
        title = track.title
      }

      var artist = formatArtists(track.artists || [])

      if (trackArtist != null) {
        artist = trackArtist
      }

      var album = ''

      if (trackAlbum != null) {
        album = trackAlbum
      } else if (track.album != null) {
        album = track.album
      }

      var trackImage = track.image || null

      if (!mediaSession) {
        return
      }

      var artwork = []

      if (trackImage) {
        artwork.push(
          { src: trackImage, sizes: '96x96', type: 'image/png' },
          { src: trackImage, sizes: '128x128', type: 'image/png' },
          { src: trackImage, sizes: '192x192', type: 'image/png' },
          { src: trackImage, sizes: '256x256', type: 'image/png' },
          { src: trackImage, sizes: '384x384', type: 'image/png' },
          { src: trackImage, sizes: '512x512', type: 'image/png' }
        )
      }

      navigator.mediaSession.metadata = new MediaMetadata({
        title: title,
        artist: artist,
        album: album,
        artwork: artwork
      })
    },

    /**
     * Update queueIndex and refresh track metadata.
     *
     * @param {number} index
     * @returns {void}
     */
    setQueueIndex: function(index) {
      if (!this.queue || this.queue.length === 0) {
        this.queueIndex = -1
        this.duration = 0
        this.setMediaSessionState('paused')
        return
      }

      var nextIndex = Math.max(0, index)

      if (nextIndex >= this.queue.length) {
        if (this.repeat) {
          nextIndex = 0
        } else {
          this.queueIndex = this.queue.length - 1
          return
        }
      }

      this.queueIndex = nextIndex

      if (!this.track) {
        return
      }

      this.scrobbled = false
      this.duration = this.track.duration
      this.currentTime = 0
      this.updateMediaSession()
    }
  }
})
