// audio.js
//
// Owns the Web Audio pipeline and the HTMLAudioElement used for playback.
// Written in an explicit, ES5-friendly style: constructor functions,
// prototype methods, function expressions and async/await.

import { sleep } from '@/shared/utils'
import { useCacheStore } from '@/shared/cache'
import { createStereoWidth } from './stereoWidth'
import {
  isIosWebKit,
  shouldBypassWebAudio,
  createAudioContextRecovery,
  createStallRetryController
} from './audioStability'
import {
  createDirectVolumeRamp,
  createCrossfadeCoordinator,
  loadCrossfadeSettings
} from './crossfade'
import { createMemoryPrebuffer } from './prebuffer'
import {
  cleanupAudioElement,
  releaseAudioPipeline,
  commitPipelineAfterFade,
  shouldCallAudioLoad,
  restorePipelineGain
} from './audioCleanup'

// ---------------------------------------------------------------------------
// ReplayGain
// ---------------------------------------------------------------------------

/**
 * ReplayGain modes.
 *
 * @readonly
 * @enum {number}
 */
export var ReplayGainMode = {
  None: 0,
  Track: 1,
  Album: 2,
  _Length: 3
}

/**
 * @typedef {Object} ReplayGain
 * @property {number} trackGain
 * @property {number} trackPeak
 * @property {number} albumGain
 * @property {number} albumPeak
 */

/**
 * @typedef {Object} AudioPipeline
 * @property {HTMLAudioElement} audio
 * @property {GainNode} volumeNode
 * @property {GainNode} replayGainNode
 * @property {GainNode} fadeNode
 * @property {DynamicsCompressorNode} normalizerNode
 * @property {Object} stereoWidth
 * @property {Function} dispose
 */

// ---------------------------------------------------------------------------
// AudioController
// ---------------------------------------------------------------------------

/**
 * Create the audio controller.
 *
 * @constructor
 */
export function AudioController() {
  /** Duration of the cross-fade / fade-in-out in seconds. */
  this.fadeTime = 0.3

  /**
   * Bumped on every loadTrack() call. Async work captures this value and
   * aborts when it no longer matches, which prevents race conditions when
   * tracks change quickly.
   */
  this.changeToken = 0

  /** Pre-loaded HTMLAudioElement for the next track. */
  this.buffer = null

  /** URL of the track that should be pre-buffered next. */
  this.nextUrl = undefined

  /** True once the pre-buffer delay has elapsed for the current track. */
  this.preloadReady = false

  /** Original URL currently held in this.buffer as the next track. */
  this.preloadedFor = undefined

  /** Pending preload timer handle for the active track. */
  this._preloadTimer = null

  /** Monotonic counter to serialize concurrent seek() fades. */
  this._seekToken = 0

  /** Original URL the current buffer was created for. */
  this.bufferedFor = undefined

  this.replayGainMode = ReplayGainMode.None
  this.replayGain = null
  this.stereoWidthEnabled = false
  this.crossfadeEnabled = loadCrossfadeSettings().enabled
  this.volume = 1
  this._intentionallyPaused = false
  this._stallController = null
  this._crossfadeState = null
  this._preloadedUrlCache = null
  this._memoryPrebuffer = createMemoryPrebuffer()
  this._manualPrebuffering = false
  this._context = null
  this.pipeline = null

  var self = this
  this._contextRecovery = createAudioContextRecovery({
    getContext: function() {
      return self._context
    },
    shouldResume: function() {
      return !self._intentionallyPaused &&
        !!self.pipeline &&
        !self.pipeline.isDirect &&
        !self.pipeline.audio.paused
    }
  })

  // Callbacks assigned by the player store.
  this.ontimeupdate = function() {}
  this.ondurationchange = function() {}
  this.onpause = function() {}
  this.onplay = function() {}
  this.onended = function() {}
  this.onerror = function() {}
  this.onplaying = function() {}
  this.onwaiting = function() {}
  this.onseeked = function() {}
}

// ---------------------------------------------------------------------------
// Public accessors
// ---------------------------------------------------------------------------

/**
 * Return the audio element of the active pipeline.
 *
 * @returns {HTMLAudioElement}
 */
AudioController.prototype.getAudioElement = function() {
  return this.getActivePipeline().audio
}

/**
 * Return the current playback position in seconds.
 *
 * @returns {number}
 */
AudioController.prototype.currentTime = function() {
  return this.getActivePipeline().audio.currentTime
}

/**
 * Return the current track duration in seconds.
 *
 * @returns {number}
 */
AudioController.prototype.duration = function() {
  return this.getActivePipeline().audio.duration
}

// ---------------------------------------------------------------------------
// Caching / buffering
// ---------------------------------------------------------------------------

/**
 * Ask the cache store to persist a track URL.
 *
 * @param {string} url
 * @returns {void}
 */
AudioController.prototype.cacheTrack = function(url) {
  var cacheStore = useCacheStore()
  cacheStore.cacheTrack(url)
}

/**
 * Create and preload an audio element for a URL.
 *
 * @param {string} url - URL to load (may be a Blob URL).
 * @param {string} [forUrl] - Original URL this buffer represents.
 * @returns {void}
 */
AudioController.prototype.setBuffer = function(url, forUrl) {
  if (
    this.buffer &&
    (!this.pipeline || this.pipeline.audio !== this.buffer) &&
    (!this._crossfadeState || this._crossfadeState.outgoingPipeline.audio !== this.buffer)
  ) {
    cleanupAudioElement(this.buffer)
  }

  this.buffer = new Audio()
  this.buffer.crossOrigin = 'anonymous'
  this.buffer.preload = 'auto'
  this.buffer.src = url
  this.bufferedFor = forUrl || url

  try {
    this.buffer.load()
  } catch (error) {
    // Ignore load errors; the element will report them through onerror.
  }
}

/**
 * Update the track that should be pre-buffered for gapless playback.
 *
 * @param {string} [url]
 * @returns {void}
 */
AudioController.prototype.setNextUrl = async function(url) {
  if (this.nextUrl !== url) {
    this._memoryPrebuffer.clear(true)
  }

  this.nextUrl = url

  if (!this.preloadReady) {
    return
  }

  if (!url) {
    this.discardPreload()
    return
  }

  try {
    await this.preloadNext()
  } catch (error) {
    // Preloading is best-effort; playback falls back to the network.
  }
}

/**
 * Return true when the next track URL is already pre-buffered or in-flight.
 *
 * @returns {boolean}
 */
AudioController.prototype.hasPrebufferedNext = function() {
  if (this._manualPrebuffering) {
    return true
  }

  var url = this.nextUrl

  if (!url) {
    return true
  }

  return this._memoryPrebuffer.hasBuffered(url) || this._memoryPrebuffer.isPreloading(url)
}

/**
 * Trigger in-memory pre-buffering from timeupdate (avoids background setTimeout throttling).
 *
 * @returns {void}
 */
AudioController.prototype.triggerPrebuffer = function() {
  this.preloadReady = true
  this.preloadNext().catch(function() {})
}

/**
 * Pre-buffer a specific track URL into memory for a manual playlist/track switch.
 *
 * @param {string} url - Stream URL to pre-buffer.
 * @returns {Promise<string|null>} Buffered blob URL or null on failure/abort.
 */
AudioController.prototype.prebufferTrackUrl = async function(url) {
  if (!url) {
    return null
  }

  this._manualPrebuffering = true
  try {
    return await this._memoryPrebuffer.preload(url)
  } finally {
    this._manualPrebuffering = false
  }
}

/**
 * Cancel any in-flight pre-buffer fetch.
 *
 * @returns {void}
 */
AudioController.prototype.cancelPrebuffer = function() {
  this._manualPrebuffering = false
  this._memoryPrebuffer.cancelInFlight()
}

/**
 * Preload this.nextUrl into memory (Blob URL) and fallback cache/buffer.
 *
 * @returns {Promise<void>}
 */
AudioController.prototype.preloadNext = async function() {
  if (this._manualPrebuffering) {
    return
  }

  var url = this.nextUrl

  if (!url || (this.preloadedFor === url && this.hasPrebufferedNext())) {
    return
  }

  var token = this.changeToken
  // Mark as in-flight immediately so concurrent calls for the same URL stop.
  this.preloadedFor = url

  var blobUrl = await this._memoryPrebuffer.preload(url)

  if (token !== this.changeToken || this.nextUrl !== url) {
    if (this.preloadedFor === url) {
      this.preloadedFor = undefined
    }
    return
  }

  if (isIosWebKit()) {
    if (!blobUrl) {
      var cachedUrl = await useCacheStore().getCachedUrl(url)
      if (token === this.changeToken && this.nextUrl === url) {
        this._preloadedUrlCache = {
          originalUrl: url,
          cachedUrl: cachedUrl
        }
      }
    }
    console.info('audio.preloadUrl(ios):', blobUrl || url)
    return
  }

  var resolvedUrl = blobUrl || await useCacheStore().getCachedUrl(url)

  if (token !== this.changeToken || this.nextUrl !== url) {
    if (this.preloadedFor === url) {
      this.preloadedFor = undefined
    }
    return
  }

  this.discardPreload(false)
  this.setBuffer(resolvedUrl, url)
  this.preloadedFor = url
  console.info('audio.setBuffer(2):', resolvedUrl)
}

/**
 * Drop the preloaded next track.
 *
 * @param {boolean} [resetUrl]
 * @returns {void}
 */
AudioController.prototype.discardPreload = function(resetUrl) {
  var buffer = this.buffer

  if (buffer && buffer !== (this.pipeline && this.pipeline.audio)) {
    buffer.src = ''
    try {
      buffer.load()
    } catch (error) {
      // Ignore cleanup errors.
    }
  }

  this.buffer = null
  this.bufferedFor = undefined

  if (resetUrl !== false) {
    this.preloadedFor = undefined
  }
}

// ---------------------------------------------------------------------------
// Volume and ReplayGain
// ---------------------------------------------------------------------------

/**
 * Update whether crossfade is enabled so iOS switches to Web Audio GainNode.
 *
 * @param {boolean} value
 * @returns {void}
 */
AudioController.prototype.setCrossfadeEnabled = function(value) {
  this.crossfadeEnabled = value === true
}

/**
 * Return true when iOS should play directly via HTMLAudioElement without Web Audio.
 *
 * @returns {boolean}
 */
AudioController.prototype.shouldUseDirectAudio = function() {
  return shouldBypassWebAudio({
    isIos: isIosWebKit(),
    replayGainMode: this.replayGainMode,
    stereoWidthEnabled: this.stereoWidthEnabled,
    crossfadeEnabled: this.crossfadeEnabled
  })
}

/**
 * Release an outgoing pipeline: on iOS, pause and clear src without disconnecting.
 *
 * @param {AudioPipeline} pipeline
 * @returns {void}
 */
AudioController.prototype._releasePipeline = function(pipeline) {
  releaseAudioPipeline(pipeline, isIosWebKit())
}

/**
 * Cancel any pending stream stall retry timer.
 *
 * @returns {void}
 */
AudioController.prototype._cancelStallRetry = function() {
  if (this._stallController) {
    this._stallController.cancel()
  }
}

/**
 * Detach all audio element event handlers and cancel stall retries on a pipeline.
 *
 * @param {AudioPipeline} pipeline
 * @returns {void}
 */
AudioController.prototype._detachPipelineHandlers = function(pipeline) {
  if (!pipeline) {
    return
  }

  if (pipeline.stallController) {
    pipeline.stallController.cancel()
    if (this._stallController === pipeline.stallController) {
      this._stallController = null
    }
  }

  pipeline.audio.onended = null
  pipeline.audio.onerror = null
  pipeline.audio.onstalled = null
  pipeline.audio.onpause = null
  pipeline.audio.onplay = null
  pipeline.audio.ontimeupdate = null
  pipeline.audio.ondurationchange = null
  pipeline.audio.onplaying = null
  pipeline.audio.onwaiting = null
  pipeline.audio.onseeked = null
  pipeline.audio.onloadedmetadata = null
}

/**
 * Cancel any in-progress crossfade and immediately dispose the outgoing pipeline.
 *
 * @returns {void}
 */
AudioController.prototype._cancelCrossfade = function() {
  var self = this

  if (this.pipeline) {
    restorePipelineGain(this.pipeline, this.volume, function() {
      return self.getAudioContext().currentTime
    })
  }

  if (!this._crossfadeState) {
    return
  }

  var state = this._crossfadeState
  this._crossfadeState = null

  if (state.coordinator) {
    state.coordinator.cancel()
  }

  if (state.outgoingPipeline) {
    if (state.outgoingPipeline._fadeCancel) {
      state.outgoingPipeline._fadeCancel.cancel()
      state.outgoingPipeline._fadeCancel = null
    }
    this._detachPipelineHandlers(state.outgoingPipeline)
    this._releasePipeline(state.outgoingPipeline)
  }
}

/**
 * Start a fade ramp on a pipeline (Web Audio gain or direct HTMLAudioElement volume).
 *
 * @param {AudioPipeline} pipeline
 * @param {number} fromRatio - Normalized 0..1
 * @param {number} toRatio - Normalized 0..1
 * @param {number} durationSec
 * @returns {void}
 */
AudioController.prototype._startPipelineFade = function(pipeline, fromRatio, toRatio, durationSec) {
  if (!pipeline) {
    return
  }

  if (pipeline._fadeCancel) {
    pipeline._fadeCancel.cancel()
    pipeline._fadeCancel = null
  }

  var length = Math.max(0, durationSec || 0)

  if (pipeline.isDirect) {
    var targetVol = this.volume
    pipeline._fadeCancel = createDirectVolumeRamp({
      from: fromRatio * targetVol,
      to: toRatio * targetVol,
      durationSec: length,
      setVolume: function(value) {
        pipeline.audio.volume = value
      }
    })
    return
  }

  var gain = pipeline.fadeNode.gain
  var now = this.getAudioContext().currentTime

  gain.cancelScheduledValues(0)
  gain.setValueAtTime(fromRatio, now)
  gain.linearRampToValueAtTime(toRatio, now + length)
}

/**
 * Set master volume (0-1).
 *
 * @param {number} value
 * @returns {void}
 */
AudioController.prototype.setVolume = function(value) {
  this.volume = value

  var pipeline = this.getActivePipeline()

  if (pipeline.isDirect) {
    pipeline.audio.volume = value
  } else {
    pipeline.volumeNode.gain.value = value
  }
}

/**
 * Switch ReplayGain mode.
 *
 * @param {number} value
 * @returns {void}
 */
AudioController.prototype.setReplayGainMode = function(value) {
  this.replayGainMode = value

  var pipeline = this.getActivePipeline()

  if (pipeline.isDirect) {
    return
  }

  pipeline.replayGainNode.gain.value = this.replayGainFactor()

  var normalizer = pipeline.normalizerNode

  if (value === ReplayGainMode.None) {
    normalizer.threshold.value = 0
    normalizer.knee.value = 0
    normalizer.ratio.value = 1
  } else {
    normalizer.threshold.value = -3
    normalizer.knee.value = 3
    normalizer.ratio.value = 2
    normalizer.attack.value = 0.01
    normalizer.release.value = 0.1
  }
}

// ---------------------------------------------------------------------------
// Stereo width
// ---------------------------------------------------------------------------

/**
 * Enable or bypass the stereo width stage.
 *
 * The flag is stored even when no pipeline exists yet; the next pipeline
 * picks it up at creation time.
 *
 * @param {boolean} value
 * @returns {void}
 */
AudioController.prototype.setStereoWidthEnabled = function(value) {
  this.stereoWidthEnabled = value === true

  if (this.pipeline && !this.pipeline.isDirect && this.pipeline.stereoWidth) {
    this.pipeline.stereoWidth.setEnabled(this.stereoWidthEnabled)
  }
}

// ---------------------------------------------------------------------------
// Playback control
// ---------------------------------------------------------------------------

/**
 * Stop playback and tear down the pipeline.
 *
 * @returns {Promise<void>}
 */
AudioController.prototype.stop = async function() {
  this._intentionallyPaused = true
  this._cancelStallRetry()
  this._cancelCrossfade()
  await this.pause()

  this.changeToken += 1
  this.preloadReady = false
  this.nextUrl = undefined
  this.preloadedFor = undefined
  this._preloadedUrlCache = null
  this._memoryPrebuffer.clear(false)
  this.discardPreload()

  if (this.pipeline) {
    this.disposePipeline(this.pipeline)
    this.pipeline = null
  }

  console.info('audio.stop()')
}

/**
 * Fade out and pause the audio element.
 *
 * @returns {Promise<void>}
 */
AudioController.prototype.pause = async function() {
  this._intentionallyPaused = true
  this._cancelStallRetry()
  this._cancelCrossfade()

  var audio = this.getActivePipeline().audio

  await this.fadeOut(this.fadeTime)
  audio.pause()
  console.info('audio.pause()')
}

/**
 * Resume the audio context and play.
 *
 * @returns {Promise<void>}
 */
AudioController.prototype.play = async function(options) {
  var settings = options || {}
  this._intentionallyPaused = false

  var pipeline = this.getActivePipeline()

  if (pipeline.isDirect) {
    pipeline.audio.volume = this.volume
    var directPlay = pipeline.audio.play()
    await directPlay
    console.info('audio.play() direct')
    return
  }

  var context = this.getAudioContext()

  if (context.state !== 'running') {
    try {
      await context.resume()
    } catch (error) {
      // The context may refuse to resume until the next user gesture.
    }
  }

  if (settings.deferFadeIn) {
    if (context.state === 'running' && this._crossfadeState && this._crossfadeState.coordinator && !this._crossfadeState.coordinator.hasStarted()) {
      this._startPipelineFade(pipeline, 0, 0, 0)
    } else {
      this._startPipelineFade(pipeline, 1, 1, 0)
    }
    await pipeline.audio.play()
    if (context.state !== 'running') {
      this._startPipelineFade(pipeline, 1, 1, 0)
    }
    console.info('audio.play() crossfade', context.state)
    return
  }

  await pipeline.audio.play()
  await this.fadeIn(this.fadeTime / 2)
  console.info('audio.play()', context.state)
}

/**
 * Resume the audio context.
 *
 * @returns {Promise<void>}
 */
AudioController.prototype.resume = async function() {
  if (this.shouldUseDirectAudio() || (this.pipeline && this.pipeline.isDirect)) {
    return
  }

  await this.getAudioContext().resume()
  console.info('audio.resume()')
}

/**
 * Seek to an absolute position in seconds.
 *
 * @param {number} value
 * @returns {Promise<void>}
 */
AudioController.prototype.seek = async function(value) {
  this._cancelCrossfade()
  var token = this.changeToken
  var seekToken = ++this._seekToken
  var pipeline = this.getActivePipeline()
  var wasPlaying = !pipeline.audio.paused

  if (wasPlaying) {
    await this.fadeOut(this.fadeTime / 2)

    if (token !== this.changeToken || seekToken !== this._seekToken) {
      return
    }
  }

  pipeline.audio.currentTime = value

  if (token !== this.changeToken || seekToken !== this._seekToken) {
    return
  }

  if (wasPlaying && !pipeline.audio.paused) {
    await this.fadeIn(this.fadeTime / 2)
  }
}

// ---------------------------------------------------------------------------
// Track loading
// ---------------------------------------------------------------------------

/**
 * Load a new track into the pipeline.
 *
 * @param {Object} options
 * @param {string} [options.url]
 * @param {string} [options.nextUrl]
 * @param {boolean} [options.paused]
 * @param {ReplayGain} [options.replayGain]
 * @param {boolean} [options.fade]
 * @returns {Promise<void>}
 */
AudioController.prototype.loadTrack = async function(options) {
  if (!options.url) {
    return
  }

  var self = this
  var currentUrl = options.url
  var cacheStore = useCacheStore()
  var token = this.changeToken + 1

  this.changeToken = token
  this._cancelStallRetry()
  this._cancelCrossfade()
  this._intentionallyPaused = options.paused === true

  if (this.pipeline) {
    this._detachPipelineHandlers(this.pipeline)
  }

  if (this._preloadTimer) {
    clearTimeout(this._preloadTimer)
    this._preloadTimer = null
  }

  if (options.replayGain != null) {
    this.replayGain = options.replayGain
  } else {
    this.replayGain = null
  }

  // New track: reset preload state and remember the target next URL.
  this._memoryPrebuffer.cancelInFlight()
  this.nextUrl = options.nextUrl
  this.preloadReady = false
  this.preloadedFor = undefined

  var isIos = isIosWebKit()
  var useDirect = this.shouldUseDirectAudio()
  var crossfadeDuration = (!isIos && options.crossfade > 0 && !options.paused && this.pipeline)
    ? options.crossfade
    : 0
  var reusingIosPipeline = isIos &&
    !!this.pipeline &&
    this.pipeline.isDirect === useDirect

  var memBlobUrl = this._memoryPrebuffer.consume(currentUrl)
  var cachedUrl = null

  if (memBlobUrl) {
    cachedUrl = memBlobUrl
  } else if (this._preloadedUrlCache && this._preloadedUrlCache.originalUrl === currentUrl) {
    cachedUrl = this._preloadedUrlCache.cachedUrl
    this._preloadedUrlCache = null
  } else if (reusingIosPipeline) {
    // Preserve synchronous `ended -> audio.play()` window on iOS without awaiting cache.
    cachedUrl = currentUrl
  } else if (!(!this.buffer || this.bufferedFor !== currentUrl || this.buffer.error)) {
    cachedUrl = this.buffer.src
  } else {
    cachedUrl = await cacheStore.getCachedUrl(currentUrl)
  }

  if (token !== this.changeToken) {
    return
  }

  var nextPipeline = null
  var outgoingPipeline = null
  var reusedPreloadedBuffer = false

  if (reusingIosPipeline) {
    nextPipeline = this.pipeline
    this._detachPipelineHandlers(nextPipeline)
    nextPipeline.audio.src = cachedUrl || currentUrl
    this._memoryPrebuffer.markActiveSrc(nextPipeline.audio.src)
  } else {
    var targetAudio = null

    if (!this.buffer || this.bufferedFor !== currentUrl || this.buffer.error) {
      this.setBuffer(cachedUrl, currentUrl)
      console.info('audio.setBuffer(1):', cachedUrl)
    } else {
      reusedPreloadedBuffer = true
    }

    targetAudio = this.buffer
    this.buffer = null
    this.bufferedFor = undefined
    this._memoryPrebuffer.markActiveSrc(targetAudio.src)

    nextPipeline = createPipeline(useDirect ? null : this.getAudioContext(), {
      direct: useDirect,
      audio: targetAudio,
      volume: this.volume,
      replayGain: this.replayGainFactor(),
      stereoWidth: this.stereoWidthEnabled
    })

    if (crossfadeDuration > 0) {
      outgoingPipeline = this.pipeline
      this._detachPipelineHandlers(outgoingPipeline)
      this.pipeline = nextPipeline
      this._startPipelineFade(nextPipeline, 0, 0, 0)
    } else {
      var fadePromise = (options.fade && !isIos) ? this.fadeOut(this.fadeTime) : null
      var committed = await commitPipelineAfterFade(this, token, nextPipeline, fadePromise, isIos)

      if (!committed) {
        return
      }
    }
  }

  this.setReplayGainMode(this.replayGainMode)

  var audio = this.getActivePipeline().audio
  var coordinator = null

  if (crossfadeDuration > 0 && outgoingPipeline) {
    coordinator = createCrossfadeCoordinator({
      durationSec: crossfadeDuration,
      startFadeIn: function(durationSec) {
        self._startPipelineFade(nextPipeline, 0, 1, durationSec)
      },
      startFadeOut: function(durationSec) {
        self._startPipelineFade(outgoingPipeline, 1, 0, durationSec)
      },
      onComplete: function() {
        if (self._crossfadeState && self._crossfadeState.outgoingPipeline === outgoingPipeline) {
          self._crossfadeState = null
        }
        if (outgoingPipeline._fadeCancel) {
          outgoingPipeline._fadeCancel.cancel()
          outgoingPipeline._fadeCancel = null
        }
        self._releasePipeline(outgoingPipeline)
      }
    })

    this._crossfadeState = {
      outgoingPipeline: outgoingPipeline,
      coordinator: coordinator
    }
  }

  var stallController = createStallRetryController({
    audio: audio,
    streamUrl: cachedUrl || currentUrl,
    isActive: function() {
      return token === self.changeToken &&
        !self._intentionallyPaused &&
        self.pipeline === nextPipeline
    },
    onMaxRetries: function(event) {
      self.onerror(event)
    }
  })

  nextPipeline.stallController = stallController
  this._stallController = stallController

  audio.onerror = function(event) {
    if (audio.error && audio.error.code === 2) {
      stallController.scheduleRetry(event)
      return
    }
    self.onerror(event)
  }
  audio.onstalled = function(event) {
    stallController.scheduleRetry(event)
  }
  audio.onended = function() {
    stallController.cancel()
    self.onended()
  }
  audio.onpause = function() {
    self.onpause()
  }
  audio.onplay = function() {
    self.onplay()
  }
  audio.onplaying = function() {
    if (coordinator) {
      coordinator.onIncomingPlaying()
    }
    if (isIos && self.nextUrl && self.preloadedFor !== self.nextUrl) {
      self.preloadReady = true
      self.preloadNext().catch(function() {})
    }
    stallController.reset()
    self.onplaying()
  }
  audio.onwaiting = function() {
    self.onwaiting()
  }
  audio.ontimeupdate = function() {
    self.ontimeupdate(audio.currentTime)
  }
  audio.onseeked = function() {
    self.onseeked(audio.currentTime)
  }
  audio.onloadedmetadata = function() {
    var duration = audio.duration
    if (isFinite(duration) && duration > 0) {
      self.ondurationchange(duration)
    }
  }

  if (shouldCallAudioLoad({
    reusingIosPipeline: reusingIosPipeline,
    reusedPreloadedBuffer: reusedPreloadedBuffer,
    readyState: audio.readyState
  })) {
    try {
      audio.load()
    } catch (error) {
      // Ignore load errors; onerror handles real failures.
    }
  }

  if (crossfadeDuration > 0 && outgoingPipeline) {
    try {
      await this.play({ deferFadeIn: true })

      if (token !== this.changeToken) {
        return
      }

      if (coordinator && !audio.paused && audio.readyState >= 3) {
        coordinator.onIncomingPlaying()
      }
    } catch (error) {
      this._cancelCrossfade()
      if (token !== this.changeToken || error.name === 'AbortError') {
        return
      }
      this.onpause()
      throw error
    }
  } else if (!options.paused) {
    try {
      await this.play()

      if (token !== this.changeToken) {
        return
      }
    } catch (error) {
      if (token !== this.changeToken || error.name === 'AbortError') {
        return
      }
      this.onpause()
      throw error
    }
  }

  this._preloadTimer = setTimeout(async function() {
    self._preloadTimer = null

    if (token !== self.changeToken) {
      return
    }

    self.preloadReady = true

    try {
      await self.preloadNext()
    } catch (error) {
      // Preloading is best-effort.
    }
  }, Math.min(15000, (self.getActivePipeline().audio.duration || 30) * 0.5 * 1000))
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/**
 * Return the active pipeline, creating one when needed.
 *
 * @returns {AudioPipeline}
 */
AudioController.prototype.getActivePipeline = function() {
  if (!this.pipeline) {
    var useDirect = this.shouldUseDirectAudio()

    this.pipeline = createPipeline(useDirect ? null : this.getAudioContext(), {
      direct: useDirect,
      volume: this.volume,
      stereoWidth: this.stereoWidthEnabled
    })
  }

  return this.pipeline
}

/**
 * Return the shared AudioContext, creating it on first use.
 *
 * @returns {AudioContext}
 */
AudioController.prototype.getAudioContext = function() {
  if (!this._context) {
    var context = new AudioContext()
    console.info('[ctx] created:', context.state)
    this._contextRecovery.attachContext(context)
    this._context = context
  }

  return this._context
}

/**
 * Swap the active pipeline, disposing the previous one.
 *
 * @param {AudioPipeline} next
 * @returns {void}
 */
AudioController.prototype.replacePipeline = function(next) {
  if (this.pipeline) {
    this.disposePipeline(this.pipeline)
  }

  this.pipeline = next
}

/**
 * Remove handlers and schedule the pipeline for disposal.
 *
 * @param {AudioPipeline} pipeline
 * @returns {void}
 */
AudioController.prototype.disposePipeline = function(pipeline) {
  if (!pipeline) {
    return
  }

  this._cancelCrossfade()

  if (pipeline._fadeCancel) {
    pipeline._fadeCancel.cancel()
    pipeline._fadeCancel = null
  }

  this._detachPipelineHandlers(pipeline)
  this._releasePipeline(pipeline)
}

/**
 * Ramp the fade node to 1.
 *
 * @param {number} [duration]
 * @returns {Promise<void>}
 */
AudioController.prototype.fadeIn = function(duration) {
  var pipeline = this.getActivePipeline()

  if (pipeline.isDirect) {
    return Promise.resolve()
  }

  var length = duration || 0
  var gain = pipeline.fadeNode.gain
  var now = this.getAudioContext().currentTime

  gain.cancelScheduledValues(0)
  gain.setValueAtTime(gain.value, now)
  gain.linearRampToValueAtTime(1, now + length)

  return sleep(length * 1000)
}

/**
 * Ramp the fade node to 0.
 *
 * @param {number} [duration]
 * @returns {Promise<void>}
 */
AudioController.prototype.fadeOut = function(duration) {
  var pipeline = this.getActivePipeline()

  if (pipeline.isDirect) {
    return Promise.resolve()
  }

  var length = duration || 0
  var gain = pipeline.fadeNode.gain
  var now = this.getAudioContext().currentTime

  gain.cancelScheduledValues(0)
  gain.setValueAtTime(gain.value, now)
  gain.linearRampToValueAtTime(0, now + length)

  return sleep(length * 1000)
}

/**
 * Calculate the linear gain for the current ReplayGain mode.
 *
 * @returns {number}
 */
AudioController.prototype.replayGainFactor = function() {
  if (this.replayGainMode === ReplayGainMode.None || !this.replayGain) {
    return 1
  }

  var gain
  var peak

  if (this.replayGainMode === ReplayGainMode.Track) {
    gain = this.replayGain.trackGain
    peak = this.replayGain.trackPeak
  } else {
    gain = this.replayGain.albumGain
    peak = this.replayGain.albumPeak
  }

  if (!isFinite(gain) || !isFinite(peak) || peak <= 0) {
    return 1
  }

  var preAmp = 6
  return Math.min(Math.pow(10, (gain + preAmp) / 20), 1 / peak)
}

// ---------------------------------------------------------------------------
// Pipeline factory
// ---------------------------------------------------------------------------

/**
 * Create a fresh Web Audio pipeline.
 *
 * @param {AudioContext} context
 * @param {Object} [options]
 * @param {HTMLAudioElement} [options.audio]
 * @param {number} [options.volume]
 * @param {number} [options.replayGain]
 * @param {boolean} [options.stereoWidth]
 * @returns {AudioPipeline}
 */
function createPipeline(context, options) {
  var settings = options || {}
  var audio = settings.audio || new Audio()
  var volume = 1
  var replayGain = 1

  if (settings.volume != null) {
    volume = settings.volume
  }

  if (settings.replayGain != null) {
    replayGain = settings.replayGain
  }

  audio.playbackRate = 1

  if (settings.direct) {
    audio.volume = volume

    return {
      audio: audio,
      isDirect: true,
      volumeNode: null,
      replayGainNode: null,
      fadeNode: null,
      stereoWidth: null,
      normalizerNode: null,
      dispose: function() {
        audio.pause()
        audio.src = ''
        try {
          audio.load()
        } catch (error) {
          // Ignore cleanup errors.
        }
      }
    }
  }

  if (audio._webAudioPipeline && !audio._webAudioPipeline.disposed) {
    var existing = audio._webAudioPipeline
    existing.volumeNode.gain.value = volume
    existing.replayGainNode.gain.value = replayGain
    existing.fadeNode.gain.value = 1
    existing.stereoWidth.setEnabled(settings.stereoWidth === true)
    return existing
  }

  var source = context.createMediaElementSource(audio)
  var volumeNode = context.createGain()
  var replayGainNode = context.createGain()
  var fadeNode = context.createGain()
  var stereoWidth = createStereoWidth(context, {
    enabled: settings.stereoWidth
  })
  var normalizerNode = context.createDynamicsCompressor()

  volumeNode.gain.value = volume
  replayGainNode.gain.value = replayGain
  fadeNode.gain.value = 1
  normalizerNode.threshold.value = 0

  source
    .connect(volumeNode)
    .connect(replayGainNode)
    .connect(fadeNode)
    .connect(stereoWidth.input)

  stereoWidth.output
    .connect(normalizerNode)
    .connect(context.destination)

  function dispose() {
    webPipeline.disposed = true
    if (audio._webAudioPipeline === webPipeline) {
      audio._webAudioPipeline = null
    }
    audio.pause()
    source.disconnect()
    volumeNode.disconnect()
    replayGainNode.disconnect()
    fadeNode.disconnect()
    stereoWidth.dispose()
    normalizerNode.disconnect()
    audio.src = ''
    try {
      audio.load()
    } catch (error) {
      // Ignore cleanup errors.
    }
  }

  var webPipeline = {
    audio: audio,
    isDirect: false,
    disposed: false,
    volumeNode: volumeNode,
    replayGainNode: replayGainNode,
    fadeNode: fadeNode,
    stereoWidth: stereoWidth,
    normalizerNode: normalizerNode,
    dispose: dispose
  }

  audio._webAudioPipeline = webPipeline
  return webPipeline
}

// ---------------------------------------------------------------------------
// Shared instance and persisted settings
// ---------------------------------------------------------------------------

/** Singleton Web Audio controller. */
export var audio = new AudioController()

/** ReplayGain mode restored from localStorage, default None (0). */
export var storedReplayGainMode = parseInt(
  localStorage.getItem('player.replayGainMode') || '0',
  10
)
