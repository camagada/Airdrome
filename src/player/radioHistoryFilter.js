// player/radioHistoryFilter.js
//
// Pure helpers for excluding recently played tracks from radio queues.

export var RADIO_RECENT_PLAY_DAYS = 15
export var RADIO_RECENT_PLAY_WINDOW_MS = RADIO_RECENT_PLAY_DAYS * 24 * 60 * 60 * 1000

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

  if (!Array.isArray(historyRecords) || historyRecords.length === 0) {
    return ids
  }

  var hasCutoff = Number.isFinite(sinceMs)

  for (var i = 0; i < historyRecords.length; i++) {
    var rec = historyRecords[i]

    if (!rec || rec.trackId == null) {
      continue
    }

    if (hasCutoff && (!Number.isFinite(rec.playedAt) || rec.playedAt < sinceMs)) {
      continue
    }

    var id = String(rec.trackId).trim()

    if (id) {
      ids.add(id)
    }
  }

  return ids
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
