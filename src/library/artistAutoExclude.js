// artistAutoExclude.js
//
// Persist and query artists excluded from automatic radios, recommendations,
// and automatic queue/search mixes while keeping manual playback unaffected.

import { ref } from 'vue'

var STORAGE_KEY = 'airdrome.excludedAutoArtists'

/**
 * Normalize an artist name for case/whitespace-insensitive matching.
 *
 * @param {string|null|undefined} name
 * @returns {string}
 */
export function normalizeArtistKey(name) {
  return String(name || '').trim().toLowerCase()
}

/**
 * Read excluded artists map from localStorage safely.
 *
 * @returns {Object<string, { id: string, name: string, excludedAt: number }>}
 */
export function loadExcludedArtistsMap() {
  if (typeof localStorage === 'undefined') {
    return {}
  }

  try {
    var raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return {}
    }

    var parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }

    return parsed
  } catch (error) {
    return {}
  }
}

function saveExcludedArtistsMap(map) {
  if (typeof localStorage === 'undefined') {
    return
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch (error) {
    // Ignore quota/storage errors.
  }
}

var excludedMapRef = ref(loadExcludedArtistsMap())

/**
 * Reload reactive state from localStorage (useful in tests).
 *
 * @returns {Object}
 */
export function refreshExcludedArtistsFromStorage() {
  excludedMapRef.value = loadExcludedArtistsMap()
  return excludedMapRef.value
}

/**
 * Build fast lookup sets (IDs and normalized names) from a map.
 *
 * @param {Object} [map]
 * @returns {{ ids: Set<string>, names: Set<string> }}
 */
export function buildExcludedLookup(map) {
  var source = map || excludedMapRef.value || {}
  var ids = new Set()
  var names = new Set()
  var keys = Object.keys(source)

  for (var i = 0; i < keys.length; i++) {
    var entry = source[keys[i]]
    if (!entry) {
      continue
    }

    if (entry.id != null && String(entry.id)) {
      ids.add(String(entry.id))
    } else if (keys[i]) {
      ids.add(String(keys[i]))
    }

    var norm = normalizeArtistKey(entry.name)
    if (norm) {
      names.add(norm)
    }
  }

  return { ids: ids, names: names }
}

/**
 * Check whether an artist is excluded from automatic radios/mixes.
 *
 * @param {string|number|null|undefined} artistId
 * @param {string|null|undefined} [artistName]
 * @param {Object} [map]
 * @returns {boolean}
 */
export function isArtistExcludedFromAuto(artistId, artistName, map) {
  var lookup = buildExcludedLookup(map)

  if (artistId != null && lookup.ids.has(String(artistId))) {
    return true
  }

  var norm = normalizeArtistKey(artistName)
  if (norm && lookup.names.has(norm)) {
    return true
  }

  return false
}

/**
 * Set or unset an artist's exclusion from automatic radios/mixes.
 *
 * @param {Object} artist
 * @param {boolean} excluded
 * @returns {boolean} New excluded state.
 */
export function setArtistExcludedFromAuto(artist, excluded) {
  if (!artist || artist.id == null) {
    return false
  }

  var id = String(artist.id)
  var next = Object.assign({}, excludedMapRef.value)

  if (excluded) {
    next[id] = {
      id: id,
      name: String(artist.name || ''),
      excludedAt: Date.now(),
    }
  } else {
    delete next[id]
  }

  excludedMapRef.value = next
  saveExcludedArtistsMap(next)
  return !!excluded
}

/**
 * Toggle an artist's exclusion state and return the resulting boolean.
 *
 * @param {Object} artist
 * @returns {boolean}
 */
export function toggleArtistExcludedFromAuto(artist) {
  if (!artist || artist.id == null) {
    return false
  }

  var currentlyExcluded = isArtistExcludedFromAuto(artist.id, artist.name)
  return setArtistExcludedFromAuto(artist, !currentlyExcluded)
}

/**
 * Return true if a track or album belongs to an excluded artist.
 *
 * @param {Object|null|undefined} item
 * @param {{ ids: Set<string>, names: Set<string> }} [lookup]
 * @returns {boolean}
 */
export function isMediaFromExcludedArtist(item, lookup) {
  if (!item || typeof item !== 'object') {
    return false
  }

  var activeLookup = lookup || buildExcludedLookup()
  if (activeLookup.ids.size === 0 && activeLookup.names.size === 0) {
    return false
  }

  if (item.artistId != null && activeLookup.ids.has(String(item.artistId))) {
    return true
  }

  var directName = normalizeArtistKey(item.artist)
  if (directName && activeLookup.names.has(directName)) {
    return true
  }

  if (Array.isArray(item.artists)) {
    for (var i = 0; i < item.artists.length; i++) {
      var a = item.artists[i]
      if (!a) {
        continue
      }
      if (a.id != null && activeLookup.ids.has(String(a.id))) {
        return true
      }
      var n = normalizeArtistKey(a.name)
      if (n && activeLookup.names.has(n)) {
        return true
      }
    }
  }

  return false
}

/**
 * Filter out tracks belonging to excluded artists.
 *
 * @param {Array<Object>} tracks
 * @param {Object} [map]
 * @returns {Array<Object>}
 */
export function filterTracksExcludingArtists(tracks, map) {
  if (!Array.isArray(tracks) || tracks.length === 0) {
    return []
  }

  var lookup = buildExcludedLookup(map)
  if (lookup.ids.size === 0 && lookup.names.size === 0) {
    return tracks
  }

  return tracks.filter(function(track) {
    return !isMediaFromExcludedArtist(track, lookup)
  })
}

/**
 * Filter out albums belonging to excluded artists.
 *
 * @param {Array<Object>} albums
 * @param {Object} [map]
 * @returns {Array<Object>}
 */
export function filterAlbumsExcludingArtists(albums, map) {
  if (!Array.isArray(albums) || albums.length === 0) {
    return []
  }

  var lookup = buildExcludedLookup(map)
  if (lookup.ids.size === 0 && lookup.names.size === 0) {
    return albums
  }

  return albums.filter(function(album) {
    return !isMediaFromExcludedArtist(album, lookup)
  })
}

/**
 * Filter out excluded artists from an artist list.
 *
 * @param {Array<Object>} artists
 * @param {Object} [map]
 * @returns {Array<Object>}
 */
export function filterArtistsExcludingArtists(artists, map) {
  if (!Array.isArray(artists) || artists.length === 0) {
    return []
  }

  var lookup = buildExcludedLookup(map)
  if (lookup.ids.size === 0 && lookup.names.size === 0) {
    return artists
  }

  return artists.filter(function(artist) {
    if (!artist) {
      return false
    }
    return !isArtistExcludedFromAuto(artist.id, artist.name, map)
  })
}

export { excludedMapRef }
