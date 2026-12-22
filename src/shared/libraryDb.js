// shared/libraryDb.js
//
// IndexedDB storage (`library-cache-v1`) for the local music catalog.
// Written in an explicit, ES5-friendly style: var, function declarations
// and async/await instead of promise chains.

var DB_NAME = 'library-cache-v1'
var DB_VERSION = 2

var dbPromise = null

/**
 * Open (and upgrade if needed) the `library-cache-v1` IndexedDB database.
 *
 * @returns {Promise<IDBDatabase>}
 */
export function openLibraryDb() {
  if (dbPromise) {
    return dbPromise
  }

  dbPromise = new Promise(function(resolve, reject) {
    var req = indexedDB.open(DB_NAME, DB_VERSION)

    req.onupgradeneeded = function() {
      var db = req.result

      if (!db.objectStoreNames.contains('artists')) {
        db.createObjectStore('artists', { keyPath: 'id' })
      }

      if (!db.objectStoreNames.contains('albums')) {
        var albumStore = db.createObjectStore('albums', { keyPath: 'id' })
        albumStore.createIndex('artistId', 'artistId', { unique: false })
        albumStore.createIndex('genre', 'genreKeys', { unique: false, multiEntry: true })
      }

      if (!db.objectStoreNames.contains('tracks')) {
        var trackStore = db.createObjectStore('tracks', { keyPath: 'id' })
        trackStore.createIndex('albumId', 'albumId', { unique: false })
        trackStore.createIndex('artistId', 'artistId', { unique: false })
      }

      if (!db.objectStoreNames.contains('genres')) {
        db.createObjectStore('genres', { keyPath: 'value' })
      }

      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' })
      }

      if (!db.objectStoreNames.contains('playHistory')) {
        var playHistoryStore = db.createObjectStore('playHistory', {
          keyPath: 'id',
          autoIncrement: true
        })
        playHistoryStore.createIndex('playedAt', 'playedAt', { unique: false })
      }
    }

    req.onsuccess = function() {
      resolve(req.result)
    }

    req.onerror = function() {
      dbPromise = null
      reject(req.error)
    }
  })

  return dbPromise
}

/**
 * Wrap an IDBRequest in a Promise.
 *
 * @template T
 * @param {IDBRequest<T>} req
 * @returns {Promise<T>}
 */
function reqToPromise(req) {
  return new Promise(function(resolve, reject) {
    req.onsuccess = function() {
      resolve(req.result)
    }

    req.onerror = function() {
      reject(req.error)
    }
  })
}

/**
 * Run a callback inside a single IDB transaction across one or more stores.
 *
 * @template T
 * @param {string|string[]} storeNames
 * @param {IDBTransactionMode} mode
 * @param {function(IDBTransaction): T} fn
 * @returns {Promise<T>}
 */
async function withTx(storeNames, mode, fn) {
  var db = await openLibraryDb()
  var tx = db.transaction(storeNames, mode)
  var result = fn(tx)

  return new Promise(function(resolve, reject) {
    tx.oncomplete = function() {
      resolve(result)
    }

    tx.onerror = function() {
      reject(tx.error)
    }

    tx.onabort = function() {
      reject(tx.error)
    }
  })
}

/**
 * Read a metadata value by key.
 *
 * @param {string} key
 * @returns {Promise<*>}
 */
export async function getMeta(key) {
  var row = await withTx('meta', 'readonly', function(tx) {
    return reqToPromise(tx.objectStore('meta').get(key))
  })

  if (!row) {
    return null
  }

  return row.value
}

/**
 * Write a metadata key/value pair.
 *
 * @param {string} key
 * @param {*} value
 * @returns {Promise<void>}
 */
export async function setMeta(key, value) {
  await withTx('meta', 'readwrite', function(tx) {
    tx.objectStore('meta').put({ key: key, value: value })
  })
}

/**
 * Return all records from a store.
 *
 * @param {string} storeName
 * @returns {Promise<Array<Object>>}
 */
async function getAllFromStore(storeName) {
  var result = await withTx(storeName, 'readonly', function(tx) {
    return reqToPromise(tx.objectStore(storeName).getAll())
  })

  return result || []
}

/**
 * Return all records matching an index value.
 *
 * @param {string} storeName
 * @param {string} indexName
 * @param {*} key
 * @returns {Promise<Array<Object>>}
 */
async function getAllByIndex(storeName, indexName, key) {
  var result = await withTx(storeName, 'readonly', function(tx) {
    var index = tx.objectStore(storeName).index(indexName)
    return reqToPromise(index.getAll(key))
  })

  return result || []
}

export function getAllArtists() {
  return getAllFromStore('artists')
}

export function getAllAlbums() {
  return getAllFromStore('albums')
}

export function getAllTracks() {
  return getAllFromStore('tracks')
}

export function getAllGenres() {
  return getAllFromStore('genres')
}

/**
 * @param {string} id
 * @returns {Promise<Object|null>}
 */
export async function getArtist(id) {
  var row = await withTx('artists', 'readonly', function(tx) {
    return reqToPromise(tx.objectStore('artists').get(String(id)))
  })

  return row || null
}

/**
 * @param {string} id
 * @returns {Promise<Object|null>}
 */
export async function getAlbum(id) {
  var row = await withTx('albums', 'readonly', function(tx) {
    return reqToPromise(tx.objectStore('albums').get(String(id)))
  })

  return row || null
}

/**
 * @param {string} artistId
 * @returns {Promise<Array<Object>>}
 */
export function getAlbumsByArtist(artistId) {
  return getAllByIndex('albums', 'artistId', String(artistId))
}

/**
 * @param {string} genre
 * @returns {Promise<Array<Object>>}
 */
export function getAlbumsByGenre(genre) {
  return getAllByIndex('albums', 'genre', String(genre))
}

/**
 * @param {string} albumId
 * @returns {Promise<Array<Object>>}
 */
export function getTracksByAlbum(albumId) {
  return getAllByIndex('tracks', 'albumId', String(albumId))
}

/**
 * @param {string} artistId
 * @returns {Promise<Array<Object>>}
 */
export function getTracksByArtist(artistId) {
  return getAllByIndex('tracks', 'artistId', String(artistId))
}

/**
 * Return item counts for all catalog stores using fast IDB `count()`.
 *
 * @returns {Promise<{ artists: number, albums: number, tracks: number, genres: number }>}
 */
export async function getLibraryCounts() {
  return withTx(['artists', 'albums', 'tracks', 'genres'], 'readonly', function(tx) {
    var counts = { artists: 0, albums: 0, tracks: 0, genres: 0 }

    tx.objectStore('artists').count().onsuccess = function(e) {
      counts.artists = e.target.result || 0
    }
    tx.objectStore('albums').count().onsuccess = function(e) {
      counts.albums = e.target.result || 0
    }
    tx.objectStore('tracks').count().onsuccess = function(e) {
      counts.tracks = e.target.result || 0
    }
    tx.objectStore('genres').count().onsuccess = function(e) {
      counts.genres = e.target.result || 0
    }

    return counts
  })
}

/**
 * Upsert artists in a single transaction.
 *
 * @param {Array<Object>} artists
 * @returns {Promise<void>}
 */
export async function putArtists(artists) {
  if (!artists || !artists.length) {
    return
  }

  await withTx('artists', 'readwrite', function(tx) {
    var store = tx.objectStore('artists')

    for (var i = 0; i < artists.length; i++) {
      store.put(artists[i])
    }
  })
}

/**
 * Replace all genres in a single transaction.
 *
 * @param {Array<Object>} genres
 * @returns {Promise<void>}
 */
export async function replaceGenres(genres) {
  await withTx('genres', 'readwrite', function(tx) {
    var store = tx.objectStore('genres')
    store.clear()

    for (var i = 0; i < genres.length; i++) {
      store.put(genres[i])
    }
  })
}

/**
 * Upsert a batch of albums and their tracks in a single transaction.
 *
 * @param {Array<Object>} albums
 * @param {Array<Object>} tracks
 * @returns {Promise<void>}
 */
export async function putAlbumsAndTracks(albums, tracks) {
  if ((!albums || !albums.length) && (!tracks || !tracks.length)) {
    return
  }

  await withTx(['albums', 'tracks'], 'readwrite', function(tx) {
    var albumStore = tx.objectStore('albums')
    var trackStore = tx.objectStore('tracks')

    if (albums) {
      for (var i = 0; i < albums.length; i++) {
        albumStore.put(albums[i])
      }
    }

    if (tracks) {
      for (var j = 0; j < tracks.length; j++) {
        trackStore.put(tracks[j])
      }
    }
  })
}

/**
 * Bulk-import a complete pre-compiled catalog snapshot into IndexedDB.
 * Clears existing stores and writes all records in batched transactions.
 *
 * @param {{ artists: Array<Object>, albums: Array<Object>, tracks: Array<Object>, genres: Array<Object>, meta?: Object }} catalog
 * @returns {Promise<void>}
 */
export async function bulkImportCatalog(catalog) {
  var artists = catalog.artists || []
  var albums = catalog.albums || []
  var tracks = catalog.tracks || []
  var genres = catalog.genres || []

  await withTx(['artists', 'albums', 'tracks', 'genres'], 'readwrite', function(tx) {
    var artistStore = tx.objectStore('artists')
    var albumStore = tx.objectStore('albums')
    var trackStore = tx.objectStore('tracks')
    var genreStore = tx.objectStore('genres')

    artistStore.clear()
    albumStore.clear()
    trackStore.clear()
    genreStore.clear()

    for (var i = 0; i < artists.length; i++) {
      artistStore.put(artists[i])
    }

    for (var j = 0; j < albums.length; j++) {
      albumStore.put(albums[j])
    }

    for (var k = 0; k < genres.length; k++) {
      genreStore.put(genres[k])
    }

    for (var m = 0; m < tracks.length; m++) {
      trackStore.put(tracks[m])
    }
  })

  if (catalog.meta) {
    await withTx('meta', 'readwrite', function(tx) {
      var metaStore = tx.objectStore('meta')
      var keys = Object.keys(catalog.meta)

      for (var n = 0; n < keys.length; n++) {
        metaStore.put({ key: keys[n], value: catalog.meta[keys[n]] })
      }
    })
  }
}

/**
 * Clear all stores in `library-cache-v1`.
 *
 * @returns {Promise<void>}
 */
export async function clearLibraryDb() {
  await withTx(['artists', 'albums', 'tracks', 'genres', 'meta'], 'readwrite', function(tx) {
    tx.objectStore('artists').clear()
    tx.objectStore('albums').clear()
    tx.objectStore('tracks').clear()
    tx.objectStore('genres').clear()
    tx.objectStore('meta').clear()
  })
}

/**
 * Persist a playback history record in `playHistory`.
 *
 * @param {{
 *   playedAt?: number,
 *   trackId: string,
 *   title?: string,
 *   albumId?: string|null,
 *   albumName?: string|null,
 *   artistId?: string|null,
 *   artistName?: string|null,
 *   coverArt?: string|null
 * }} entry
 * @returns {Promise<void>}
 */
export async function recordPlay(entry) {
  if (!entry || !entry.trackId) {
    return
  }

  var record = {
    playedAt: Number.isFinite(entry.playedAt) ? entry.playedAt : Date.now(),
    trackId: String(entry.trackId),
    title: entry.title ? String(entry.title) : '',
    albumId: entry.albumId ? String(entry.albumId) : null,
    albumName: entry.albumName ? String(entry.albumName) : '',
    artistId: entry.artistId ? String(entry.artistId) : null,
    artistName: entry.artistName ? String(entry.artistName) : '',
    coverArt: entry.coverArt ? String(entry.coverArt) : null
  }

  await withTx('playHistory', 'readwrite', function(tx) {
    tx.objectStore('playHistory').add(record)
  })
}

/**
 * Return all play history records at or after `sinceMs`, ordered by `playedAt`.
 *
 * @param {number} sinceMs
 * @returns {Promise<Array<Object>>}
 */
export async function getPlayHistorySince(sinceMs) {
  var lower = Number.isFinite(sinceMs) ? sinceMs : 0
  var range = IDBKeyRange.lowerBound(lower)

  var result = await withTx('playHistory', 'readonly', function(tx) {
    var index = tx.objectStore('playHistory').index('playedAt')
    return reqToPromise(index.getAll(range))
  })

  return result || []
}
