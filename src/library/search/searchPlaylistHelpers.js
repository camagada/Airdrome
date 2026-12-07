// Pure helpers for adding search result tracks to playlists

/**
 * Extract valid track IDs from a list of track objects.
 *
 * @param {Array<Object>} tracks
 * @returns {Array<string>}
 */
export function extractTrackIds(tracks) {
  if (!Array.isArray(tracks) || !tracks.length) {
    return []
  }

  var ids = []

  for (var i = 0; i < tracks.length; i++) {
    var track = tracks[i]

    if (track && track.id != null && track.id !== '') {
      ids.push(track.id)
    }
  }

  return ids
}

/**
 * Filter playlists by name (case-insensitive).
 *
 * @param {Array<Object>|null} playlists
 * @param {string} filterText
 * @returns {Array<Object>}
 */
export function filterPlaylistsByName(playlists, filterText) {
  if (!Array.isArray(playlists) || !playlists.length) {
    return []
  }

  var needle = (filterText || '').trim().toLowerCase()
  var result = []

  for (var i = 0; i < playlists.length; i++) {
    var item = playlists[i]

    if (!item || !item.name) {
      continue
    }

    if (!needle || item.name.toLowerCase().indexOf(needle) !== -1) {
      result.push(item)
    }
  }

  result.sort(function(a, b) {
    return a.name.localeCompare(b.name)
  })

  return result
}

/**
 * Build a suggested playlist name from a search query.
 *
 * @param {string} query
 * @returns {string}
 */
export function suggestPlaylistName(query) {
  var trimmed = (query || '').trim()

  if (!trimmed) {
    return ''
  }

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}
