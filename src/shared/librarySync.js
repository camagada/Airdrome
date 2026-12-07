// shared/librarySync.js
//
// Background catalog synchronization store (`useLibrarySyncStore`).
// Imports pre-compiled `/catalog/catalog.json` snapshots when available and
// performs low-concurrency incremental Subsonic syncs into `library-cache-v1`.

import { defineStore } from 'pinia'
import {
  getMeta,
  setMeta,
  getAllAlbums,
  getLibraryCounts,
  putArtists,
  replaceGenres,
  putAlbumsAndTracks,
  bulkImportCatalog
} from '@/shared/libraryDb'
import {
  buildCompactArtist,
  buildCompactAlbum,
  buildCompactTrack,
  buildCompactGenre,
  diffAlbumsForSync,
  shouldRunAutoSync
} from '@/shared/catalogHelpers'

var SYNC_CONCURRENCY = 2
var ALBUM_PAGE_SIZE = 500
var WRITE_BATCH_SIZE = 10

var activeSyncPromise = null

export var useLibrarySyncStore = defineStore('librarySync', {
  state: function() {
    return {
      status: 'idle',
      ready: false,
      initialized: false,
      artistsCount: 0,
      albumsCount: 0,
      tracksCount: 0,
      genresCount: 0,
      lastSyncAt: null,
      snapshotVersion: null,
      artistImagesEnabled: localStorage.getItem('artistImagesEnabled') === 'true',
      artistImages: {},
      progressCurrent: 0,
      progressTotal: 0,
      errorMessage: null
    }
  },

  actions: {
    /**
     * Load counts and metadata from IndexedDB without hitting the network.
     *
     * @returns {Promise<void>}
     */
    init: async function() {
      if (this.initialized) {
        return
      }

      try {
        var results = await Promise.all([
          getLibraryCounts(),
          getMeta('lastSyncAt'),
          getMeta('snapshotVersion'),
          getMeta('artistImages')
        ])
        var counts = results[0]
        this.artistsCount = counts.artists
        this.albumsCount = counts.albums
        this.tracksCount = counts.tracks
        this.genresCount = counts.genres
        this.lastSyncAt = results[1]
        this.snapshotVersion = results[2]

        if (results[3] && typeof results[3] === 'object') {
          this.artistImages = results[3]
        }

        this.ready = counts.albums > 0 || counts.artists > 0

        if (this.ready && this.status === 'idle') {
          this.status = 'ready'
        }
      } catch (err) {
        console.warn('[librarySync] init failed', err)
      } finally {
        this.initialized = true
      }
    },

    /**
     * Refresh store counts from IndexedDB.
     *
     * @returns {Promise<void>}
     */
    refreshCounts: async function() {
      var counts = await getLibraryCounts()
      this.artistsCount = counts.artists
      this.albumsCount = counts.albums
      this.tracksCount = counts.tracks
      this.genresCount = counts.genres
      this.ready = counts.albums > 0 || counts.artists > 0
    },

    /**
     * Check `/catalog/meta.json` and bulk-import `/catalog/catalog.json` if
     * a newer snapshot is available on the web server.
     *
     * @param {boolean} [force]
     * @returns {Promise<boolean>} True if a snapshot was imported.
     */
    tryImportPrebuiltSnapshot: async function(force) {
      try {
        var metaRes = await window.fetch('/catalog/meta.json', { cache: 'no-cache' })

        if (!metaRes.ok) {
          return false
        }

        var remoteMeta = await metaRes.json()

        if (!remoteMeta || !remoteMeta.generatedAt) {
          return false
        }

        var localVersion = await getMeta('snapshotVersion')

        if (!force && localVersion && localVersion >= remoteMeta.generatedAt) {
          return false
        }

        this.status = 'importing'
        this.errorMessage = null

        var catalogRes = await window.fetch('/catalog/catalog.json', { cache: 'no-cache' })

        if (!catalogRes.ok) {
          this.status = this.ready ? 'ready' : 'idle'
          return false
        }

        var catalog = await catalogRes.json()
        var now = Date.now()

        await bulkImportCatalog({
          artists: catalog.artists || [],
          albums: catalog.albums || [],
          tracks: catalog.tracks || [],
          genres: catalog.genres || [],
          meta: {
            snapshotVersion: remoteMeta.generatedAt,
            lastSyncAt: now
          }
        })

        this.snapshotVersion = remoteMeta.generatedAt
        this.lastSyncAt = now
        await this.refreshCounts()
        this.status = 'ready'
        console.info('[librarySync] Imported prebuilt catalog snapshot:', remoteMeta.generatedAt)

        if (this.artistImagesEnabled) {
          await this.loadArtistImages()
        }

        return true
      } catch (err) {
        console.info('[librarySync] Prebuilt snapshot unavailable or skipped')
        if (this.status === 'importing') {
          this.status = this.ready ? 'ready' : 'idle'
        }
        return false
      }
    },

    /**
     * Run an incremental sync against the Subsonic server with low concurrency
     * so audio playback is never starved.
     *
     * @param {Object} api
     * @returns {Promise<void>}
     */
    syncIncremental: async function(api) {
      if (activeSyncPromise) {
        return activeSyncPromise
      }

      var self = this

      activeSyncPromise = (async function() {
        await self.init()
        self.status = 'syncing'
        self.errorMessage = null
        self.progressCurrent = 0
        self.progressTotal = 0

        try {
          // 1. Artists
          var artistsRes = await api.fetch('rest/getArtists', {})
          var indexes = (artistsRes.artists && artistsRes.artists.index) || []
          var compactArtists = []

          for (var i = 0; i < indexes.length; i++) {
            var group = indexes[i].artist || []

            for (var j = 0; j < group.length; j++) {
              compactArtists.push(buildCompactArtist(group[j]))
            }
          }

          await putArtists(compactArtists)

          // 2. Genres
          var genresRes = await api.fetch('rest/getGenres', {})
          var rawGenres = (genresRes.genres && genresRes.genres.genre) || []
          var compactGenres = []

          for (var g = 0; g < rawGenres.length; g++) {
            compactGenres.push(buildCompactGenre(rawGenres[g]))
          }

          await replaceGenres(compactGenres)

          // 3. Paginated album list
          var remoteAlbums = []
          var offset = 0

          while (true) {
            var listRes = await api.fetch('rest/getAlbumList2', {
              type: 'alphabeticalByName',
              size: ALBUM_PAGE_SIZE,
              offset: offset
            })
            var page = (listRes.albumList2 && listRes.albumList2.album) || []

            for (var p = 0; p < page.length; p++) {
              remoteAlbums.push(page[p])
            }

            if (page.length < ALBUM_PAGE_SIZE) {
              break
            }

            offset += page.length
          }

          // 4. Diff against local albums
          var localAlbums = await getAllAlbums()
          var localMap = new Map()

          for (var a = 0; a < localAlbums.length; a++) {
            localMap.set(localAlbums[a].id, localAlbums[a])
          }

          var diff = diffAlbumsForSync(remoteAlbums, localMap)
          var toFetch = diff.toFetchIds

          self.progressTotal = toFetch.length
          self.progressCurrent = 0

          if (toFetch.length > 0) {
            var queue = toFetch.slice()
            var batchAlbums = []
            var batchTracks = []

            var flushBatch = async function() {
              if (!batchAlbums.length && !batchTracks.length) {
                return
              }

              var albumsToWrite = batchAlbums.splice(0, batchAlbums.length)
              var tracksToWrite = batchTracks.splice(0, batchTracks.length)
              await putAlbumsAndTracks(albumsToWrite, tracksToWrite)
            }

            var worker = async function() {
              while (queue.length > 0) {
                var albumId = queue.shift()

                try {
                  var albumRes = await api.fetch('rest/getAlbum', { id: albumId })
                  var rawAlbum = albumRes.album

                  if (rawAlbum) {
                    batchAlbums.push(buildCompactAlbum(rawAlbum, true))
                    var songs = rawAlbum.song || []

                    for (var s = 0; s < songs.length; s++) {
                      batchTracks.push(buildCompactTrack(songs[s]))
                    }
                  }
                } catch (err) {
                  console.warn('[librarySync] Failed to fetch album:', albumId, err)
                }

                self.progressCurrent += 1

                if (batchAlbums.length >= WRITE_BATCH_SIZE) {
                  await flushBatch()
                }
              }
            }

            var workers = []

            for (var w = 0; w < SYNC_CONCURRENCY; w++) {
              workers.push(worker())
            }

            await Promise.all(workers)
            await flushBatch()
          }

          var now = Date.now()
          await setMeta('lastSyncAt', now)
          self.lastSyncAt = now
          await self.refreshCounts()
          self.status = 'ready'
        } catch (err) {
          console.warn('[librarySync] Incremental sync failed', err)
          self.errorMessage = err && err.message ? err.message : 'Sync failed'
          self.status = self.ready ? 'ready' : 'error'
        } finally {
          activeSyncPromise = null
        }
      })()

      return activeSyncPromise
    },

    /**
     * Start background catalog initialization: import prebuilt snapshot if newer,
     * then run incremental sync for recent deltas (respecting 24h cooldown unless forced).
     *
     * @param {Object} api
     * @param {{ force?: boolean }} [options]
     * @returns {Promise<void>}
     */
    startBackgroundSync: async function(api, options) {
      var force = !!(options && options.force)

      await this.init()
      await this.tryImportPrebuiltSnapshot(force)

      if (force || shouldRunAutoSync(this.lastSyncAt, Date.now())) {
        await this.syncIncremental(api)
      }

      if (this.artistImagesEnabled && Object.keys(this.artistImages).length === 0) {
        await this.loadArtistImages()
      }
    },

    /**
     * Fetch `/catalog/artist-images.json` and cache the map in memory and IndexedDB.
     *
     * @returns {Promise<Record<string, string>>}
     */
    loadArtistImages: async function() {
      try {
        var res = await window.fetch('/catalog/artist-images.json', { cache: 'no-cache' })

        if (!res.ok) {
          return this.artistImages
        }

        var data = await res.json()

        if (data && data.images && typeof data.images === 'object') {
          this.artistImages = data.images
          await setMeta('artistImages', data.images)
        }
      } catch (err) {
        console.info('[librarySync] artist-images.json unavailable or skipped')
      }

      return this.artistImages
    },

    /**
     * Enable or disable external artist image enrichment and persist preference.
     *
     * @param {boolean} enabled
     * @returns {Promise<void>}
     */
    setArtistImagesEnabled: async function(enabled) {
      this.artistImagesEnabled = !!enabled
      localStorage.setItem('artistImagesEnabled', this.artistImagesEnabled ? 'true' : 'false')

      if (this.artistImagesEnabled) {
        await this.loadArtistImages()
      }
    }
  }
})
