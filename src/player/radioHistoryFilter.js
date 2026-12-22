// player/radioHistoryFilter.js
//
// Pure helpers for excluding recently played tracks from radio queues.

export var RADIO_RECENT_PLAY_DAYS = 15
export var RADIO_RECENT_PLAY_WINDOW_MS = RADIO_RECENT_PLAY_DAYS * 24 * 60 * 60 * 1000

/**
 * In-memory map of track IDs played during the current app session
 * (`trackId -> playedAtMs`) so rapid radio refills or skipped tracks do not
 * wait on async IndexedDB / WebSocket round-trips.
 */
var sessionPlayedAt = new Map()

/**
 * Record a track ID in the in-memory session played map.
 *
 * @param {string|number} trackId
 * @param {number} [playedAt]
 * @returns {void}
 */
export function recordSessionPlayedTrack(trackId, playedAt) {
  if (trackId == null) {
    return
  }

  var id = String(trackId).trim()

  if (!id) {
    return
  }

  var ts = Number.isFinite(playedAt) ? playedAt : Date.now()
  var prev = sessionPlayedAt.get(id)

  if (prev === undefined || ts > prev) {
    sessionPlayedAt.set(id, ts)
  }
}

/**
 * Return a copy of the session played map filtered by `playedAt >= sinceMs`.
 *
 * @param {number} [sinceMs]
 * @returns {Map<string, number>}
 */
export function getSessionPlayedMap(sinceMs) {
  var result = new Map()
  var hasCutoff = Number.isFinite(sinceMs)

  sessionPlayedAt.forEach(function(ts, id) {
    if (!hasCutoff || ts >= sinceMs) {
      result.set(id, ts)
    }
  })

  return result
}

/**
 * Clear the in-memory session played map (primarily for tests).
 *
 * @returns {void}
 */
export function clearSessionPlayedTracks() {
  sessionPlayedAt.clear()
}

/**
 * Build a Map of `trackId -> latest playedAt` from `playHistory` records,
 * optionally filtering by `playedAt >= sinceMs`.
 *
 * @param {Array<Object>} historyRecords
 * @param {number} [sinceMs]
 * @returns {Map<string, number>}
 */
export function buildRecentlyPlayedMap(historyRecords, sinceMs) {
  var map = new Map()

  if (!Array.isArray(historyRecords) || historyRecords.length === 0) {
    return map
  }

  var hasCutoff = Number.isFinite(sinceMs)

  for (var i = 0; i < historyRecords.length; i++) {
    var rec = historyRecords[i]

    if (!rec || rec.trackId == null) {
      continue
    }

    var ts = Number(rec.playedAt)

    if (!Number.isFinite(ts)) {
      continue
    }

    if (hasCutoff && ts < sinceMs) {
      continue
    }

    var id = String(rec.trackId).trim()

    if (!id) {
      continue
    }

    var prev = map.get(id)

    if (prev === undefined || ts > prev) {
      map.set(id, ts)
    }
  }

  return map
}

/**
 * Merge multiple `Map<string, number>` played-at maps, keeping the latest
 * `playedAt` timestamp for each track ID.
 *
 * @param {Array<Map<string, number>>} maps
 * @returns {Map<string, number>}
 */
export function mergePlayedMaps(maps) {
  var merged = new Map()

  if (!Array.isArray(maps)) {
    return merged
  }

  for (var i = 0; i < maps.length; i++) {
    var m = maps[i]

    if (!m || typeof m.forEach !== 'function') {
      continue
    }

    m.forEach(function(ts, id) {
      if (!Number.isFinite(ts)) {
        return
      }

      var prev = merged.get(id)

      if (prev === undefined || ts > prev) {
        merged.set(id, ts)
      }
    })
  }

  return merged
}

/**
 * Build a Set of track IDs from `playHistory` records, optionally filtering
 * by `playedAt >= sinceMs`.
 *
 * @param {Array<Object>} historyRecords
 * @param {number} [sinceMs]
 * @returns {Set<string>}
 */
export function buildRecentlyPlayedTrackIdSet(historyRecords, sinceMs) {
  var ids = new Set()
  var map = buildRecentlyPlayedMap(historyRecords, sinceMs)

  map.forEach(function(_ts, id) {
    ids.add(id)
  })

  return ids
}

/**
 * Deduplicate tracks by `String(track.id)` while preserving order.
 *
 * @template T
 * @param {T[]} tracks
 * @returns {T[]}
 */
export function deduplicateTracks(tracks) {
  if (!Array.isArray(tracks) || tracks.length === 0) {
    return []
  }

  var seen = new Set()
  var unique = []

  for (var i = 0; i < tracks.length; i++) {
    var track = tracks[i]

    if (!track) {
      continue
    }

    if (track.id == null) {
      unique.push(track)
      continue
    }

    var id = String(track.id).trim()

    if (!id || seen.has(id)) {
      continue
    }

    seen.add(id)
    unique.push(track)
  }

  return unique
}

/**
 * Filter out tracks whose IDs are in `playedTrackIds`.
 * Falls back to the original list if all tracks would be excluded so radios
 * never end up empty.
 *
 * @template T
 * @param {T[]} tracks
 * @param {Set<string>} playedTrackIds
 * @returns {T[]}
 */
export function filterRecentlyPlayedTracks(tracks, playedTrackIds) {
  if (!Array.isArray(tracks)) {
    return []
  }

  if (tracks.length === 0 || !playedTrackIds || typeof playedTrackIds.has !== 'function' || playedTrackIds.size === 0) {
    return tracks
  }

  var filtered = []

  for (var i = 0; i < tracks.length; i++) {
    var track = tracks[i]

    if (!track || track.id == null) {
      filtered.push(track)
      continue
    }

    if (!playedTrackIds.has(String(track.id))) {
      filtered.push(track)
    }
  }

  if (filtered.length === 0) {
    return tracks
  }

  return filtered
}

/**
 * Select radio tracks prioritizing tracks not played within the exclusion
 * window (`playedAtMap`).
 *
 * - Deduplicates by `track.id` and excludes any ID in `excludeIds` (such as
 *   tracks already in the current queue).
 * - When unplayed tracks exist, returns ONLY unplayed tracks (shuffled if
 *   `shuffleFn` is provided), capped to `limit`.
 * - Only when zero unplayed tracks exist and `allowFallback !== false`, falls
 *   back to the remaining tracks ordered by oldest `playedAt` first so the
 *   least-recently-heard tracks play before anything heard recently.
 *
 * @template T
 * @param {T[]} tracks
 * @param {Map<string, number>|Set<string>|null} playedHistory
 * @param {Object} [options]
 * @param {Set<string>} [options.excludeIds]
 * @param {number} [options.limit]
 * @param {Function} [options.shuffleFn]
 * @param {boolean} [options.allowFallback]
 * @returns {T[]}
 */
export function selectRadioTracks(tracks, playedHistory, options) {
  var opts = options || {}
  var excludeIds = opts.excludeIds
  var limit = opts.limit
  var shuffleFn = typeof opts.shuffleFn === 'function' ? opts.shuffleFn : null
  var allowFallback = opts.allowFallback !== false

  var deduped = deduplicateTracks(tracks)
  var candidates = []

  for (var i = 0; i < deduped.length; i++) {
    var track = deduped[i]
    var id = track && track.id != null ? String(track.id).trim() : ''

    if (id && excludeIds && typeof excludeIds.has === 'function' && excludeIds.has(id)) {
      continue
    }

    candidates.push(track)
  }

  if (candidates.length === 0) {
    return []
  }

  var hasMap = playedHistory && typeof playedHistory.get === 'function'
  var hasSet = !hasMap && playedHistory && typeof playedHistory.has === 'function'

  var unplayed = []
  var played = []

  for (var j = 0; j < candidates.length; j++) {
    var candidate = candidates[j]
    var cid = candidate && candidate.id != null ? String(candidate.id).trim() : ''

    if (!cid) {
      unplayed.push(candidate)
      continue
    }

    if (hasMap && playedHistory.has(cid)) {
      played.push({ track: candidate, playedAt: playedHistory.get(cid) })
    } else if (hasSet && playedHistory.has(cid)) {
      played.push({ track: candidate, playedAt: 0 })
    } else {
      unplayed.push(candidate)
    }
  }

  var chosen

  if (unplayed.length > 0) {
    chosen = shuffleFn ? shuffleFn(unplayed) : unplayed
  } else if (allowFallback) {
    played.sort(function(a, b) {
      return a.playedAt - b.playedAt
    })
    chosen = played.map(function(item) {
      return item.track
    })
  } else {
    chosen = []
  }

  if (Number.isFinite(limit) && limit >= 0) {
    return chosen.slice(0, limit)
  }

  return chosen
}
