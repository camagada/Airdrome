// src/shared/musicbrainz.js
//
// MusicBrainz / ListenBrainz helpers with serialized rate limiting (~1 req/s),
// in-flight deduplication, response caching and safe fallback on 503.

var MB_API = 'https://musicbrainz.org/ws/2'
var LISTENBRAINZ = 'https://listenbrainz.org'

var MIN_SCORE = 80
var MB_MIN_INTERVAL_MS = 1100
var MB_RETRY_DELAY_MS = 1500
var MB_CACHE_TTL_MS = 30 * 60 * 1000
var MB_ERROR_TTL_MS = 5 * 60 * 1000

var lastRequestAt = 0
var queueTail = Promise.resolve()
var inFlight = new Map()
var responseCache = new Map()
var errorCache = new Map()

function sleep(ms) {
  return new Promise(function(resolve) {
    setTimeout(resolve, ms)
  })
}

function scheduleSerialized(fn) {
  var run = queueTail.then(async function() {
    var elapsed = Date.now() - lastRequestAt

    if (elapsed < MB_MIN_INTERVAL_MS) {
      await sleep(MB_MIN_INTERVAL_MS - elapsed)
    }

    lastRequestAt = Date.now()
    return fn()
  })

  queueTail = run.catch(function() {})
  return run
}

/**
 * Fetch JSON from MusicBrainz with rate-limiting, deduplication, caching
 * and one retry on 503/429.
 *
 * @param {string} url
 * @param {function(string, Object=): Promise<Response>} [fetchFn]
 * @returns {Promise<Object>}
 */
export async function mbFetchJson(url, fetchFn) {
  var now = Date.now()
  var cached = responseCache.get(url)

  if (cached && cached.expiresAt > now) {
    return cached.data
  }

  var cachedErr = errorCache.get(url)

  if (cachedErr && cachedErr.expiresAt > now) {
    throw new Error(cachedErr.message)
  }

  if (inFlight.has(url)) {
    return inFlight.get(url)
  }

  var fetcher = fetchFn || window.fetch.bind(window)

  var task = scheduleSerialized(async function() {
    for (var attempt = 1; attempt <= 2; attempt++) {
      var response = await fetcher(url, {
        headers: {
          Accept: 'application/json'
        }
      })

      if ((response.status === 503 || response.status === 429) && attempt === 1) {
        await sleep(MB_RETRY_DELAY_MS)
        lastRequestAt = Date.now()
        continue
      }

      if (!response.ok) {
        var msg = 'MusicBrainz request failed: ' + response.status + ' ' + (response.statusText || '')

        if (response.status === 503 || response.status === 429) {
          errorCache.set(url, { message: msg, expiresAt: Date.now() + MB_ERROR_TTL_MS })
        }

        throw new Error(msg)
      }

      var data = await response.json()
      responseCache.set(url, { data: data, expiresAt: Date.now() + MB_CACHE_TTL_MS })
      return data
    }
  })

  inFlight.set(url, task)

  try {
    return await task
  } finally {
    inFlight.delete(url)
  }
}

/**
 * Clear MusicBrainz in-memory caches (for testing).
 *
 * @returns {void}
 */
export function clearMusicBrainzCache() {
  responseCache.clear()
  errorCache.clear()
  inFlight.clear()
  lastRequestAt = 0
}

/**
 * Look up the MusicBrainz artist ID for a name.
 *
 * @param {string} artistName
 * @returns {Promise<string|null>}
 */
export async function getMbArtistId(artistName) {
  if (!artistName || !artistName.trim()) {
    return null
  }

  var url =
    MB_API + '/artist/?query=' + encodeURIComponent(artistName) + '&fmt=json'

  var data = await mbFetchJson(url)
  var artists = data.artists || []
  var artist = artists[0]

  if (!artist) {
    return null
  }

  var score = 0

  if (artist.score != null) {
    score = Number(artist.score)
  }

  if (score >= MIN_SCORE) {
    return artist.id
  }

  return null
}

/**
 * Return the ListenBrainz artist page, or the fresh-releases page when the
 * artist cannot be resolved or MusicBrainz is temporarily unavailable.
 *
 * @param {string} artistName
 * @returns {Promise<string>}
 */
export async function getArtistListenBrainzUrl(artistName) {
  try {
    var artistId = await getMbArtistId(artistName)

    if (artistId) {
      return LISTENBRAINZ + '/artist/' + artistId
    }
  } catch (err) {
    // Fall back silently when MusicBrainz returns 503 or network error
  }

  return LISTENBRAINZ + '/explore/fresh-releases/'
}

/**
 * Look up the MusicBrainz release-group ID for an artist/album pair.
 *
 * @param {string} artistName
 * @param {string} albumName
 * @returns {Promise<string|null>}
 */
export async function getMbAlbumId(artistName, albumName) {
  if (!artistName || !artistName.trim() || !albumName || !albumName.trim()) {
    return null
  }

  var query =
    'artist:"' + artistName + '" AND releasegroup:"' + albumName + '"'

  var url =
    MB_API + '/release-group/?query=' + encodeURIComponent(query) + '&fmt=json'

  var data = await mbFetchJson(url)
  var releaseGroups = data['release-groups'] || []
  var releaseGroup = releaseGroups[0]

  if (!releaseGroup) {
    return null
  }

  var score = 0

  if (releaseGroup.score != null) {
    score = Number(releaseGroup.score)
  }

  if (score >= MIN_SCORE) {
    return releaseGroup.id
  }

  return null
}

/**
 * Return the ListenBrainz album page, or the fresh-releases page when the
 * release group cannot be resolved or MusicBrainz is temporarily unavailable.
 *
 * @param {string} artistName
 * @param {string} albumName
 * @returns {Promise<string>}
 */
export async function getAlbumListenBrainzUrl(artistName, albumName) {
  try {
    var releaseGroupId = await getMbAlbumId(artistName, albumName)

    if (releaseGroupId) {
      return LISTENBRAINZ + '/album/' + releaseGroupId
    }
  } catch (err) {
    // Fall back silently when MusicBrainz returns 503 or network error
  }

  return LISTENBRAINZ + '/explore/fresh-releases/'
}
