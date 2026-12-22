// discover/listeningStats.js
//
// Pure aggregation helpers for the Cockpit listening statistics card.

var MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * Return local midnight timestamp (ms) for the given timestamp.
 *
 * @param {number} timestampMs
 * @returns {number}
 */
function startOfLocalDay(timestampMs) {
  var d = new Date(timestampMs)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * Build a stable YYYY-MM-DD local date key.
 *
 * @param {Date} date
 * @returns {string}
 */
function formatDateKey(date) {
  var y = date.getFullYear()
  var m = String(date.getMonth() + 1)
  var day = String(date.getDate())

  if (m.length < 2) {
    m = '0' + m
  }

  if (day.length < 2) {
    day = '0' + day
  }

  return y + '-' + m + '-' + day
}

/**
 * Return the inclusive start timestamp (local midnight) for a N-day window ending today.
 *
 * @param {number} [nowMs]
 * @param {number} [days]
 * @returns {number}
 */
export function getListeningWindowStart(nowMs, days) {
  var refMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  var span = Number.isFinite(days) && days > 0 ? Math.floor(days) : 7
  var todayStart = startOfLocalDay(refMs)
  var d = new Date(todayStart)
  d.setDate(d.getDate() - (span - 1))
  return d.getTime()
}

/**
 * Format a short weekday label (e.g. "dom.") and full date string.
 *
 * @param {Date} date
 * @param {string} [locale]
 * @returns {{ label: string, fullDate: string }}
 */
function formatDayLabels(date, locale) {
  var loc = locale || 'pt-BR'
  var shortFmt = new Intl.DateTimeFormat(loc, { weekday: 'short' })
  var fullFmt = new Intl.DateTimeFormat(loc, {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  })

  return {
    label: shortFmt.format(date),
    fullDate: fullFmt.format(date)
  }
}

/**
 * Pick the top item from a list of play records by a key/name extractor.
 *
 * @param {Array<Object>} records
 * @param {function(Object): { key: string, id: string|null, name: string, coverArt: string|null }|null} extract
 * @returns {{ id: string|null, name: string, coverArt: string|null, count: number }|null}
 */
function pickTopItem(records, extract) {
  var map = Object.create(null)
  var best = null

  for (var i = 0; i < records.length; i++) {
    var rec = records[i]
    var info = extract(rec)

    if (!info || !info.key || !info.name) {
      continue
    }

    var entry = map[info.key]

    if (!entry) {
      entry = {
        id: info.id || null,
        name: info.name,
        coverArt: info.coverArt || null,
        count: 0,
        lastPlayedAt: rec.playedAt || 0
      }
      map[info.key] = entry
    }

    entry.count += 1

    if (!entry.coverArt && info.coverArt) {
      entry.coverArt = info.coverArt
    }

    if ((rec.playedAt || 0) > entry.lastPlayedAt) {
      entry.lastPlayedAt = rec.playedAt || 0
    }

    if (
      !best ||
      entry.count > best.count ||
      (entry.count === best.count && entry.lastPlayedAt > best.lastPlayedAt)
    ) {
      best = entry
    }
  }

  if (!best) {
    return null
  }

  return {
    id: best.id,
    name: best.name,
    coverArt: best.coverArt,
    count: best.count
  }
}

/**
 * Compute 7-day listening statistics from `playHistory` records.
 *
 * @param {Array<Object>} records
 * @param {{ nowMs?: number, days?: number, locale?: string }} [options]
 * @returns {{
 *   totalPlays: number,
 *   averagePerDay: number,
 *   busiestDay: { dateKey: string, label: string, fullDate: string, count: number }|null,
 *   topArtist: { id: string|null, name: string, coverArt: string|null, count: number }|null,
 *   topAlbum: { id: string|null, name: string, coverArt: string|null, count: number }|null,
 *   topTrack: { id: string|null, name: string, coverArt: string|null, count: number }|null,
 *   dailySeries: Array<{ dateKey: string, label: string, fullDate: string, count: number }>
 * }}
 */
export function computeListeningStats(records, options) {
  var opts = options || {}
  var nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  var days = Number.isFinite(opts.days) && opts.days > 0 ? Math.floor(opts.days) : 7
  var locale = opts.locale || 'pt-BR'

  var windowStart = getListeningWindowStart(nowMs, days)
  var windowEnd = startOfLocalDay(nowMs) + MS_PER_DAY

  var dailySeries = []
  var dayIndexByKey = Object.create(null)
  var baseDate = new Date(windowStart)

  for (var i = 0; i < days; i++) {
    var d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + i)
    var key = formatDateKey(d)
    var labels = formatDayLabels(d, locale)
    var bucket = {
      dateKey: key,
      label: labels.label,
      fullDate: labels.fullDate,
      count: 0
    }
    dayIndexByKey[key] = i
    dailySeries.push(bucket)
  }

  var list = Array.isArray(records) ? records : []
  var inWindow = []

  for (var j = 0; j < list.length; j++) {
    var rec = list[j]

    if (!rec || !Number.isFinite(rec.playedAt)) {
      continue
    }

    if (rec.playedAt < windowStart || rec.playedAt >= windowEnd) {
      continue
    }

    var recKey = formatDateKey(new Date(rec.playedAt))
    var idx = dayIndexByKey[recKey]

    if (idx === undefined) {
      continue
    }

    dailySeries[idx].count += 1
    inWindow.push(rec)
  }

  var totalPlays = inWindow.length
  var averagePerDay = totalPlays > 0 ? Math.round(totalPlays / days) : 0

  var busiestDay = null

  for (var k = 0; k < dailySeries.length; k++) {
    var dayBucket = dailySeries[k]

    if (dayBucket.count > 0 && (!busiestDay || dayBucket.count >= busiestDay.count)) {
      busiestDay = {
        dateKey: dayBucket.dateKey,
        label: dayBucket.label,
        fullDate: dayBucket.fullDate,
        count: dayBucket.count
      }
    }
  }

  var topArtist = pickTopItem(inWindow, function(r) {
    var name = r.artistName ? String(r.artistName).trim() : ''
    var id = r.artistId ? String(r.artistId) : null
    var key = id || name.toLowerCase()

    if (!key) {
      return null
    }

    return {
      key: key,
      id: id,
      name: name || id,
      coverArt: r.coverArt || r.albumId || null
    }
  })

  var topAlbum = pickTopItem(inWindow, function(r) {
    var name = r.albumName ? String(r.albumName).trim() : ''
    var id = r.albumId ? String(r.albumId) : null
    var key = id || name.toLowerCase()

    if (!key) {
      return null
    }

    return {
      key: key,
      id: id,
      name: name || id,
      coverArt: r.coverArt || id || null
    }
  })

  var topTrack = pickTopItem(inWindow, function(r) {
    var name = r.title ? String(r.title).trim() : ''
    var id = r.trackId ? String(r.trackId) : null
    var key = id || name.toLowerCase()

    if (!key) {
      return null
    }

    return {
      key: key,
      id: id,
      name: name || id,
      coverArt: r.coverArt || r.albumId || null
    }
  })

  return {
    totalPlays: totalPlays,
    averagePerDay: averagePerDay,
    busiestDay: busiestDay,
    topArtist: topArtist,
    topAlbum: topAlbum,
    topTrack: topTrack,
    dailySeries: dailySeries
  }
}

/**
 * Build a smooth cubic Bezier SVG path through chart points.
 *
 * @param {Array<{ x: number, y: number }>} points
 * @param {{ minY?: number, maxY?: number }} [bounds]
 * @returns {string}
 */
export function buildSmoothChartPath(points, bounds) {
  if (!points || points.length === 0) {
    return ''
  }

  if (points.length === 1) {
    return 'M ' + points[0].x + ' ' + points[0].y
  }

  var minY = bounds && Number.isFinite(bounds.minY) ? bounds.minY : 12
  var maxY = bounds && Number.isFinite(bounds.maxY) ? bounds.maxY : 138
  var d = 'M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1)

  for (var i = 0; i < points.length - 1; i++) {
    var p0 = points[i === 0 ? i : i - 1]
    var p1 = points[i]
    var p2 = points[i + 1]
    var p3 = points[i + 2 < points.length ? i + 2 : i + 1]
    var cp1x = p1.x + (p2.x - p0.x) / 6
    var cp1y = Math.min(maxY, Math.max(minY, p1.y + (p2.y - p0.y) / 6))
    var cp2x = p2.x - (p3.x - p1.x) / 6
    var cp2y = Math.min(maxY, Math.max(minY, p2.y - (p3.y - p1.y) / 6))

    d += ' C ' +
      cp1x.toFixed(1) + ' ' + cp1y.toFixed(1) + ', ' +
      cp2x.toFixed(1) + ' ' + cp2y.toFixed(1) + ', ' +
      p2.x.toFixed(1) + ' ' + p2.y.toFixed(1)
  }

  return d
}
