// shared/api/library.js
//
// Library browsing, search, favourites, library scans and scrobbling.
// Written in an explicit, ES5-friendly style: var, function expressions and
// async/await instead of promise chains.

import { orderBy } from 'lodash-es'
import { toQueryString } from '@/shared/utils'
import { OfflineError } from './client'
import { filterTracksExcludingArtists } from '@/library/artistAutoExclude'
import {
  getAllGenres,
  getAllArtists,
  getAllAlbums,
  getAllTracks,
  getArtist,
  getAlbum,
  getAlbumsByArtist,
  getAlbumsByGenre,
  getTracksByAlbum,
  getTracksByArtist,
  putAlbumsAndTracks
} from '@/shared/libraryDb'
import {
  sortAndSliceAlbumsLocal,
  aggregateArtistsByGenre,
  searchCatalogLocal,
  resolveArtistImage,
  buildCompactAlbum,
  buildCompactTrack
} from '@/shared/catalogHelpers'
import { useLibrarySyncStore } from '@/shared/librarySync'
import { getArtistCoverOverride } from '@/shared/coverOverrides'

function enrichArtist(artist) {
  if (!artist) {
    return artist
  }

  var override = getArtistCoverOverride(artist.id)

  if (override) {
    return Object.assign({}, artist, { image: override })
  }

  var syncStore = useLibrarySyncStore()
  var img = resolveArtistImage(artist, syncStore.artistImages, syncStore.artistImagesEnabled)

  if (img !== artist.image) {
    return Object.assign({}, artist, { image: img })
  }

  return artist
}

function enrichArtistsList(artists) {
  if (!artists || !artists.length) {
    return artists
  }

  return artists.map(enrichArtist)
}

export var libraryMethods = {
  // -------------------------------------------------------------------------
  // Genres
  // -------------------------------------------------------------------------

  /**
   * @returns {Promise<Genre[]>}
   */
  getGenres: async function() {
    try {
      var localGenres = await getAllGenres()

      if (localGenres.length > 0) {
        var mapped = localGenres.map(function(item) {
          return {
            id: item.value,
            name: item.value,
            albumCount: item.albumCount || 0,
            trackCount: item.songCount || 0
          }
        })

        mapped.sort(function(a, b) {
          return b.albumCount - a.albumCount
        })

        return mapped
      }
    } catch (err) {
      // Fallback to Subsonic API if IndexedDB is unavailable
    }

    var response = await this.fetch('rest/getGenres', {})
    var items = (response.genres && response.genres.genre) || []
    var genres = items.map(function(item) {
      var albumCount = 0
      var trackCount = 0

      if (item.albumCount != null) {
        albumCount = item.albumCount
      }

      if (item.songCount != null) {
        trackCount = item.songCount
      }

      return {
        id: item.value,
        name: item.value,
        albumCount: albumCount,
        trackCount: trackCount
      }
    })

    genres.sort(function(a, b) {
      return b.albumCount - a.albumCount
    })

    return genres
  },

  /**
   * @param {string} id
   * @param {number} size
   * @param {number} [offset]
   * @param {boolean} [random]
   * @returns {Promise<Album[]>}
   */
  getAlbumsByGenre: async function(id, size, offset, random) {
    if (offset === undefined) {
      offset = 0
    }

    if (random === undefined) {
      random = false
    }

    try {
      var localGenreAlbums = await getAlbumsByGenre(id)

      if (localGenreAlbums.length > 0) {
        var localNormalized = localGenreAlbums.map(this.normalizeAlbum, this)

        if (random) {
          for (var r = localNormalized.length - 1; r > 0; r--) {
            var rj = Math.floor(Math.random() * (r + 1))
            var rTmp = localNormalized[r]
            localNormalized[r] = localNormalized[rj]
            localNormalized[rj] = rTmp
          }
        }

        return localNormalized.slice(offset, offset + size)
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    var params = {
      type: 'byGenre',
      genre: id,
      size: size,
      offset: offset
    }
    var response = await this.fetch('rest/getAlbumList2', params)
    var rawAlbums = (response.albumList2 && response.albumList2.album) || []
    var albums = rawAlbums.map(this.normalizeAlbum, this)

    if (!random) {
      return albums
    }

    // Fisher-Yates shuffle (in-place)
    for (var i = albums.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1))
      var temporary = albums[i]
      albums[i] = albums[j]
      albums[j] = temporary
    }

    return albums
  },

  /**
   * @param {string} genre
   * @param {number} size
   * @param {number} [offset]
   * @returns {Promise<Artist[]>}
   */
  getArtistsByGenre: async function(genre, size, offset) {
    if (offset === undefined) {
      offset = 0
    }

    try {
      var localGenreAlbums = await getAlbumsByGenre(genre)

      if (localGenreAlbums.length > 0) {
        var localArtists = await getAllArtists()
        var localArtistMap = new Map()

        for (var li = 0; li < localArtists.length; li++) {
          localArtistMap.set(localArtists[li].id, localArtists[li])
        }

        var aggregated = aggregateArtistsByGenre(localGenreAlbums, localArtistMap, genre, size, offset)
        var self = this

        return enrichArtistsList(aggregated.map(function(entry) {
          var image = undefined

          if (entry.coverArt) {
            image = self.getCoverArtUrl(entry)
          } else {
            image = entry.artistImageUrl
          }

          return {
            id: entry.id,
            name: entry.name,
            description: '',
            genres: entry.genres,
            albumCount: entry.albumCount,
            trackCount: 0,
            favourite: entry.favourite,
            image: image
          }
        }))
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    // Fetch albums for the genre only as fallback when local catalog is not populated yet
    var fetchSize = Math.min(500, Math.max(100, (offset + size) * 5))

    // Fetch the real artist list in parallel so we can look up each artist's
    // *own* image (avoids falling back to an arbitrary album cover below)
    var results = await Promise.all([
      this.fetch('rest/getAlbumList2', {
        type: 'byGenre',
        genre: genre,
        size: fetchSize,
        offset: 0
      }),
      this.getArtists()
    ])

    var response = results[0]
    var allArtists = results[1]

    var artistImageMap = new Map()

    for (var i = 0; i < allArtists.length; i++) {
      artistImageMap.set(allArtists[i].id, allArtists[i].image)
    }

    var rawAlbums = (response.albumList2 && response.albumList2.album) || []

    /**
     * @type {Map<string, {id: string, name: string, albumCount: number, image: (string|undefined)}>}
     */
    var artistMap = new Map()

    // Process raw album data to use AlbumArtist (or fallback to Artist)
    for (var j = 0; j < rawAlbums.length; j++) {
      var album = rawAlbums[j]

      // Prefer albumArtist over artist for proper genre grouping
      var artistId = album.albumArtistId || album.artistId
      var artistName = album.albumArtist || album.artist

      if (!artistId || !artistName) {
        continue
      }

      var existing = artistMap.get(artistId)

      if (!existing) {
        artistMap.set(artistId, {
          id: artistId,
          name: artistName,
          albumCount: 1,
          image: artistImageMap.get(artistId)
        })
      } else {
        existing.albumCount += 1
      }
    }

    // Sort by album count and apply offset/size to the artist list, not album list
    var sortedArtists = Array.from(artistMap.values())

    sortedArtists.sort(function(a, b) {
      return b.albumCount - a.albumCount
    })

    var page = sortedArtists.slice(offset, offset + size)
    var artists = []

    for (var k = 0; k < page.length; k++) {
      var artist = page[k]

      artists.push({
        id: artist.id,
        name: artist.name,
        description: '',
        genres: [{ name: genre }],
        albumCount: artist.albumCount,
        trackCount: 0,
        favourite: false,
        image: artist.image
      })
    }

    return enrichArtistsList(artists)
  },

  /**
   * @param {string} id
   * @param {number} size
   * @param {number} [offset]
   * @returns {Promise<Track[]>}
   */
  getTracksByGenre: async function(id, size, offset) {
    if (offset === undefined) {
      offset = 0
    }

    var params = {
      genre: id,
      count: size,
      offset: offset
    }
    var response = await this.fetch('rest/getSongsByGenre', params)
    var songs = (response.songsByGenre && response.songsByGenre.song) || []

    return songs.map(this.normalizeTrack, this)
  },

  /**
   * @param {string} id
   * @param {number} [size]
   * @returns {Promise<Track[]>}
   */
  getSimilarTracksByArtist: async function(id, size) {
    if (size === undefined) {
      size = 50
    }

    var artist = await this.getArtistDetails(id)
    var albums = artist.albums || []

    if (!albums.length) {
      return []
    }

    var genreWeightMap = {}

    for (var i = 0; i < albums.length; i++) {
      var genres = albums[i].genres || []

      for (var j = 0; j < genres.length; j++) {
        var name = genres[j].name
        genreWeightMap[name] = (genreWeightMap[name] || 0) + 1
      }
    }

    var weightedGenres = []
    var genreNames = Object.keys(genreWeightMap)

    for (var k = 0; k < genreNames.length; k++) {
      var count = genreWeightMap[genreNames[k]]

      for (var n = 0; n < count; n++) {
        weightedGenres.push(genreNames[k])
      }
    }

    if (!weightedGenres.length) {
      return []
    }

    var chosenGenre = weightedGenres[Math.floor(Math.random() * weightedGenres.length)]

    return filterTracksExcludingArtists(await this.getRandomTracks({ genre: chosenGenre, size: size }))
  },

  // -------------------------------------------------------------------------
  // Artists
  // -------------------------------------------------------------------------

  /**
   * @returns {Promise<Artist[]>}
   */
  getArtists: async function() {
    if (this.artistsCache && this.artistsCache.expiresAt > Date.now()) {
      return enrichArtistsList(this.artistsCache.data)
    }

    try {
      var localArtists = await getAllArtists()

      if (localArtists.length > 0) {
        var normalizedLocal = localArtists.map(this.normalizeArtist, this)

        this.artistsCache = {
          data: normalizedLocal,
          expiresAt: Date.now() + this.artistsCacheTtlMs
        }

        return enrichArtistsList(normalizedLocal)
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    var response = await this.fetch('rest/getArtists')
    var indexes = (response.artists && response.artists.index) || []
    var artists = indexes
      .flatMap(function(index) {
        return index.artist
      })
      .map(this.normalizeArtist, this)

    this.artistsCache = {
      data: artists,
      expiresAt: Date.now() + this.artistsCacheTtlMs
    }

    return enrichArtistsList(artists)
  },

  /**
   * @param {string} id
   * @returns {Promise<Artist>}
   */
  getArtistDetails: async function(id) {
    try {
      var localArtist = await getArtist(id)

      if (localArtist) {
        var localAlbums = await getAlbumsByArtist(id)

        if (localAlbums.length > 0) {
          var localTracks = await getTracksByArtist(id)
          var topSongs = localTracks.slice(0, 5)

          return enrichArtist(this.normalizeArtist(
            Object.assign({}, localArtist, { album: localAlbums, topSongs: topSongs })
          ))
        }
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    var info2Promise = this.fetch('rest/getArtistInfo2', { id: id })
    var artistResponse = await this.fetch('rest/getArtist', { id: id })
    var artist = artistResponse.artist
    var topSongsResponse = await this.fetch('rest/getTopSongs', { artist: artist.name })
    var topSongs = undefined

    if (topSongsResponse.topSongs != null) {
      topSongs = topSongsResponse.topSongs.song
    }

    var info2Response = await info2Promise
    var info2 = info2Response.artistInfo2

    return enrichArtist(this.normalizeArtist(
      Object.assign({}, info2, artist, { album: artist.album, topSongs: topSongs })
    ))
  },

  /**
   * Fetch fresh artist details directly from Subsonic (bypassing `library-cache-v1`).
   *
   * @param {string} id
   * @returns {Promise<Artist>}
   */
  refreshArtistDetails: async function(id) {
    var info2Promise = this.fetch('rest/getArtistInfo2', { id: id })
    var artistResponse = await this.fetch('rest/getArtist', { id: id })
    var artist = artistResponse.artist
    var topSongsResponse = await this.fetch('rest/getTopSongs', { artist: artist.name })
    var topSongs = undefined

    if (topSongsResponse.topSongs != null) {
      topSongs = topSongsResponse.topSongs.song
    }

    var info2Response = await info2Promise
    var info2 = info2Response.artistInfo2

    return enrichArtist(this.normalizeArtist(
      Object.assign({}, info2, artist, { album: artist.album, topSongs: topSongs })
    ))
  },

  /**
   * @param {string} id
   * @returns {AsyncGenerator<Track[]>}
   */
  getTracksByArtist: async function*(id) {
    var self = this
    var artistResponse = await this.fetch('rest/getArtist', { id: id })
    var artist = artistResponse.artist
    var albumList = artist.album || []
    var ordered = orderBy(albumList, function(x) {
      return x.year || 0
    }, 'desc')
    var albumIds = ordered.map(function(x) {
      return x.id
    })

    // Keep a small sliding window of in-flight album requests instead of
    // firing every album at once (each getAlbumDetails is 2 HTTP calls).
    var CONCURRENCY = 3
    var pending = new Map()
    var nextToStart = 0

    function startNext() {
      if (nextToStart >= albumIds.length) {
        return
      }

      var index = nextToStart
      nextToStart += 1
      pending.set(index, self.getAlbumDetails(albumIds[index]))
    }

    for (var i = 0; i < CONCURRENCY; i++) {
      startNext()
    }

    for (var j = 0; j < albumIds.length; j++) {
      var album = await pending.get(j)
      pending.delete(j)
      startNext()

      if (album.tracks && album.tracks.length) {
        yield album.tracks
      }
    }
  },

  /**
   * @param {string} id
   * @returns {Promise<Album>}
   */
  getAlbumDetails: async function(id) {
    try {
      var localAlbum = await getAlbum(id)

      if (localAlbum && localAlbum.hasTracks) {
        var localTracks = await getTracksByAlbum(id)

        if (localTracks.length > 0) {
          localTracks.sort(function(a, b) {
            var discDiff = (a.discNumber || 0) - (b.discNumber || 0)

            if (discDiff !== 0) {
              return discDiff
            }

            return (a.track || 0) - (b.track || 0)
          })

          return this.normalizeAlbum(Object.assign({}, localAlbum, { song: localTracks }))
        }
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    var params = { id: id }
    var results = await Promise.all([
      this.fetch('rest/getAlbum', params),
      this.fetch('rest/getAlbumInfo2', params)
    ])

    var info = results[0]
    var info2 = results[1]

    return this.normalizeAlbum(Object.assign({}, info.album, info2.albumInfo))
  },

  /**
   * Fetch fresh album details directly from Subsonic (bypassing `library-cache-v1`)
   * and update the local catalog cache when available.
   *
   * @param {string} id
   * @returns {Promise<Album & { coverArt?: string }>}
   */
  refreshAlbumDetails: async function(id) {
    var params = { id: id }
    var results = await Promise.all([
      this.fetch('rest/getAlbum', params),
      this.fetch('rest/getAlbumInfo2', params)
    ])

    var info = results[0]
    var info2 = results[1]
    var rawAlbum = info && info.album ? info.album : null

    if (rawAlbum) {
      try {
        var compactAlbum = buildCompactAlbum(rawAlbum, true)
        var songs = rawAlbum.song || []
        var compactTracks = []

        for (var i = 0; i < songs.length; i++) {
          compactTracks.push(buildCompactTrack(songs[i]))
        }

        await putAlbumsAndTracks([compactAlbum], compactTracks)
      } catch (err) {
        // Ignore IndexedDB write errors when local catalog is unavailable
      }
    }

    var normalized = this.normalizeAlbum(Object.assign({}, rawAlbum, info2 && info2.albumInfo))

    if (rawAlbum && rawAlbum.coverArt) {
      normalized.coverArt = rawAlbum.coverArt
    }

    return normalized
  },

  // -------------------------------------------------------------------------
  // Albums
  // -------------------------------------------------------------------------

  /**
   * @param {AlbumSort} sort
   * @param {number} size
   * @param {number} [offset]
   * @returns {Promise<Album[]>}
   */
  getAlbums: async function(sort, size, offset) {
    if (offset === undefined) {
      offset = 0
    }

    try {
      var localAlbums = await getAllAlbums()

      if (localAlbums.length > 0) {
        var sliced = sortAndSliceAlbumsLocal(localAlbums, sort, size, offset)

        if (sliced !== null) {
          return sliced.map(this.normalizeAlbum, this)
        }
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    var types = {
      'a-z': 'alphabeticalByName',
      'recently-added': 'newest',
      'recently-played': 'recent',
      'most-played': 'frequent',
      random: 'random'
    }
    var type = types[sort]

    var params = { type: type, offset: offset, size: size }
    var response = await this.fetch('rest/getAlbumList2', params)
    var albums = (response.albumList2 && response.albumList2.album) || []

    return albums.map(this.normalizeAlbum, this)
  },

  // -------------------------------------------------------------------------
  // Random tracks
  // -------------------------------------------------------------------------

  /**
   * @param {Object} [options]
   * @param {number} [options.size]
   * @param {string} [options.genre]
   * @param {number} [options.fromYear]
   * @param {number} [options.toYear]
   * @returns {Promise<Track[]>}
   */
  getRandomTracks: async function(options) {
    var settings = options

    if (settings === undefined) {
      settings = {}
    }

    var size = settings.size
    var genre = settings.genre
    var fromYear = settings.fromYear
    var toYear = settings.toYear

    if (size === undefined) {
      size = 200
    }

    var params = {
      size: size
    }

    if (genre !== undefined) {
      params.genre = genre
    }

    if (fromYear !== undefined) {
      params.fromYear = fromYear
    }

    if (toYear !== undefined) {
      params.toYear = toYear
    }

    var response = await this.fetch('rest/getRandomSongs', params)
    var songs = (response.randomSongs && response.randomSongs.song) || []

    return songs.map(this.normalizeTrack, this)
  },

  // -------------------------------------------------------------------------
  // Favourites and history
  // -------------------------------------------------------------------------

  /**
   * @returns {Promise<{albums: Album[], artists: Artist[], tracks: Track[]}>}
   */
  getFavourites: async function() {
    var response = await this.fetch('rest/getStarred2')
    var starred = response.starred2

    return {
      albums: ((starred && starred.album) || []).map(this.normalizeAlbum, this),
      artists: ((starred && starred.artist) || []).map(this.normalizeArtist, this),
      tracks: ((starred && starred.song) || []).map(this.normalizeTrack, this)
    }
  },

  /**
   * @param {number} [size]
   * @returns {Promise<Track[]>}
   */
  getRecentlyPlayedTracks: async function(size) {
    if (size === undefined) {
      size = 200
    }

    var albums = await this.getAlbums('recently-played', size)

    return albums.flatMap(function(album) {
      return album.tracks || []
    })
  },

  /**
   * @param {string} id
   * @param {string} type
   * @returns {Promise<void>}
   */
  addFavourite: async function(id, type) {
    var params = {
      id: undefined,
      albumId: undefined,
      artistId: undefined
    }

    if (type === 'track') {
      params.id = id
    } else if (type === 'album') {
      params.albumId = id
    } else if (type === 'artist') {
      params.artistId = id
    }

    await this.fetch('rest/star', params)
  },

  /**
   * @param {string} id
   * @param {string} type
   * @returns {Promise<void>}
   */
  removeFavourite: async function(id, type) {
    var params = {
      id: undefined,
      albumId: undefined,
      artistId: undefined
    }

    if (type === 'track') {
      params.id = id
    } else if (type === 'album') {
      params.albumId = id
    } else if (type === 'artist') {
      params.artistId = id
    }

    await this.fetch('rest/unstar', params)
  },

  // -------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------

  /**
   * @param {string} query
   * @param {string|null} type
   * @param {number} size
   * @param {number} [offset]
   * @returns {Promise<SearchResult>}
   */
  search: async function(query, type, size, offset) {
    try {
      var catalogResults = await Promise.all([
        (!type || type === 'artist') ? getAllArtists() : Promise.resolve([]),
        (!type || type === 'album') ? getAllAlbums() : Promise.resolve([]),
        (!type || type === 'track') ? getAllTracks() : Promise.resolve([])
      ])
      var hasLocalData = catalogResults[0].length > 0 ||
        catalogResults[1].length > 0 ||
        catalogResults[2].length > 0

      if (hasLocalData) {
        var localMatch = searchCatalogLocal(
          {
            artists: catalogResults[0],
            albums: catalogResults[1],
            tracks: catalogResults[2]
          },
          query,
          type,
          size,
          offset
        )

        return {
          albums: localMatch.albums.map(this.normalizeAlbum, this),
          artists: enrichArtistsList(localMatch.artists.map(this.normalizeArtist, this)),
          tracks: localMatch.tracks.map(this.normalizeTrack, this)
        }
      }
    } catch (err) {
      // Fallback to Subsonic API
    }

    var albumCount = 0
    var artistCount = 0
    var songCount = 0

    if (!type || type === 'album') {
      albumCount = size
    }

    if (!type || type === 'artist') {
      artistCount = size
    }

    if (!type || type === 'track') {
      songCount = size
    }

    var albumOffset = 0
    var artistOffset = 0
    var songOffset = 0

    if (offset != null) {
      albumOffset = offset
      artistOffset = offset
      songOffset = offset
    }

    var params = {
      query: query,
      albumCount: albumCount,
      artistCount: artistCount,
      songCount: songCount,
      albumOffset: albumOffset,
      artistOffset: artistOffset,
      songOffset: songOffset
    }
    var data = await this.fetch('rest/search3', params)

    return {
      albums: (data.searchResult3.album || []).map(this.normalizeAlbum, this),
      artists: enrichArtistsList((data.searchResult3.artist || []).map(this.normalizeArtist, this)),
      tracks: (data.searchResult3.song || []).map(this.normalizeTrack, this)
    }
  },

  // -------------------------------------------------------------------------
  // Library scan and scrobbling
  // -------------------------------------------------------------------------

  /**
   * @returns {Promise<void>}
   */
  scan: async function() {
    return this.fetch('rest/startScan')
  },

  /**
   * @returns {Promise<boolean>}
   */
  getScanStatus: async function() {
    var response = await this.fetch('rest/getScanStatus')

    return response.scanStatus.scanning
  },

  /**
   * @param {string} id
   * @returns {Promise<void>}
   */
  scrobble: async function(id) {
    try {
      await this.fetch('rest/scrobble', { id: id, submission: true })
    } catch (err) {
      if (err instanceof OfflineError) {
        return
      }

      throw err
    }
  },

  /**
   * True when the server advertises the OpenSubsonic `playbackReport`
   * extension. Modern clients (and the Navidrome web UI) use it instead of the
   * legacy `scrobble` call: the server counts the play itself when the session
   * is closed with `stopped`.
   *
   * @returns {boolean}
   */
  supportsPlaybackReport: function() {
    var extensions = this.auth.serverInfo && this.auth.serverInfo.extensions

    return !!(extensions && extensions.indexOf('playbackReport') !== -1)
  },

  /**
   * Report a playback state for a track.
   *
   * @param {string} mediaId
   * @param {number} positionMs
   * @param {'starting'|'playing'|'paused'|'stopped'} state
   * @param {Object} [options]
   * @param {boolean} [options.keepalive] Keep the request alive during unload.
   * @returns {Promise<void>}
   */
  reportPlayback: async function(mediaId, positionMs, state, options) {
    var settings = options || {}
    var params = {
      mediaId: mediaId,
      mediaType: 'song',
      positionMs: Math.max(0, Math.round(positionMs || 0)),
      state: state
    }

    if (settings.keepalive) {
      // `fetch(..., { keepalive: true })` lets the request outlive the page.
      // Build the URL by hand because the shared fetch helper has no keepalive
      // option and this path must never throw during unload.
      var query = toQueryString(
        Object.assign({ v: '1.16.1', f: 'json', c: this.clientName }, params)
      )
      var url = this.auth.server + '/rest/reportPlayback?' + query +
        '&' + this.auth.urlParams

      try {
        await window.fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          keepalive: true
        })
      } catch (err) {
        // The page is going away; there is nothing left to do.
      }

      return
    }

    try {
      await this.fetch('rest/reportPlayback', params)
    } catch (err) {
      if (err instanceof OfflineError) {
        return
      }

      throw err
    }
  }
}
