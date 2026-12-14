// queueActions.js
//
// Shared helpers for adding tracks, albums, and artist top tracks to the queue
// with brief visual feedback state.

import { reactive } from 'vue'

/**
 * Enqueue all tracks of an album by ID.
 *
 * @param {Object} options
 * @param {string|number} options.id - Album ID.
 * @param {Function} options.getAlbum - Async resolver returning an album object with tracks.
 * @param {Object} options.playerStore - Player store exposing addToQueue(tracks).
 * @returns {Promise<boolean>} True if at least one track was enqueued.
 */
export async function queueAlbumTracks(options) {
  var album = await options.getAlbum(options.id)

  if (album && Array.isArray(album.tracks) && album.tracks.length > 0) {
    options.playerStore.addToQueue(album.tracks)
    return true
  }

  return false
}

/**
 * Enqueue the top tracks of an artist by ID.
 *
 * @param {Object} options
 * @param {string|number} options.id - Artist ID.
 * @param {Function} options.getArtistDetails - Async resolver returning an artist with topTracks.
 * @param {Object} options.playerStore - Player store exposing addToQueue(tracks).
 * @returns {Promise<boolean>} True if at least one top track was enqueued.
 */
export async function queueArtistTopTracks(options) {
  var artist = await options.getArtistDetails(options.id)

  if (artist && Array.isArray(artist.topTracks) && artist.topTracks.length > 0) {
    options.playerStore.addToQueue(artist.topTracks)
    return true
  }

  return false
}

/**
 * Enqueue a single track.
 *
 * @param {Object} options
 * @param {Object|null|undefined} options.track - Track object to enqueue.
 * @param {Object} options.playerStore - Player store exposing addToQueue(tracks).
 * @returns {boolean} True if the track was enqueued.
 */
export function queueSingleTrack(options) {
  if (!options.track || options.track.isUnavailable) {
    return false
  }

  options.playerStore.addToQueue([options.track])
  return true
}

/**
 * Create a reactive map of recently queued item keys for temporary check feedback.
 *
 * @param {number} [durationMs]
 * @returns {{ addedMap: Object, markAdded: Function }}
 */
export function useQueueFeedback(durationMs) {
  var ttl = durationMs != null ? durationMs : 1200
  var addedMap = reactive({})
  var timers = {}

  function markAdded(key) {
    if (key === null || key === undefined) {
      return
    }

    var k = String(key)
    addedMap[k] = true

    if (timers[k]) {
      clearTimeout(timers[k])
    }

    timers[k] = setTimeout(function() {
      delete addedMap[k]
      delete timers[k]
    }, ttl)
  }

  return {
    addedMap: addedMap,
    markAdded: markAdded,
  }
}
