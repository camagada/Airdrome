// discover/listeningStats.js
//
// Pure aggregation helpers for the Cockpit listening statistics card
// and the full Statistics page.

var MS_PER_DAY = 24 * 60 * 60 * 1000

export var LISTENING_PERIODS = ['7d', '30d', '1y', 'all']

export var PERIOD_META = {
  '7d': { key: '7d', label: 'Last 7 days', eyebrow: 'LAST 7 DAYS', days: 7 },
  '30d': { key: '30d', label: 'Last 30 days', eyebrow: 'LAST 30 DAYS', days: 30 },
  '1y': { key: '1y', label: '1 year', eyebrow: 'LAST 1 YEAR', days: 365 },
  all: { key: 'all', label: 'All', eyebrow: 'ALL TIME', days: null }
}

/**
 * Normalize a period key into one of `LISTENING_PERIODS`.
 *
 * @param {string|null|undefined} period
 * @returns {'7d'|'30d'|'1y'|'all'}
 */
export function normalizeListeningPeriod(period) {
  var key = String(period || '').trim().toLowerCase()

  if (key === '30d' || key === '1y' || key === 'all' || key === '7d') {
    return key
  }

  return '7d'
}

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
 * Return the inclusive start timestamp (local midnight) for a period or day count.
 *
 * @param {number} [nowMs]
 * @param {string|number} [periodOrDays]
 * @returns {number}
 */
export function getListeningWindowStart(nowMs, periodOrDays) {
  var refMs = Number.isFinite(nowMs) ? nowMs : Date.now()

  if (periodOrDays === 'all') {
    return 0
  }

  var span = 7

  if (typeof periodOrDays === 'string') {
    var norm = normalizeListeningPeriod(periodOrDays)
    if (norm === 'all') {
      return 0
    }
    span = PERIOD_META[norm].days || 7
  } else if (Number.isFinite(periodOrDays) && periodOrDays > 0) {
    span = Math.floor(periodOrDays)
  }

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
 * Build chronological chart series for 7d, 30d, 1y or all.
 *
 * @param {Array<Object>} inWindow
 * @param {number} nowMs
 * @param {'7d'|'30d'|'1y'|'all'} period
 * @param {string} locale
 * @returns {Array<{ dateKey: string, label: string, fullDate: string, count: number }>}
 */
function buildChartSeries(inWindow, nowMs, period, locale) {
  var nowDate = new Date(nowMs)
  var i
  var rec

  if (period === '7d') {
    var start7 = getListeningWindowStart(nowMs, 7)
    var base7 = new Date(start7)
    var series7 = []
    var idx7 = Object.create(null)

    for (i = 0; i < 7; i++) {
      var d7 = new Date(base7.getFullYear(), base7.getMonth(), base7.getDate() + i)
      var key7 = formatDateKey(d7)
      var labels7 = formatDayLabels(d7, locale)
      idx7[key7] = i
      series7.push({
        dateKey: key7,
        label: labels7.label,
        fullDate: labels7.fullDate,
        count: 0
      })
    }

    for (i = 0; i < inWindow.length; i++) {
      rec = inWindow[i]
      var k7 = formatDateKey(new Date(rec.playedAt))
      if (idx7[k7] !== undefined) {
        series7[idx7[k7]].count += 1
      }
    }

    return series7
  }

  if (period === '30d') {
    var start30 = getListeningWindowStart(nowMs, 30)
    var shortDayFmt = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' })
    var series30 = []

    for (i = 0; i < 6; i++) {
      var bucketStart = start30 + i * 5 * MS_PER_DAY
      var d30 = new Date(bucketStart)
      series30.push({
        dateKey: formatDateKey(d30),
        label: shortDayFmt.format(d30),
        fullDate: shortDayFmt.format(d30),
        count: 0
      })
    }

    for (i = 0; i < inWindow.length; i++) {
      rec = inWindow[i]
      var dayOffset = Math.floor((startOfLocalDay(rec.playedAt) - start30) / MS_PER_DAY)
      var bIdx = Math.max(0, Math.min(5, Math.floor(dayOffset / 5)))
      series30[bIdx].count += 1
    }

    return series30
  }

  if (period === '1y') {
    var monthFmt = new Intl.DateTimeFormat(locale, { month: 'short' })
    var series1y = []
    var idx1y = Object.create(null)

    for (i = 11; i >= 0; i--) {
      var mDate = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1)
      var mKey = mDate.getFullYear() + '-' + String(mDate.getMonth() + 1).padStart(2, '0')
      idx1y[mKey] = series1y.length
      series1y.push({
        dateKey: mKey,
        label: monthFmt.format(mDate).replace('.', ''),
        fullDate: mKey,
        count: 0
      })
    }

    for (i = 0; i < inWindow.length; i++) {
      rec = inWindow[i]
      var rd = new Date(rec.playedAt)
      var rk = rd.getFullYear() + '-' + String(rd.getMonth() + 1).padStart(2, '0')
      if (idx1y[rk] !== undefined) {
        series1y[idx1y[rk]].count += 1
      }
    }

    return series1y
  }

  var currentYear = nowDate.getFullYear()
  var minYear = currentYear

  for (i = 0; i < inWindow.length; i++) {
    var yr = new Date(inWindow[i].playedAt).getFullYear()
    if (yr < minYear) {
      minYear = yr
    }
  }

  if (minYear === currentYear) {
    minYear = currentYear - 1
  }

  var seriesAll = []
  var idxAll = Object.create(null)

  for (var y = minYear; y <= currentYear; y++) {
    var yKey = String(y)
    idxAll[yKey] = seriesAll.length
    seriesAll.push({
      dateKey: yKey,
      label: yKey,
      fullDate: yKey,
      count: 0
    })
  }

  for (i = 0; i < inWindow.length; i++) {
    var recYear = String(new Date(inWindow[i].playedAt).getFullYear())
    if (idxAll[recYear] !== undefined) {
      seriesAll[idxAll[recYear]].count += 1
    }
  }

  return seriesAll
}

/**
 * Compute listening statistics from `playHistory` records for `7d`, `30d`, `1y`, or `all`.
 *
 * @param {Array<Object>} records
 * @param {{ nowMs?: number, days?: number, period?: string, locale?: string }} [options]
 * @returns {{
 *   period: '7d'|'30d'|'1y'|'all',
 *   periodLabel: string,
 *   eyebrow: string,
 *   totalPlays: number,
 *   averagePerDay: number,
 *   busiestDay: { dateKey: string, label: string, fullDate: string, count: number }|null,
 *   peakHour: string,
 *   topArtist: { id: string|null, name: string, coverArt: string|null, count: number }|null,
 *   topAlbum: { id: string|null, name: string, coverArt: string|null, count: number }|null,
 *   topTrack: { id: string|null, name: string, coverArt: string|null, count: number }|null,
 *   dailySeries: Array<{ dateKey: string, label: string, fullDate: string, count: number }>
 * }}
 */
export function computeListeningStats(records, options) {
  var opts = options || {}
  var nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  var locale = opts.locale || 'pt-BR'
  var period = opts.period
    ? normalizeListeningPeriod(opts.period)
    : (opts.days === 30 ? '30d' : opts.days === 365 ? '1y' : '7d')

  var meta = PERIOD_META[period]
  var windowStart = getListeningWindowStart(nowMs, period)
  var windowEnd = startOfLocalDay(nowMs) + MS_PER_DAY

  var list = Array.isArray(records) ? records : []
  var inWindow = []
  var dayCounts = Object.create(null)
  var hourCounts = new Array(24).fill(0)
  var minPlayedAt = Infinity

  for (var j = 0; j < list.length; j++) {
    var rec = list[j]

    if (!rec || !Number.isFinite(rec.playedAt)) {
      continue
    }

    if (rec.playedAt < windowStart || rec.playedAt >= windowEnd) {
      continue
    }

    inWindow.push(rec)

    if (rec.playedAt < minPlayedAt) {
      minPlayedAt = rec.playedAt
    }

    var recDate = new Date(rec.playedAt)
    var recDayKey = formatDateKey(recDate)
    if (!dayCounts[recDayKey]) {
      dayCounts[recDayKey] = { date: recDate, count: 0 }
    }
    dayCounts[recDayKey].count += 1
    hourCounts[recDate.getHours()] += 1
  }

  var totalPlays = inWindow.length
  var spanDays = meta.days

  if (!spanDays) {
    if (totalPlays > 0 && Number.isFinite(minPlayedAt)) {
      spanDays = Math.max(
        1,
        Math.floor((startOfLocalDay(nowMs) - startOfLocalDay(minPlayedAt)) / MS_PER_DAY) + 1
      )
    } else {
      spanDays = 1
    }
  }

  var averagePerDay = totalPlays > 0 ? Math.round(totalPlays / spanDays) : 0

  var busiestDay = null
  var dayKeys = Object.keys(dayCounts)

  for (var k = 0; k < dayKeys.length; k++) {
    var dk = dayKeys[k]
    var dc = dayCounts[dk]

    if (!busiestDay || dc.count > busiestDay.count || (dc.count === busiestDay.count && dk > busiestDay.dateKey)) {
      var labels = formatDayLabels(dc.date, locale)
      busiestDay = {
        dateKey: dk,
        label: labels.label,
        fullDate: labels.fullDate,
        count: dc.count
      }
    }
  }

  var peakHourIdx = -1
  var peakHourMax = 0
  for (var h = 0; h < 24; h++) {
    if (hourCounts[h] > peakHourMax) {
      peakHourMax = hourCounts[h]
      peakHourIdx = h
    }
  }
  var peakHour = peakHourIdx >= 0 ? String(peakHourIdx).padStart(2, '0') + ':00' : '—'

  var dailySeries = buildChartSeries(inWindow, nowMs, period, locale)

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
    period: period,
    periodLabel: meta.label,
    eyebrow: meta.eyebrow,
    totalPlays: totalPlays,
    averagePerDay: averagePerDay,
    busiestDay: busiestDay,
    peakHour: peakHour,
    topArtist: topArtist,
    topAlbum: topAlbum,
    topTrack: topTrack,
    dailySeries: dailySeries
  }
}

/**
 * Compute extended statistics for the full `/statistics` page.
 *
 * @param {Array<Object>} records
 * @param {{
 *   tracksById?: Object,
 *   albumsById?: Object,
 *   playlists?: Array<Object>
 * }} [catalog]
 * @param {{ nowMs?: number, period?: string, locale?: string }} [options]
 * @returns {Object}
 */
export function computeExtendedListeningStats(records, catalog, options) {
  var base = computeListeningStats(records, options)
  var opts = options || {}
  var nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  var windowStart = getListeningWindowStart(nowMs, base.period)
  var windowEnd = startOfLocalDay(nowMs) + MS_PER_DAY
  var cat = catalog || {}
  var tracksById = cat.tracksById || Object.create(null)
  var albumsById = cat.albumsById || Object.create(null)
  var playlists = Array.isArray(cat.playlists) ? cat.playlists : []

  var list = Array.isArray(records) ? records : []
  var inWindow = []

  for (var i = 0; i < list.length; i++) {
    var rec = list[i]
    if (rec && Number.isFinite(rec.playedAt) && rec.playedAt >= windowStart && rec.playedAt < windowEnd) {
      inWindow.push(rec)
    }
  }

  var hourlyDistribution = new Array(24).fill(0)
  var weekHeatmap = []
  for (var wd = 0; wd < 7; wd++) {
    weekHeatmap.push(new Array(24).fill(0))
  }

  var artistMap = Object.create(null)
  var albumMap = Object.create(null)
  var trackMap = Object.create(null)
  var genreMap = Object.create(null)
  var decadeMap = Object.create(null)

  for (var j = 0; j < inWindow.length; j++) {
    var r = inWindow[j]
    var dt = new Date(r.playedAt)
    var hr = dt.getHours()
    var rowIdx = (dt.getDay() + 6) % 7

    hourlyDistribution[hr] += 1
    weekHeatmap[rowIdx][hr] += 1

    var catTrack = r.trackId ? tracksById[String(r.trackId)] : null
    var catAlbum = r.albumId ? albumsById[String(r.albumId)] : null
    var durationSec = catTrack && Number.isFinite(catTrack.duration) && catTrack.duration > 0
      ? catTrack.duration
      : 210

    var artName = r.artistName ? String(r.artistName).trim() : ''
    var artId = r.artistId ? String(r.artistId) : null
    var artKey = artId || artName.toLowerCase()
    if (artKey && artName) {
      if (!artistMap[artKey]) {
        artistMap[artKey] = { id: artId, name: artName, coverArt: r.coverArt || r.albumId || null, count: 0, seconds: 0 }
      }
      artistMap[artKey].count += 1
      artistMap[artKey].seconds += durationSec
    }

    var albName = r.albumName ? String(r.albumName).trim() : ''
    var albId = r.albumId ? String(r.albumId) : null
    var albKey = albId || albName.toLowerCase()
    if (albKey && albName) {
      if (!albumMap[albKey]) {
        albumMap[albKey] = { id: albId, name: albName, coverArt: r.coverArt || albId || null, count: 0 }
      }
      albumMap[albKey].count += 1
    }

    var trkName = r.title ? String(r.title).trim() : ''
    var trkId = r.trackId ? String(r.trackId) : null
    var trkKey = trkId || trkName.toLowerCase()
    if (trkKey && trkName) {
      if (!trackMap[trkKey]) {
        trackMap[trkKey] = {
          id: trkId,
          name: trkName,
          artistName: artName,
          albumId: albId,
          coverArt: r.coverArt || albId || null,
          count: 0
        }
      }
      trackMap[trkKey].count += 1
    }

    var genres = []
    if (catAlbum && Array.isArray(catAlbum.genres)) {
      for (var g = 0; g < catAlbum.genres.length; g++) {
        var gn = catAlbum.genres[g] && catAlbum.genres[g].name ? catAlbum.genres[g].name : catAlbum.genres[g]
        if (gn) {
          genres.push(String(gn))
        }
      }
    } else if (catTrack && catTrack.genre) {
      genres.push(String(catTrack.genre))
    }

    if (genres.length === 0) {
      genres.push('Other')
    }

    var primaryGenre = genres[0]
    genreMap[primaryGenre] = (genreMap[primaryGenre] || 0) + 1

    var year = (catAlbum && Number(catAlbum.year)) || (catTrack && Number(catTrack.year)) || 0
    if (year >= 1950 && year <= 2100) {
      var decadeNum = Math.floor(year / 10) * 10
      var decadeLabel = decadeNum + 's'
      decadeMap[decadeLabel] = (decadeMap[decadeLabel] || 0) + 1
    }
  }

  function toSortedList(mapObj) {
    var arr = Object.keys(mapObj).map(function(k) { return mapObj[k] })
    arr.sort(function(a, b) { return b.count - a.count })
    var topCount = arr.length > 0 ? arr[0].count : 1
    return arr.map(function(item) {
      return Object.assign({}, item, {
        sharePercent: Math.round((item.count / topCount) * 100)
      })
    })
  }

  var topArtists = toSortedList(artistMap)
  var topAlbums = toSortedList(albumMap)
  var topTracks = toSortedList(trackMap)

  var numberOneArtist = null
  if (topArtists.length > 0 && base.totalPlays > 0) {
    var firstArt = topArtists[0]
    numberOneArtist = {
      id: firstArt.id,
      name: firstArt.name,
      coverArt: firstArt.coverArt,
      count: firstArt.count,
      sharePercent: Math.round((firstArt.count / base.totalPlays) * 100),
      minutes: Math.max(1, Math.round(firstArt.seconds / 60))
    }
  }

  var topArtistsByTime = topArtists
    .slice()
    .sort(function(a, b) { return b.seconds - a.seconds })
    .slice(0, 10)
  var maxSec = topArtistsByTime.length > 0 ? Math.max(1, topArtistsByTime[0].seconds) : 1
  topArtistsByTime = topArtistsByTime.map(function(a) {
    return {
      id: a.id,
      name: a.name,
      count: a.count,
      minutes: Math.max(1, Math.round(a.seconds / 60)),
      widthPercent: Math.round((a.seconds / maxSec) * 100)
    }
  })

  var bestWindowStart = 18
  var bestWindowSum = -1
  for (var wh = 0; wh < 24; wh++) {
    var sum3 = hourlyDistribution[wh] + hourlyDistribution[(wh + 1) % 24] + hourlyDistribution[(wh + 2) % 24]
    if (sum3 > bestWindowSum) {
      bestWindowSum = sum3
      bestWindowStart = wh
    }
  }
  var listenerType = 'Evening listener'
  if (bestWindowStart >= 5 && bestWindowStart < 12) {
    listenerType = 'Morning listener'
  } else if (bestWindowStart >= 12 && bestWindowStart < 18) {
    listenerType = 'Afternoon listener'
  } else if (bestWindowStart < 5 || bestWindowStart >= 22) {
    listenerType = 'Night listener'
  }
  var windowPct = base.totalPlays > 0 ? Math.round((bestWindowSum / base.totalPlays) * 100) : 0

  var genreList = Object.keys(genreMap).map(function(name) {
    var cnt = genreMap[name]
    return {
      name: name,
      count: cnt,
      percent: base.totalPlays > 0 ? Math.round((cnt / base.totalPlays) * 100) : 0
    }
  }).sort(function(a, b) { return b.count - a.count })

  var decades = Object.keys(decadeMap).sort().map(function(label) {
    return { label: label, count: decadeMap[label] }
  })
  var topDecade = decades.slice().sort(function(a, b) { return b.count - a.count })[0] || null

  var playlistRows = playlists.map(function(pl) {
    var plCount = 0
    var plTracks = Array.isArray(pl.tracks) ? pl.tracks : []
    for (var pt = 0; pt < plTracks.length; pt++) {
      var tObj = trackMap[String(plTracks[pt].id)]
      if (tObj) {
        plCount += tObj.count
      }
    }
    return {
      id: pl.id,
      name: pl.name,
      coverArt: pl.coverArt || null,
      count: plCount
    }
  }).filter(function(p) { return p.count > 0 }).sort(function(a, b) { return b.count - a.count })
  var topPlCount = playlistRows.length > 0 ? playlistRows[0].count : 1
  playlistRows = playlistRows.map(function(p) {
    return Object.assign({}, p, { sharePercent: Math.round((p.count / topPlCount) * 100) })
  })

  var maxHeatmapCell = 0
  for (var rIdx = 0; rIdx < 7; rIdx++) {
    for (var cIdx = 0; cIdx < 24; cIdx++) {
      if (weekHeatmap[rIdx][cIdx] > maxHeatmapCell) {
        maxHeatmapCell = weekHeatmap[rIdx][cIdx]
      }
    }
  }

  return {
    base: base,
    numberOneArtist: numberOneArtist,
    hourlyDistribution: hourlyDistribution,
    listenerType: listenerType,
    peakWindowStart: bestWindowStart,
    peakWindowPercent: windowPct,
    topGenres: genreList.slice(0, 5),
    topGenre: genreList[0] || null,
    decades: decades,
    topDecade: topDecade,
    topArtistsByTime: topArtistsByTime,
    weekHeatmap: weekHeatmap,
    maxHeatmapCell: maxHeatmapCell,
    mostPlayedTracks: topTracks.slice(0, 7),
    topTables: {
      tracks: topTracks.slice(0, 25),
      albums: topAlbums.slice(0, 25),
      artists: topArtists.slice(0, 25),
      playlists: playlistRows.slice(0, 25)
    }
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
