// shared/catalogHelpers.js
//
// Pure helpers for compact catalog normalization, incremental diffing,
// local filtering/sorting and search. Zero browser or Node-only APIs so
// the same functions run in the browser, in scripts/sync-catalog.mjs and
// in unit tests.

/**
 * Extract genre name strings from a Subsonic album object.
 *
 * @param {Object} item
 * @returns {string[]}
 */
export function extractGenreKeys(item) {
  var keys = []

  if (item && Array.isArray(item.genres) && item.genres.length) {
    for (var i = 0; i < item.genres.length; i++) {
      var g = item.genres[i]
      var name = typeof g === 'string' ? g : (g && g.name)

      if (name && keys.indexOf(name) === -1) {
        keys.push(name)
      }
    }
  } else if (item && item.genre) {
    keys.push(item.genre)
  }

  return keys
}

/**
 * Convert a Subsonic genre item into a compact catalog record.
 *
 * @param {Object} item
 * @returns {Object}
 */
export function buildCompactGenre(item) {
  return {
    value: String(item.value || item.name || item.id || ''),
    albumCount: Number(item.albumCount || 0),
    songCount: Number(item.songCount != null ? item.songCount : (item.trackCount || 0))
  }
}

/**
 * Convert a Subsonic artist item into a compact catalog record.
 *
 * @param {Object} item
 * @returns {Object}
 */
export function buildCompactArtist(item) {
  return {
    id: String(item.id),
    name: String(item.name || ''),
    albumCount: Number(item.albumCount || 0),
    coverArt: item.coverArt || undefined,
    artistImageUrl: item.artistImageUrl || undefined,
    starred: !!item.starred
  }
}

/**
 * Convert a Subsonic album item into a compact catalog record.
 *
 * @param {Object} item
 * @param {boolean} [hasTracks]
 * @returns {Object}
 */
export function buildCompactAlbum(item, hasTracks) {
  var artists = []

  if (Array.isArray(item.artists) && item.artists.length) {
    for (var i = 0; i < item.artists.length; i++) {
      artists.push({
        id: item.artists[i].id,
        name: item.artists[i].name
      })
    }
  } else if (item.artistId || item.artist) {
    artists.push({
      id: item.artistId,
      name: item.artist
    })
  }

  var primaryArtistId = item.albumArtistId || item.artistId || ''

  if (!primaryArtistId && artists.length && artists[0].id) {
    primaryArtistId = artists[0].id
  }

  var genreKeys = extractGenreKeys(item)
  var genres = []

  for (var j = 0; j < genreKeys.length; j++) {
    genres.push({ name: genreKeys[j] })
  }

  var songCount = Number(item.songCount || 0)

  if (!songCount && Array.isArray(item.song)) {
    songCount = item.song.length
  }

  return {
    id: String(item.id),
    name: String(item.name || item.title || ''),
    artist: item.artist || (artists[0] && artists[0].name) || '',
    artistId: String(primaryArtistId || ''),
    artists: artists,
    coverArt: item.coverArt || item.id,
    year: Number(item.year || 0),
    created: item.created || '',
    songCount: songCount,
    duration: Number(item.duration || 0),
    genres: genres,
    genreKeys: genreKeys,
    releaseTypes: Array.isArray(item.releaseTypes) ? item.releaseTypes : undefined,
    isCompilation: !!item.isCompilation,
    starred: !!item.starred,
    hasTracks: !!hasTracks || (Array.isArray(item.song) && item.song.length > 0)
  }
}

/**
 * Convert a Subsonic song item into a compact catalog record.
 *
 * @param {Object} item
 * @returns {Object}
 */
export function buildCompactTrack(item) {
  var artists = []

  if (Array.isArray(item.artists) && item.artists.length) {
    for (var i = 0; i < item.artists.length; i++) {
      artists.push({
        id: item.artists[i].id,
        name: item.artists[i].name
      })
    }
  } else if (item.artistId || item.artist) {
    artists.push({
      id: item.artistId,
      name: item.artist
    })
  }

  var primaryArtistId = item.artistId || ''

  if (!primaryArtistId && artists.length && artists[0].id) {
    primaryArtistId = artists[0].id
  }

  var replayGain = null
  var rawRg = item.replayGain

  if (
    rawRg &&
    Number.isFinite(rawRg.trackGain) &&
    Number.isFinite(rawRg.albumGain) &&
    rawRg.trackPeak > 0 &&
    rawRg.albumPeak > 0
  ) {
    replayGain = {
      trackGain: rawRg.trackGain,
      albumGain: rawRg.albumGain,
      trackPeak: rawRg.trackPeak,
      albumPeak: rawRg.albumPeak
    }
  }

  return {
    id: String(item.id),
    title: String(item.title || ''),
    duration: Number(item.duration || 0),
    track: item.track != null ? Number(item.track) : undefined,
    discNumber: item.discNumber != null ? Number(item.discNumber) : undefined,
    album: item.album || '',
    albumId: item.albumId ? String(item.albumId) : '',
    artistId: String(primaryArtistId || ''),
    artists: artists,
    coverArt: item.coverArt || item.albumId || undefined,
    suffix: item.suffix,
    contentType: item.contentType,
    bitRate: item.bitRate,
    size: item.size,
    channelCount: item.channelCount,
    samplingRate: item.samplingRate,
    bitDepth: item.bitDepth,
    transcodedSuffix: item.transcodedSuffix,
    transcodedContentType: item.transcodedContentType,
    replayGain: replayGain,
    starred: !!item.starred
  }
}

/**
 * Determine which remote albums need a full `getAlbum` fetch compared to the
 * existing local album index.
 *
 * @param {Array<Object>} remoteAlbums
 * @param {Map<string, Object>} localAlbumMap
 * @returns {{ toFetchIds: string[], unchangedCount: number }}
 */
export function diffAlbumsForSync(remoteAlbums, localAlbumMap) {
  var toFetchIds = []
  var unchangedCount = 0

  for (var i = 0; i < remoteAlbums.length; i++) {
    var remote = remoteAlbums[i]

    if (!remote || !remote.id) {
      continue
    }

    var id = String(remote.id)
    var local = localAlbumMap.get(id)

    if (!local || !local.hasTracks) {
      toFetchIds.push(id)
      continue
    }

    var remoteSongCount = Number(remote.songCount || 0)
    var localSongCount = Number(local.songCount || 0)
    var remoteCreated = remote.created || ''
    var localCreated = local.created || ''

    if (remoteSongCount !== localSongCount || remoteCreated !== localCreated) {
      toFetchIds.push(id)
    } else {
      unchangedCount += 1
    }
  }

  return {
    toFetchIds: toFetchIds,
    unchangedCount: unchangedCount
  }
}

/**
 * Sort and slice compact albums for local browsing (`a-z`, `recently-added`, `random`).
 * Returns null for server-only sorts (`recently-played`, `most-played`) so callers
 * can fall back to the Subsonic API.
 *
 * @param {Array<Object>} albums
 * @param {string} sort
 * @param {number} size
 * @param {number} [offset]
 * @returns {Array<Object>|null}
 */
export function sortAndSliceAlbumsLocal(albums, sort, size, offset) {
  if (offset === undefined) {
    offset = 0
  }

  if (sort !== 'a-z' && sort !== 'recently-added' && sort !== 'random') {
    return null
  }

  var list = albums.slice()

  if (sort === 'a-z') {
    list.sort(function(a, b) {
      return (a.name || '').localeCompare(b.name || '')
    })
  } else if (sort === 'recently-added') {
    list.sort(function(a, b) {
      var ca = a.created || ''
      var cb = b.created || ''

      if (cb > ca) {
        return 1
      }

      if (cb < ca) {
        return -1
      }

      return 0
    })
  } else if (sort === 'random') {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1))
      var tmp = list[i]
      list[i] = list[j]
      list[j] = tmp
    }
  }

  return list.slice(offset, offset + size)
}

/**
 * Aggregate artists belonging to a genre from local album records and an artist map.
 *
 * @param {Array<Object>} genreAlbums
 * @param {Map<string, Object>} artistMap
 * @param {string} genre
 * @param {number} size
 * @param {number} [offset]
 * @returns {Array<Object>}
 */
export function aggregateArtistsByGenre(genreAlbums, artistMap, genre, size, offset) {
  if (offset === undefined) {
    offset = 0
  }

  var counts = new Map()

  for (var i = 0; i < genreAlbums.length; i++) {
    var album = genreAlbums[i]
    var artistId = album.artistId || (album.artists && album.artists[0] && album.artists[0].id)
    var artistName = album.artist || (album.artists && album.artists[0] && album.artists[0].name)

    if (!artistId || !artistName) {
      continue
    }

    var existing = counts.get(artistId)

    if (!existing) {
      var fullArtist = artistMap.get(artistId)

      counts.set(artistId, {
        id: artistId,
        name: fullArtist ? fullArtist.name : artistName,
        albumCount: 1,
        coverArt: fullArtist ? fullArtist.coverArt : undefined,
        artistImageUrl: fullArtist ? fullArtist.artistImageUrl : undefined,
        starred: fullArtist ? !!fullArtist.starred : false
      })
    } else {
      existing.albumCount += 1
    }
  }

  var sorted = Array.from(counts.values())

  sorted.sort(function(a, b) {
    return b.albumCount - a.albumCount
  })

  var page = sorted.slice(offset, offset + size)
  var result = []

  for (var k = 0; k < page.length; k++) {
    var entry = page[k]

    result.push({
      id: entry.id,
      name: entry.name,
      coverArt: entry.coverArt,
      artistImageUrl: entry.artistImageUrl,
      genres: [{ name: genre }],
      albumCount: entry.albumCount,
      trackCount: 0,
      favourite: entry.starred
    })
  }

  return result
}

/**
 * Case-insensitive local search across compact artists, albums and tracks.
 *
 * @param {{ artists?: Array<Object>, albums?: Array<Object>, tracks?: Array<Object> }} catalog
 * @param {string} query
 * @param {string|null} type
 * @param {number} size
 * @param {number} [offset]
 * @returns {{ albums: Array<Object>, artists: Array<Object>, tracks: Array<Object> }}
 */
export function searchCatalogLocal(catalog, query, type, size, offset) {
  if (offset === undefined) {
    offset = 0
  }

  var q = String(query || '').trim().toLowerCase()

  if (!q) {
    return { albums: [], artists: [], tracks: [] }
  }

  var matchedAlbums = []
  var matchedArtists = []
  var matchedTracks = []

  if ((!type || type === 'album') && Array.isArray(catalog.albums)) {
    for (var i = 0; i < catalog.albums.length; i++) {
      var album = catalog.albums[i]
      var albumName = (album.name || '').toLowerCase()
      var albumArtist = (album.artist || '').toLowerCase()

      if (albumName.indexOf(q) !== -1 || albumArtist.indexOf(q) !== -1) {
        matchedAlbums.push(album)
      }
    }
  }

  if ((!type || type === 'artist') && Array.isArray(catalog.artists)) {
    for (var j = 0; j < catalog.artists.length; j++) {
      var artist = catalog.artists[j]

      if ((artist.name || '').toLowerCase().indexOf(q) !== -1) {
        matchedArtists.push(artist)
      }
    }
  }

  if ((!type || type === 'track') && Array.isArray(catalog.tracks)) {
    for (var k = 0; k < catalog.tracks.length; k++) {
      var track = catalog.tracks[k]
      var trackTitle = (track.title || '').toLowerCase()
      var trackAlbum = (track.album || '').toLowerCase()

      if (trackTitle.indexOf(q) !== -1 || trackAlbum.indexOf(q) !== -1) {
        matchedTracks.push(track)
      }
    }
  }

  return {
    albums: matchedAlbums.slice(offset, offset + size),
    artists: matchedArtists.slice(offset, offset + size),
    tracks: matchedTracks.slice(offset, offset + size)
  }
}

export var DEFAULT_AUTO_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000

/**
 * Determine whether automatic background incremental sync should run based on
 * the last sync timestamp and the cooldown interval (default 24h).
 *
 * @param {number|null|undefined} lastSyncAt
 * @param {number} [now]
 * @param {number} [intervalMs]
 * @returns {boolean}
 */
export function shouldRunAutoSync(lastSyncAt, now, intervalMs) {
  if (now === undefined) {
    now = Date.now()
  }

  if (intervalMs === undefined) {
    intervalMs = DEFAULT_AUTO_SYNC_INTERVAL_MS
  }

  var ts = Number(lastSyncAt)

  if (!lastSyncAt || !Number.isFinite(ts) || ts <= 0) {
    return true
  }

  return (now - ts) >= intervalMs
}

export var DEFAULT_NOT_FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Normalize an artist name for case-insensitive and accent-insensitive matching.
 *
 * @param {string} name
 * @returns {string}
 */
export function normalizeArtistName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Find the best matching artist image URL from a Deezer search response array.
 *
 * @param {string} artistName
 * @param {Array<Object>} deezerResults
 * @returns {string|null}
 */
export function matchDeezerArtistImage(artistName, deezerResults) {
  var target = normalizeArtistName(artistName)

  if (!target || !Array.isArray(deezerResults)) {
    return null
  }

  for (var i = 0; i < deezerResults.length; i++) {
    var item = deezerResults[i]

    if (!item || !item.name) {
      continue
    }

    if (normalizeArtistName(item.name) === target) {
      var url = item.picture_xl || item.picture_big || item.picture_medium || ''

      if (url) {
        return url
      }
    }
  }

  return null
}

/**
 * Determine whether an artist can be skipped during incremental Deezer lookup.
 *
 * @param {string} artistId
 * @param {{ images?: Record<string, string>, notFound?: Record<string, number> }} cache
 * @param {number} [now]
 * @param {number} [notFoundTtlMs]
 * @returns {boolean}
 */
export function shouldSkipArtistImageLookup(artistId, cache, now, notFoundTtlMs) {
  if (now === undefined) {
    now = Date.now()
  }

  if (notFoundTtlMs === undefined) {
    notFoundTtlMs = DEFAULT_NOT_FOUND_TTL_MS
  }

  var id = String(artistId || '')

  if (!id || !cache) {
    return false
  }

  if (cache.images && cache.images[id]) {
    return true
  }

  if (cache.notFound && cache.notFound[id]) {
    return (now - Number(cache.notFound[id])) < notFoundTtlMs
  }

  return false
}

/**
 * Return the effective image URL for an artist, preserving any server-provided
 * image and falling back to the external artist-images map only when enabled.
 *
 * @param {Object} artist
 * @param {Record<string, string>|null|undefined} artistImagesMap
 * @param {boolean} enabled
 * @returns {string|undefined}
 */
export function resolveArtistImage(artist, artistImagesMap, enabled) {
  if (!artist) {
    return undefined
  }

  if (artist.image) {
    return artist.image
  }

  if (enabled && artistImagesMap && artist.id && artistImagesMap[artist.id]) {
    return artistImagesMap[artist.id]
  }

  return artist.image
}

/**
 * Upgrade the `size=` query parameter on a Subsonic `getCoverArt` URL.
 * External URLs (e.g. Deezer) are returned unchanged.
 *
 * @param {string|null|undefined} url
 * @param {number} size
 * @returns {string|null|undefined}
 */
export function withCoverArtSize(url, size) {
  if (!url || !size) {
    return url
  }

  if (url.indexOf('/rest/getCoverArt') === -1) {
    return url
  }

  if (/([?&])size=\d+/.test(url)) {
    return url.replace(/([?&])size=\d+/, '$1size=' + size)
  }

  return url + (url.indexOf('?') === -1 ? '?' : '&') + 'size=' + size
}

/**
 * Pick the best hero banner image for an artist: `artist.image` first,
 * falling back to the most recent album cover in `artist.albums`.
 *
 * @param {Object|null|undefined} artist
 * @param {number} [heroSize]
 * @returns {string|null}
 */
export function pickArtistHeroImage(artist, heroSize) {
  if (!artist) {
    return null
  }

  var size = heroSize != null ? heroSize : 1000

  if (artist.image) {
    return withCoverArtSize(artist.image, size)
  }

  var albums = Array.isArray(artist.albums) ? artist.albums : []
  var bestAlbum = null
  var bestYear = -1

  for (var i = 0; i < albums.length; i++) {
    var album = albums[i]

    if (!album || !album.image) {
      continue
    }

    var year = Number(album.year || 0)

    if (!bestAlbum || year > bestYear) {
      bestAlbum = album
      bestYear = year
    }
  }

  if (bestAlbum) {
    return withCoverArtSize(bestAlbum.image, size)
  }

  return null
}
