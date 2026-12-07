// shared/coverOverrides.js
//
// Synchronous localStorage-backed store for user-selected album cover overrides.
// Persists custom cover URLs (iTunes / Cover Art Archive) across reloads.

var STORAGE_KEY = 'airdrome.coverOverrides'
var memoryCache = null

function getDefaultStorage() {
  if (typeof localStorage !== 'undefined') {
    return localStorage
  }

  return null
}

/**
 * Load all cover overrides from storage (cached in memory after first read).
 *
 * @param {Storage} [storage]
 * @returns {{ albums: Record<string, string>, covers: Record<string, string> }}
 */
export function loadCoverOverrides(storage) {
  var store = storage !== undefined ? storage : getDefaultStorage()

  if (!storage && memoryCache) {
    return memoryCache
  }

  var empty = { albums: {}, covers: {}, artists: {} }

  if (!store) {
    return empty
  }

  try {
    var raw = store.getItem(STORAGE_KEY)

    if (!raw) {
      if (!storage) {
        memoryCache = empty
      }

      return empty
    }

    var parsed = JSON.parse(raw)
    var data = {
      albums: parsed && parsed.albums && typeof parsed.albums === 'object' ? parsed.albums : {},
      covers: parsed && parsed.covers && typeof parsed.covers === 'object' ? parsed.covers : {},
      artists: parsed && parsed.artists && typeof parsed.artists === 'object' ? parsed.artists : {}
    }

    if (!storage) {
      memoryCache = data
    }

    return data
  } catch (err) {
    return empty
  }
}

function saveCoverOverrides(data, storage) {
  var store = storage !== undefined ? storage : getDefaultStorage()

  if (!storage) {
    memoryCache = data
  }

  if (!store) {
    return
  }

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch (err) {
    // Ignore storage quota errors
  }
}

/**
 * Look up a custom cover URL by albumId or coverArt ID.
 *
 * @param {{ albumId?: string|null, coverArt?: string|null }} keys
 * @param {Storage} [storage]
 * @returns {string|null}
 */
export function getCoverOverride(keys, storage) {
  if (!keys) {
    return null
  }

  var data = loadCoverOverrides(storage)

  if (keys.albumId && data.albums[String(keys.albumId)]) {
    return data.albums[String(keys.albumId)]
  }

  if (keys.coverArt && data.covers[String(keys.coverArt)]) {
    return data.covers[String(keys.coverArt)]
  }

  return null
}

/**
 * Persist a custom cover URL for an album (and optionally its coverArt ID).
 *
 * @param {{ albumId?: string|null, coverArt?: string|null, url: string }} params
 * @param {Storage} [storage]
 * @returns {void}
 */
function cloneOverrides(data) {
  return {
    albums: Object.assign({}, data.albums),
    covers: Object.assign({}, data.covers),
    artists: Object.assign({}, data.artists)
  }
}

export function setCoverOverride(params, storage) {
  if (!params || !params.url) {
    return
  }

  var next = cloneOverrides(loadCoverOverrides(storage))

  if (params.albumId) {
    next.albums[String(params.albumId)] = params.url
  }

  if (params.coverArt) {
    next.covers[String(params.coverArt)] = params.url
  }

  saveCoverOverrides(next, storage)
}

/**
 * Remove any custom cover override for an album / coverArt ID.
 *
 * @param {{ albumId?: string|null, coverArt?: string|null }} keys
 * @param {Storage} [storage]
 * @returns {void}
 */
export function removeCoverOverride(keys, storage) {
  if (!keys) {
    return
  }

  var next = cloneOverrides(loadCoverOverrides(storage))

  if (keys.albumId) {
    delete next.albums[String(keys.albumId)]
  }

  if (keys.coverArt) {
    delete next.covers[String(keys.coverArt)]
  }

  saveCoverOverrides(next, storage)
}

/**
 * Look up a custom cover/photo URL for an artist.
 *
 * @param {string|null|undefined} artistId
 * @param {Storage} [storage]
 * @returns {string|null}
 */
export function getArtistCoverOverride(artistId, storage) {
  if (!artistId) {
    return null
  }

  var data = loadCoverOverrides(storage)
  return data.artists[String(artistId)] || null
}

/**
 * Persist a custom cover/photo URL for an artist (isolated from album IDs).
 *
 * @param {string} artistId
 * @param {string} url
 * @param {Storage} [storage]
 * @returns {void}
 */
export function setArtistCoverOverride(artistId, url, storage) {
  if (!artistId || !url) {
    return
  }

  var next = cloneOverrides(loadCoverOverrides(storage))
  next.artists[String(artistId)] = url
  saveCoverOverrides(next, storage)
}

/**
 * Remove any custom cover/photo override for an artist.
 *
 * @param {string} artistId
 * @param {Storage} [storage]
 * @returns {void}
 */
export function removeArtistCoverOverride(artistId, storage) {
  if (!artistId) {
    return
  }

  var next = cloneOverrides(loadCoverOverrides(storage))
  delete next.artists[String(artistId)]
  saveCoverOverrides(next, storage)
}
