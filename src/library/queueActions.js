// queueActions.js
//
// Shared helpers for adding tracks, albums, and artist top tracks to the queue
// with brief visual feedback state.

import { reactive } from 'vue'
import {
  filterTracksExcludingArtists,
  filterAlbumsExcludingArtists,
  filterArtistsExcludingArtists
} from './artistAutoExclude.js'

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
 * Enqueue tracks from a list of search-result albums (up to maxAlbums).
 *
 * @param {Object} options
 * @param {Array<Object>} options.albums
 * @param {Function} options.getAlbumDetails - async (id) => album
 * @param {Object} options.playerStore
 * @param {number} [options.maxAlbums]
 * @returns {Promise<boolean>} True if at least one track was enqueued.
 */
export async function queueSearchAlbums(options) {
  var rawList = Array.isArray(options.albums) ? options.albums : []
  var list = options.excludeBlocked !== false ? filterAlbumsExcludingArtists(rawList) : rawList
  var limit = options.maxAlbums != null ? options.maxAlbums : 10
  var slice = list.slice(0, limit)
  var tracks = []

  for (var i = 0; i < slice.length; i++) {
    var fullAlbum = null
    try {
      fullAlbum = await options.getAlbumDetails(slice[i].id)
    } catch (error) {
      fullAlbum = null
    }
    if (fullAlbum && Array.isArray(fullAlbum.tracks) && fullAlbum.tracks.length > 0) {
      var albumTracks = options.excludeBlocked !== false
        ? filterTracksExcludingArtists(fullAlbum.tracks)
        : fullAlbum.tracks
      tracks = tracks.concat(albumTracks)
    }
  }

  if (tracks.length > 0) {
    options.playerStore.addToQueue(tracks)
    return true
  }

  return false
}

/**
 * Enqueue top tracks from a list of search-result artists (up to maxArtists).
 *
 * @param {Object} options
 * @param {Array<Object>} options.artists
 * @param {Function} options.getArtistDetails - async (id) => artist
 * @param {Object} options.playerStore
 * @param {number} [options.maxArtists]
 * @returns {Promise<boolean>} True if at least one track was enqueued.
 */
export async function queueSearchArtists(options) {
  var rawList = Array.isArray(options.artists) ? options.artists : []
  var list = options.excludeBlocked !== false ? filterArtistsExcludingArtists(rawList) : rawList
  var limit = options.maxArtists != null ? options.maxArtists : 10
  var slice = list.slice(0, limit)
  var tracks = []

  for (var i = 0; i < slice.length; i++) {
    var fullArtist = null
    try {
      fullArtist = await options.getArtistDetails(slice[i].id)
    } catch (error) {
      fullArtist = null
    }
    if (fullArtist && Array.isArray(fullArtist.topTracks) && fullArtist.topTracks.length > 0) {
      var topTracks = options.excludeBlocked !== false
        ? filterTracksExcludingArtists(fullArtist.topTracks)
        : fullArtist.topTracks
      tracks = tracks.concat(topTracks)
    }
  }

  if (tracks.length > 0) {
    options.playerStore.addToQueue(tracks)
    return true
  }

  return false
}

/**
 * Enqueue all available tracks from a search-result track list.
 *
 * @param {Object} options
 * @param {Array<Object>} options.tracks
 * @param {Object} options.playerStore
 * @returns {boolean} True if at least one track was enqueued.
 */
export function queueSearchTracks(options) {
  var list = Array.isArray(options.tracks)
    ? options.tracks.filter(function(t) { return !!t && !t.isUnavailable })
    : []

  if (list.length > 0) {
    options.playerStore.addToQueue(list)
    return true
  }

  return false
}

/**
 * Group albums by release year in descending order, placing albums without
 * a valid numeric year in a trailing "Unknown year" group.
 *
 * @param {Array<Object>} albums
 * @returns {Array<{ key: string, label: string, year: number|null, albums: Array<Object> }>}
 */
export function groupAlbumsByYear(albums) {
  if (!Array.isArray(albums) || albums.length === 0) {
    return []
  }

  var groupsMap = Object.create(null)
  var numericYears = []

  for (var i = 0; i < albums.length; i++) {
    var album = albums[i]
    if (!album) {
      continue
    }

    var parsed = Number(album.year)
    var hasValidYear = Number.isInteger(parsed) && parsed > 0
    var key = hasValidYear ? String(parsed) : 'unknown'

    if (!groupsMap[key]) {
      groupsMap[key] = {
        key: key,
        label: hasValidYear ? String(parsed) : 'Unknown year',
        year: hasValidYear ? parsed : null,
        albums: [],
      }

      if (hasValidYear) {
        numericYears.push(parsed)
      }
    }

    groupsMap[key].albums.push(album)
  }

  numericYears.sort(function(a, b) {
    return b - a
  })

  var ordered = []
  for (var j = 0; j < numericYears.length; j++) {
    ordered.push(groupsMap[String(numericYears[j])])
  }

  if (groupsMap.unknown) {
    ordered.push(groupsMap.unknown)
  }

  return ordered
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
