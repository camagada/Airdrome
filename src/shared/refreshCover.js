// shared/refreshCover.js
//
// Shared helpers to refresh, apply custom external covers or reset an album's
// cover art, invalidate cached entries and update matching tracks in the player/queue.

import { withCacheBuster } from './cacheHelpers.js'
import { setCoverOverride, removeCoverOverride } from './coverOverrides.js'

function syncAlbumAndPlayerImages(album, albumId, imageUrl, playerStore) {
  if (album) {
    album.image = imageUrl

    if (Array.isArray(album.tracks)) {
      for (var i = 0; i < album.tracks.length; i++) {
        album.tracks[i].image = imageUrl
      }
    }
  }

  if (playerStore) {
    if (playerStore.track && String(playerStore.track.albumId) === String(albumId)) {
      playerStore.track.image = imageUrl
    }

    if (Array.isArray(playerStore.queue)) {
      for (var q = 0; q < playerStore.queue.length; q++) {
        var queueTrack = playerStore.queue[q]

        if (queueTrack && String(queueTrack.albumId) === String(albumId)) {
          queueTrack.image = imageUrl
        }
      }
    }
  }
}

/**
 * Refresh an album's cover art from the server and update UI/player state.
 * Only invalidates the existing cached cover after verifying that both the
 * album metadata and the new cover image can be fetched from the server.
 *
 * @param {Object} params
 * @param {string} params.albumId
 * @param {Object} params.api
 * @param {Object} params.cacheStore
 * @param {Object} [params.playerStore]
 * @param {function(string, Object=): Promise<Response>} [params.fetchFn]
 * @returns {Promise<Object|null>}
 */
export async function refreshAlbumCover(params) {
  var albumId = params.albumId
  var api = params.api
  var cacheStore = params.cacheStore
  var playerStore = params.playerStore
  var fetchFn = params.fetchFn || window.fetch.bind(window)

  if (!albumId) {
    return null
  }

  var freshAlbum = await api.refreshAlbumDetails(albumId)

  if (!freshAlbum || !freshAlbum.image) {
    return freshAlbum
  }

  var freshImage = withCacheBuster(freshAlbum.image, Date.now())
  var response = await fetchFn(freshImage, { cache: 'reload' })

  if (!response || !response.ok) {
    throw new Error('Failed to fetch refreshed cover art')
  }

  var coverIds = [String(albumId)]

  if (freshAlbum.coverArt) {
    coverIds.push(String(freshAlbum.coverArt))
  }

  await cacheStore.invalidateCoverArtCache(coverIds)
  syncAlbumAndPlayerImages(freshAlbum, albumId, freshImage, playerStore)

  return freshAlbum
}

/**
 * Persist a custom cover URL (from iTunes / Cover Art Archive) for an album
 * and update the album, tracks, player and queue immediately.
 *
 * @param {Object} params
 * @param {Object} params.album
 * @param {string} params.imageUrl
 * @param {Object} params.cacheStore
 * @param {Object} [params.playerStore]
 * @param {Storage} [params.storage]
 * @returns {Promise<Object|null>}
 */
export async function applyCustomCover(params) {
  var album = params.album
  var imageUrl = params.imageUrl
  var cacheStore = params.cacheStore
  var playerStore = params.playerStore
  var storage = params.storage

  if (!album || !album.id || !imageUrl) {
    return null
  }

  var albumId = String(album.id)

  setCoverOverride({
    albumId: albumId,
    coverArt: album.coverArt,
    url: imageUrl
  }, storage)

  var coverIds = [albumId]

  if (album.coverArt) {
    coverIds.push(String(album.coverArt))
  }

  if (cacheStore && cacheStore.invalidateCoverArtCache) {
    await cacheStore.invalidateCoverArtCache(coverIds)
  }

  var updatedAlbum = Object.assign({}, album)

  if (Array.isArray(album.tracks)) {
    updatedAlbum.tracks = album.tracks.map(function(track) {
      return Object.assign({}, track)
    })
  }

  syncAlbumAndPlayerImages(updatedAlbum, albumId, imageUrl, playerStore)

  return updatedAlbum
}

/**
 * Remove any custom cover override for an album and restore the original
 * Subsonic cover art immediately.
 *
 * @param {Object} params
 * @param {string} params.albumId
 * @param {string|null} [params.coverArt]
 * @param {Object} params.api
 * @param {Object} params.cacheStore
 * @param {Object} [params.playerStore]
 * @param {Storage} [params.storage]
 * @returns {Promise<Object|null>}
 */
export async function resetAlbumCoverOverride(params) {
  var albumId = params.albumId
  var coverArt = params.coverArt
  var api = params.api
  var cacheStore = params.cacheStore
  var playerStore = params.playerStore
  var storage = params.storage

  if (!albumId) {
    return null
  }

  removeCoverOverride({ albumId: albumId, coverArt: coverArt }, storage)

  var freshAlbum = null

  try {
    freshAlbum = await api.refreshAlbumDetails(albumId)
  } catch (err) {
    // Offline or server error: fall back to local catalog / getAlbumDetails
    freshAlbum = await api.getAlbumDetails(albumId)
  }

  var coverIds = [String(albumId)]

  if (coverArt) {
    coverIds.push(String(coverArt))
  }

  if (freshAlbum && freshAlbum.coverArt) {
    coverIds.push(String(freshAlbum.coverArt))
  }

  if (cacheStore && cacheStore.invalidateCoverArtCache) {
    await cacheStore.invalidateCoverArtCache(coverIds)
  }

  if (freshAlbum && freshAlbum.image) {
    var restoredImage = withCacheBuster(freshAlbum.image, Date.now())
    syncAlbumAndPlayerImages(freshAlbum, albumId, restoredImage, playerStore)
  }

  return freshAlbum
}
