// radio.js
//
// Radio helpers: build a queue from random tracks, albums, artists or
// playlists, and extend the queue with similar tracks.

import { defineStore } from 'pinia'
import { nextTick } from 'vue'
import { appRouter } from '@/shared/router'
import { useLoader } from '@/shared/loader'
import { usePlayerStore } from '@/player/store'
import {
  filterTracksExcludingArtists,
  filterAlbumsExcludingArtists,
  filterArtistsExcludingArtists
} from '@/library/artistAutoExclude'
import { getPlayHistorySince } from '@/shared/libraryDb'
import { connectClient } from './connect'
import {
  RADIO_RECENT_PLAY_WINDOW_MS,
  buildRecentlyPlayedMap,
  mergePlayedMaps,
  getSessionPlayedMap,
  deduplicateTracks,
  selectRadioTracks
} from './radioHistoryFilter'

/** Number of tracks a radio queues (initial queue and extensions). */
export var RADIO_SIZE = 100
/** Larger fetch pool so 15-day history filtering still leaves at least RADIO_SIZE tracks. */
export var RADIO_FETCH_SIZE = Math.max(RADIO_SIZE * 3, 300)

/**
 * Load a merged map of `trackId -> latest playedAt` within the 15-day radio
 * exclusion window from local IndexedDB, Connect server history, and the
 * in-memory session map. Fails silently on storage/network errors.
 *
 * @returns {Promise<Map<string, number>>}
 */
async function getRecentPlayedMap() {
  var sinceMs = Date.now() - RADIO_RECENT_PLAY_WINDOW_MS
  var sessionMap = getSessionPlayedMap(sinceMs)

  try {
    var results = await Promise.allSettled([
      getPlayHistorySince(sinceMs),
      connectClient && typeof connectClient.getPlayHistorySince === 'function'
        ? connectClient.getPlayHistorySince(sinceMs)
        : Promise.resolve(null)
    ])

    var localHistory = results[0].status === 'fulfilled' ? results[0].value : []
    var remoteHistory = results[1].status === 'fulfilled' ? results[1].value : []

    return mergePlayedMaps([
      buildRecentlyPlayedMap(localHistory, sinceMs),
      buildRecentlyPlayedMap(remoteHistory, sinceMs),
      sessionMap
    ])
  } catch (error) {
    console.warn('Radio: failed to load recent play history', error)
    return sessionMap
  }
}

/**
 * @typedef {import('@/shared/api').Track} Track
 * @typedef {import('@/shared/api').Album} Album
 * @typedef {import('@/shared/api').Artist} Artist
 */

/**
 * Consume an async iterator and collect batches until `max` tracks are
 * reached or the iterator ends.
 *
 * @param {AsyncIterator<Track[]>} iterator
 * @param {number} max
 * @returns {Promise<Track[]>}
 */
async function collectArtistTracks(iterator, max) {
  var tracks = []

  async function step() {
    var item = await iterator.next()

    if (item.done) {
      return tracks
    }

    tracks = tracks.concat(item.value)

    if (tracks.length >= max) {
      return tracks
    }

    return step()
  }

  return step()
}

/**
 * Run asynchronous radio work with the global loader visible.
 *
 * @param {Object} context - `this` for the work function.
 * @param {Function} work
 * @returns {Promise<*>}
 */
async function withLoader(context, work) {
  var loader = useLoader()
  loader.showLoading()

  try {
    return await work.call(context)
  } finally {
    loader.hideLoading()
  }
}

export var useRadioStore = defineStore('radio', {
  actions: {
    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------

    /**
     * Append tracks to `acc` without exceeding RADIO_SIZE.
     *
     * @param {Track[]} acc
     * @param {Track[]} next
     * @returns {Track[]}
     */
    takeUpToX: function(acc, next, max) {
      var cap = Number.isFinite(max) ? max : RADIO_SIZE

      if (acc.length >= cap) {
        return acc
      }

      var remaining = cap - acc.length
      return acc.concat(next.slice(0, remaining))
    },

    /**
     * Return a shuffled copy of a track list.
     *
     * @param {Track[]} tracks
     * @returns {Track[]}
     */
    shuffleTracks: function(tracks) {
      var copy = tracks.slice()

      for (var i = copy.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1))
        var temporary = copy[i]
        copy[i] = copy[j]
        copy[j] = temporary
      }

      return copy
    },

    /**
     * Pick up to `count` random items from an array.
     *
     * @param {Array} arr
     * @param {number} count
     * @returns {Array}
     */
    pickRandom: function(arr, count) {
      var copy = arr.slice()
      var result = []

      while (result.length < count && copy.length) {
        var index = Math.floor(Math.random() * copy.length)
        result.push(copy.splice(index, 1)[0])
      }

      return result
    },

    // -----------------------------------------------------------------------
    // Core
    // -----------------------------------------------------------------------

    /**
     * Play random tracks or a provided track list.
     *
     * @param {Object} options
     * @param {Object} [options.params] - Arguments for getRandomTracks.
     * @param {Track[]} [options.tracks]
     * @returns {Promise<void>}
     */
    playRandomOrTracks: async function(options) {
      var self = this
      var loader = useLoader()
      var playerStore = usePlayerStore()
      var shouldRoute = false

      loader.showLoading()

      try {
        var tracks

        if (options.params) {
          tracks = await this.api.getRandomTracks(options.params)
        } else if (options.tracks) {
          tracks = options.tracks
        } else {
          tracks = []
        }

        if (tracks && tracks.length && !options.allowExcluded) {
          tracks = filterTracksExcludingArtists(tracks)
        }

        if (tracks && tracks.length) {
          var recentMap = await getRecentPlayedMap()
          var unplayed = selectRadioTracks(tracks, recentMap, { allowFallback: false })

          if (options.params && unplayed.length < RADIO_SIZE) {
            var extra = await this.api.getRandomTracks(options.params)

            if (extra && extra.length && !options.allowExcluded) {
              extra = filterTracksExcludingArtists(extra)
            }

            if (extra && extra.length) {
              tracks = deduplicateTracks(tracks.concat(extra))
            }
          }

          var randomized = selectRadioTracks(tracks, recentMap, {
            limit: RADIO_SIZE,
            shuffleFn: function(list) {
              return self.shuffleTracks(list)
            }
          })

          if (randomized.length) {
            await playerStore.playNow(randomized)
            shouldRoute = true
          }
        }
      } catch (error) {
        loader.hideLoading()
        throw error
      }

      loader.hideLoading()

      if (shouldRoute) {
        nextTick(function() {
          appRouter().push({ name: 'queue' })
        })
      }
    },

    /**
     * Return the genre of a track: explicit genre, else first album genre.
     *
     * @param {Track} track
     * @returns {Promise<string|undefined>}
     */
    resolveGenre: async function(track) {
      var direct = track.genre

      if (direct) {
        return direct
      }

      if (!track.albumId) {
        return undefined
      }

      try {
        var album = await this.api.getAlbumDetails(track.albumId)

        if (album.genres && album.genres.length) {
          return album.genres[0].name
        }

        return undefined
      } catch (error) {
        console.warn('Radio: failed to resolve album genre', error)
        return undefined
      }
    },

    /**
     * Append random tracks of the same genre to the end of the queue.
     *
     * @param {Track} track
     * @param {number} [size]
     * @returns {Promise<boolean>}
     */
    extendQueue: async function(track, size) {
      var self = this
      var playerStore = usePlayerStore()
      var radioSize = RADIO_SIZE

      if (size != null) {
        radioSize = size
      }

      if (!track) {
        return false
      }

      var genre = await this.resolveGenre(track)

      if (!genre) {
        console.warn('Radio: no genre found, cannot extend queue')
        return false
      }

      var fetchSize = Math.max(radioSize * 4, RADIO_FETCH_SIZE)
      var random = filterTracksExcludingArtists(
        await this.api.getRandomTracks({ genre: genre, size: fetchSize })
      )
      var queued = new Set()

      for (var i = 0; i < playerStore.queue.length; i++) {
        if (playerStore.queue[i] && playerStore.queue[i].id != null) {
          queued.add(String(playerStore.queue[i].id).trim())
        }
      }

      var recentMap = await getRecentPlayedMap()
      var fresh = selectRadioTracks(random || [], recentMap, {
        excludeIds: queued,
        limit: radioSize,
        shuffleFn: function(list) {
          return self.shuffleTracks(list)
        }
      })

      if (!fresh.length) {
        return false
      }

      playerStore.appendTracks(fresh)
      return true
    },

    // -----------------------------------------------------------------------
    // Radios
    // -----------------------------------------------------------------------

    /**
     * @param {string} genreId
     * @returns {Promise<void>}
     */
    shuffleGenre: async function(genreId) {
      await this.playRandomOrTracks({
        params: { genre: genreId, size: RADIO_FETCH_SIZE }
      })
    },

    /**
     * @param {string} genreName
     * @returns {Promise<void>}
     */
    shuffleMood: async function(genreName) {
      await this.playRandomOrTracks({
        params: { genre: genreName, size: RADIO_FETCH_SIZE }
      })
    },

    /**
     * @returns {Promise<void>}
     */
    luckyRadio: async function() {
      await this.playRandomOrTracks({ params: { size: RADIO_FETCH_SIZE } })
    },

    /**
     * Fetch full albums and collect up to RADIO_FETCH_SIZE tracks from them
     * so 15-day history filtering still leaves a full radio queue.
     *
     * @param {Album[]} albums
     * @returns {Promise<Track[]>}
     */
    tracksFromAlbums: async function(albums) {
      var self = this
      var tracks = []

      async function next(index) {
        if (index >= albums.length || tracks.length >= RADIO_FETCH_SIZE) {
          return tracks
        }

        var album = await self.api.getAlbumDetails(albums[index].id)

        if (album.tracks && album.tracks.length) {
          tracks = self.takeUpToX(tracks, album.tracks, RADIO_FETCH_SIZE)
        }

        return next(index + 1)
      }

      return next(0)
    },

    /**
     * Shuffle a radio built from albums of the given sort.
     *
     * @param {string} sort
     * @returns {Promise<void>}
     */
    shuffleAlbumSort: async function(sort) {
      await withLoader(this, async function() {
        var albums = filterAlbumsExcludingArtists(await this.api.getAlbums(sort, 50))
        var picked = this.pickRandom(albums, 15)
        var tracks = await this.tracksFromAlbums(picked)

        if (tracks.length) {
          await this.playRandomOrTracks({ tracks: tracks })
        }
      })
    },

    /**
     * @returns {Promise<void>}
     */
    shuffleRecentlyPlayed: async function() {
      await this.shuffleAlbumSort('recently-played')
    },

    /**
     * @returns {Promise<void>}
     */
    shuffleRecentlyAdded: async function() {
      await this.shuffleAlbumSort('recently-added')
    },

    /**
     * @returns {Promise<void>}
     */
    shuffleMostPlayed: async function() {
      await this.shuffleAlbumSort('most-played')
    },

    /**
     * @returns {Promise<void>}
     */
    shuffleFavouriteAlbums: async function() {
      await withLoader(this, async function() {
        var favourites = await this.api.getFavourites()
        var picked = this.pickRandom(filterAlbumsExcludingArtists(favourites.albums), 15)
        var tracks = []

        if (picked.length) {
          tracks = await this.tracksFromAlbums(picked)
        }

        if (tracks.length) {
          await this.playRandomOrTracks({ tracks: tracks })
        }
      })
    },

    /**
     * @returns {Promise<void>}
     */
    shuffleFavouriteArtists: async function() {
      await withLoader(this, async function() {
        var self = this
        var favourites = await this.api.getFavourites()
        var artists = this.pickRandom(filterArtistsExcludingArtists(favourites.artists), 10)
        var tracks = []

        if (artists.length) {
          async function next(index) {
            if (index >= artists.length || tracks.length >= RADIO_FETCH_SIZE) {
              return tracks
            }

            var iterator = self.api.getTracksByArtist(artists[index].id)
            var artistTracks = await collectArtistTracks(iterator, 40)
            tracks = tracks.concat(artistTracks.slice(0, 40))
            return next(index + 1)
          }

          tracks = await next(0)
        }

        var capped = tracks.slice(0, RADIO_FETCH_SIZE)

        if (capped.length) {
          await self.playRandomOrTracks({ tracks: capped })
        }
      })
    },

    /**
     * @returns {Promise<void>}
     */
    shufflePlaylists: async function() {
      await withLoader(this, async function() {
        var self = this
        var playlists = await this.api.getPlaylists()
        var selected = playlists.slice(0, 10)
        var tracks = []

        async function next(index) {
          if (index >= selected.length || tracks.length >= RADIO_FETCH_SIZE) {
            return tracks
          }

          var playlist = await self.api.getPlaylist(selected[index].id)

          if (playlist.tracks && playlist.tracks.length) {
            tracks = self.takeUpToX(tracks, playlist.tracks, RADIO_FETCH_SIZE)
          }

          return next(index + 1)
        }

        tracks = await next(0)

        if (tracks.length) {
          await self.playRandomOrTracks({ tracks: tracks })
        }
      })
    },

    /**
     * @param {string} artistId
     * @returns {Promise<void>}
     */
    shuffleArtist: async function(artistId) {
      await withLoader(this, async function() {
        var iterator = this.api.getTracksByArtist(artistId)
        var tracks = await collectArtistTracks(iterator, RADIO_FETCH_SIZE)
        await this.playRandomOrTracks({ tracks: tracks, allowExcluded: true })
      })
    },

    /**
     * @param {string} artistId
     * @returns {Promise<void>}
     */
    radioArtist: async function(artistId) {
      var tracks = await this.api.getSimilarTracksByArtist(artistId, RADIO_FETCH_SIZE)
      await this.playRandomOrTracks({ tracks: tracks })
    },

    /**
     * @param {Track[]} tracks
     * @param {Array<{id: string}>} artists
     * @returns {Promise<void>}
     */
    radioAlbum: async function(tracks, artists) {
      if (!tracks || !tracks.length || !artists || !artists.length) {
        return
      }

      var similarTracks = await this.api.getSimilarTracksByArtist(artists[0].id, RADIO_FETCH_SIZE)

      if (similarTracks && similarTracks.length) {
        await this.playRandomOrTracks({ tracks: similarTracks })
      }
    },

    /**
     * @param {Track[]} tracks
     * @returns {Promise<void>}
     */
    shuffleAlbum: async function(tracks) {
      if (!tracks || !tracks.length) {
        return
      }

      await this.playRandomOrTracks({ tracks: tracks.slice(0, RADIO_SIZE), allowExcluded: true })
    }
  }
})
