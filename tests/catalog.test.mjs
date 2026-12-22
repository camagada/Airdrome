import test from 'node:test'
import assert from 'node:assert/strict'

import {
  extractGenreKeys,
  buildCompactGenre,
  buildCompactArtist,
  buildCompactAlbum,
  buildCompactTrack,
  diffAlbumsForSync,
  sortAndSliceAlbumsLocal,
  aggregateArtistsByGenre,
  searchCatalogLocal,
  shouldRunAutoSync,
  DEFAULT_AUTO_SYNC_INTERVAL_MS,
  normalizeArtistName,
  matchDeezerArtistImage,
  shouldSkipArtistImageLookup,
  DEFAULT_NOT_FOUND_TTL_MS,
  resolveArtistImage,
  withCoverArtSize,
  pickArtistHeroImage
} from '../src/shared/catalogHelpers.js'
import { computeVirtualRange } from '../src/shared/useVirtualWindow.js'
import {
  parseRetryAfterMs,
  computeBackoffMs,
  shouldRevalidateCachedImage,
  DEFAULT_IMAGE_REVALIDATE_TTL_MS,
  withCacheBuster,
  isCacheTooLargeError,
  safeCacheKeys,
  collectPresentUrlsViaMatch
} from '../src/shared/cacheHelpers.js'
import { parseEnvFile } from '../scripts/sync-catalog.mjs'
import {
  refreshAlbumCover,
  applyCustomCover,
  resetAlbumCoverOverride,
  applyArtistCustomCover,
  resetArtistCoverOverride
} from '../src/shared/refreshCover.js'
import {
  upgradeItunesArtworkUrl,
  parseItunesResults,
  pickCoverArtArchiveImage,
  searchCoverArtArchive,
  searchExternalCovers,
  ensureHttpsUrl
} from '../src/shared/coverSearch.js'
import { mbFetchJson, clearMusicBrainzCache } from '../src/shared/musicbrainz.js'
import { buildCoverFlowWindow } from '../src/player/coverFlow.js'
import {
  extractTrackIds,
  filterPlaylistsByName,
  suggestPlaylistName
} from '../src/library/search/searchPlaylistHelpers.js'
import {
  isIosWebKit,
  shouldBypassWebAudio,
  computeStreamRetryDelayMs,
  createAudioContextRecovery,
  createStallRetryController
} from '../src/player/audioStability.js'
import {
  clampCrossfadeDuration,
  loadCrossfadeSettings,
  shouldTriggerCrossfade,
  createDirectVolumeRamp,
  createCrossfadeCoordinator
} from '../src/player/crossfade.js'
import { createCoverArtQueue } from '../src/shared/coverQueue.js'
import {
  extractPaletteFromPixels,
  DEFAULT_AURORA_PALETTE
} from '../src/player/auroraColors.js'
import {
  selectAudioCodec,
  shouldTriggerPrebuffer,
  createMemoryPrebuffer,
  resolveSwitchCrossfadeDuration,
  runPrebufferedSwitch
} from '../src/player/prebuffer.js'
import {
  createConnectRelayServer
} from '../server/connect-relay.mjs'
import {
  buildAccountKey,
  detectPlatformInfo,
  createConnectClient,
  connectState,
  isNativeShell,
  normalizeConnectWsUrl,
  resolveConnectWsUrl,
  resolveConnectHttpBaseUrl
} from '../src/player/connect.js'
import {
  computeListeningStats,
  computeExtendedListeningStats,
  getListeningWindowStart,
  normalizeListeningPeriod,
  buildSmoothChartPath
} from '../src/discover/listeningStats.js'
import {
  RADIO_RECENT_PLAY_DAYS,
  RADIO_RECENT_PLAY_WINDOW_MS,
  buildRecentlyPlayedTrackIdSet,
  buildRecentlyPlayedMap,
  mergePlayedMaps,
  recordSessionPlayedTrack,
  getSessionPlayedMap,
  clearSessionPlayedTracks,
  deduplicateTracks,
  filterRecentlyPlayedTracks,
  selectRadioTracks
} from '../src/player/radioHistoryFilter.js'
import {
  INTERFACE_SCALES,
  getDefaultInterfaceScale,
  normalizeInterfaceScale
} from '../src/shared/theme.js'
import {
  parseSemver,
  compareSemver,
  isNewerVersion,
  parseGithubRelease,
  checkForUpdates,
  performAutoUpdate,
  isPwaMode,
  UPDATE_CACHE_KEY
} from '../src/shared/updateCheck.js'
import {
  normalizeUpdateVersion,
  createSelfUpdater
} from '../server/self-updater.mjs'
import { createPlayHistoryDb } from '../server/play-history-db.mjs'
import {
  cleanupAudioElement,
  releaseAudioPipeline,
  commitPipelineAfterFade,
  shouldCallAudioLoad,
  restorePipelineGain,
  shouldZeroFadeInOnPlay,
  detachPipelineEventHandlers,
  cancelCrossfadeTransition,
  executeSerializedSeek,
  getReusableWebAudioPipeline,
  invalidateWebAudioPipeline
} from '../src/player/audioCleanup.js'
import { createTransitionCoordinator } from '../src/player/transitionTokens.js'
import {
  queueAlbumTracks,
  queueArtistTopTracks,
  queueSingleTrack,
  queueSearchAlbums,
  queueSearchArtists,
  queueSearchTracks,
  groupAlbumsByYear,
  useQueueFeedback
} from '../src/library/queueActions.js'
import {
  setArtistExcludedFromAuto,
  toggleArtistExcludedFromAuto,
  isArtistExcludedFromAuto,
  refreshExcludedArtistsFromStorage,
  filterTracksExcludingArtists,
  filterAlbumsExcludingArtists,
  filterArtistsExcludingArtists
} from '../src/library/artistAutoExclude.js'
import { shuffleUpcomingQueue } from '../src/shared/utils.js'
import {
  setCoverOverride,
  getCoverOverride,
  removeCoverOverride,
  setArtistCoverOverride,
  getArtistCoverOverride,
  removeArtistCoverOverride
} from '../src/shared/coverOverrides.js'

test('extractGenreKeys extracts unique genres from genres array or string', function() {
  assert.deepEqual(
    extractGenreKeys({ genres: [{ name: 'Rock' }, { name: 'Indie' }, { name: 'Rock' }] }),
    ['Rock', 'Indie']
  )
  assert.deepEqual(extractGenreKeys({ genre: 'Jazz' }), ['Jazz'])
  assert.deepEqual(extractGenreKeys({}), [])
})

test('compact builders normalize Subsonic entities without auth URLs', function() {
  var genre = buildCompactGenre({ value: 'Electronic', albumCount: 42, songCount: 380 })
  assert.deepEqual(genre, { value: 'Electronic', albumCount: 42, songCount: 380 })

  var artist = buildCompactArtist({ id: 'ar1', name: 'Boards of Canada', albumCount: 6, coverArt: 'ar-1', starred: true })
  assert.equal(artist.id, 'ar1')
  assert.equal(artist.starred, true)
  assert.equal(artist.coverArt, 'ar-1')

  var album = buildCompactAlbum({
    id: 'al1',
    name: 'Geogaddi',
    artist: 'Boards of Canada',
    artistId: 'ar1',
    year: 2002,
    created: '2024-01-10T00:00:00Z',
    songCount: 23,
    genres: [{ name: 'IDM' }, { name: 'Ambient' }]
  }, true)

  assert.equal(album.id, 'al1')
  assert.deepEqual(album.genreKeys, ['IDM', 'Ambient'])
  assert.equal(album.hasTracks, true)
  assert.equal(album.songCount, 23)

  var track = buildCompactTrack({
    id: 'tr1',
    title: 'Music Is Math',
    duration: 321,
    track: 2,
    album: 'Geogaddi',
    albumId: 'al1',
    artist: 'Boards of Canada',
    artistId: 'ar1',
    replayGain: { trackGain: -5.1, albumGain: -4.8, trackPeak: 0.95, albumPeak: 0.98 }
  })

  assert.equal(track.id, 'tr1')
  assert.equal(track.albumId, 'al1')
  assert.equal(track.url, undefined)
  assert.deepEqual(track.replayGain, { trackGain: -5.1, albumGain: -4.8, trackPeak: 0.95, albumPeak: 0.98 })
})

test('diffAlbumsForSync identifies new, modified, missing-tracks and unchanged albums', function() {
  var localMap = new Map([
    ['a1', { id: 'a1', songCount: 10, created: '2024-01-01', hasTracks: true }],
    ['a2', { id: 'a2', songCount: 8, created: '2024-01-01', hasTracks: true }],
    ['a3', { id: 'a3', songCount: 12, created: '2024-01-01', hasTracks: false }],
    ['a4', { id: 'a4', songCount: 9, created: '2024-01-01', hasTracks: true }]
  ])

  var remoteAlbums = [
    { id: 'a1', songCount: 10, created: '2024-01-01' }, // unchanged
    { id: 'a2', songCount: 9, created: '2024-01-01' },  // songCount changed
    { id: 'a3', songCount: 12, created: '2024-01-01' }, // hasTracks false
    { id: 'a4', songCount: 9, created: '2024-02-01' },  // created changed
    { id: 'a5', songCount: 5, created: '2024-03-01' }   // brand new
  ]

  var diff = diffAlbumsForSync(remoteAlbums, localMap)
  assert.deepEqual(diff.toFetchIds, ['a2', 'a3', 'a4', 'a5'])
  assert.equal(diff.unchangedCount, 1)
})

test('sortAndSliceAlbumsLocal sorts a-z, recently-added and returns null for server sorts', function() {
  var albums = [
    { id: '1', name: 'Zebra', created: '2024-01-01' },
    { id: '2', name: 'Alpha', created: '2024-03-01' },
    { id: '3', name: 'Beta', created: '2024-02-01' }
  ]

  var az = sortAndSliceAlbumsLocal(albums, 'a-z', 2, 0)
  assert.deepEqual(az.map(function(a) { return a.id }), ['2', '3'])

  var newest = sortAndSliceAlbumsLocal(albums, 'recently-added', 2, 1)
  assert.deepEqual(newest.map(function(a) { return a.id }), ['3', '1'])

  assert.equal(sortAndSliceAlbumsLocal(albums, 'most-played', 10, 0), null)
  assert.equal(sortAndSliceAlbumsLocal(albums, 'recently-played', 10, 0), null)
})

test('aggregateArtistsByGenre groups albums by artist and paginates', function() {
  var genreAlbums = [
    { id: 'al1', artistId: 'ar1', artist: 'Artist One' },
    { id: 'al2', artistId: 'ar1', artist: 'Artist One' },
    { id: 'al3', artistId: 'ar2', artist: 'Artist Two' }
  ]
  var artistMap = new Map([
    ['ar1', { id: 'ar1', name: 'Artist One', coverArt: 'c1', starred: true }],
    ['ar2', { id: 'ar2', name: 'Artist Two', artistImageUrl: 'http://img/2', starred: false }]
  ])

  var result = aggregateArtistsByGenre(genreAlbums, artistMap, 'Rock', 10, 0)
  assert.equal(result.length, 2)
  assert.equal(result[0].id, 'ar1')
  assert.equal(result[0].albumCount, 2)
  assert.equal(result[0].coverArt, 'c1')
  assert.equal(result[1].id, 'ar2')
  assert.equal(result[1].albumCount, 1)
})

test('searchCatalogLocal filters across albums, artists and tracks', function() {
  var catalog = {
    artists: [{ id: 'ar1', name: 'Miles Davis' }, { id: 'ar2', name: 'Daft Punk' }],
    albums: [{ id: 'al1', name: 'Kind of Blue', artist: 'Miles Davis' }],
    tracks: [{ id: 'tr1', title: 'So What', album: 'Kind of Blue' }]
  }

  var resAll = searchCatalogLocal(catalog, 'blue', null, 10, 0)
  assert.equal(resAll.albums.length, 1)
  assert.equal(resAll.artists.length, 0)
  assert.equal(resAll.tracks.length, 1)

  var resArtistOnly = searchCatalogLocal(catalog, 'miles', 'artist', 10, 0)
  assert.equal(resArtistOnly.artists.length, 1)
  assert.equal(resArtistOnly.albums.length, 0)
  assert.equal(resArtistOnly.tracks.length, 0)
})

test('computeVirtualRange skips virtualization below threshold and slices when scrolled', function() {
  var small = computeVirtualRange({
    totalItems: 30,
    columns: 1,
    rowHeight: 48,
    containerTopDocument: 100,
    scrollY: 0,
    viewportHeight: 800,
    overscanRows: 5,
    threshold: 60
  })
  assert.deepEqual(small, { startIndex: 0, endIndex: 30, topPadding: 0, bottomPadding: 0 })

  var large = computeVirtualRange({
    totalItems: 1000,
    columns: 4,
    rowHeight: 200,
    containerTopDocument: 100,
    scrollY: 2100,
    viewportHeight: 800,
    overscanRows: 2,
    threshold: 60
  })
  // relativeTop = 2000 -> visibleStartRow = 10 -> startRow = 8 -> startIndex = 32
  // visibleEndRow = ceil(2800 / 200) = 14 -> endRow = 16 -> endIndex = 64
  assert.equal(large.startIndex, 32)
  assert.equal(large.endIndex, 64)
  assert.equal(large.topPadding, 8 * 200)
  assert.equal(large.bottomPadding, (250 - 16) * 200)
})

test('parseEnvFile parses comments, quotes and values with equals', function() {
  var parsed = parseEnvFile([
    '# Comment',
    'SUBSONIC_URL="http://127.0.0.1:4533"',
    "SUBSONIC_USER='admin'",
    'SUBSONIC_PASSWORD=pass=with=equals',
    ''
  ].join('\n'))

  assert.equal(parsed.SUBSONIC_URL, 'http://127.0.0.1:4533')
  assert.equal(parsed.SUBSONIC_USER, 'admin')
  assert.equal(parsed.SUBSONIC_PASSWORD, 'pass=with=equals')
})

test('shouldRunAutoSync respects 24h cooldown and handles missing timestamps', function() {
  var now = 1_700_000_000_000

  assert.equal(shouldRunAutoSync(null, now), true)
  assert.equal(shouldRunAutoSync(undefined, now), true)
  assert.equal(shouldRunAutoSync(0, now), true)
  assert.equal(shouldRunAutoSync(NaN, now), true)

  // 1 hour ago -> skip auto sync
  assert.equal(shouldRunAutoSync(now - 60 * 60 * 1000, now), false)

  // 23h59m ago -> skip auto sync
  assert.equal(shouldRunAutoSync(now - (DEFAULT_AUTO_SYNC_INTERVAL_MS - 60_000), now), false)

  // Exactly 24h ago -> run auto sync
  assert.equal(shouldRunAutoSync(now - DEFAULT_AUTO_SYNC_INTERVAL_MS, now), true)

  // Over 24h ago -> run auto sync
  assert.equal(shouldRunAutoSync(now - DEFAULT_AUTO_SYNC_INTERVAL_MS - 1, now), true)

  // Custom interval
  assert.equal(shouldRunAutoSync(now - 5000, now, 10000), false)
  assert.equal(shouldRunAutoSync(now - 10000, now, 10000), true)
})

test('matchDeezerArtistImage matches normalized names and prefers picture_xl then picture_big', function() {
  assert.equal(normalizeArtistName('Björk & Ólafur'), 'bjork olafur')

  var results = [
    { name: 'Someone Else', picture_xl: 'https://cdn/other.jpg' },
    {
      name: 'Björk',
      picture_medium: 'https://cdn/med.jpg',
      picture_big: 'https://cdn/big.jpg',
      picture_xl: 'https://cdn/xl.jpg'
    },
    {
      name: 'Massive Attack',
      picture_medium: 'https://cdn/ma-med.jpg',
      picture_big: 'https://cdn/ma-big.jpg'
    }
  ]

  assert.equal(matchDeezerArtistImage('bjork', results), 'https://cdn/xl.jpg')
  assert.equal(matchDeezerArtistImage('massive attack', results), 'https://cdn/ma-big.jpg')
  assert.equal(matchDeezerArtistImage('Unknown Band', results), null)
})

test('shouldSkipArtistImageLookup skips cached images and recent notFound entries', function() {
  var now = 1_700_000_000_000
  var cache = {
    images: { ar1: 'https://cdn/ar1.jpg' },
    notFound: {
      ar2: now - 5 * 24 * 60 * 60 * 1000,
      ar3: now - DEFAULT_NOT_FOUND_TTL_MS - 1000
    }
  }

  assert.equal(shouldSkipArtistImageLookup('ar1', cache, now), true)
  assert.equal(shouldSkipArtistImageLookup('ar2', cache, now), true)
  assert.equal(shouldSkipArtistImageLookup('ar3', cache, now), false)
  assert.equal(shouldSkipArtistImageLookup('ar4', cache, now), false)
})

test('resolveArtistImage respects enabled flag and preserves server cover', function() {
  var imagesMap = { ar1: 'https://cdn/ar1.jpg', ar2: 'https://cdn/ar2.jpg' }

  // Preserves existing server cover even when disabled
  assert.equal(
    resolveArtistImage({ id: 'ar1', image: 'https://subsonic/cover/1' }, imagesMap, false),
    'https://subsonic/cover/1'
  )

  // Injects external image when enabled and server has no image
  assert.equal(
    resolveArtistImage({ id: 'ar2', image: undefined }, imagesMap, true),
    'https://cdn/ar2.jpg'
  )

  // Stops injecting external image when disabled
  assert.equal(
    resolveArtistImage({ id: 'ar2', image: undefined }, imagesMap, false),
    undefined
  )
})

test('parseRetryAfterMs parses delta-seconds, HTTP dates and invalid headers', function() {
  var now = Date.UTC(2026, 11, 7, 12, 0, 0)

  assert.equal(parseRetryAfterMs(null, now), null)
  assert.equal(parseRetryAfterMs('', now), null)
  assert.equal(parseRetryAfterMs('invalid', now), null)
  assert.equal(parseRetryAfterMs('5', now), 5000)
  assert.equal(parseRetryAfterMs(' 2.5 ', now), 2500)
  assert.equal(parseRetryAfterMs('Mon, 07 Dec 2026 12:00:10 GMT', now), 10000)
  assert.equal(parseRetryAfterMs('Mon, 07 Dec 2026 11:59:50 GMT', now), 0)
})

test('computeBackoffMs honors Retry-After and falls back to capped exponential backoff', function() {
  var now = Date.UTC(2026, 11, 7, 12, 0, 0)

  assert.equal(computeBackoffMs(1, '4', now), 4000)
  assert.equal(computeBackoffMs(1, '120', now), 30000)
  assert.equal(computeBackoffMs(1, null, now), 2000)
  assert.equal(computeBackoffMs(2, null, now), 4000)
  assert.equal(computeBackoffMs(3, null, now), 8000)
  assert.equal(computeBackoffMs(6, null, now), 30000)
})

test('shouldRevalidateCachedImage enforces 7-day TTL via Date header or memory map', function() {
  var now = Date.UTC(2026, 11, 7, 12, 0, 0)
  var twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toUTCString()
  var eightDaysAgo = new Date(now - 8 * 24 * 60 * 60 * 1000).toUTCString()

  // Fresh Date header (< 7 days) -> skip revalidation
  assert.equal(shouldRevalidateCachedImage(twoDaysAgo, null, now), false)

  // Stale Date header (>= 7 days) -> revalidate
  assert.equal(shouldRevalidateCachedImage(eightDaysAgo, null, now), true)

  // Recently checked in memory (< 7 days) -> skip even if Date header is missing
  assert.equal(shouldRevalidateCachedImage(null, now - 1000, now), false)

  // Missing Date header and never checked -> allow initial check
  assert.equal(shouldRevalidateCachedImage(null, null, now), true)

  // Expired in-memory check (>= 7 days) -> revalidate
  assert.equal(
    shouldRevalidateCachedImage(null, now - DEFAULT_IMAGE_REVALIDATE_TTL_MS, now),
    true
  )
})

test('withCoverArtSize upgrades Subsonic size parameter and preserves external URLs', function() {
  assert.equal(
    withCoverArtSize('https://nav.example/rest/getCoverArt?id=123&size=300', 1000),
    'https://nav.example/rest/getCoverArt?id=123&size=1000'
  )
  assert.equal(
    withCoverArtSize('https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg', 1000),
    'https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg'
  )
  assert.equal(withCoverArtSize(null, 1000), null)
})

test('pickArtistHeroImage uses artist.image or falls back to most recent album cover', function() {
  assert.equal(
    pickArtistHeroImage({
      image: 'https://nav.example/rest/getCoverArt?id=ar1&size=300',
      albums: [{ year: 2020, image: 'https://nav.example/rest/getCoverArt?id=al1&size=300' }]
    }, 1000),
    'https://nav.example/rest/getCoverArt?id=ar1&size=1000'
  )

  assert.equal(
    pickArtistHeroImage({
      image: null,
      albums: [
        { year: 1998, image: 'https://nav.example/rest/getCoverArt?id=old&size=300' },
        { year: 2022, image: 'https://nav.example/rest/getCoverArt?id=new&size=300' },
        { year: 2024, image: undefined }
      ]
    }, 1000),
    'https://nav.example/rest/getCoverArt?id=new&size=1000'
  )

  assert.equal(pickArtistHeroImage({ image: null, albums: [] }, 1000), null)
  assert.equal(pickArtistHeroImage(null, 1000), null)
})

test('withCacheBuster appends or replaces _cb query parameter cleanly', function() {
  assert.equal(
    withCacheBuster('https://nav.example/rest/getCoverArt?id=al1&size=300', 12345),
    'https://nav.example/rest/getCoverArt?id=al1&size=300&_cb=12345'
  )
  assert.equal(
    withCacheBuster('https://nav.example/rest/getCoverArt?id=al1&_cb=111&size=300', 222),
    'https://nav.example/rest/getCoverArt?id=al1&size=300&_cb=222'
  )
  assert.equal(withCacheBuster(null, 123), null)
})

test('refreshAlbumCover updates image and invalidates cache on success', async function() {
  var invalidated = []
  var fetchedUrl = null
  var playerStore = {
    track: { id: 't1', albumId: 'al1', image: 'https://nav/rest/getCoverArt?id=al1&size=300' },
    queue: [
      { id: 't1', albumId: 'al1', image: 'https://nav/rest/getCoverArt?id=al1&size=300' },
      { id: 't2', albumId: 'al2', image: 'https://nav/rest/getCoverArt?id=al2&size=300' }
    ]
  }

  var updated = await refreshAlbumCover({
    albumId: 'al1',
    api: {
      refreshAlbumDetails: async function() {
        return {
          id: 'al1',
          coverArt: 'cov-1',
          image: 'https://nav/rest/getCoverArt?id=cov-1&size=300',
          tracks: [{ id: 't1', image: 'https://nav/rest/getCoverArt?id=cov-1&size=300' }]
        }
      }
    },
    cacheStore: {
      invalidateCoverArtCache: async function(ids) {
        invalidated = ids
      }
    },
    playerStore: playerStore,
    fetchFn: async function(url) {
      fetchedUrl = url
      return { ok: true, status: 200 }
    }
  })

  assert.ok(fetchedUrl.includes('_cb='))
  assert.deepEqual(invalidated, ['al1', 'cov-1'])
  assert.equal(updated.image, fetchedUrl)
  assert.equal(updated.tracks[0].image, fetchedUrl)
  assert.equal(playerStore.track.image, fetchedUrl)
  assert.equal(playerStore.queue[0].image, fetchedUrl)
  assert.equal(playerStore.queue[1].image, 'https://nav/rest/getCoverArt?id=al2&size=300')
})

test('refreshAlbumCover preserves cached cover when API or image fetch fails', async function() {
  var invalidated = false
  var originalImg = 'https://nav/rest/getCoverArt?id=al1&size=300'
  var playerStore = {
    track: { id: 't1', albumId: 'al1', image: originalImg },
    queue: [{ id: 't1', albumId: 'al1', image: originalImg }]
  }

  await assert.rejects(function() {
    return refreshAlbumCover({
      albumId: 'al1',
      api: {
        refreshAlbumDetails: async function() {
          throw new Error('Offline')
        }
      },
      cacheStore: {
        invalidateCoverArtCache: async function() {
          invalidated = true
        }
      },
      playerStore: playerStore,
      fetchFn: async function() {
        return { ok: true, status: 200 }
      }
    })
  })

  assert.equal(invalidated, false)
  assert.equal(playerStore.track.image, originalImg)
  assert.equal(playerStore.queue[0].image, originalImg)

  await assert.rejects(function() {
    return refreshAlbumCover({
      albumId: 'al1',
      api: {
        refreshAlbumDetails: async function() {
          return { id: 'al1', image: originalImg, tracks: [] }
        }
      },
      cacheStore: {
        invalidateCoverArtCache: async function() {
          invalidated = true
        }
      },
      playerStore: playerStore,
      fetchFn: async function() {
        return { ok: false, status: 503 }
      }
    })
  })

  assert.equal(invalidated, false)
  assert.equal(playerStore.track.image, originalImg)
})

test('coverSearch parses iTunes and Cover Art Archive responses and isolates failures', async function() {
  assert.equal(
    upgradeItunesArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'),
    'https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg'
  )

  var itunesParsed = parseItunesResults({
    results: [
      {
        collectionId: 99,
        collectionName: 'Acústico MTV',
        artistName: 'Legião Urbana',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'
      }
    ]
  })
  assert.equal(itunesParsed.length, 1)
  assert.equal(itunesParsed[0].source, 'itunes')
  assert.equal(itunesParsed[0].imageUrl, 'https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg')

  var caaPicked = pickCoverArtArchiveImage({
    images: [
      { front: false, image: 'https://caa/back.jpg', thumbnails: { '500': 'https://caa/back-500.jpg' } },
      { front: true, image: 'https://caa/front.jpg', thumbnails: { '500': 'https://caa/front-500.jpg', '1200': 'https://caa/front-1200.jpg' } }
    ]
  })
  assert.deepEqual(caaPicked, {
    thumbUrl: 'https://caa/front-500.jpg',
    imageUrl: 'https://caa/front-1200.jpg'
  })

  // Simulate MusicBrainz failing (503) while iTunes succeeds
  var searchRes = await searchExternalCovers('Legião Urbana', async function(url) {
    if (url.includes('itunes.apple.com')) {
      return {
        ok: true,
        status: 200,
        json: async function() {
          return {
            results: [
              {
                collectionId: 1,
                collectionName: 'Dois',
                artistName: 'Legião Urbana',
                artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'
              }
            ]
          }
        }
      }
    }

    return { ok: false, status: 503 }
  })

  assert.equal(searchRes.candidates.length, 1)
  assert.equal(searchRes.candidates[0].source, 'itunes')
  assert.equal(searchRes.errors.length, 1)
})

test('coverOverrides and applyCustomCover / resetAlbumCoverOverride persist and sync player state', async function() {
  var storeMap = new Map()
  var mockStorage = {
    getItem: function(k) { return storeMap.has(k) ? storeMap.get(k) : null },
    setItem: function(k, v) { storeMap.set(k, String(v)) }
  }

  setCoverOverride({ albumId: 'al1', coverArt: 'cov1', url: 'https://itunes/600x600bb.jpg' }, mockStorage)
  assert.equal(getCoverOverride({ albumId: 'al1' }, mockStorage), 'https://itunes/600x600bb.jpg')
  assert.equal(getCoverOverride({ coverArt: 'cov1' }, mockStorage), 'https://itunes/600x600bb.jpg')

  var playerStore = {
    track: { id: 't1', albumId: 'al1', image: 'https://subsonic/old' },
    queue: [{ id: 't1', albumId: 'al1', image: 'https://subsonic/old' }]
  }
  var invalidated = []
  var applied = await applyCustomCover({
    album: { id: 'al1', coverArt: 'cov1', image: 'https://subsonic/old', tracks: [{ id: 't1', image: 'https://subsonic/old' }] },
    imageUrl: 'https://caa/front-1200.jpg',
    cacheStore: {
      invalidateCoverArtCache: async function(ids) { invalidated = ids }
    },
    playerStore: playerStore,
    storage: mockStorage
  })

  assert.deepEqual(invalidated, ['al1', 'cov1'])
  assert.equal(applied.image, 'https://caa/front-1200.jpg')
  assert.equal(applied.tracks[0].image, 'https://caa/front-1200.jpg')
  assert.equal(playerStore.track.image, 'https://caa/front-1200.jpg')
  assert.equal(playerStore.queue[0].image, 'https://caa/front-1200.jpg')
  assert.equal(getCoverOverride({ albumId: 'al1' }, mockStorage), 'https://caa/front-1200.jpg')

  var restored = await resetAlbumCoverOverride({
    albumId: 'al1',
    coverArt: 'cov1',
    api: {
      refreshAlbumDetails: async function() {
        return {
          id: 'al1',
          coverArt: 'cov1',
          image: 'https://subsonic/rest/getCoverArt?id=cov1&size=300',
          tracks: [{ id: 't1', image: 'https://subsonic/rest/getCoverArt?id=cov1&size=300' }]
        }
      }
    },
    cacheStore: {
      invalidateCoverArtCache: async function() {}
    },
    playerStore: playerStore,
    storage: mockStorage
  })

  assert.equal(getCoverOverride({ albumId: 'al1' }, mockStorage), null)
  assert.ok(restored.image.includes('https://subsonic/rest/getCoverArt?id=cov1&size=300'))
  assert.ok(restored.image.includes('_cb='))
  assert.equal(playerStore.track.image, restored.image)
  assert.equal(playerStore.queue[0].image, restored.image)

  removeCoverOverride({ albumId: 'al1' }, mockStorage)
  assert.equal(getCoverOverride({ albumId: 'al1' }, mockStorage), null)
})

test('resetAlbumCoverOverride falls back to getAlbumDetails when offline', async function() {
  var storeMap = new Map()
  var mockStorage = {
    getItem: function(k) { return storeMap.has(k) ? storeMap.get(k) : null },
    setItem: function(k, v) { storeMap.set(k, String(v)) }
  }

  setCoverOverride({ albumId: 'al1', coverArt: 'cov1', url: 'https://itunes/600x600bb.jpg' }, mockStorage)

  var playerStore = {
    track: { id: 't1', albumId: 'al1', image: 'https://itunes/600x600bb.jpg' },
    queue: [{ id: 't1', albumId: 'al1', image: 'https://itunes/600x600bb.jpg' }]
  }

  var restored = await resetAlbumCoverOverride({
    albumId: 'al1',
    coverArt: 'cov1',
    api: {
      refreshAlbumDetails: async function() {
        throw new Error('Offline')
      },
      getAlbumDetails: async function() {
        return {
          id: 'al1',
          coverArt: 'cov1',
          image: 'https://subsonic/rest/getCoverArt?id=cov1&size=300',
          tracks: [{ id: 't1', image: 'https://subsonic/rest/getCoverArt?id=cov1&size=300' }]
        }
      }
    },
    cacheStore: {
      invalidateCoverArtCache: async function() {}
    },
    playerStore: playerStore,
    storage: mockStorage
  })

  assert.equal(getCoverOverride({ albumId: 'al1' }, mockStorage), null)
  assert.ok(restored.image.includes('https://subsonic/rest/getCoverArt?id=cov1&size=300'))
  assert.equal(playerStore.track.image, restored.image)
  assert.equal(playerStore.queue[0].image, restored.image)
})

test('artist coverOverrides, applyArtistCustomCover and resetArtistCoverOverride work offline', async function() {
  var storeMap = new Map()
  var mockStorage = {
    getItem: function(k) { return storeMap.has(k) ? storeMap.get(k) : null },
    setItem: function(k, v) { storeMap.set(k, String(v)) }
  }

  // Isolate artist overrides from album overrides with the same ID
  setCoverOverride({ albumId: 'same-id', url: 'https://album/cover.jpg' }, mockStorage)
  setArtistCoverOverride('same-id', 'https://artist/photo.jpg', mockStorage)
  assert.equal(getCoverOverride({ albumId: 'same-id' }, mockStorage), 'https://album/cover.jpg')
  assert.equal(getArtistCoverOverride('same-id', mockStorage), 'https://artist/photo.jpg')

  var clearedCache = false
  var invalidated = []
  var applied = await applyArtistCustomCover({
    artist: { id: 'ar1', name: 'Legião Urbana', coverArt: 'ar-cov', image: 'https://subsonic/ar1' },
    imageUrl: 'https://itunes/600x600bb.jpg',
    api: { clearArtistsCache: function() { clearedCache = true } },
    cacheStore: { invalidateCoverArtCache: async function(ids) { invalidated = ids } },
    storage: mockStorage
  })

  assert.equal(clearedCache, true)
  assert.deepEqual(invalidated, ['ar1', 'ar-cov'])
  assert.equal(applied.image, 'https://itunes/600x600bb.jpg')
  assert.equal(getArtistCoverOverride('ar1', mockStorage), 'https://itunes/600x600bb.jpg')

  var restored = await resetArtistCoverOverride({
    artistId: 'ar1',
    coverArt: 'ar-cov',
    api: {
      clearArtistsCache: function() {},
      refreshArtistDetails: async function() {
        throw new Error('Offline')
      },
      getArtistDetails: async function() {
        return {
          id: 'ar1',
          name: 'Legião Urbana',
          image: 'https://subsonic/rest/getCoverArt?id=ar-cov&size=300'
        }
      }
    },
    cacheStore: { invalidateCoverArtCache: async function() {} },
    storage: mockStorage
  })

  assert.equal(getArtistCoverOverride('ar1', mockStorage), null)
  assert.ok(restored.image.includes('https://subsonic/rest/getCoverArt?id=ar-cov&size=300'))
  assert.ok(restored.image.includes('_cb='))

  removeArtistCoverOverride('same-id', mockStorage)
  assert.equal(getArtistCoverOverride('same-id', mockStorage), null)
  assert.equal(getCoverOverride({ albumId: 'same-id' }, mockStorage), 'https://album/cover.jpg')
})

test('ensureHttpsUrl upgrades public http URLs and preserves private/local hosts', function() {
  assert.equal(
    ensureHttpsUrl('http://coverartarchive.org/release/abc/front-500.jpg'),
    'https://coverartarchive.org/release/abc/front-500.jpg'
  )
  assert.equal(ensureHttpsUrl('http://127.0.0.1:4533/rest/getCoverArt'), 'http://127.0.0.1:4533/rest/getCoverArt')
  assert.equal(ensureHttpsUrl('http://100.87.165.32:4533/rest/getCoverArt'), 'http://100.87.165.32:4533/rest/getCoverArt')

  var caaPicked = pickCoverArtArchiveImage({
    images: [
      {
        front: true,
        image: 'http://coverartarchive.org/release/1/front.jpg',
        thumbnails: { '500': 'http://coverartarchive.org/release/1/front-500.jpg' }
      }
    ]
  })
  assert.equal(caaPicked.thumbUrl, 'https://coverartarchive.org/release/1/front-500.jpg')
  assert.equal(caaPicked.imageUrl, 'https://coverartarchive.org/release/1/front-500.jpg')
})

test('searchCoverArtArchive skips releases marked front:false without fetching CAA', async function() {
  clearMusicBrainzCache()
  var caaCalls = []

  var results = await searchCoverArtArchive('Skippable Query', async function(url) {
    if (url.includes('musicbrainz.org')) {
      return {
        ok: true,
        status: 200,
        json: async function() {
          return {
            releases: [
              { id: 'rel-no-art', title: 'No Art', 'cover-art-archive': { artwork: false, front: false } },
              { id: 'rel-with-art', title: 'Has Art', 'cover-art-archive': { artwork: true, front: true } }
            ]
          }
        }
      }
    }

    caaCalls.push(url)
    return {
      ok: true,
      status: 200,
      json: async function() {
        return {
          images: [{ front: true, image: 'http://coverartarchive.org/release/rel-with-art/front.jpg' }]
        }
      }
    }
  })

  assert.deepEqual(caaCalls, ['https://coverartarchive.org/release/rel-with-art'])
  assert.equal(results.length, 1)
  assert.equal(results[0].imageUrl, 'https://coverartarchive.org/release/rel-with-art/front.jpg')
})

test('mbFetchJson retries once on 503 and caches successful responses', async function() {
  clearMusicBrainzCache()
  var attempts = 0

  var data = await mbFetchJson('https://musicbrainz.org/ws/2/artist/?query=test&fmt=json', async function() {
    attempts += 1

    if (attempts === 1) {
      return { ok: false, status: 503, statusText: 'Service Unavailable' }
    }

    return {
      ok: true,
      status: 200,
      json: async function() { return { artists: [{ id: 'a1' }] } }
    }
  })

  assert.equal(attempts, 2)
  assert.equal(data.artists[0].id, 'a1')

  // Second call hits in-memory cache (attempts stays 2)
  var cached = await mbFetchJson('https://musicbrainz.org/ws/2/artist/?query=test&fmt=json', async function() {
    attempts += 1
    return { ok: true, status: 200, json: async function() { return {} } }
  })
  assert.equal(attempts, 2)
  assert.equal(cached.artists[0].id, 'a1')
})

test('buildCoverFlowWindow returns centered up-to-5 window and handles empty/edge queues', function() {
  assert.deepEqual(buildCoverFlowWindow([], 0), [])
  assert.deepEqual(buildCoverFlowWindow([{ id: '1' }], -1), [])

  var tracks = [
    { id: 't0' },
    { id: 't1' },
    { id: 't2' },
    { id: 't3' },
    { id: 't4' },
    { id: 't5' }
  ]

  // Centered at index 2 -> 0..4
  var mid = buildCoverFlowWindow(tracks, 2, 2)
  assert.equal(mid.length, 5)
  assert.deepEqual(mid.map(function(x) { return x.index }), [0, 1, 2, 3, 4])
  assert.equal(mid[2].isActive, true)
  assert.equal(mid[1].isNear, true)
  assert.equal(mid[0].isNear, false)

  // At start (index 0) -> 0..2
  var start = buildCoverFlowWindow(tracks, 0, 2)
  assert.deepEqual(start.map(function(x) { return x.index }), [0, 1, 2])
  assert.equal(start[0].isActive, true)
})

test('searchPlaylistHelpers extractTrackIds, filterPlaylistsByName and suggestPlaylistName', function() {
  assert.deepEqual(extractTrackIds(null), [])
  assert.deepEqual(extractTrackIds([{ id: 't1' }, { id: '' }, {}, { id: 't2' }]), ['t1', 't2'])

  var playlists = [
    { id: 'p2', name: 'Viagem de Carro' },
    { id: 'p1', name: 'Flashback 80s' },
    { id: 'p3', name: 'Rock Nacional' }
  ]

  assert.deepEqual(
    filterPlaylistsByName(playlists, '').map(function(p) { return p.id }),
    ['p1', 'p3', 'p2']
  )
  assert.deepEqual(
    filterPlaylistsByName(playlists, 'flash').map(function(p) { return p.id }),
    ['p1']
  )
  assert.deepEqual(filterPlaylistsByName(null, 'flash'), [])

  assert.equal(suggestPlaylistName('  flashback  '), 'Flashback')
  assert.equal(suggestPlaylistName('   '), '')
})

test('isIosWebKit and shouldBypassWebAudio bypass Web Audio on iOS without active effects', function() {
  assert.equal(isIosWebKit({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }), true)
  assert.equal(isIosWebKit({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }), true)
  assert.equal(isIosWebKit({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64', maxTouchPoints: 0 }), false)

  assert.equal(shouldBypassWebAudio({ isIos: true, replayGainMode: 0, stereoWidthEnabled: false }), true)
  assert.equal(shouldBypassWebAudio({ isIos: true, replayGainMode: 0, stereoWidthEnabled: false, crossfadeEnabled: true }), true)
  assert.equal(shouldBypassWebAudio({ isIos: true, replayGainMode: 1, stereoWidthEnabled: true }), true)
  assert.equal(shouldBypassWebAudio({ isIos: false, replayGainMode: 0, stereoWidthEnabled: false }), false)
})

test('createAudioContextRecovery resumes on interrupted/suspended and visibilitychange', async function() {
  var listeners = {}
  var resumeCalls = 0
  var active = true
  var fakeDoc = {
    visibilityState: 'hidden',
    addEventListener: function(name, fn) { listeners[name] = fn },
    removeEventListener: function(name, fn) {
      if (listeners[name] === fn) delete listeners[name]
    }
  }
  var fakeContext = {
    state: 'running',
    resume: async function() {
      resumeCalls += 1
      if (resumeCalls === 2) {
        throw new Error('NotAllowedError')
      }
      fakeContext.state = 'running'
    }
  }

  var recovery = createAudioContextRecovery({
    getContext: function() { return fakeContext },
    shouldResume: function() { return active },
    doc: fakeDoc
  })

  recovery.attachContext(fakeContext)

  fakeContext.state = 'interrupted'
  fakeContext.onstatechange()
  await Promise.resolve()
  assert.equal(resumeCalls, 1)

  // Second resume throws (e.g. gesture required) -> handled gracefully without throwing
  fakeContext.state = 'suspended'
  fakeDoc.visibilityState = 'visible'
  listeners.visibilitychange()
  await Promise.resolve()
  assert.equal(resumeCalls, 2)

  // When paused intentionally, do not resume
  active = false
  fakeContext.state = 'suspended'
  fakeContext.onstatechange()
  await Promise.resolve()
  assert.equal(resumeCalls, 2)

  recovery.cleanup()
  assert.equal(listeners.visibilitychange, undefined)
})

test('createStallRetryController retries preserving currentTime and cancels on stop/pause', function() {
  var timers = []
  var cleared = []
  var loadedCount = 0
  var playedCount = 0
  var maxRetriesCalled = 0
  var active = true

  var fakeAudio = {
    currentTime: 42.5,
    src: '',
    listeners: {},
    addEventListener: function(name, fn) { fakeAudio.listeners[name] = fn },
    removeEventListener: function(name, fn) { delete fakeAudio.listeners[name] },
    load: function() {
      loadedCount += 1
      fakeAudio.currentTime = 0
      if (fakeAudio.listeners.loadedmetadata) {
        fakeAudio.listeners.loadedmetadata()
      }
    },
    play: function() {
      playedCount += 1
      return Promise.resolve()
    }
  }

  var controller = createStallRetryController({
    audio: fakeAudio,
    streamUrl: 'https://navidrome.example/rest/stream?id=1',
    isActive: function() { return active },
    onMaxRetries: function() { maxRetriesCalled += 1 },
    maxRetries: 2,
    baseDelayMs: 500,
    setTimer: function(fn, delay) {
      var id = timers.length + 1
      timers.push({ id: id, fn: fn, delay: delay })
      return id
    },
    clearTimer: function(id) {
      cleared.push(id)
    }
  })

  assert.equal(computeStreamRetryDelayMs(1, 500), 500)
  assert.equal(computeStreamRetryDelayMs(2, 500), 1000)

  // First stall schedules retry #1
  assert.equal(controller.scheduleRetry({ type: 'stalled' }), true)
  assert.equal(timers.length, 1)
  assert.equal(timers[0].delay, 500)

  // Fire timer #1 -> reloads stream and restores currentTime 42.5
  timers[0].fn()
  assert.equal(loadedCount, 1)
  assert.equal(playedCount, 1)
  assert.equal(fakeAudio.currentTime, 42.5)

  // Second stall schedules retry #2 and cancel clears it
  assert.equal(controller.scheduleRetry({ type: 'stalled' }), true)
  assert.equal(timers.length, 2)
  assert.equal(timers[1].delay, 1000)
  controller.cancel()
  assert.deepEqual(cleared, [2])

  // Exceeding maxRetries triggers onMaxRetries
  assert.equal(controller.scheduleRetry({ type: 'stalled' }), false)
  assert.equal(maxRetriesCalled, 1)

  // Reset restores retry budget
  controller.reset()
  assert.equal(controller.getRetryCount(), 0)
  assert.equal(controller.scheduleRetry({ type: 'stalled' }), true)
})

test('MEDIA_ERR_NETWORK onerror delegates to scheduleRetry and notifies onerror only once at maxRetries', function() {
  var onErrorCalls = 0
  var fakeAudio = {
    error: { code: 2 },
    currentTime: 10,
    load: function() {},
    play: function() { return Promise.resolve() }
  }
  var controller = createStallRetryController({
    audio: fakeAudio,
    streamUrl: 'https://navidrome.example/rest/stream?id=2',
    isActive: function() { return true },
    onMaxRetries: function() { onErrorCalls += 1 },
    maxRetries: 0
  })

  function handleAudioError(event) {
    if (fakeAudio.error && fakeAudio.error.code === 2) {
      controller.scheduleRetry(event)
      return
    }
    onErrorCalls += 1
  }

  handleAudioError({ type: 'error' })
  assert.equal(onErrorCalls, 1)
})

test('direct mode skips AudioContext creation on resume', async function() {
  var contextCreated = false
  var isDirect = shouldBypassWebAudio({ isIos: true, replayGainMode: 0, stereoWidthEnabled: false })
  assert.equal(isDirect, true)

  async function resumeWithDirectGuard(useDirect, getAudioContext) {
    if (useDirect) {
      return
    }
    await getAudioContext().resume()
  }

  await resumeWithDirectGuard(isDirect, function() {
    contextCreated = true
    return { resume: async function() {} }
  })

  assert.equal(contextCreated, false)
})

test('iOS skips microphone permission request and gesture listeners', async function() {
  var listenersAdded = 0
  var getUserMediaCalls = 0

  async function runEnsureMicAccess(nav) {
    if (isIosWebKit(nav)) {
      return
    }
    listenersAdded += 1
    getUserMediaCalls += 1
  }

  await runEnsureMicAccess({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' })
  await runEnsureMicAccess({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 })
  assert.equal(listenersAdded, 0)
  assert.equal(getUserMediaCalls, 0)

  await runEnsureMicAccess({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64', maxTouchPoints: 0 })
  assert.equal(listenersAdded, 1)
  assert.equal(getUserMediaCalls, 1)
})

test('crossfade settings clamp between 1 and 12 with default 6s', function() {
  assert.equal(clampCrossfadeDuration(undefined), 6)
  assert.equal(clampCrossfadeDuration(0), 6)
  assert.equal(clampCrossfadeDuration(-3), 6)
  assert.equal(clampCrossfadeDuration(0.4), 1)
  assert.equal(clampCrossfadeDuration(7.6), 8)
  assert.equal(clampCrossfadeDuration(25), 12)

  var storeMap = new Map()
  var fakeStorage = {
    getItem: function(k) { return storeMap.has(k) ? storeMap.get(k) : null }
  }
  assert.deepEqual(loadCrossfadeSettings(fakeStorage), { enabled: false, duration: 6 })

  storeMap.set('player.crossfadeEnabled', 'true')
  storeMap.set('player.crossfadeDuration', '99')
  assert.deepEqual(loadCrossfadeSettings(fakeStorage), { enabled: true, duration: 12 })
})

test('shouldTriggerCrossfade respects duration, transition, playing and track length', function() {
  assert.equal(shouldTriggerCrossfade({
    enabled: false,
    durationSec: 6,
    trackDuration: 180,
    currentTime: 175,
    hasNext: true,
    inTransition: false,
    isPlaying: true
  }), false)

  assert.equal(shouldTriggerCrossfade({
    enabled: true,
    durationSec: 6,
    trackDuration: 7,
    currentTime: 2,
    hasNext: true,
    inTransition: false,
    isPlaying: true
  }), false)

  assert.equal(shouldTriggerCrossfade({
    enabled: true,
    durationSec: 6,
    trackDuration: 180,
    currentTime: 170,
    hasNext: true,
    inTransition: false,
    isPlaying: true
  }), false)

  assert.equal(shouldTriggerCrossfade({
    enabled: true,
    durationSec: 6,
    trackDuration: 180,
    currentTime: 174.5,
    hasNext: true,
    inTransition: false,
    isPlaying: true
  }), true)

  assert.equal(shouldTriggerCrossfade({
    enabled: true,
    durationSec: 6,
    trackDuration: 180,
    currentTime: 175,
    hasNext: true,
    inTransition: true,
    isPlaying: true
  }), false)

  // repeatMode === 'one' must not advance to next track via crossfade
  var repeatOne = true
  var repeatAllOrQueue = true
  assert.equal(shouldTriggerCrossfade({
    enabled: true,
    durationSec: 6,
    trackDuration: 180,
    currentTime: 175,
    hasNext: !repeatOne && repeatAllOrQueue,
    inTransition: false,
    isPlaying: true
  }), false)
})

test('createDirectVolumeRamp interpolates volume and cancels cleanly', function() {
  var volumes = []
  var cleared = []
  var tickFn = null
  var completed = false

  var ramp = createDirectVolumeRamp({
    from: 0,
    to: 0.8,
    durationSec: 0.2,
    setVolume: function(v) { volumes.push(Number(v.toFixed(2))) },
    setTimer: function(fn) { tickFn = fn; return 77 },
    clearTimer: function(id) { cleared.push(id) },
    onComplete: function() { completed = true }
  })

  assert.equal(volumes[0], 0)
  tickFn()
  assert.ok(volumes[1] > 0 && volumes[1] < 0.8)

  ramp.cancel()
  assert.deepEqual(cleared, [77])
  tickFn()
  assert.equal(completed, false)
})

test('createCrossfadeCoordinator waits for incoming playing event and cancels cleanly', function() {
  var fadeInCalls = []
  var fadeOutCalls = []
  var completed = 0
  var timerFn = null
  var cleared = []

  var coordinator = createCrossfadeCoordinator({
    durationSec: 6,
    startFadeIn: function(d) { fadeInCalls.push(d) },
    startFadeOut: function(d) { fadeOutCalls.push(d) },
    onComplete: function() { completed += 1 },
    setTimer: function(fn) { timerFn = fn; return 42 },
    clearTimer: function(id) { cleared.push(id) }
  })

  // Before incoming playing fires, neither fade has started
  assert.equal(coordinator.hasStarted(), false)
  assert.equal(fadeInCalls.length, 0)
  assert.equal(fadeOutCalls.length, 0)

  // First onIncomingPlaying starts both fades and schedules completion
  assert.equal(coordinator.onIncomingPlaying(), true)
  assert.equal(coordinator.hasStarted(), true)
  assert.deepEqual(fadeInCalls, [6])
  assert.deepEqual(fadeOutCalls, [6])

  // Duplicate playing event is ignored
  assert.equal(coordinator.onIncomingPlaying(), false)

  // Cancelling clears timer and prevents onComplete
  coordinator.cancel()
  assert.deepEqual(cleared, [42])
  timerFn()
  assert.equal(completed, 0)
})

test('createCoverArtQueue caps concurrency, deduplicates in-flight URLs and retries 429', async function() {
  var active = 0
  var maxObserved = 0
  var fetchCalls = 0
  var queue = createCoverArtQueue({
    maxConcurrent: 3,
    delayMs: 0,
    maxRetries: 1,
    baseBackoffMs: 1,
    sleepFn: function() { return Promise.resolve() }
  })

  // 1) Fire 8 distinct requests simultaneously -> max concurrent never exceeds 3
  var tasks = []
  for (var i = 0; i < 8; i++) {
    (function(idx) {
      tasks.push(queue.enqueue('https://navidrome/rest/getCoverArt?id=' + idx, async function() {
        active += 1
        if (active > maxObserved) {
          maxObserved = active
        }
        await new Promise(function(resolve) { setTimeout(resolve, 10) })
        active -= 1
        return { ok: true, status: 200, id: idx }
      }))
    })(i)
  }

  var results = await Promise.all(tasks)
  assert.equal(results.length, 8)
  assert.ok(maxObserved <= 3, 'Expected maxObserved <= 3, got ' + maxObserved)

  // 2) Duplicate concurrent key shares a single fetch and retries 429 once
  var sharedResults = await Promise.all([
    queue.enqueue('https://navidrome/rest/getCoverArt?id=dup', async function() {
      fetchCalls += 1
      if (fetchCalls === 1) {
        return { ok: false, status: 429 }
      }
      return { ok: true, status: 200 }
    }),
    queue.enqueue('https://navidrome/rest/getCoverArt?id=dup', async function() {
      fetchCalls += 1
      return { ok: true, status: 200 }
    })
  ])

  assert.equal(fetchCalls, 2) // 1 initial 429 + 1 retry
  assert.equal(sharedResults[0].status, 200)
  assert.equal(sharedResults[1].status, 200)
})

test('extractPaletteFromPixels extracts vibrant colors and falls back safely', function() {
  assert.deepEqual(extractPaletteFromPixels(null), DEFAULT_AURORA_PALETTE)
  assert.deepEqual(extractPaletteFromPixels([]), DEFAULT_AURORA_PALETTE)

  // All-black pixels -> fallback palette
  var blackPixels = new Uint8ClampedArray([0, 0, 0, 255, 5, 5, 5, 255])
  assert.deepEqual(extractPaletteFromPixels(blackPixels), DEFAULT_AURORA_PALETTE)

  // Distinct vibrant pixels -> extracts 3 hex colors starting with dominant
  var pixels = new Uint8ClampedArray([
    0, 220, 255, 255,
    0, 220, 255, 255,
    0, 220, 255, 255,
    240, 60, 150, 255,
    240, 60, 150, 255,
    70, 220, 120, 255
  ])
  var palette = extractPaletteFromPixels(pixels)
  assert.match(palette.c1, /^#[0-9a-f]{6}$/)
  assert.match(palette.c2, /^#[0-9a-f]{6}$/)
  assert.match(palette.c3, /^#[0-9a-f]{6}$/)
  assert.notEqual(palette.c1, palette.c2)
})

test('selectAudioCodec avoids opus on iOS and shouldTriggerPrebuffer uses timeupdate thresholds', function() {
  assert.equal(selectAudioCodec({ isIos: true, canPlayOpus: true, canPlayAac: true }), 'mp3')
  assert.equal(selectAudioCodec({ isIos: false, canPlayOpus: true, canPlayAac: true }), 'opus')
  assert.equal(selectAudioCodec({ isIos: false, canPlayOpus: false, canPlayAac: true }), 'aac')
  assert.equal(selectAudioCodec({ isIos: false, canPlayOpus: false, canPlayAac: false }), 'mp3')

  assert.equal(shouldTriggerPrebuffer({
    currentTime: 5,
    duration: 180,
    hasNextUrl: true,
    alreadyBuffered: false
  }), false)

  assert.equal(shouldTriggerPrebuffer({
    currentTime: 10,
    duration: 180,
    hasNextUrl: true,
    alreadyBuffered: false
  }), true)

  assert.equal(shouldTriggerPrebuffer({
    currentTime: 3,
    duration: 30,
    hasNextUrl: true,
    alreadyBuffered: false
  }), true)

  assert.equal(shouldTriggerPrebuffer({
    currentTime: 25,
    duration: 180,
    hasNextUrl: true,
    alreadyBuffered: true
  }), false)
})

test('createMemoryPrebuffer buffers blob URL, aborts stale fetches, safely revokes and falls back on error', async function() {
  var revoked = []
  var aborted = 0
  var blobCounter = 0

  function FakeAbortController() {
    var self = this
    this.signal = { aborted: false }
    this.abort = function() {
      self.signal.aborted = true
      aborted += 1
    }
  }

  var prebuffer = createMemoryPrebuffer({
    AbortControllerClass: FakeAbortController,
    createObjectURL: function() {
      blobCounter += 1
      return 'blob:track-' + blobCounter
    },
    revokeObjectURL: function(url) {
      revoked.push(url)
    },
    fetchFn: async function(url, opts) {
      if (url.indexOf('fail') !== -1) {
        return { ok: false, status: 500 }
      }
      if (url.indexOf('slow') !== -1) {
        await new Promise(function(resolve) { setTimeout(resolve, 25) })
        if (opts && opts.signal && opts.signal.aborted) {
          throw new Error('AbortError')
        }
      }
      return {
        ok: true,
        blob: async function() { return { size: 123 } }
      }
    }
  })

  // 1) Error response -> silent null fallback
  assert.equal(await prebuffer.preload('https://navidrome/rest/stream?id=fail'), null)

  // 2) Preload slow URL, then abort by preloading a new URL
  var pSlow = prebuffer.preload('https://navidrome/rest/stream?id=slow')
  var pFast = prebuffer.preload('https://navidrome/rest/stream?id=2')
  var slowRes = await pSlow
  var fastRes = await pFast

  assert.equal(slowRes, null)
  assert.equal(aborted, 1)
  assert.equal(fastRes, 'blob:track-1')
  assert.equal(prebuffer.hasBuffered('https://navidrome/rest/stream?id=2'), true)

  // 3) Consume delivers blob URL synchronously and protects active src from premature revocation
  var consumed = prebuffer.consume('https://navidrome/rest/stream?id=2')
  assert.equal(consumed, 'blob:track-1')
  prebuffer.clear(true)
  assert.deepEqual(revoked, [])

  // Moving active src to another track revokes the previous blob URL safely
  prebuffer.markActiveSrc('https://navidrome/rest/stream?id=3')
  assert.deepEqual(revoked, ['blob:track-1'])
})

test('resolveSwitchCrossfadeDuration returns 0 on iOS and configured or 2s on desktop', function() {
  assert.equal(resolveSwitchCrossfadeDuration({
    isIos: true,
    crossfadeEnabled: true,
    crossfadeDuration: 6,
    defaultSwitchSec: 2
  }), 0)

  assert.equal(resolveSwitchCrossfadeDuration({
    isIos: false,
    crossfadeEnabled: true,
    crossfadeDuration: 5,
    defaultSwitchSec: 2
  }), 5)

  assert.equal(resolveSwitchCrossfadeDuration({
    isIos: false,
    crossfadeEnabled: false,
    crossfadeDuration: 5,
    defaultSwitchSec: 2
  }), 2)
})

test('runPrebufferedSwitch buffers before committing, cancels superseded clicks, and falls back gracefully', async function() {
  var currentToken = 0
  var committed = []
  var cancelledCount = 0
  var resolvers = []

  function makeOpts(label, opts) {
    var o = opts || {}
    return {
      nextToken: function() {
        currentToken += 1
        return currentToken
      },
      isCurrentToken: function(t) {
        return t === currentToken
      },
      isPlaying: o.isPlaying !== undefined ? o.isPlaying : true,
      hasCurrentTrack: o.hasCurrentTrack !== undefined ? o.hasCurrentTrack : true,
      targetUrl: 'https://navidrome/rest/stream?id=' + label,
      prebufferFn: o.prebufferFn || function() {
        return new Promise(function(resolve) {
          resolvers.push({ label: label, resolve: resolve })
        })
      },
      cancelPrebufferFn: function() {
        cancelledCount += 1
      },
      getCrossfadeDuration: function() {
        return o.crossfade !== undefined ? o.crossfade : 2
      },
      commitAndLoad: async function(loadOptions) {
        committed.push({ label: label, loadOptions: loadOptions })
      }
    }
  }

  // 1) Rapid double switch while playing: first must NOT commit before buffer, and is cancelled by second
  var p1 = runPrebufferedSwitch(makeOpts('album-a', { crossfade: 4 }))
  assert.equal(committed.length, 0)

  var p2 = runPrebufferedSwitch(makeOpts('album-b', { crossfade: 4 }))
  assert.equal(committed.length, 0)

  resolvers[0].resolve('blob:a')
  resolvers[1].resolve('blob:b')
  var res1 = await p1
  var res2 = await p2

  assert.equal(res1, false)
  assert.equal(res2, true)
  assert.deepEqual(committed, [{ label: 'album-b', loadOptions: { fade: false, crossfade: 4 } }])

  // 2) Fallback when prebuffer throws or returns null
  committed = []
  var resErr = await runPrebufferedSwitch(makeOpts('err', {
    crossfade: 0,
    prebufferFn: async function() {
      throw new Error('network')
    }
  }))
  assert.equal(resErr, true)
  assert.deepEqual(committed, [{ label: 'err', loadOptions: { fade: true } }])

  // 3) Immediate load without prebuffer when not playing (cancels any stale prebuffer)
  committed = []
  var prebufferCalled = false
  var resIdle = await runPrebufferedSwitch(makeOpts('idle', {
    isPlaying: false,
    prebufferFn: async function() {
      prebufferCalled = true
      return 'blob:idle'
    }
  }))
  assert.equal(resIdle, true)
  assert.equal(prebufferCalled, false)
  assert.equal(cancelledCount, 1)
  assert.deepEqual(committed, [{ label: 'idle', loadOptions: { fade: true } }])
})

test('runPrebufferedSwitch tracks isBuffering across rapid clicks and errors', async function() {
  var currentToken = 0
  var isBuffering = false
  var resolvers = []

  function makeOpts(opts) {
    var o = opts || {}
    return {
      nextToken: function() {
        currentToken += 1
        return currentToken
      },
      isCurrentToken: function(t) {
        return t === currentToken
      },
      isPlaying: true,
      hasCurrentTrack: true,
      targetUrl: 'https://navidrome/rest/stream?id=x',
      prebufferFn: o.prebufferFn || function() {
        return new Promise(function(resolve) {
          resolvers.push(resolve)
        })
      },
      getCrossfadeDuration: function() {
        return 0
      },
      commitAndLoad: o.commitAndLoad || async function() {},
      onBufferingChange: function(val, token) {
        if (token === currentToken) {
          isBuffering = !!val
        }
      }
    }
  }

  // Rapid clicks: token 1 finishes first, but token 2 is still buffering -> isBuffering stays true
  var p1 = runPrebufferedSwitch(makeOpts())
  assert.equal(isBuffering, true)

  var p2 = runPrebufferedSwitch(makeOpts())
  assert.equal(isBuffering, true)

  resolvers[0](null)
  await p1
  assert.equal(isBuffering, true)

  resolvers[1]('blob:2')
  await p2
  assert.equal(isBuffering, false)

  // Error in prebuffer or commitAndLoad still resets isBuffering to false
  await runPrebufferedSwitch(makeOpts({
    prebufferFn: async function() {
      throw new Error('fail')
    }
  }))
  assert.equal(isBuffering, false)

  await assert.rejects(
    runPrebufferedSwitch(makeOpts({
      prebufferFn: async function() { return 'blob:ok' },
      commitAndLoad: async function() { throw new Error('load fail') }
    })),
    /load fail/
  )
  assert.equal(isBuffering, false)
})

function connectRawWs(port) {
  return new Promise(function(resolve, reject) {
    var ws = new WebSocket('ws://127.0.0.1:' + port + '/ws/connect')
    var messages = []
    var waiters = []

    function notify() {
      while (waiters.length && messages.length) {
        var w = waiters.shift()
        w(messages.shift())
      }
    }

    ws.onopen = function() {
      resolve({
        sendJson: function(obj) {
          ws.send(JSON.stringify(obj))
        },
        nextJson: function() {
          if (messages.length) {
            return Promise.resolve(messages.shift())
          }
          return new Promise(function(res, rej) {
            var timer = setTimeout(function() {
              rej(new Error('Timeout waiting for WS JSON message'))
            }, 2000)
            waiters.push(function(val) {
              clearTimeout(timer)
              res(val)
            })
          })
        },
        close: function() {
          ws.close()
        }
      })
    }

    ws.onmessage = function(event) {
      messages.push(JSON.parse(event.data))
      notify()
    }

    ws.onerror = reject
  })
}

test('connect-relay isolates accounts, broadcasts devices, routes commands and cleans up on close', async function() {
  var relay = createConnectRelayServer({ pingIntervalMs: 0 })
  await new Promise(function(resolve) {
    relay.listen(0, '127.0.0.1', resolve)
  })
  var port = relay.address().port

  var c1 = await connectRawWs(port)
  var c2 = await connectRawWs(port)
  var cOther = await connectRawWs(port)

  try {
    c1.sendJson({
      type: 'register',
      accountKey: 'alice@https://music.example',
      deviceId: 'dev-1',
      deviceName: 'Desktop',
      platform: 'desktop',
      allowRemote: true,
      isPlaying: false
    })
    var msg1 = await c1.nextJson()
    assert.equal(msg1.type, 'devices')
    assert.equal(msg1.devices.length, 1)
    assert.equal(msg1.devices[0].deviceId, 'dev-1')

    c2.sendJson({
      type: 'register',
      accountKey: 'alice@https://music.example',
      deviceId: 'dev-2',
      deviceName: 'iPhone',
      platform: 'ios',
      allowRemote: true,
      isPlaying: true,
      track: { id: 't1', title: 'Esmola' }
    })
    var msg1b = await c1.nextJson()
    var msg2 = await c2.nextJson()
    assert.equal(msg1b.devices.length, 2)
    assert.equal(msg2.devices.length, 2)

    // Different accountKey must stay isolated
    cOther.sendJson({
      type: 'register',
      accountKey: 'bob@https://music.example',
      deviceId: 'dev-bob',
      deviceName: 'Bob Phone',
      platform: 'ios',
      allowRemote: true
    })
    var msgBob = await cOther.nextJson()
    assert.equal(msgBob.devices.length, 1)
    assert.equal(msgBob.devices[0].deviceId, 'dev-bob')

    // Command routing within same accountKey
    c1.sendJson({
      type: 'command',
      targetDeviceId: 'dev-2',
      action: 'seek',
      payload: { time: 42 }
    })
    var cmd = await c2.nextJson()
    assert.equal(cmd.type, 'command')
    assert.equal(cmd.fromDeviceId, 'dev-1')
    assert.equal(cmd.action, 'seek')
    assert.deepEqual(cmd.payload, { time: 42 })

    // allowRemote: false blocks commands to dev-2
    c2.sendJson({
      type: 'state',
      accountKey: 'alice@https://music.example',
      deviceId: 'dev-2',
      deviceName: 'iPhone',
      platform: 'ios',
      allowRemote: false,
      isPlaying: true
    })
    await c1.nextJson()
    await c2.nextJson()
    c1.sendJson({
      type: 'command',
      targetDeviceId: 'dev-2',
      action: 'pause'
    })
    // Send a ping-pong or small delay and verify c2 receives no command
    var blockedTimedOut = false
    await Promise.race([
      c2.nextJson().then(function() {
        assert.fail('Command should be blocked when allowRemote is false')
      }),
      new Promise(function(resolve) {
        setTimeout(function() {
          blockedTimedOut = true
          resolve()
        }, 60)
      })
    ])
    assert.equal(blockedTimedOut, true)

    // Disconnect c2 -> c1 receives updated devices list with only dev-1
    c2.close()
    var afterClose = await c1.nextJson()
    assert.equal(afterClose.type, 'devices')
    assert.equal(afterClose.devices.length, 1)
    assert.equal(afterClose.devices[0].deviceId, 'dev-1')
  } finally {
    c1.close()
    cOther.close()
    if (typeof relay.closeAllConnections === 'function') {
      relay.closeAllConnections()
    }
    await new Promise(function(resolve) {
      relay.close(resolve)
    })
  }
})

test('connectClient handles remote commands, remote target mode and playback transfer', async function() {
  assert.equal(buildAccountKey(' Alice ', 'https://music.example/'), 'alice@https://music.example')
  assert.equal(buildAccountKey('', 'https://music.example'), '')
  assert.equal(detectPlatformInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)').defaultName, 'iPhone')

  var sent = []
  var fakeWs = null
  var storeCalls = []

  var fakePlayerStore = {
    isPlaying: false,
    track: null,
    currentTime: 0,
    duration: 0,
    volume: 1,
    queue: [],
    queueIndex: -1,
    play: async function() { storeCalls.push(['play']) },
    pause: async function() { storeCalls.push(['pause']) },
    playPause: async function(opts) { storeCalls.push(['playPause', opts]) },
    next: async function(_f, _d, opts) { storeCalls.push(['next', opts]) },
    back: async function(opts) { storeCalls.push(['back', opts]) },
    seek: function(t, opts) { storeCalls.push(['seek', t, opts]) },
    setVolume: function(v, opts) { storeCalls.push(['setVolume', v, opts]) },
    playTrackList: async function(tracks, idx, opts) {
      storeCalls.push(['playTrackList', tracks, idx, opts])
    },
    playTrackListIndex: async function(idx, opts) {
      storeCalls.push(['playTrackListIndex', idx, opts])
    }
  }

  var client = createConnectClient({
    wsUrl: 'ws://127.0.0.1:8081/ws/connect',
    createWebSocket: function() {
      fakeWs = {
        readyState: 1,
        send: function(str) {
          sent.push(JSON.parse(str))
        },
        close: function() {
          this.readyState = 3
        }
      }
      return fakeWs
    }
  })

  connectState.enabled = true
  connectState.allowRemote = true
  client.init(fakePlayerStore, { isLoggedIn: true, username: 'alice', server: 'https://nav.local' })
  fakeWs.onopen()

  assert.equal(sent[0].type, 'register')
  assert.equal(sent[0].accountKey, 'alice@https://nav.local')

  // Receive devices list with another device
  client.handleMessage(JSON.stringify({
    type: 'devices',
    devices: [
      {
        deviceId: connectState.deviceId,
        deviceName: 'Desktop',
        platform: 'desktop',
        allowRemote: true
      },
      {
        deviceId: 'iphone-1',
        deviceName: 'iPhone de Thiago',
        platform: 'ios',
        allowRemote: true,
        isPlaying: true,
        currentTime: 84,
        duration: 151,
        track: { id: 't1', title: 'Esmola', url: 'https://nav.local/stream/1' },
        queue: [{ id: 't1', title: 'Esmola', url: 'https://nav.local/stream/1' }],
        queueIndex: 0
      }
    ]
  }))

  // Remote target mode sends command
  client.setRemoteTarget('iphone-1')
  assert.equal(client.activeRemoteDevice.value.deviceId, 'iphone-1')
  client.sendRemoteCommand('next')
  var lastSent = sent[sent.length - 1]
  assert.equal(lastSent.type, 'command')
  assert.equal(lastSent.targetDeviceId, 'iphone-1')
  assert.equal(lastSent.action, 'next')

  // Incoming command executes locally with localOnly: true
  client.handleMessage(JSON.stringify({
    type: 'command',
    fromDeviceId: 'iphone-1',
    action: 'seek',
    payload: { time: 30 }
  }))
  await new Promise(function(resolve) { setTimeout(resolve, 10) })
  assert.deepEqual(storeCalls[0], ['seek', 30, { localOnly: true }])

  // Transfer playback from iphone-1 to local
  storeCalls = []
  sent = []
  var ok = await client.transferFromDevice('iphone-1')
  assert.equal(ok, true)
  assert.equal(connectState.remoteTargetId, null)
  assert.equal(sent[0].type, 'command')
  assert.equal(sent[0].action, 'pause')
  assert.equal(sent[0].targetDeviceId, 'iphone-1')
  assert.equal(storeCalls[0][0], 'playTrackList')
  assert.equal(storeCalls[0][2], 0)
  assert.deepEqual(storeCalls[0][3], { localOnly: true })
  assert.deepEqual(storeCalls[1], ['seek', 84, { localOnly: true }])

  client.disconnect()
})

test('queueActions enqueue album tracks, artist topTracks and single tracks safely', async function() {
  var queued = []
  var fakePlayerStore = {
    addToQueue: function(tracks) {
      queued.push(tracks)
    }
  }

  // 1) Album tracks
  var albumOk = await queueAlbumTracks({
    id: 'alb-1',
    getAlbum: async function(id) {
      return { id: id, tracks: [{ id: 't1' }, { id: 't2' }] }
    },
    playerStore: fakePlayerStore
  })
  assert.equal(albumOk, true)
  assert.deepEqual(queued[0], [{ id: 't1' }, { id: 't2' }])

  var albumEmpty = await queueAlbumTracks({
    id: 'alb-empty',
    getAlbum: async function() { return { id: 'alb-empty', tracks: [] } },
    playerStore: fakePlayerStore
  })
  assert.equal(albumEmpty, false)

  // 2) Artist top tracks
  var artistOk = await queueArtistTopTracks({
    id: 'art-1',
    getArtistDetails: async function(id) {
      return { id: id, topTracks: [{ id: 'top-1' }, { id: 'top-2' }] }
    },
    playerStore: fakePlayerStore
  })
  assert.equal(artistOk, true)
  assert.deepEqual(queued[1], [{ id: 'top-1' }, { id: 'top-2' }])

  var artistEmpty = await queueArtistTopTracks({
    id: 'art-empty',
    getArtistDetails: async function() { return { id: 'art-empty', topTracks: [] } },
    playerStore: fakePlayerStore
  })
  assert.equal(artistEmpty, false)

  // 3) Single track (skips unavailable)
  assert.equal(queueSingleTrack({ track: { id: 't3' }, playerStore: fakePlayerStore }), true)
  assert.deepEqual(queued[2], [{ id: 't3' }])
  assert.equal(
    queueSingleTrack({ track: { id: 't4', isUnavailable: true }, playerStore: fakePlayerStore }),
    false
  )
  assert.equal(queued.length, 3)
})

test('queueSearch helpers enqueue albums, artist topTracks and tracks for SearchResult headers', async function() {
  var queued = []
  var fakePlayerStore = {
    addToQueue: function(tracks) {
      queued.push(tracks)
    }
  }

  // 1) Search albums header
  var albumsOk = await queueSearchAlbums({
    albums: [{ id: 'a1' }, { id: 'a2' }],
    getAlbumDetails: async function(id) {
      return { id: id, tracks: [{ id: id + '-t1' }] }
    },
    playerStore: fakePlayerStore
  })
  assert.equal(albumsOk, true)
  assert.deepEqual(queued[0], [{ id: 'a1-t1' }, { id: 'a2-t1' }])

  // 2) Search artists header (topTracks)
  var artistsOk = await queueSearchArtists({
    artists: [{ id: 'ar1' }, { id: 'ar2' }],
    getArtistDetails: async function(id) {
      return { id: id, topTracks: [{ id: id + '-top' }] }
    },
    playerStore: fakePlayerStore
  })
  assert.equal(artistsOk, true)
  assert.deepEqual(queued[1], [{ id: 'ar1-top' }, { id: 'ar2-top' }])

  // 3) Search tracks header (skips unavailable)
  var tracksOk = queueSearchTracks({
    tracks: [{ id: 'tr1' }, { id: 'tr2', isUnavailable: true }, { id: 'tr3' }],
    playerStore: fakePlayerStore
  })
  assert.equal(tracksOk, true)
  assert.deepEqual(queued[2], [{ id: 'tr1' }, { id: 'tr3' }])

  // 4) Empty lists and partial/total failures are isolated
  assert.equal(await queueSearchAlbums({
    albums: [],
    getAlbumDetails: async function() { throw new Error('should not run') },
    playerStore: fakePlayerStore
  }), false)

  assert.equal(await queueSearchAlbums({
    albums: [{ id: 'ok' }, { id: 'fail' }],
    getAlbumDetails: async function(id) {
      if (id === 'fail') {
        throw new Error('network')
      }
      return { id: id, tracks: [{ id: 'ok-t1' }] }
    },
    playerStore: fakePlayerStore
  }), true)
  assert.deepEqual(queued[3], [{ id: 'ok-t1' }])

  assert.equal(await queueSearchArtists({
    artists: [{ id: 'fail-all' }],
    getArtistDetails: async function() {
      throw new Error('network')
    },
    playerStore: fakePlayerStore
  }), false)
})

test('shuffleUpcomingQueue preserves played and current tracks and only shuffles upcoming ones', function() {
  var tracks = [
    { id: 't0' },
    { id: 't1' },
    { id: 't2' },
    { id: 't3' },
    { id: 't4' },
    { id: 't5' }
  ]

  // Mid-queue: indices 0, 1 (played) and 2 (current) stay identical; 3..5 are shuffled
  var res = shuffleUpcomingQueue(tracks, 2)
  assert.deepEqual(res.slice(0, 3), [{ id: 't0' }, { id: 't1' }, { id: 't2' }])
  assert.deepEqual(
    res.slice(3).map(function(t) { return t.id }).sort(),
    ['t3', 't4', 't5']
  )

  // Empty queue
  assert.deepEqual(shuffleUpcomingQueue([], 0), [])

  // queueIndex === -1: shuffles entire queue without throwing
  var resNeg = shuffleUpcomingQueue(tracks, -1)
  assert.deepEqual(
    resNeg.map(function(t) { return t.id }).sort(),
    ['t0', 't1', 't2', 't3', 't4', 't5']
  )

  // queueIndex at last track or beyond: order stays identical
  assert.deepEqual(shuffleUpcomingQueue(tracks, 5), tracks)
  assert.deepEqual(shuffleUpcomingQueue([{ id: 'only' }], 0), [{ id: 'only' }])
})

test('computeVirtualRange handles > 200 tracks scrolling past 200 and back to index 0', function() {
  var total = 260
  var rowHeight = 48
  var viewportHeight = 600
  var containerTop = 300

  // Scroll near track 195 (195 * 48 = 9360)
  var near195 = computeVirtualRange({
    totalItems: total,
    columns: 1,
    rowHeight: rowHeight,
    containerTopDocument: containerTop,
    scrollY: containerTop + 195 * rowHeight,
    viewportHeight: viewportHeight,
    overscanRows: 8,
    threshold: 60
  })
  assert.equal(near195.startIndex, 187)
  assert.ok(near195.endIndex > 200)

  // Scroll past 220 (must advance, not stay stuck at 190-200)
  var near230 = computeVirtualRange({
    totalItems: total,
    columns: 1,
    rowHeight: rowHeight,
    containerTopDocument: containerTop,
    scrollY: containerTop + 230 * rowHeight,
    viewportHeight: viewportHeight,
    overscanRows: 8,
    threshold: 60
  })
  assert.equal(near230.startIndex, 222)
  assert.ok(near230.endIndex >= 250)

  // Scroll all the way back to the top -> returns to index 0
  var backToTop = computeVirtualRange({
    totalItems: total,
    columns: 1,
    rowHeight: rowHeight,
    containerTopDocument: containerTop,
    scrollY: 0,
    viewportHeight: viewportHeight,
    overscanRows: 8,
    threshold: 60
  })
  assert.equal(backToTop.startIndex, 0)
  assert.equal(backToTop.topPadding, 0)
  assert.ok(backToTop.endIndex > 0)
})

test('useQueueFeedback marks item added and clears after TTL', async function() {
  var feedback = useQueueFeedback(25)
  assert.equal(feedback.addedMap['alb-1'], undefined)

  feedback.markAdded('alb-1')
  assert.equal(feedback.addedMap['alb-1'], true)

  await new Promise(function(resolve) {
    setTimeout(resolve, 45)
  })
  assert.equal(feedback.addedMap['alb-1'], undefined)
})

test('groupAlbumsByYear sorts years descending, groups same-year albums, and puts unknown last', function() {
  assert.deepEqual(groupAlbumsByYear([]), [])
  assert.deepEqual(groupAlbumsByYear(null), [])

  var groups = groupAlbumsByYear([
    { id: 'a1', name: 'Old', year: 2008 },
    { id: 'a2', name: 'NoYear1', year: null },
    { id: 'a3', name: 'New', year: 2024 },
    { id: 'a4', name: 'Old2', year: '2008' },
    { id: 'a5', name: 'Mid', year: 2021 },
    { id: 'a6', name: 'NoYear2', year: 'abc' },
    { id: 'a7', name: 'ZeroYear', year: 0 }
  ])

  assert.equal(groups.length, 4)
  assert.deepEqual(
    groups.map(function(g) { return { key: g.key, label: g.label, ids: g.albums.map(function(a) { return a.id }) } }),
    [
      { key: '2024', label: '2024', ids: ['a3'] },
      { key: '2021', label: '2021', ids: ['a5'] },
      { key: '2008', label: '2008', ids: ['a1', 'a4'] },
      { key: 'unknown', label: 'Unknown year', ids: ['a2', 'a6', 'a7'] }
    ]
  )
})

test('safeCacheKeys and collectPresentUrlsViaMatch handle AbortError Operation too large', async function() {
  var abortErr = new Error("Failed to execute 'keys' on 'Cache': Operation too large.")
  abortErr.name = 'AbortError'

  assert.equal(isCacheTooLargeError(abortErr), true)
  assert.equal(isCacheTooLargeError(new Error('Other')), false)

  var oversizedCache = {
    keys: async function() {
      throw abortErr
    },
    match: async function(url) {
      return url === 'https://example.com/cached.mp3' ? { ok: true } : undefined
    }
  }

  var keysResult = await safeCacheKeys(oversizedCache)
  assert.equal(keysResult, null)

  var present = await collectPresentUrlsViaMatch(oversizedCache, [
    'https://example.com/cached.mp3',
    'https://example.com/missing.mp3'
  ])
  assert.equal(present.has('https://example.com/cached.mp3'), true)
  assert.equal(present.has('https://example.com/missing.mp3'), false)

  var healthyCache = {
    keys: async function() {
      return [{ url: 'https://example.com/1' }]
    }
  }
  var healthyKeys = await safeCacheKeys(healthyCache)
  assert.equal(healthyKeys.length, 1)
})

test('artistAutoExclude persists blocked artists, filters automatic mixes, and preserves manual playback', async function() {
  var origStorage = globalThis.localStorage
  var mem = {}
  globalThis.localStorage = {
    getItem: function(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null },
    setItem: function(k, v) { mem[k] = String(v) },
    removeItem: function(k) { delete mem[k] }
  }

  try {
    refreshExcludedArtistsFromStorage()
    assert.equal(isArtistExcludedFromAuto('art-lp', 'Linkin Park'), false)

    // Toggle on -> persists to localStorage and matches by ID or normalized name
    assert.equal(toggleArtistExcludedFromAuto({ id: 'art-lp', name: 'Linkin Park' }), true)
    refreshExcludedArtistsFromStorage()
    assert.equal(isArtistExcludedFromAuto('art-lp', ''), true)
    assert.equal(isArtistExcludedFromAuto('other-id', '  linkin park  '), true)

    // Automatic radio/mix filters exclude blocked artist tracks/albums/artists
    var tracks = [
      { id: 't1', artistId: 'art-lp', artists: [{ id: 'art-lp', name: 'Linkin Park' }] },
      { id: 't2', artistId: 'art-cp', artists: [{ id: 'art-cp', name: 'Coldplay' }] }
    ]
    assert.deepEqual(
      filterTracksExcludingArtists(tracks).map(function(t) { return t.id }),
      ['t2']
    )

    var albums = [
      { id: 'a1', artists: [{ id: 'art-lp', name: 'Linkin Park' }] },
      { id: 'a2', artists: [{ id: 'art-cp', name: 'Coldplay' }] }
    ]
    assert.deepEqual(
      filterAlbumsExcludingArtists(albums).map(function(a) { return a.id }),
      ['a2']
    )
    assert.deepEqual(
      filterArtistsExcludingArtists([
        { id: 'art-lp', name: 'Linkin Park' },
        { id: 'art-cp', name: 'Coldplay' }
      ]).map(function(a) { return a.id }),
      ['art-cp']
    )

    // Search automatic queue skips blocked artist, while manual queueArtistTopTracks still works
    var queued = []
    var fakePlayerStore = { addToQueue: function(list) { queued.push(list) } }

    await queueSearchArtists({
      artists: [{ id: 'art-lp', name: 'Linkin Park' }, { id: 'art-cp', name: 'Coldplay' }],
      getArtistDetails: async function(id) {
        return { id: id, topTracks: [{ id: id + '-top', artistId: id }] }
      },
      playerStore: fakePlayerStore
    })
    assert.deepEqual(queued[0], [{ id: 'art-cp-top', artistId: 'art-cp' }])

    // Manual action on excluded artist still succeeds
    var manualOk = await queueArtistTopTracks({
      id: 'art-lp',
      getArtistDetails: async function(id) {
        return { id: id, topTracks: [{ id: 'lp-manual', artistId: id }] }
      },
      playerStore: fakePlayerStore
    })
    assert.equal(manualOk, true)
    assert.deepEqual(queued[1], [{ id: 'lp-manual', artistId: 'art-lp' }])

    // Toggle off restores artist
    setArtistExcludedFromAuto({ id: 'art-lp', name: 'Linkin Park' }, false)
    assert.equal(isArtistExcludedFromAuto('art-lp', 'Linkin Park'), false)
  } finally {
    globalThis.localStorage = origStorage
    refreshExcludedArtistsFromStorage()
  }
})

test('computeListeningStats aggregates 7-day window, busiest day, top items and empty state', function() {
  var nowMs = new Date(2026, 11, 22, 15, 0, 0).getTime()

  // Empty state
  var emptyStats = computeListeningStats([], { nowMs: nowMs, days: 7, locale: 'pt-BR' })
  assert.equal(emptyStats.totalPlays, 0)
  assert.equal(emptyStats.averagePerDay, 0)
  assert.equal(emptyStats.busiestDay, null)
  assert.equal(emptyStats.topArtist, null)
  assert.equal(emptyStats.topAlbum, null)
  assert.equal(emptyStats.topTrack, null)
  assert.equal(emptyStats.dailySeries.length, 7)
  assert.equal(emptyStats.dailySeries[0].dateKey, '2026-12-16')
  assert.equal(emptyStats.dailySeries[6].dateKey, '2026-12-22')

  var windowStart = getListeningWindowStart(nowMs, 7)
  assert.equal(windowStart, new Date(2026, 11, 16, 0, 0, 0).getTime())

  var sunMs = new Date(2026, 11, 20, 14, 0, 0).getTime()
  var monMs = new Date(2026, 11, 21, 10, 0, 0).getTime()
  var tueMs = new Date(2026, 11, 22, 9, 0, 0).getTime()
  var oldMs = new Date(2026, 11, 10, 12, 0, 0).getTime()

  var records = [
    // Outside 7-day window (must be ignored)
    {
      playedAt: oldMs,
      trackId: 't-old',
      title: 'Old Song',
      albumId: 'alb-old',
      albumName: 'Old Album',
      artistId: 'art-old',
      artistName: 'Old Artist',
      coverArt: 'cov-old'
    },
    // Sunday (3 plays)
    {
      playedAt: sunMs,
      trackId: 't-1',
      title: 'Break Your Heart',
      albumId: 'alb-1',
      albumName: 'Enfrente',
      artistId: 'art-1',
      artistName: 'CPM 22',
      coverArt: 'cov-1'
    },
    {
      playedAt: sunMs + 1000,
      trackId: 't-1',
      title: 'Break Your Heart',
      albumId: 'alb-1',
      albumName: 'Enfrente',
      artistId: 'art-1',
      artistName: 'CPM 22',
      coverArt: 'cov-1'
    },
    {
      playedAt: sunMs + 2000,
      trackId: 't-2',
      title: 'Um Minuto',
      albumId: 'alb-1',
      albumName: 'Enfrente',
      artistId: 'art-1',
      artistName: 'CPM 22',
      coverArt: 'cov-1'
    },
    // Monday (1 play)
    {
      playedAt: monMs,
      trackId: 't-3',
      title: 'Outra Faixa',
      albumId: 'alb-2',
      albumName: 'Acustico',
      artistId: 'art-2',
      artistName: 'Outra Banda',
      coverArt: 'cov-2'
    },
    // Today (1 play)
    {
      playedAt: tueMs,
      trackId: 't-1',
      title: 'Break Your Heart',
      albumId: 'alb-1',
      albumName: 'Enfrente',
      artistId: 'art-1',
      artistName: 'CPM 22',
      coverArt: 'cov-1'
    }
  ]

  var stats = computeListeningStats(records, { nowMs: nowMs, days: 7, locale: 'pt-BR' })
  assert.equal(stats.totalPlays, 5)
  assert.equal(stats.averagePerDay, 1)
  assert.equal(stats.busiestDay.dateKey, '2026-12-20')
  assert.equal(stats.busiestDay.count, 3)
  assert.equal(stats.busiestDay.label, 'dom.')
  assert.ok(stats.busiestDay.fullDate.indexOf('20') !== -1)

  assert.deepEqual(stats.topArtist, {
    id: 'art-1',
    name: 'CPM 22',
    coverArt: 'cov-1',
    count: 4
  })
  assert.deepEqual(stats.topAlbum, {
    id: 'alb-1',
    name: 'Enfrente',
    coverArt: 'cov-1',
    count: 4
  })
  assert.deepEqual(stats.topTrack, {
    id: 't-1',
    name: 'Break Your Heart',
    coverArt: 'cov-1',
    count: 3
  })

  // Daily series is chronological and sums to totalPlays
  var sum = 0
  for (var i = 0; i < stats.dailySeries.length; i++) {
    sum += stats.dailySeries[i].count
  }
  assert.equal(sum, 5)
  assert.equal(stats.dailySeries[4].count, 3)
  assert.equal(stats.dailySeries[5].count, 1)
  assert.equal(stats.dailySeries[6].count, 1)

  // Smooth chart SVG path builder
  assert.equal(buildSmoothChartPath([]), '')
  var path = buildSmoothChartPath([
    { x: 16, y: 138 },
    { x: 144, y: 40 },
    { x: 272, y: 100 }
  ])
  assert.ok(path.startsWith('M 16.0 138.0 C '))
})

test('radioHistoryFilter excludes tracks played in the last 15 days and falls back safely', function() {
  assert.equal(RADIO_RECENT_PLAY_DAYS, 15)
  assert.equal(RADIO_RECENT_PLAY_WINDOW_MS, 15 * 24 * 60 * 60 * 1000)

  var nowMs = new Date(2026, 11, 22, 12, 0, 0).getTime()
  var sinceMs = nowMs - RADIO_RECENT_PLAY_WINDOW_MS
  var dayMs = 24 * 60 * 60 * 1000

  var history = [
    { trackId: 't-recent-1', playedAt: nowMs - 2 * dayMs },
    { trackId: 't-recent-2', playedAt: sinceMs + 1000 },
    { trackId: 't-old', playedAt: nowMs - 16 * dayMs },
    { trackId: null, playedAt: nowMs },
    null
  ]

  var recentSet = buildRecentlyPlayedTrackIdSet(history, sinceMs)
  assert.equal(recentSet.has('t-recent-1'), true)
  assert.equal(recentSet.has('t-recent-2'), true)
  assert.equal(recentSet.has('t-old'), false)
  assert.equal(recentSet.size, 2)

  var tracks = [
    { id: 't-recent-1', title: 'Recent 1' },
    { id: 't-old', title: 'Old Track' },
    { id: 't-unplayed', title: 'Never Played' }
  ]

  // Excludes recent, keeps old (>15d) and unplayed
  assert.deepEqual(
    filterRecentlyPlayedTracks(tracks, recentSet).map(function(t) { return t.id }),
    ['t-old', 't-unplayed']
  )

  // Fallback when all tracks were recently played
  var allRecent = [
    { id: 't-recent-1', title: 'Recent 1' },
    { id: 't-recent-2', title: 'Recent 2' }
  ]
  assert.deepEqual(
    filterRecentlyPlayedTracks(allRecent, recentSet).map(function(t) { return t.id }),
    ['t-recent-1', 't-recent-2']
  )

  // Empty / invalid inputs
  assert.deepEqual(buildRecentlyPlayedTrackIdSet(null, sinceMs).size, 0)
  assert.deepEqual(filterRecentlyPlayedTracks([], recentSet), [])
  assert.deepEqual(filterRecentlyPlayedTracks(null, recentSet), [])
  assert.equal(filterRecentlyPlayedTracks(tracks, null), tracks)
})

test('selectRadioTracks merges local/server/session history, deduplicates, and prioritizes oldest on fallback', function() {
  clearSessionPlayedTracks()
  var nowMs = new Date(2026, 11, 22, 12, 0, 0).getTime()
  var dayMs = 24 * 60 * 60 * 1000
  var sinceMs = nowMs - RADIO_RECENT_PLAY_WINDOW_MS

  // Local history has t1 played 3 days ago; server history has t2 played 1 day ago (numeric id)
  var localMap = buildRecentlyPlayedMap([
    { trackId: 't1', playedAt: nowMs - 3 * dayMs },
    { trackId: 't-old', playedAt: nowMs - 20 * dayMs }
  ], sinceMs)
  var serverMap = buildRecentlyPlayedMap([
    { trackId: 2, playedAt: nowMs - 1 * dayMs }
  ], sinceMs)

  // Session map immediately records a just-played/skipped track t3
  recordSessionPlayedTrack('t3', nowMs - 5000)
  var sessionMap = getSessionPlayedMap(sinceMs)

  var merged = mergePlayedMaps([localMap, serverMap, sessionMap])
  assert.equal(merged.has('t1'), true)
  assert.equal(merged.has('2'), true)
  assert.equal(merged.has('t3'), true)
  assert.equal(merged.has('t-old'), false)

  // Deduplicates tracks and excludes queue items + recently played tracks
  var pool = [
    { id: 't1', title: 'Played 3d ago' },
    { id: 2, title: 'Played on another device 1d ago' },
    { id: 't3', title: 'Played in current session' },
    { id: 't-queued', title: 'Already in queue' },
    { id: 't-old', title: 'Played 20d ago' },
    { id: 't-new', title: 'Never played' },
    { id: 't-new', title: 'Duplicate never played' }
  ]

  assert.deepEqual(
    deduplicateTracks(pool).map(function(t) { return String(t.id) }),
    ['t1', '2', 't3', 't-queued', 't-old', 't-new']
  )

  var selected = selectRadioTracks(pool, merged, {
    excludeIds: new Set(['t-queued']),
    limit: 50
  })
  assert.deepEqual(
    selected.map(function(t) { return String(t.id) }),
    ['t-old', 't-new']
  )

  // When ALL candidates were played within 15 days, fallback orders oldest playedAt first
  var onlyRecentPool = [
    { id: 't3', title: 'Just now' },
    { id: 2, title: '1d ago' },
    { id: 't1', title: '3d ago' }
  ]
  assert.deepEqual(
    selectRadioTracks(onlyRecentPool, merged, { allowFallback: false }),
    []
  )
  assert.deepEqual(
    selectRadioTracks(onlyRecentPool, merged).map(function(t) { return String(t.id) }),
    ['t1', '2', 't3']
  )

  clearSessionPlayedTracks()
})

test('radio generates at least 100 tracks when sufficient unplayed tracks exist', async function() {
  var fs = await import('node:fs')
  var path = await import('node:path')
  var radioSource = fs.readFileSync(path.resolve('src/player/radio.js'), 'utf8')
  var sizeMatch = radioSource.match(/RADIO_SIZE\s*=\s*(\d+)/)
  assert.ok(sizeMatch, 'RADIO_SIZE should be defined in src/player/radio.js')
  var radioSize = Number(sizeMatch[1])
  assert.ok(radioSize >= 100, 'RADIO_SIZE should be at least 100, got ' + radioSize)

  var fetchMatch = radioSource.match(/RADIO_FETCH_SIZE\s*=\s*Math\.max\(RADIO_SIZE\s*\*\s*(\d+),\s*(\d+)\)/)
  assert.ok(fetchMatch, 'RADIO_FETCH_SIZE should be defined with sufficient headroom')
  var fetchSize = Math.max(radioSize * Number(fetchMatch[1]), Number(fetchMatch[2]))
  assert.ok(fetchSize >= 300, 'RADIO_FETCH_SIZE should be at least 300, got ' + fetchSize)

  // Simulate a 300-track fetch pool where 120 tracks were played in the last 15 days
  // and 180 tracks are unplayed: selection must return at least 100 unplayed tracks.
  var nowMs = Date.now()
  var playedMap = new Map()
  var pool = []
  for (var i = 0; i < 300; i++) {
    var id = 'track-' + i
    pool.push({ id: id, title: 'Track ' + i })
    if (i < 120) {
      playedMap.set(id, nowMs - (i + 1) * 3600 * 1000)
    }
  }

  var selected = selectRadioTracks(pool, playedMap, { limit: radioSize })
  assert.equal(selected.length, radioSize)
  assert.ok(selected.length >= 100)
  for (var j = 0; j < selected.length; j++) {
    assert.equal(playedMap.has(selected[j].id), false)
  }
})

test('theme interface scale helpers return runtime defaults and normalize values', function() {
  assert.deepEqual(INTERFACE_SCALES, [85, 90, 95, 100, 110])
  assert.equal(getDefaultInterfaceScale(true), 90)
  assert.equal(getDefaultInterfaceScale(false), 100)

  assert.equal(normalizeInterfaceScale(85, 100), 85)
  assert.equal(normalizeInterfaceScale('95', 100), 95)
  assert.equal(normalizeInterfaceScale(110, 90), 110)
  assert.equal(normalizeInterfaceScale(77, 90), 90)
  assert.equal(normalizeInterfaceScale(null, 90), 90)
  assert.equal(normalizeInterfaceScale('invalid', 100), 100)
  assert.equal(normalizeInterfaceScale('invalid', 'invalid'), 100)
})

test('updateCheck compares semver, parses GitHub releases and caches checks', async function() {
  assert.deepEqual(parseSemver('v7.4.2'), [7, 4, 2])
  assert.deepEqual(parseSemver('7.5'), [7, 5, 0])
  assert.equal(parseSemver('invalid'), null)

  assert.equal(compareSemver('v7.5.0', '7.4.2'), 1)
  assert.equal(compareSemver('7.4.2', 'v7.4.2'), 0)
  assert.equal(compareSemver('7.4.1', '7.4.2'), -1)
  assert.equal(isNewerVersion('v7.5.0', '7.4.2'), true)
  assert.equal(isNewerVersion('7.4.2', '7.4.2'), false)

  var parsed = parseGithubRelease({
    tag_name: 'v7.5.0',
    name: 'Airdrome v7.5.0',
    body: 'Release notes here',
    html_url: 'https://github.com/camagada/Airdrome/releases/tag/v7.5.0',
    published_at: '2026-12-22T12:00:00Z'
  })
  assert.equal(parsed.version, '7.5.0')
  assert.equal(parsed.tagName, 'v7.5.0')
  assert.equal(parseGithubRelease({}), null)

  var storeMap = {}
  var memStorage = {
    getItem: function(k) { return Object.prototype.hasOwnProperty.call(storeMap, k) ? storeMap[k] : null },
    setItem: function(k, v) { storeMap[k] = String(v) }
  }
  var fetchCalls = 0
  var fakeFetch = async function() {
    fetchCalls += 1
    return {
      ok: true,
      status: 200,
      json: async function() {
        return {
          tag_name: 'v7.5.0',
          name: 'v7.5.0',
          body: 'Bug fixes',
          html_url: 'https://github.com/camagada/Airdrome/releases/tag/v7.5.0'
        }
      }
    }
  }

  var r1 = await checkForUpdates({
    currentVersion: '7.4.2',
    repo: 'camagada/Airdrome',
    storage: memStorage,
    fetchImpl: fakeFetch,
    nowMs: 1000
  })
  assert.equal(r1.status, 'update-available')
  assert.equal(r1.hasUpdate, true)
  assert.equal(r1.fromCache, false)
  assert.equal(fetchCalls, 1)

  // Within TTL uses cache without calling fetch
  var r2 = await checkForUpdates({
    currentVersion: '7.4.2',
    repo: 'camagada/Airdrome',
    storage: memStorage,
    fetchImpl: fakeFetch,
    nowMs: 2000
  })
  assert.equal(r2.fromCache, true)
  assert.equal(fetchCalls, 1)

  // Force bypasses cache
  var r3 = await checkForUpdates({
    currentVersion: '7.5.0',
    repo: 'camagada/Airdrome',
    force: true,
    storage: memStorage,
    fetchImpl: fakeFetch,
    nowMs: 3000
  })
  assert.equal(r3.fromCache, false)
  assert.equal(r3.status, 'up-to-date')
  assert.equal(fetchCalls, 2)

  // Network error returns error status gracefully
  var rErr = await checkForUpdates({
    currentVersion: '7.4.2',
    force: true,
    storage: memStorage,
    fetchImpl: async function() { throw new Error('offline') }
  })
  assert.equal(rErr.status, 'error')
  assert.equal(rErr.hasUpdate, false)
})

test('audioCleanup cancels stale loadTrack after fadeOut and disposes previous audio immediately', async function() {
  function makeFakeAudio(src) {
    var el = {
      src: src,
      volume: 1,
      paused: false,
      pauseCalls: 0,
      loadCalls: 0,
      removedSrc: false,
      pause: function() { el.paused = true; el.pauseCalls += 1 },
      load: function() { el.loadCalls += 1 },
      removeAttribute: function(attr) {
        if (attr === 'src') {
          el.removedSrc = true
        }
      }
    }
    return el
  }

  // Immediate cleanup pauses, zeroes volume, clears src and calls load()
  var oldAudio = makeFakeAudio('https://example.com/old.mp3')
  cleanupAudioElement(oldAudio)
  assert.equal(oldAudio.pauseCalls, 1)
  assert.equal(oldAudio.volume, 0)
  assert.equal(oldAudio.src, '')
  assert.equal(oldAudio.removedSrc, true)
  assert.equal(oldAudio.loadCalls, 1)

  // releaseAudioPipeline pauses/clears and invokes dispose() on desktop
  var desktopAudio = makeFakeAudio('https://example.com/desktop.mp3')
  var disposedCount = 0
  releaseAudioPipeline({
    audio: desktopAudio,
    dispose: function() {
      disposedCount += 1
      desktopAudio.src = ''
      desktopAudio.load()
    }
  }, false)
  assert.equal(desktopAudio.pauseCalls, 1)
  assert.equal(desktopAudio.volume, 0)
  assert.equal(desktopAudio.removedSrc, true)
  assert.equal(disposedCount, 1)

  // Stale fadeOut is cancelled by changeToken and disposes the stale nextPipeline
  var replaced = []
  var fakeController = {
    changeToken: 1,
    replacePipeline: function(p) {
      replaced.push(p)
    }
  }

  var staleAudio = makeFakeAudio('https://example.com/t2.mp3')
  var staleDisposed = 0
  var stalePipeline = {
    audio: staleAudio,
    dispose: function() { staleDisposed += 1 }
  }

  var releaseFade
  var fadePromise = new Promise(function(resolve) {
    releaseFade = resolve
  })

  var pendingCommit = commitPipelineAfterFade(fakeController, 1, stalePipeline, fadePromise, false)

  // Newer track bumps changeToken while fadeOut is still running
  fakeController.changeToken = 2
  releaseFade()

  var didCommit = await pendingCommit
  assert.equal(didCommit, false)
  assert.equal(replaced.length, 0)
  assert.equal(staleDisposed, 1)
  assert.equal(staleAudio.pauseCalls, 1)
  assert.equal(staleAudio.volume, 0)

  // Current token commits normally
  var activePipeline = { audio: makeFakeAudio('https://example.com/t3.mp3'), dispose: function() {} }
  var didCommitCurrent = await commitPipelineAfterFade(fakeController, 2, activePipeline, null, false)
  assert.equal(didCommitCurrent, true)
  assert.deepEqual(replaced, [activePipeline])

  // shouldCallAudioLoad avoids discarding preloaded buffers and iOS reused pipelines
  assert.equal(shouldCallAudioLoad({ reusingIosPipeline: false, reusedPreloadedBuffer: true, readyState: 3 }), false)
  assert.equal(shouldCallAudioLoad({ reusingIosPipeline: true, reusedPreloadedBuffer: false, readyState: 0 }), false)
  assert.equal(shouldCallAudioLoad({ reusingIosPipeline: false, reusedPreloadedBuffer: true, readyState: 0 }), true)
  assert.equal(shouldCallAudioLoad({ reusingIosPipeline: false, reusedPreloadedBuffer: false, readyState: 0 }), true)

  // restorePipelineGain restores gain from 0 to 1 when crossfade is cancelled
  var cancelledFade = false
  var scheduledValues = []
  var webPipeline = {
    isDirect: false,
    _fadeCancel: { cancel: function() { cancelledFade = true } },
    fadeNode: {
      gain: {
        value: 0,
        cancelScheduledValues: function() { scheduledValues.push('cancel') },
        setValueAtTime: function(v, t) { scheduledValues.push([v, t]) }
      }
    }
  }
  restorePipelineGain(webPipeline, 0.8, function() { return 12.5 })
  assert.equal(cancelledFade, true)
  assert.equal(webPipeline.fadeNode.gain.value, 1)
  assert.deepEqual(scheduledValues, ['cancel', [1, 12.5]])

  var directPipeline = {
    isDirect: true,
    audio: { volume: 0 }
  }
  restorePipelineGain(directPipeline, 0.75)
  assert.equal(directPipeline.audio.volume, 0.75)
})

test('regression: shouldZeroFadeInOnPlay and cancelCrossfadeTransition prevent gain stuck at 0', function() {
  // Suspended AudioContext must NOT zero fadeIn gain
  assert.equal(shouldZeroFadeInOnPlay({
    contextState: 'suspended',
    crossfadeState: { coordinator: { hasStarted: function() { return false } } }
  }), false)

  // Running AudioContext with unstarted coordinator zeroes gain for fade-in
  assert.equal(shouldZeroFadeInOnPlay({
    contextState: 'running',
    crossfadeState: { coordinator: { hasStarted: function() { return false } } }
  }), true)

  // Already-started coordinator must NOT zero gain
  assert.equal(shouldZeroFadeInOnPlay({
    contextState: 'running',
    crossfadeState: { coordinator: { hasStarted: function() { return true } } }
  }), false)

  // Cancelling crossfade before onIncomingPlaying restores incoming gain to 1 and releases outgoing
  var incomingPipeline = {
    isDirect: false,
    _fadeCancel: null,
    fadeNode: {
      gain: {
        value: 0,
        cancelScheduledValues: function() {},
        setValueAtTime: function() {}
      }
    }
  }
  var outgoingCancelled = false
  var detached = []
  var released = []
  var coordinatorCancelled = false
  var outgoingPipeline = {
    _fadeCancel: { cancel: function() { outgoingCancelled = true } }
  }

  cancelCrossfadeTransition({
    activePipeline: incomingPipeline,
    volume: 0.9,
    getCurrentTime: function() { return 5 },
    crossfadeState: {
      coordinator: { cancel: function() { coordinatorCancelled = true } },
      outgoingPipeline: outgoingPipeline
    },
    detachHandlers: function(p) { detached.push(p) },
    releasePipeline: function(p) { released.push(p) }
  })

  assert.equal(incomingPipeline.fadeNode.gain.value, 1)
  assert.equal(coordinatorCancelled, true)
  assert.equal(outgoingCancelled, true)
  assert.deepEqual(detached, [outgoingPipeline])
  assert.deepEqual(released, [outgoingPipeline])
})

test('regression: detachPipelineEventHandlers clears all audio listeners and cancels stallController', function() {
  var stallCancelled = false
  var stallCtrl = { cancel: function() { stallCancelled = true } }
  var controller = { _stallController: stallCtrl }
  var oldAudio = {
    onended: function() {},
    onerror: function() {},
    onstalled: function() {},
    onpause: function() {},
    onplay: function() {},
    ontimeupdate: function() {},
    ondurationchange: function() {},
    onplaying: function() {},
    onwaiting: function() {},
    onseeked: function() {},
    onloadedmetadata: function() {}
  }

  detachPipelineEventHandlers({ audio: oldAudio, stallController: stallCtrl }, controller)

  assert.equal(stallCancelled, true)
  assert.equal(controller._stallController, null)
  assert.equal(oldAudio.onended, null)
  assert.equal(oldAudio.ontimeupdate, null)
  assert.equal(oldAudio.onwaiting, null)
  assert.equal(oldAudio.onstalled, null)
  assert.equal(oldAudio.onpause, null)
  assert.equal(oldAudio.onplaying, null)
  assert.equal(oldAudio.onerror, null)
})

test('regression: executeSerializedSeek drops superseded and track-changed seeks without concurrent ramps', async function() {
  var releaseFirstFade
  var releaseSecondFade
  var fadeOutCalls = 0
  var fadeInCalls = 0
  var fakeAudio = {
    paused: false,
    currentTime: 10
  }
  var fakeController = {
    changeToken: 1,
    _seekToken: 0,
    fadeTime: 0.3,
    _cancelCrossfade: function() {},
    getActivePipeline: function() { return { audio: fakeAudio } },
    fadeOut: function() {
      fadeOutCalls += 1
      var callIdx = fadeOutCalls
      return new Promise(function(resolve) {
        if (callIdx === 1) {
          releaseFirstFade = resolve
        } else {
          releaseSecondFade = resolve
        }
      })
    },
    fadeIn: async function() {
      fadeInCalls += 1
    }
  }

  // Start two overlapping seeks
  var s1 = executeSerializedSeek(fakeController, 42)
  var s2 = executeSerializedSeek(fakeController, 99)

  // First seek finishes fadeOut after second seek already started -> must abort cleanly
  releaseFirstFade()
  await s1
  assert.equal(fakeAudio.currentTime, 10)
  assert.equal(fadeInCalls, 0)

  // Second seek finishes fadeOut -> sets currentTime=99 and runs fadeIn once
  releaseSecondFade()
  await s2
  assert.equal(fakeAudio.currentTime, 99)
  assert.equal(fadeInCalls, 1)

  // Seek interrupted by track change (changeToken bump) -> must abort cleanly
  var releaseThirdFade
  fakeController.fadeOut = function() {
    return new Promise(function(resolve) { releaseThirdFade = resolve })
  }
  var s3 = executeSerializedSeek(fakeController, 120)
  fakeController.changeToken = 2
  releaseThirdFade()
  await s3
  assert.equal(fakeAudio.currentTime, 99)
  assert.equal(fadeInCalls, 1)
})

test('regression: invalidateWebAudioPipeline prevents reusing disposed audio._webAudioPipeline', function() {
  var stereoEnabled = null
  var audioEl = {}
  var webPipeline = {
    disposed: false,
    volumeNode: { gain: { value: 1 } },
    replayGainNode: { gain: { value: 1 } },
    fadeNode: { gain: { value: 0.2 } },
    stereoWidth: { setEnabled: function(v) { stereoEnabled = v } }
  }
  audioEl._webAudioPipeline = webPipeline

  // Active pipeline is reusable and updates parameters
  var reused = getReusableWebAudioPipeline(audioEl, { volume: 0.6, replayGain: 0.9, stereoWidth: true })
  assert.equal(reused, webPipeline)
  assert.equal(webPipeline.volumeNode.gain.value, 0.6)
  assert.equal(webPipeline.fadeNode.gain.value, 1)
  assert.equal(stereoEnabled, true)

  // After dispose() invalidation, it must not be reused
  invalidateWebAudioPipeline(audioEl, webPipeline)
  assert.equal(webPipeline.disposed, true)
  assert.equal(audioEl._webAudioPipeline, null)
  assert.equal(getReusableWebAudioPipeline(audioEl, { volume: 0.6, replayGain: 0.9, stereoWidth: false }), null)
})

test('regression: createTransitionCoordinator coordinates next/back with prebuffered switch', async function() {
  var coord = createTransitionCoordinator()
  var inTransition = false
  var setInTransition = function(v) { inTransition = v }

  // Start a prebuffered switch, then interrupt it with next() (invalidateSwitch + runTransition)
  var switchToken = coord.nextSwitchToken()
  assert.equal(coord.isSwitchTokenCurrent(switchToken), true)

  var releaseOldTransition
  var oldPromise = coord.runTransition(setInTransition, function() {
    return new Promise(function(resolve) { releaseOldTransition = resolve })
  })
  assert.equal(inTransition, true)

  // Simulate next() starting while old transition and switch are in flight
  coord.invalidateSwitch()
  assert.equal(coord.isSwitchTokenCurrent(switchToken), false)

  var releaseNewTransition
  var newPromise = coord.runTransition(setInTransition, function() {
    return new Promise(function(resolve) { releaseNewTransition = resolve })
  })
  assert.equal(inTransition, true)

  // Old transition resolves first -> must NOT clear inTransition of newer transition
  releaseOldTransition()
  await oldPromise
  assert.equal(inTransition, true)

  // New transition resolves -> clears inTransition
  releaseNewTransition()
  await newPromise
  assert.equal(inTransition, false)
})

test('self-updater validates version, runs build/publish pipeline and performAutoUpdate polls status', async function() {
  assert.equal(normalizeUpdateVersion('7.5.0'), 'v7.5.0')
  assert.equal(normalizeUpdateVersion('v7.5.0'), 'v7.5.0')
  assert.equal(normalizeUpdateVersion('7.5.0; rm -rf /'), null)
  assert.equal(normalizeUpdateVersion(''), null)

  var cmds = []
  var published = []
  var updater = createSelfUpdater({
    repoDir: '/tmp/repo',
    webRoot: '/tmp/web',
    execFn: async function(cmd, args) {
      cmds.push([cmd].concat(args).join(' '))
      if (args[0] === 'rev-parse') {
        return { stdout: cmds.length === 2 ? 'aaa\n' : 'bbb\n', stderr: '' }
      }
      if (args[0] === 'diff') {
        return { stdout: 'src/app/TopNav.vue\n', stderr: '' }
      }
      return { stdout: '', stderr: '' }
    },
    publishFn: async function(repoDir, webRoot) {
      published.push([repoDir, webRoot])
    }
  })

  var invalidRes = updater.startUpdate('bad;cmd')
  assert.equal(invalidRes.ok, false)

  var startRes = updater.startUpdate('7.5.0')
  assert.equal(startRes.ok, true)
  assert.equal(startRes.started, true)

  // Wait for async steps to finish
  await new Promise(function(resolve) { setTimeout(resolve, 30) })
  var finalState = updater.getStatus()
  assert.equal(finalState.status, 'done')
  assert.equal(finalState.percent, 100)
  assert.equal(finalState.targetVersion, 'v7.5.0')
  assert.deepEqual(published, [['/tmp/repo', '/tmp/web']])
  assert.ok(cmds.includes('git fetch --tags origin'))
  assert.ok(cmds.includes('git pull --ff-only origin master'))
  assert.ok(cmds.includes('npm run build'))

  // performAutoUpdate with 404 fallback to /ws/connect/update and progress polling
  var progressLog = []
  var pollCount = 0
  var cacheCleared = false
  var memStorage = {
    removeItem: function(key) {
      if (key === UPDATE_CACHE_KEY) {
        cacheCleared = true
      }
    }
  }

  var updateRes = await performAutoUpdate({
    version: '7.5.0',
    pollIntervalMs: 5,
    storage: memStorage,
    onProgress: function(p) { progressLog.push(p) },
    fetchImpl: async function(url, init) {
      if (url === '/api/update' && init && init.method === 'POST') {
        return { ok: false, status: 404 }
      }
      if (url === '/ws/connect/update' && init && init.method === 'POST') {
        return {
          ok: true,
          status: 202,
          json: async function() { return { ok: true, started: true } }
        }
      }
      if (url === '/ws/connect/update/status') {
        pollCount += 1
        if (pollCount === 1) {
          return {
            ok: true,
            status: 200,
            json: async function() { return { status: 'updating', percent: 72, label: 'Aplicando arquivos…' } }
          }
        }
        return {
          ok: true,
          status: 200,
          json: async function() { return { status: 'done', percent: 100, label: 'Atualização concluída' } }
        }
      }
      return { ok: false, status: 500 }
    }
  })

  assert.equal(updateRes.ok, true)
  assert.equal(cacheCleared, true)
  assert.ok(progressLog.some(function(p) { return p.percent === 72 }))
  assert.ok(progressLog.some(function(p) { return p.percent === 100 }))
})

test('regression: playHistoryDb and connect-relay persist and isolate play history per accountKey across devices', async function() {
  var db = createPlayHistoryDb(':memory:')
  var relay = createConnectRelayServer({ pingIntervalMs: 0, playHistoryDb: db })
  await new Promise(function(resolve) {
    relay.listen(0, '127.0.0.1', resolve)
  })
  var addr = relay.address()
  var baseHttp = 'http://127.0.0.1:' + addr.port
  var wsUrl = 'ws://127.0.0.1:' + addr.port + '/ws/connect'

  try {
    var ws1 = new WebSocket(wsUrl)
    var ws2 = new WebSocket(wsUrl)
    var wsOther = new WebSocket(wsUrl)

    await Promise.all([
      new Promise(function(r) { ws1.onopen = r }),
      new Promise(function(r) { ws2.onopen = r }),
      new Promise(function(r) { wsOther.onopen = r })
    ])

    var accountA = 'alice@https://music.example'
    var accountB = 'bob@https://music.example'

    var aliceDevicesPromise = new Promise(function(resolve) {
      ws2.onmessage = function(ev) {
        var msg = JSON.parse(ev.data)
        if (msg.type === 'devices' && Array.isArray(msg.devices) && msg.devices.length === 2) {
          resolve(msg.devices)
        }
      }
    })

    ws1.send(JSON.stringify({ type: 'register', accountKey: accountA, deviceId: 'linux-1', deviceName: 'Linux' }))
    ws2.send(JSON.stringify({ type: 'register', accountKey: accountA, deviceId: 'phone-1', deviceName: 'iPhone' }))
    wsOther.send(JSON.stringify({ type: 'register', accountKey: accountB, deviceId: 'bob-1', deviceName: 'Bob' }))

    var aliceDevices = await aliceDevicesPromise
    assert.deepEqual(
      aliceDevices.map(function(d) { return d.deviceId }).sort(),
      ['linux-1', 'phone-1']
    )

    var now = Date.now()
    // Device 1 records two plays (one recent, one old) for Alice, and Bob records one
    ws1.send(JSON.stringify({
      type: 'play',
      accountKey: accountA,
      entry: { playedAt: now - 1000, trackId: 't-new', title: 'New', artistName: 'Artist A', albumName: 'Album A' }
    }))
    ws1.send(JSON.stringify({
      type: 'play',
      accountKey: accountA,
      entry: { playedAt: now - 20 * 86400000, trackId: 't-old', title: 'Old', artistName: 'Artist A', albumName: 'Album A' }
    }))
    wsOther.send(JSON.stringify({
      type: 'play',
      accountKey: accountB,
      entry: { playedAt: now - 500, trackId: 't-bob', title: 'Bob Track', artistName: 'Bob', albumName: 'Bob Album' }
    }))

    await new Promise(function(r) { setTimeout(r, 40) })

    // Device 2 (phone) queries Alice's last 7 days via WS
    var wsHistory = await new Promise(function(resolve) {
      ws2.onmessage = function(ev) {
        var msg = JSON.parse(ev.data)
        if (msg.type === 'playHistory' && msg.requestId === 'req-1') {
          resolve(msg.records)
        }
      }
      ws2.send(JSON.stringify({
        type: 'getPlayHistory',
        requestId: 'req-1',
        accountKey: accountA,
        sinceMs: now - 7 * 86400000
      }))
    })

    assert.equal(wsHistory.length, 1)
    assert.equal(wsHistory[0].trackId, 't-new')

    // HTTP endpoint returns the same isolated per-account records
    var httpRes = await fetch(
      baseHttp + '/ws/connect/play-history?accountKey=' + encodeURIComponent(accountA) +
      '&sinceMs=' + (now - 7 * 86400000)
    )
    var httpJson = await httpRes.json()
    assert.equal(httpJson.ok, true)
    assert.equal(httpJson.records.length, 1)
    assert.equal(httpJson.records[0].trackId, 't-new')

    ws1.close()
    ws2.close()
    wsOther.close()
  } finally {
    await new Promise(function(resolve) { relay.close(resolve) })
    db.close()
  }
})

test('regression: resolveConnectWsUrl avoids tauri.localhost and uses CONNECT_URL / saved PWA origin', function() {
  var storeMap = {}
  var memStorage = {
    getItem: function(k) { return Object.prototype.hasOwnProperty.call(storeMap, k) ? storeMap[k] : null },
    setItem: function(k, v) { storeMap[k] = String(v) }
  }

  // In Tauri without config, never return tauri.localhost
  var tauriWin = {
    __TAURI_INTERNALS__: {},
    location: { protocol: 'http:', host: 'tauri.localhost', hostname: 'tauri.localhost', origin: 'http://tauri.localhost' }
  }
  assert.equal(isNativeShell(tauriWin, tauriWin.location), true)
  assert.equal(resolveConnectWsUrl({ win: tauriWin, loc: tauriWin.location, storage: memStorage }), '')

  // In PWA/web, resolves location.host and persists origin for reuse
  var webWin = {
    location: { protocol: 'https:', host: 'airdrome.example.com', hostname: 'airdrome.example.com', origin: 'https://airdrome.example.com' }
  }
  assert.equal(isNativeShell(webWin, webWin.location), false)
  assert.equal(
    resolveConnectWsUrl({ win: webWin, loc: webWin.location, storage: memStorage }),
    'wss://airdrome.example.com/ws/connect'
  )
  assert.equal(storeMap['connect.serverOrigin'], 'https://airdrome.example.com')

  // Tauri reuses saved origin instead of tauri.localhost
  assert.equal(
    resolveConnectWsUrl({ win: tauriWin, loc: tauriWin.location, storage: memStorage }),
    'wss://airdrome.example.com/ws/connect'
  )

  // window.env.CONNECT_URL takes precedence over saved origin
  var envWin = {
    __TAURI_INTERNALS__: {},
    env: { CONNECT_URL: 'http://192.168.1.50:8080' },
    location: tauriWin.location
  }
  assert.equal(
    resolveConnectWsUrl({ win: envWin, loc: envWin.location, storage: memStorage }),
    'ws://192.168.1.50:8080/ws/connect'
  )
  assert.equal(
    resolveConnectHttpBaseUrl({ win: envWin, loc: envWin.location, storage: memStorage }),
    'http://192.168.1.50:8080/ws/connect'
  )
  assert.equal(normalizeConnectWsUrl('$CONNECT_URL'), '')
})

test('regression: connectClient recordPlay and getPlayHistorySince handle WS, HTTP fallback, timeout fallback and disabled state', async function() {
  var origEnabled = connectState.enabled
  var origAccount = connectState.accountKey
  var sentWs = []
  var httpCalls = []
  var fakeWs = {
    readyState: 1,
    send: function(raw) { sentWs.push(JSON.parse(raw)) },
    close: function() {}
  }

  var client = createConnectClient({
    wsUrl: 'wss://airdrome.example.com/ws/connect',
    historyTimeoutMs: 20,
    createWebSocket: function() { return fakeWs },
    fetchImpl: async function(url, init) {
      httpCalls.push({ url: url, method: (init && init.method) || 'GET', body: init && init.body })
      if (init && init.method === 'POST') {
        return { ok: true, status: 201 }
      }
      if (url.indexOf('offline=1') !== -1) {
        throw new Error('offline')
      }
      return {
        ok: true,
        status: 200,
        json: async function() {
          return { ok: true, records: [{ trackId: 't-http', playedAt: 500 }] }
        }
      }
    }
  })

  try {
    connectState.accountKey = 'alice@https://music.example'

    // 1) Disabled state sends nothing (WS or HTTP)
    connectState.enabled = false
    assert.equal(await client.recordPlay({ trackId: 't-1' }), false)
    assert.equal(await client.getPlayHistorySince(100), null)
    assert.equal(sentWs.length, 0)
    assert.equal(httpCalls.length, 0)

    // 2) Enabled + WS connected: recordPlay and getPlayHistorySince use WS
    connectState.enabled = true
    client.openConnection()
    fakeWs.onopen()
    sentWs.length = 0

    assert.equal(await client.recordPlay({ trackId: 't-ws', playedAt: 200 }), true)
    assert.equal(sentWs[0].type, 'play')
    assert.equal(sentWs[0].entry.trackId, 't-ws')

    var histPromise = client.getPlayHistorySince(100)
    var reqMsg = sentWs[1]
    assert.equal(reqMsg.type, 'getPlayHistory')
    client.handleMessage(JSON.stringify({
      type: 'playHistory',
      requestId: reqMsg.requestId,
      records: [{ trackId: 't-ws', playedAt: 200 }]
    }))
    var wsHist = await histPromise
    assert.deepEqual(wsHist, [{ trackId: 't-ws', playedAt: 200 }])
    assert.equal(httpCalls.length, 0)

    // 3) WS timeout falls back to HTTP GET
    var timeoutHist = await client.getPlayHistorySince(100)
    assert.deepEqual(timeoutHist, [{ trackId: 't-http', playedAt: 500 }])
    assert.equal(httpCalls.length, 1)
    assert.equal(httpCalls[0].method, 'GET')

    // 4) Disconnected falls back to HTTP POST and HTTP GET
    client.disconnect()
    connectState.enabled = true
    connectState.accountKey = 'alice@https://music.example'
    assert.equal(await client.recordPlay({ trackId: 't-off', playedAt: 300 }), true)
    assert.equal(httpCalls[1].method, 'POST')

    // 5) Server offline returns null so ListeningStatsCard can fall back to local IndexedDB
    var offlineClient = createConnectClient({
      wsUrl: 'wss://airdrome.example.com/ws/connect?offline=1',
      fetchImpl: async function() { throw new Error('network down') }
    })
    assert.equal(await offlineClient.getPlayHistorySince(100), null)
  } finally {
    client.disconnect()
    connectState.enabled = origEnabled
    connectState.accountKey = origAccount
  }
})

test('isPwaMode detects standalone, window-controls-overlay, iOS standalone, Android TWA and missing globals', function() {
  var noMatchWin = {
    matchMedia: function() { return { matches: false } },
    navigator: { standalone: false }
  }
  assert.equal(isPwaMode(noMatchWin, { referrer: 'https://airdrome.example.com/' }), false)

  assert.equal(isPwaMode({
    matchMedia: function(q) { return { matches: q === '(display-mode: standalone)' } }
  }, { referrer: '' }), true)

  assert.equal(isPwaMode({
    matchMedia: function(q) { return { matches: q === '(display-mode: window-controls-overlay)' } }
  }, { referrer: '' }), true)

  assert.equal(isPwaMode({
    matchMedia: function() { return { matches: false } },
    navigator: { standalone: true }
  }, { referrer: '' }), true)

  assert.equal(isPwaMode(noMatchWin, { referrer: 'android-app://com.airdrome.twa' }), true)

  // Missing window / document / matchMedia / navigator
  assert.equal(isPwaMode(null, null), false)
  assert.equal(isPwaMode({}, {}), false)
})

test('listeningStats supports 7d, 30d, 1y, all periods and computeExtendedListeningStats', function() {
  assert.equal(normalizeListeningPeriod('30d'), '30d')
  assert.equal(normalizeListeningPeriod('1Y'), '1y')
  assert.equal(normalizeListeningPeriod('ALL'), 'all')
  assert.equal(normalizeListeningPeriod('bad'), '7d')

  var nowMs = new Date(2026, 11, 22, 19, 0, 0).getTime()
  assert.equal(getListeningWindowStart(nowMs, 'all'), 0)

  var dayMs = 24 * 60 * 60 * 1000
  var records = [
    {
      playedAt: new Date(2026, 11, 21, 18, 30, 0).getTime(),
      trackId: 't1',
      title: 'Track 1',
      albumId: 'alb1',
      albumName: 'Album 1',
      artistId: 'art1',
      artistName: 'CPM 22',
      coverArt: 'cov1'
    },
    {
      playedAt: new Date(2026, 11, 21, 19, 10, 0).getTime(),
      trackId: 't1',
      title: 'Track 1',
      albumId: 'alb1',
      albumName: 'Album 1',
      artistId: 'art1',
      artistName: 'CPM 22',
      coverArt: 'cov1'
    },
    {
      playedAt: nowMs - 20 * dayMs,
      trackId: 't2',
      title: 'Track 2',
      albumId: 'alb2',
      albumName: 'Album 2',
      artistId: 'art2',
      artistName: 'Radiohead',
      coverArt: 'cov2'
    },
    {
      playedAt: nowMs - 120 * dayMs,
      trackId: 't3',
      title: 'Track 3',
      albumId: 'alb2',
      albumName: 'Album 2',
      artistId: 'art2',
      artistName: 'Radiohead',
      coverArt: 'cov2'
    },
    {
      playedAt: new Date(2024, 5, 10, 15, 0, 0).getTime(),
      trackId: 't4',
      title: 'Track 4',
      albumId: 'alb3',
      albumName: 'Old Album',
      artistId: 'art3',
      artistName: 'Skank',
      coverArt: 'cov3'
    }
  ]

  var s7 = computeListeningStats(records, { nowMs: nowMs, period: '7d' })
  assert.equal(s7.eyebrow, 'LAST 7 DAYS')
  assert.equal(s7.totalPlays, 2)
  assert.equal(s7.dailySeries.length, 7)

  var s30 = computeListeningStats(records, { nowMs: nowMs, period: '30d' })
  assert.equal(s30.eyebrow, 'LAST 30 DAYS')
  assert.equal(s30.totalPlays, 3)
  assert.equal(s30.dailySeries.length, 6)

  var s1y = computeListeningStats(records, { nowMs: nowMs, period: '1y' })
  assert.equal(s1y.eyebrow, 'LAST 1 YEAR')
  assert.equal(s1y.totalPlays, 4)
  assert.equal(s1y.dailySeries.length, 12)

  var sAll = computeListeningStats(records, { nowMs: nowMs, period: 'all' })
  assert.equal(sAll.eyebrow, 'ALL TIME')
  assert.equal(sAll.totalPlays, 5)
  assert.deepEqual(
    sAll.dailySeries.map(function(b) { return b.label }),
    ['2024', '2025', '2026']
  )

  var catalog = {
    tracksById: {
      t1: { id: 't1', duration: 180 },
      t2: { id: 't2', duration: 240 },
      t3: { id: 't3', duration: 240 },
      t4: { id: 't4', duration: 200 }
    },
    albumsById: {
      alb1: { id: 'alb1', year: 2022, genres: [{ name: 'punk' }] },
      alb2: { id: 'alb2', year: 1997, genres: [{ name: 'rock' }] },
      alb3: { id: 'alb3', year: 1996, genres: [{ name: 'rock' }] }
    },
    playlists: [{ id: 'pl1', name: 'Favorites', tracks: [{ id: 't1' }] }]
  }

  var ext = computeExtendedListeningStats(records, catalog, { nowMs: nowMs, period: 'all' })
  assert.equal(ext.numberOneArtist.name, 'CPM 22')
  assert.equal(ext.numberOneArtist.count, 2)
  assert.equal(ext.topGenre.name, 'rock')
  assert.equal(ext.topDecade.label, '1990s')
  assert.equal(ext.mostPlayedTracks[0].name, 'Track 1')
  assert.equal(ext.topTables.playlists[0].name, 'Favorites')
  assert.equal(ext.topTables.playlists[0].count, 2)

  // Empty state
  var extEmpty = computeExtendedListeningStats([], catalog, { nowMs: nowMs, period: '7d' })
  assert.equal(extEmpty.base.totalPlays, 0)
  assert.equal(extEmpty.numberOneArtist, null)
  assert.equal(extEmpty.topGenre, null)
})

