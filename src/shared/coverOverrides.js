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

  var empty = { albums: {}, covers: {} }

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
      covers: parsed && parsed.covers && typeof parsed.covers === 'object' ? parsed.covers : {}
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
export function setCoverOverride(params, storage) {
  if (!params || !params.url) {
    return
  }

  var data = loadCoverOverrides(storage)
  var next = {
    albums: Object.assign({}, data.albums),
    covers: Object.assign({}, data.covers)
  }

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

  var data = loadCoverOverrides(storage)
  var next = {
    albums: Object.assign({}, data.albums),
    covers: Object.assign({}, data.covers)
  }

  if (keys.albumId) {
    delete next.albums[String(keys.albumId)]
  }

  if (keys.coverArt) {
    delete next.covers[String(keys.coverArt)]
  }

  saveCoverOverrides(next, storage)
}
