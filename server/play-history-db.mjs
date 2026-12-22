// server/play-history-db.mjs
//
// SQLite persistence for per-account playback history using Node's built-in
// `node:sqlite` module (DatabaseSync).

import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

var DEFAULT_DB_PATH = process.env.PLAY_HISTORY_DB ||
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'play-history.sqlite')

/**
 * Create a SQLite-backed play history store keyed by `accountKey`.
 *
 * @param {string} [dbPath] - File path or `:memory:` for tests.
 * @returns {Object}
 */
export function createPlayHistoryDb(dbPath) {
  var targetPath = dbPath || DEFAULT_DB_PATH
  var db = new DatabaseSync(targetPath)

  db.exec(
    'CREATE TABLE IF NOT EXISTS play_history (' +
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,' +
    '  account_key TEXT NOT NULL,' +
    '  played_at INTEGER NOT NULL,' +
    '  track_id TEXT NOT NULL,' +
    '  title TEXT NOT NULL DEFAULT \'\',' +
    '  album_id TEXT,' +
    '  album_name TEXT NOT NULL DEFAULT \'\',' +
    '  artist_id TEXT,' +
    '  artist_name TEXT NOT NULL DEFAULT \'\',' +
    '  cover_art TEXT' +
    ');' +
    'CREATE INDEX IF NOT EXISTS idx_play_history_account_time ' +
    '  ON play_history (account_key, played_at);'
  )

  var insertStmt = db.prepare(
    'INSERT INTO play_history ' +
    '(account_key, played_at, track_id, title, album_id, album_name, artist_id, artist_name, cover_art) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )

  var selectSinceStmt = db.prepare(
    'SELECT played_at, track_id, title, album_id, album_name, artist_id, artist_name, cover_art ' +
    'FROM play_history ' +
    'WHERE account_key = ? AND played_at >= ? ' +
    'ORDER BY played_at ASC'
  )

  function recordPlayEntry(accountKey, entry) {
    var key = String(accountKey || '').trim()
    if (!key || !entry || !entry.trackId) {
      return null
    }

    var playedAt = Number.isFinite(Number(entry.playedAt)) ? Math.round(Number(entry.playedAt)) : Date.now()
    var trackId = String(entry.trackId)
    var title = entry.title ? String(entry.title) : ''
    var albumId = entry.albumId ? String(entry.albumId) : null
    var albumName = entry.albumName ? String(entry.albumName) : ''
    var artistId = entry.artistId ? String(entry.artistId) : null
    var artistName = entry.artistName ? String(entry.artistName) : ''
    var coverArt = entry.coverArt ? String(entry.coverArt) : null

    insertStmt.run(
      key,
      playedAt,
      trackId,
      title,
      albumId,
      albumName,
      artistId,
      artistName,
      coverArt
    )

    return {
      playedAt: playedAt,
      trackId: trackId,
      title: title,
      albumId: albumId,
      albumName: albumName,
      artistId: artistId,
      artistName: artistName,
      coverArt: coverArt
    }
  }

  function getPlayHistorySince(accountKey, sinceMs) {
    var key = String(accountKey || '').trim()
    if (!key) {
      return []
    }

    var lower = Number.isFinite(Number(sinceMs)) ? Math.round(Number(sinceMs)) : 0
    var rows = selectSinceStmt.all(key, lower)

    return rows.map(function (row) {
      return {
        playedAt: row.played_at,
        trackId: row.track_id,
        title: row.title,
        albumId: row.album_id,
        albumName: row.album_name,
        artistId: row.artist_id,
        artistName: row.artist_name,
        coverArt: row.cover_art
      }
    })
  }

  function close() {
    db.close()
  }

  return {
    recordPlayEntry: recordPlayEntry,
    getPlayHistorySince: getPlayHistorySince,
    close: close
  }
}
