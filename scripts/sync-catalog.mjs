#!/usr/bin/env node
// scripts/sync-catalog.mjs
//
// Pre-compiles the Subsonic library catalog into compact `catalog.json` and
// `meta.json` snapshots for instant browser import. Pure Node 22+ (no extra deps).

import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildCompactArtist,
  buildCompactAlbum,
  buildCompactTrack,
  buildCompactGenre,
  matchDeezerArtistImage,
  shouldSkipArtistImageLookup
} from '../src/shared/catalogHelpers.js'

var DEFAULT_OUTPUT_DIR = '/var/www/airdrome/catalog'
var ALBUM_PAGE_SIZE = 500
var DEFAULT_CONCURRENCY = 4
var MAX_RETRIES = 3
var DEEZER_DELAY_MS = 200
var DEEZER_TIMEOUT_MS = 5000
var DEEZER_SAVE_EVERY = 50

/**
 * Parse a simple `.env` file content into key/value pairs.
 *
 * @param {string} content
 * @returns {Record<string, string>}
 */
export function parseEnvFile(content) {
  var result = {}
  var lines = String(content || '').split(/\r?\n/)

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()

    if (!line || line.charAt(0) === '#') {
      continue
    }

    var eqIndex = line.indexOf('=')

    if (eqIndex <= 0) {
      continue
    }

    var key = line.slice(0, eqIndex).trim()
    var val = line.slice(eqIndex + 1).trim()

    if (
      (val.charAt(0) === '"' && val.charAt(val.length - 1) === '"') ||
      (val.charAt(0) === "'" && val.charAt(val.length - 1) === "'")
    ) {
      val = val.slice(1, -1)
    }

    result[key] = val
  }

  return result
}

/**
 * Load `.env.sync` if present without overriding existing process.env variables.
 *
 * @param {string} rootDir
 * @returns {Promise<void>}
 */
async function loadEnvSync(rootDir) {
  var envPath = process.env.ENV_FILE || path.join(rootDir, '.env.sync')

  try {
    var content = await fs.readFile(envPath, 'utf8')
    var parsed = parseEnvFile(content)
    var keys = Object.keys(parsed)

    for (var i = 0; i < keys.length; i++) {
      var k = keys[i]

      if (process.env[k] === undefined || process.env[k] === '') {
        process.env[k] = parsed[k]
      }
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      throw err
    }
  }
}

/**
 * Build Subsonic auth query parameters using salted MD5 token.
 *
 * @param {string} user
 * @param {string} password
 * @returns {URLSearchParams}
 */
function buildAuthParams(user, password) {
  var salt = crypto.randomBytes(6).toString('hex')
  var token = crypto.createHash('md5').update(password + salt).digest('hex')
  var params = new URLSearchParams()

  params.set('u', user)
  params.set('s', salt)
  params.set('t', token)
  params.set('v', '1.16.1')
  params.set('f', 'json')
  params.set('c', 'AirdromeSync')

  return params
}

/**
 * Sleep helper for retry backoff.
 *
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(function(resolve) {
    setTimeout(resolve, ms)
  })
}

/**
 * Call a Subsonic REST endpoint with automatic retries.
 *
 * @param {string} baseUrl
 * @param {string} user
 * @param {string} password
 * @param {string} endpoint
 * @param {Record<string, string|number>} [extraParams]
 * @returns {Promise<Object>}
 */
async function subsonicFetch(baseUrl, user, password, endpoint, extraParams) {
  var cleanBase = baseUrl.replace(/\/+$/, '')

  for (var attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      var params = buildAuthParams(user, password)

      if (extraParams) {
        var keys = Object.keys(extraParams)

        for (var i = 0; i < keys.length; i++) {
          params.set(keys[i], String(extraParams[keys[i]]))
        }
      }

      var url = cleanBase + '/rest/' + endpoint + '?' + params.toString()
      var res = await fetch(url, {
        headers: { Accept: 'application/json' }
      })

      if (!res.ok) {
        throw new Error('HTTP ' + res.status + ' on ' + endpoint)
      }

      var json = await res.json()
      var body = json && json['subsonic-response']

      if (!body || body.status !== 'ok') {
        var msg = body && body.error ? body.error.message : 'Subsonic error'
        throw new Error(msg + ' on ' + endpoint)
      }

      return body
    } catch (err) {
      if (attempt === MAX_RETRIES) {
        throw err
      }

      await sleep(300 * attempt)
    }
  }
}

/**
 * Write a file atomically by writing to a temp file in the same directory and renaming.
 *
 * @param {string} filePath
 * @param {string} content
 * @returns {Promise<void>}
 */
async function writeFileAtomic(filePath, content) {
  var dir = path.dirname(filePath)
  var tmpPath = path.join(dir, '.' + path.basename(filePath) + '.' + process.pid + '.tmp')

  await fs.writeFile(tmpPath, content, 'utf8')
  await fs.rename(tmpPath, filePath)
}

/**
 * Fetch an artist image URL from Deezer public search API with 429/timeout handling.
 *
 * @param {string} artistName
 * @returns {Promise<{ ok: boolean, url: string|null }>}
 */
async function fetchDeezerArtistImage(artistName) {
  var query = encodeURIComponent(artistName)
  var url = 'https://api.deezer.com/search/artist?q=' + query + '&limit=5'

  for (var attempt = 1; attempt <= 2; attempt++) {
    try {
      var res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(DEEZER_TIMEOUT_MS)
      })

      if (res.status === 429) {
        await sleep(2000 * attempt)
        continue
      }

      if (!res.ok) {
        return { ok: false, url: null }
      }

      var json = await res.json()
      var matched = matchDeezerArtistImage(artistName, json && json.data)
      return { ok: true, url: matched }
    } catch (err) {
      if (attempt === 2) {
        return { ok: false, url: null }
      }

      await sleep(500)
    }
  }

  return { ok: false, url: null }
}

/**
 * Incrementally resolve missing artist images via Deezer and persist
 * `artist-images.json` atomically without aborting the catalog sync on errors.
 *
 * @param {Array<Object>} artists
 * @param {string} outputDir
 * @returns {Promise<void>}
 */
export async function syncArtistImages(artists, outputDir) {
  var targetPath = path.join(outputDir, 'artist-images.json')
  var existing = { images: {}, notFound: {} }

  try {
    var raw = await fs.readFile(targetPath, 'utf8')
    var parsed = JSON.parse(raw)

    if (parsed && typeof parsed === 'object') {
      existing.images = parsed.images && typeof parsed.images === 'object' ? parsed.images : {}
      existing.notFound = parsed.notFound && typeof parsed.notFound === 'object' ? parsed.notFound : {}
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      console.warn('[sync-catalog] Could not read existing artist-images.json:', err.message)
    }
  }

  var now = Date.now()
  var pending = []

  for (var i = 0; i < artists.length; i++) {
    var artist = artists[i]

    if (!artist || !artist.id || !artist.name) {
      continue
    }

    if (!shouldSkipArtistImageLookup(artist.id, existing, now)) {
      pending.push(artist)
    }
  }

  console.info(
    '[sync-catalog] Artist images: cached=' + Object.keys(existing.images).length +
    ', pending=' + pending.length
  )

  if (!pending.length) {
    return
  }

  var consecutiveErrors = 0
  var resolvedCount = 0

  var saveProgress = async function() {
    var payload = {
      generatedAt: new Date().toISOString(),
      images: existing.images,
      notFound: existing.notFound
    }
    await writeFileAtomic(targetPath, JSON.stringify(payload))
  }

  for (var j = 0; j < pending.length; j++) {
    var current = pending[j]
    var result = await fetchDeezerArtistImage(current.name)

    if (!result.ok) {
      consecutiveErrors += 1

      if (consecutiveErrors >= 5) {
        console.warn('[sync-catalog] Deezer unreachable after 5 consecutive errors, stopping artist image lookup')
        break
      }
    } else {
      consecutiveErrors = 0

      if (result.url) {
        existing.images[current.id] = result.url

        if (existing.notFound[current.id]) {
          delete existing.notFound[current.id]
        }
      } else {
        existing.notFound[current.id] = Date.now()
      }

      resolvedCount += 1
    }

    if (resolvedCount > 0 && resolvedCount % DEEZER_SAVE_EVERY === 0) {
      await saveProgress()
      console.info('[sync-catalog] Artist images progress:', (j + 1) + '/' + pending.length)
    }

    if (j < pending.length - 1) {
      await sleep(DEEZER_DELAY_MS)
    }
  }

  await saveProgress()
  console.info(
    '[sync-catalog] Artist images saved. Total cached:',
    Object.keys(existing.images).length
  )
}

/**
 * Main catalog synchronization routine.
 *
 * @returns {Promise<void>}
 */
export async function main() {
  var scriptDir = path.dirname(fileURLToPath(import.meta.url))
  var rootDir = path.resolve(scriptDir, '..')

  await loadEnvSync(rootDir)

  var outputDir = process.env.OUTPUT_DIR || DEFAULT_OUTPUT_DIR
  var artistImagesOnly = process.argv.indexOf('--artist-images-only') !== -1
  var syncImagesEnv = process.env.SYNC_ARTIST_IMAGES
  var shouldSyncImages = syncImagesEnv === undefined ||
    (syncImagesEnv !== '0' && syncImagesEnv.toLowerCase() !== 'false')

  if (artistImagesOnly) {
    var catalogPath = path.join(outputDir, 'catalog.json')
    var rawCatalog = await fs.readFile(catalogPath, 'utf8')
    var parsedCatalog = JSON.parse(rawCatalog)
    await syncArtistImages(parsedCatalog.artists || [], outputDir)
    return
  }

  var serverUrl = process.env.SUBSONIC_URL
  var username = process.env.SUBSONIC_USER
  var password = process.env.SUBSONIC_PASSWORD
  var concurrency = Number(process.env.SYNC_CONCURRENCY || DEFAULT_CONCURRENCY)

  if (!serverUrl || !username || !password) {
    console.error('[sync-catalog] Missing SUBSONIC_URL, SUBSONIC_USER or SUBSONIC_PASSWORD')
    process.exitCode = 1
    return
  }

  console.info('[sync-catalog] Pinging', serverUrl)
  await subsonicFetch(serverUrl, username, password, 'ping')

  // 1. Artists
  var artistsRes = await subsonicFetch(serverUrl, username, password, 'getArtists')
  var indexes = (artistsRes.artists && artistsRes.artists.index) || []
  var artists = []

  for (var i = 0; i < indexes.length; i++) {
    var group = indexes[i].artist || []

    for (var j = 0; j < group.length; j++) {
      artists.push(buildCompactArtist(group[j]))
    }
  }

  // 2. Genres
  var genresRes = await subsonicFetch(serverUrl, username, password, 'getGenres')
  var rawGenres = (genresRes.genres && genresRes.genres.genre) || []
  var genres = []

  for (var g = 0; g < rawGenres.length; g++) {
    genres.push(buildCompactGenre(rawGenres[g]))
  }

  // 3. Paginated album list
  var albumIds = []
  var offset = 0

  while (true) {
    var listRes = await subsonicFetch(serverUrl, username, password, 'getAlbumList2', {
      type: 'alphabeticalByName',
      size: ALBUM_PAGE_SIZE,
      offset: offset
    })
    var page = (listRes.albumList2 && listRes.albumList2.album) || []

    for (var p = 0; p < page.length; p++) {
      if (page[p] && page[p].id) {
        albumIds.push(page[p].id)
      }
    }

    if (page.length < ALBUM_PAGE_SIZE) {
      break
    }

    offset += page.length
  }

  console.info(
    '[sync-catalog] Found',
    artists.length,
    'artists,',
    genres.length,
    'genres,',
    albumIds.length,
    'albums. Fetching album tracks...'
  )

  // 4. Fetch full album + track details with bounded concurrency
  var albums = []
  var tracks = []
  var queue = albumIds.slice()
  var processed = 0

  var worker = async function() {
    while (queue.length > 0) {
      var id = queue.shift()
      var res = await subsonicFetch(serverUrl, username, password, 'getAlbum', { id: id })
      var rawAlbum = res.album

      if (rawAlbum) {
        albums.push(buildCompactAlbum(rawAlbum, true))
        var songs = rawAlbum.song || []

        for (var s = 0; s < songs.length; s++) {
          tracks.push(buildCompactTrack(songs[s]))
        }
      }

      processed += 1

      if (processed % 200 === 0 || processed === albumIds.length) {
        console.info('[sync-catalog] Progress:', processed + '/' + albumIds.length, 'albums')
      }
    }
  }

  var workers = []

  for (var w = 0; w < concurrency; w++) {
    workers.push(worker())
  }

  await Promise.all(workers)

  var generatedAt = new Date().toISOString()
  var meta = {
    generatedAt: generatedAt,
    artistsCount: artists.length,
    albumsCount: albums.length,
    tracksCount: tracks.length,
    genresCount: genres.length
  }
  var catalog = {
    generatedAt: generatedAt,
    artists: artists,
    albums: albums,
    tracks: tracks,
    genres: genres
  }

  await fs.mkdir(outputDir, { recursive: true })
  await writeFileAtomic(path.join(outputDir, 'catalog.json'), JSON.stringify(catalog))
  await writeFileAtomic(path.join(outputDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')

  console.info('[sync-catalog] Done:', JSON.stringify(meta))

  if (shouldSyncImages) {
    await syncArtistImages(artists, outputDir)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(function(err) {
    console.error('[sync-catalog] Fatal error:', err)
    process.exitCode = 1
  })
}
