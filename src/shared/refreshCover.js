// shared/refreshCover.js
//
// Shared helper to refresh an album's cover art from the server, invalidate
// cached cover entries and update any matching track in the player/queue.

import { withCacheBuster } from '@/shared/cacheHelpers'

/**
 * Refresh an album's cover art from the server and update UI/player state.
 *
 * @param {Object} params
 * @param {string} params.albumId
 * @param {Object} params.api
 * @param {Object} params.cacheStore
 * @param {Object} [params.playerStore]
 * @returns {Promise<Object|null>}
 */
export async function refreshAlbumCover(params) {
  var albumId = params.albumId
  var api = params.api
  var cacheStore = params.cacheStore
  var playerStore = params.playerStore

  if (!albumId) {
    return null
  }

  var freshAlbum = null

  try {
    freshAlbum = await api.refreshAlbumDetails(albumId)
  } catch (err) {
    // Offline or transient API error: still try cache invalidation with albumId
    freshAlbum = await api.getAlbumDetails(albumId)
  }

  var coverIds = [String(albumId)]

  if (freshAlbum && freshAlbum.coverArt) {
    coverIds.push(String(freshAlbum.coverArt))
  }

  await cacheStore.invalidateCoverArtCache(coverIds)

  if (!freshAlbum || !freshAlbum.image) {
    return freshAlbum
  }

  var freshImage = withCacheBuster(freshAlbum.image, Date.now())

  try {
    await window.fetch(freshImage, { cache: 'reload' })
  } catch (err) {
    // Ignore network preload error; browser <img> will retry on render
  }

  freshAlbum.image = freshImage

  if (Array.isArray(freshAlbum.tracks)) {
    for (var i = 0; i < freshAlbum.tracks.length; i++) {
      freshAlbum.tracks[i].image = freshImage
    }
  }

  if (playerStore) {
    if (playerStore.track && String(playerStore.track.albumId) === String(albumId)) {
      playerStore.track.image = freshImage
    }

    if (Array.isArray(playerStore.queue)) {
      for (var q = 0; q < playerStore.queue.length; q++) {
        var queueTrack = playerStore.queue[q]

        if (queueTrack && String(queueTrack.albumId) === String(albumId)) {
          queueTrack.image = freshImage
        }
      }
    }
  }

  return freshAlbum
}
