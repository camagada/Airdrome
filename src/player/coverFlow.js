// player/coverFlow.js
//
// Pure helper to compute the centered Cover Flow window around the active track.

/**
 * Build up to `radius * 2 + 1` cover entries centered at `activeIndex`.
 *
 * @param {Array<Object>} tracks
 * @param {number} activeIndex
 * @param {number} [radius]
 * @returns {Array<{ index: number, offset: number, isActive: boolean, isNear: boolean, track: Object }>}
 */
export function buildCoverFlowWindow(tracks, activeIndex, radius) {
  if (!Array.isArray(tracks) || !tracks.length) {
    return []
  }

  var r = radius != null ? radius : 2
  var center = Number(activeIndex)

  if (!Number.isFinite(center) || center < 0 || center >= tracks.length) {
    return []
  }

  var items = []

  for (var offset = -r; offset <= r; offset++) {
    var idx = center + offset

    if (idx < 0 || idx >= tracks.length) {
      continue
    }

    items.push({
      index: idx,
      offset: offset,
      isActive: offset === 0,
      isNear: Math.abs(offset) === 1,
      track: tracks[idx]
    })
  }

  return items
}
