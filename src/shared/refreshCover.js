// shared/refreshCover.js
//
// Shared helper to refresh an album's cover art from the server, invalidate
// cached cover entries and update any matching track in the player/queue.

import { withCacheBuster } from './cacheHelpers.js'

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
