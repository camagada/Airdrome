// shared/coverSearch.js
//
// Search external cover art providers (iTunes Search API and MusicBrainz /
// Cover Art Archive) directly from the browser.

import { mbFetchJson } from './musicbrainz.js'

var CAA_CONCURRENCY = 4
var caaNotFoundCache = new Set()

/**
 * Upgrade public `http://` URLs to `https://` to prevent Mixed Content warnings
 * when the app is served over HTTPS. Preserves localhost and private LAN/Tailscale IPs.
 *
 * @param {string|null|undefined} url
 * @returns {string}
 */
export function ensureHttpsUrl(url) {
  if (!url) {
    return ''
  }

  var str = String(url)

  if (str.indexOf('http://') !== 0) {
    return str
  }

  if (/^http:\/\/(localhost|127\.|10\.|192\.168\.|100\.)/i.test(str)) {
    return str
  }

  return 'https://' + str.slice(7)
}

/**
 * Upgrade an iTunes `artworkUrl100` URL to 600x600 resolution.
 *
 * @param {string|null|undefined} url
 * @returns {string}
 */
export function upgradeItunesArtworkUrl(url) {
  if (!url) {
    return ''
  }

  return ensureHttpsUrl(
    String(url).replace(/\/\d+x\d+bb(\.[a-z0-9]+)$/i, '/600x600bb$1')
  )
}

/**
 * Parse iTunes Search API JSON into normalized cover candidates.
 *
 * @param {Object} json
 * @returns {Array<Object>}
 */
export function parseItunesResults(json) {
  var results = json && Array.isArray(json.results) ? json.results : []
  var list = []

  for (var i = 0; i < results.length; i++) {
    var item = results[i]

    if (!item || !item.artworkUrl100) {
      continue
    }

    var highRes = upgradeItunesArtworkUrl(item.artworkUrl100)

    list.push({
      id: 'itunes-' + (item.collectionId || i),
      source: 'itunes',
      sourceName: 'iTunes',
      title: item.collectionName || 'Unknown Album',
      artist: item.artistName || '',
      resolution: '600×600',
      thumbUrl: highRes,
      imageUrl: highRes
    })
  }

  return list
}

/**
 * Search the iTunes Search API for album cover candidates.
 *
 * @param {string} query
 * @param {function(string, Object=): Promise<Response>} [fetchFn]
 * @returns {Promise<Array<Object>>}
 */
export async function searchItunesCovers(query, fetchFn) {
  var fetcher = fetchFn || window.fetch.bind(window)
  var url = 'https://itunes.apple.com/search?term=' +
    encodeURIComponent(query) + '&entity=album&limit=12'
  var res = await fetcher(url, { headers: { Accept: 'application/json' } })

  if (!res || !res.ok) {
    throw new Error('iTunes search failed (' + (res ? res.status : 'no response') + ')')
  }

  var json = await res.json()
  return parseItunesResults(json)
}

/**
 * Extract the best front cover URL from a Cover Art Archive release JSON payload.
 *
 * @param {Object} caaJson
 * @returns {{ thumbUrl: string, imageUrl: string }|null}
 */
export function pickCoverArtArchiveImage(caaJson) {
  var images = caaJson && Array.isArray(caaJson.images) ? caaJson.images : []

  if (!images.length) {
    return null
  }

  var chosen = images[0]

  for (var i = 0; i < images.length; i++) {
    if (images[i] && images[i].front) {
      chosen = images[i]
      break
    }
  }

  if (!chosen) {
    return null
  }

  var thumbs = chosen.thumbnails || {}
  var thumbUrl = thumbs['500'] || thumbs.large || thumbs['250'] || thumbs.small || chosen.image
  var imageUrl = thumbs['1200'] || thumbs.large || thumbs['500'] || chosen.image

  if (!imageUrl) {
    return null
  }

  return {
    thumbUrl: ensureHttpsUrl(thumbUrl || imageUrl),
    imageUrl: ensureHttpsUrl(imageUrl)
  }
}

/**
 * Format MusicBrainz artist-credit array into a readable string.
 *
 * @param {Array<Object>} artistCredit
 * @returns {string}
 */
function formatArtistCredit(artistCredit) {
  if (!Array.isArray(artistCredit) || !artistCredit.length) {
    return ''
  }

  var parts = []

  for (var i = 0; i < artistCredit.length; i++) {
    var entry = artistCredit[i]

    if (!entry) {
      continue
    }

    parts.push((entry.name || (entry.artist && entry.artist.name) || '') + (entry.joinphrase || ''))
  }

  return parts.join('').trim()
}

/**
 * Search MusicBrainz releases and resolve front covers from Cover Art Archive.
 * Releases without artwork (404) are skipped cleanly.
 *
 * @param {string} query
 * @param {function(string, Object=): Promise<Response>} [fetchFn]
 * @returns {Promise<Array<Object>>}
 */
export async function searchCoverArtArchive(query, fetchFn) {
  var fetcher = fetchFn || window.fetch.bind(window)
  var mbUrl = 'https://musicbrainz.org/ws/2/release/?query=' +
    encodeURIComponent(query) + '&fmt=json&limit=8'
  var mbJson = await mbFetchJson(mbUrl, fetcher)
  var rawReleases = mbJson && Array.isArray(mbJson.releases) ? mbJson.releases.slice(0, 8) : []
  var releases = rawReleases.filter(function(rel) {
    if (!rel || !rel.id || caaNotFoundCache.has(rel.id)) {
      return false
    }

    var caaMeta = rel['cover-art-archive']

    if (caaMeta && (caaMeta.front === false || caaMeta.artwork === false)) {
      return false
    }

    return true
  })

  if (!releases.length) {
    return []
  }

  var queue = releases.slice()
  var results = []

  var worker = async function() {
    while (queue.length > 0) {
      var rel = queue.shift()

      if (!rel || !rel.id) {
        continue
      }

      try {
        var caaRes = await fetcher('https://coverartarchive.org/release/' + rel.id, {
          headers: { Accept: 'application/json' }
        })

        if (!caaRes || !caaRes.ok) {
          if (caaRes && caaRes.status === 404) {
            if (caaNotFoundCache.size > 500) {
              caaNotFoundCache.clear()
            }

            caaNotFoundCache.add(rel.id)
          }

          continue
        }

        var caaJson = await caaRes.json()
        var picked = pickCoverArtArchiveImage(caaJson)

        if (!picked) {
          continue
        }

        results.push({
          id: 'caa-' + rel.id,
          source: 'caa',
          sourceName: 'Cover Art Archive',
          title: rel.title || 'Unknown Release',
          artist: formatArtistCredit(rel['artist-credit']),
          resolution: rel.date ? rel.date.slice(0, 4) : 'CAA',
          thumbUrl: picked.thumbUrl,
          imageUrl: picked.imageUrl
        })
      } catch (err) {
        // Ignore single-release CAA errors (e.g. 404 or network hiccup)
      }
    }
  }

  var workers = []

  for (var w = 0; w < CAA_CONCURRENCY; w++) {
    workers.push(worker())
  }

  await Promise.all(workers)
  return results
}

/**
 * Search both iTunes and Cover Art Archive in parallel. If one source fails,
 * candidates from the other source are still returned.
 *
 * @param {string} query
 * @param {function(string, Object=): Promise<Response>} [fetchFn]
 * @returns {Promise<{ candidates: Array<Object>, errors: string[] }>}
 */
export async function searchExternalCovers(query, fetchFn) {
  var q = String(query || '').trim()

  if (!q) {
    return { candidates: [], errors: [] }
  }

  var settled = await Promise.allSettled([
    searchItunesCovers(q, fetchFn),
    searchCoverArtArchive(q, fetchFn)
  ])

  var itunesList = settled[0].status === 'fulfilled' ? settled[0].value : []
  var caaList = settled[1].status === 'fulfilled' ? settled[1].value : []
  var errors = []

  if (settled[0].status === 'rejected') {
    errors.push(settled[0].reason ? settled[0].reason.message : 'iTunes failed')
  }

  if (settled[1].status === 'rejected') {
    errors.push(settled[1].reason ? settled[1].reason.message : 'Cover Art Archive failed')
  }

  // Interleave iTunes and Cover Art Archive candidates for balanced display in "All"
  var candidates = []
  var maxLen = Math.max(itunesList.length, caaList.length)

  for (var i = 0; i < maxLen; i++) {
    if (i < itunesList.length) {
      candidates.push(itunesList[i])
    }

    if (i < caaList.length) {
      candidates.push(caaList[i])
    }
  }

  return {
    candidates: candidates,
    errors: errors
  }
}
