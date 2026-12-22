// StatisticsView.vue
<template>
  <div class="main-content stats-page">
    <div class="stats-page-topbar">
      <div class="stats-page-title-wrap">
        <router-link to="/" class="back-btn text-decoration-none" title="Back to Cockpit" aria-label="Back to Cockpit">
          ←
        </router-link>
        <div>
          <h1 class="stats-page-h1">Statistics</h1>
          <div class="stats-page-sub">What you played on Airdrome</div>
        </div>
      </div>

      <div class="stats-page-filters">
        <span>Period</span>
        <PeriodSelect v-model="selectedPeriod" />
      </div>
    </div>

    <div v-if="loading && extended.base.totalPlays === 0" class="empty-state">
      Loading statistics…
    </div>

    <template v-else-if="extended.base.totalPlays > 0">
      <!-- Hero card -->
      <div class="cockpit-stats-card">
        <div class="hero-split">
          <div>
            <div class="stats-eyebrow">{{ extended.base.eyebrow }}</div>
            <div class="stats-headline">
              {{ extended.base.totalPlays.toLocaleString() }} {{ extended.base.totalPlays === 1 ? 'play' : 'plays' }}
            </div>
            <p class="stats-subtitle">
              <template v-if="extended.base.busiestDay">
                {{ extended.base.averagePerDay }} a day on average. {{ extended.base.busiestDay.fullDate }} was your busiest day.
              </template>
            </p>
            <div class="stats-kpis">
              <div class="kpi-item">
                <span class="kpi-label">Per day</span>
                <span class="kpi-value">{{ extended.base.averagePerDay }}</span>
              </div>
              <div class="kpi-item">
                <span class="kpi-label">Busiest day</span>
                <span class="kpi-value">{{ extended.base.busiestDay ? extended.base.busiestDay.label : '—' }}</span>
              </div>
              <div class="kpi-item">
                <span class="kpi-label">Peak hour</span>
                <span class="kpi-value">{{ extended.base.peakHour }}</span>
              </div>
            </div>
          </div>

          <div class="chart-wrap">
            <div
              class="chart-tooltip"
              :class="{ visible: activePoint !== null }"
              :style="tooltipStyle"
            >
              <template v-if="activePoint !== null">
                {{ activePoint.label }}: {{ activePoint.count }} {{ activePoint.count === 1 ? 'play' : 'plays' }}
              </template>
            </div>
            <svg class="chart-svg" viewBox="0 0 800 150" preserveAspectRatio="none" role="img" aria-label="Plays chart">
              <defs>
                <linearGradient id="statsPageAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--bs-primary)" stop-opacity="0.48" />
                  <stop offset="100%" stop-color="var(--bs-primary)" stop-opacity="0.0" />
                </linearGradient>
              </defs>
              <path v-if="areaPath" :d="areaPath" fill="url(#statsPageAreaGrad)" />
              <path v-if="linePath" :d="linePath" fill="none" stroke="var(--bs-primary)" stroke-width="3" stroke-linecap="round" />
              <g>
                <circle
                  v-for="(pt, idx) in chartPoints"
                  :key="pt.dateKey"
                  :cx="pt.x"
                  :cy="pt.y"
                  r="5"
                  fill="var(--bs-primary)"
                  :fill-opacity="activeIndex === idx ? 1 : 0"
                  stroke="#ffffff"
                  stroke-width="2"
                  :stroke-opacity="activeIndex === idx ? 1 : 0"
                  class="chart-dot"
                  @mouseenter="activeIndex = idx"
                  @mouseleave="activeIndex = null"
                />
              </g>
            </svg>
            <div class="chart-labels">
              <span v-for="day in extended.base.dailySeries" :key="day.dateKey">{{ day.label }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 4 summary cards -->
      <div class="stats-grid-4">
        <div class="mini-card">
          <div class="mini-card-title">Your number one artist</div>
          <template v-if="extended.numberOneArtist">
            <div class="donut-row">
              <div class="donut-ring" :style="{ background: donutBackground }">
                <div class="donut-inner">
                  {{ extended.numberOneArtist.sharePercent }}%
                  <span>of plays</span>
                </div>
              </div>
              <div class="min-w-0">
                <div class="text-truncate fw-bold" style="font-size: 14px;">{{ extended.numberOneArtist.name }}</div>
                <div style="font-size: 11px; color: var(--theme-text-muted); margin-top: 2px;">
                  {{ extended.numberOneArtist.count }} plays · {{ extended.numberOneArtist.minutes }} min
                </div>
              </div>
            </div>
            <button
              v-if="extended.numberOneArtist.id"
              type="button"
              class="play-artist-btn"
              @click="playTopArtist(extended.numberOneArtist.id)"
            >
              ▶ Play {{ extended.numberOneArtist.name }}
            </button>
          </template>
        </div>

        <div class="mini-card">
          <div class="mini-card-title">When you listen</div>
          <div>
            <div style="font-size: 15px; font-weight: 700;">{{ extended.listenerType }}</div>
            <div style="font-size: 11px; color: var(--theme-text-muted); margin-top: 2px;">
              {{ extended.peakWindowPercent }}% of your plays started between {{ formatHour(extended.peakWindowStart) }} and {{ formatHour((extended.peakWindowStart + 3) % 24) }}
            </div>
          </div>
          <div class="mini-bars">
            <div
              v-for="(cnt, hr) in extended.hourlyDistribution"
              :key="hr"
              class="mini-bar"
              :class="{ peak: cnt > 0 && cnt === maxHourCount }"
              :style="{ height: hourBarHeight(cnt) }"
              :title="formatHour(hr) + ': ' + cnt + ' plays'"
            />
          </div>
        </div>

        <div class="mini-card">
          <div class="mini-card-title">Top genre</div>
          <template v-if="extended.topGenre">
            <div style="font-size: 16px; font-weight: 700;">{{ extended.topGenre.name }}</div>
            <div class="genre-stack">
              <div
                v-for="(g, idx) in extended.topGenres"
                :key="g.name"
                :style="{ width: Math.max(4, g.percent) + '%', background: genreColor(idx) }"
              />
            </div>
            <div class="genre-legend">
              <span v-for="(g, idx) in extended.topGenres.slice(0, 4)" :key="g.name" class="text-truncate">
                <i class="legend-dot" :style="{ background: genreColor(idx) }" />{{ g.name }} {{ g.percent }}%
              </span>
            </div>
          </template>
          <div v-else style="font-size: 12px; color: var(--theme-text-muted);">No genre metadata</div>
        </div>

        <div class="mini-card">
          <div class="mini-card-title">Release years</div>
          <div style="font-size: 15px; font-weight: 700;">
            {{ extended.topDecade ? 'Mostly the ' + extended.topDecade.label : 'Various eras' }}
          </div>
          <div v-if="extended.decades.length > 0" class="mini-bars" style="height: 66px;">
            <div
              v-for="dec in extended.decades"
              :key="dec.label"
              class="mini-bar"
              :class="{ peak: extended.topDecade && dec.label === extended.topDecade.label }"
              :style="{ height: decadeBarHeight(dec.count) }"
              :title="dec.label + ': ' + dec.count + ' plays'"
            />
          </div>
          <div v-if="extended.decades.length > 0" class="decade-labels">
            <span v-for="dec in extended.decades" :key="dec.label">{{ dec.label }}</span>
          </div>
        </div>
      </div>

      <!-- 2 medium cards -->
      <div class="stats-grid-2">
        <div class="mini-card">
          <div>
            <div style="font-size: 14px; font-weight: 700;">Top artists by listening time</div>
            <div style="font-size: 11px; color: var(--theme-text-muted);">Minutes of completed plays</div>
          </div>
          <div class="artist-bar-list">
            <div v-for="art in extended.topArtistsByTime" :key="art.name" class="artist-bar-row">
              <div class="artist-bar-fill">
                <div class="artist-bar-bg" :style="{ width: art.widthPercent + '%' }" />
                <span class="text-truncate">{{ art.name }}</span>
              </div>
              <span style="text-align: right; color: var(--theme-text-muted);">{{ art.minutes }} min</span>
            </div>
          </div>
        </div>

        <div class="mini-card">
          <div class="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div style="font-size: 14px; font-weight: 700;">Your week by the hour</div>
              <div style="font-size: 11px; color: var(--theme-text-muted);">Plays by weekday and hour</div>
            </div>
            <div class="heatmap-legend">
              <span>Less</span>
              <span class="hm-cell" />
              <span class="hm-cell hm-1" />
              <span class="hm-cell hm-2" />
              <span class="hm-cell hm-3" />
              <span>More</span>
            </div>
          </div>

          <div class="heatmap-grid">
            <template v-for="(row, dIdx) in extended.weekHeatmap" :key="dIdx">
              <span>{{ weekdayLabels[dIdx] }}</span>
              <div
                v-for="(val, hIdx) in row"
                :key="hIdx"
                class="hm-cell"
                :class="heatmapClass(val)"
                :title="weekdayLabels[dIdx] + ' ' + formatHour(hIdx) + ': ' + val + ' plays'"
              />
            </template>
          </div>
        </div>
      </div>

      <!-- Most played tracks strip -->
      <div v-if="extended.mostPlayedTracks.length > 0">
        <div style="font-size: 15px; font-weight: 700; margin-bottom: 10px;">Most played tracks</div>
        <div class="most-played-strip">
          <div v-for="(trk, idx) in extended.mostPlayedTracks" :key="trk.name + idx" class="track-rank-card">
            <span class="rank-badge">{{ idx + 1 }}</span>
            <div class="strip-cover">
              <img v-if="resolveCoverUrl(trk.coverArt)" :src="resolveCoverUrl(trk.coverArt)" :alt="trk.name" loading="lazy">
              <div v-else class="strip-cover-fallback">{{ trk.name.slice(0, 2).toUpperCase() }}</div>
            </div>
            <div class="strip-name" :title="trk.name">{{ trk.name }}</div>
            <div class="strip-plays">{{ trk.count }} {{ trk.count === 1 ? 'play' : 'plays' }}</div>
          </div>
        </div>
      </div>

      <!-- Top table -->
      <div class="mini-card">
        <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
          <span style="font-size: 14px; font-weight: 700;">Top {{ activeTabLabel }}</span>
          <div class="top-tracks-tabs">
            <button
              v-for="tab in tabs"
              :key="tab.key"
              type="button"
              class="tab-pill"
              :class="{ active: activeTab === tab.key }"
              @click="activeTab = tab.key"
            >
              {{ tab.label }}
            </button>
          </div>
        </div>

        <div v-if="activeTableRows.length > 0">
          <div class="tracks-table-row tracks-table-head">
            <span>#</span>
            <span>Title</span>
            <span>Plays</span>
            <span>Share</span>
          </div>
          <div v-for="(row, idx) in activeTableRows" :key="row.name + idx" class="tracks-table-row">
            <span class="text-muted">{{ idx + 1 }}</span>
            <span class="d-flex align-items-center gap-2 min-w-0">
              <img
                v-if="resolveCoverUrl(row.coverArt)"
                :src="resolveCoverUrl(row.coverArt)"
                :alt="row.name"
                class="table-thumb"
                loading="lazy"
              >
              <span class="text-truncate">{{ row.name }}</span>
            </span>
            <span>{{ row.count }}</span>
            <div class="share-bar-bg">
              <div class="share-bar-fill" :style="{ width: row.sharePercent + '%' }" />
            </div>
          </div>
        </div>
        <div v-else style="font-size: 13px; color: var(--theme-text-muted); padding: 12px 0;">
          No items recorded for this category yet.
        </div>
      </div>
    </template>

    <div v-else class="empty-state">
      Nenhuma reprodução registrada neste período ainda. Ouça algumas faixas para gerar suas estatísticas.
    </div>
  </div>
</template>

<script setup>
  import { ref, computed, inject, watch, onMounted } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { getPlayHistorySince, getAllTracks, getAllAlbums } from '@/shared/libraryDb'
  import { connectClient, connectState } from '@/player/connect'
  import { useRadioStore } from '@/player/radio'
  import { usePlaylistStore } from '@/library/playlist/store'
  import { getCoverOverride } from '@/shared/coverOverrides'
  import PeriodSelect from './PeriodSelect.vue'
  import {
    normalizeListeningPeriod,
    getListeningWindowStart,
    computeExtendedListeningStats,
    buildSmoothChartPath
  } from './listeningStats'

  var CHART_WIDTH = 800
  var CHART_HEIGHT = 138
  var CHART_PAD_X = 16
  var CHART_BASELINE_Y = 145

  var route = useRoute()
  var router = useRouter()
  var api = inject('$api')
  var radio = useRadioStore()
  var playlistStore = usePlaylistStore()

  var selectedPeriod = ref(normalizeListeningPeriod(route.query.period))
  var loading = ref(false)
  var rawRecords = ref([])
  var catalogMaps = ref({ tracksById: {}, albumsById: {}, playlists: [] })
  var activeTab = ref('tracks')
  var activeIndex = ref(null)

  var weekdayLabels = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']
  var tabs = [
    { key: 'tracks', label: 'Tracks' },
    { key: 'albums', label: 'Albums' },
    { key: 'artists', label: 'Artists' },
    { key: 'playlists', label: 'Playlists' }
  ]

  function resolveCoverUrl(coverArt) {
    if (!coverArt || !api || typeof api.getCoverArtUrl !== 'function') {
      return null
    }

    var override = getCoverOverride({ coverArt: coverArt })
    if (override) {
      return override
    }

    return api.getCoverArtUrl({ coverArt: coverArt }, 180) || null
  }

  function formatHour(hr) {
    return String(hr).padStart(2, '0') + ':00'
  }

  function genreColor(idx) {
    var palette = ['var(--bs-primary)', '#38bdf8', '#71717a', '#52525b', '#3f3f46']
    return palette[idx] || '#3f3f46'
  }

  function playTopArtist(artistId) {
    if (artistId) {
      radio.shuffleArtist(artistId)
    }
  }

  async function loadCatalogContext() {
    try {
      var results = await Promise.all([getAllTracks(), getAllAlbums()])
      var tracks = results[0] || []
      var albums = results[1] || []
      var tracksById = Object.create(null)
      var albumsById = Object.create(null)

      for (var i = 0; i < tracks.length; i++) {
        tracksById[String(tracks[i].id)] = tracks[i]
      }

      for (var j = 0; j < albums.length; j++) {
        albumsById[String(albums[j].id)] = albums[j]
      }

      catalogMaps.value = {
        tracksById: tracksById,
        albumsById: albumsById,
        playlists: playlistStore.playlists || []
      }
    } catch (err) {
      /* partial metadata is fine */
    }
  }

  async function loadHistory() {
    loading.value = true

    try {
      var sinceMs = getListeningWindowStart(Date.now(), selectedPeriod.value)
      var records = null

      if (connectState.accountKey) {
        records = await connectClient.getPlayHistorySince(sinceMs)
      }

      if (!Array.isArray(records)) {
        records = await getPlayHistorySince(sinceMs)
      }

      rawRecords.value = records || []
      activeIndex.value = null
    } catch (err) {
      rawRecords.value = []
    } finally {
      loading.value = false
    }
  }

  var extended = computed(function() {
    return computeExtendedListeningStats(rawRecords.value, catalogMaps.value, {
      period: selectedPeriod.value
    })
  })

  var chartPoints = computed(function() {
    var series = extended.value.base.dailySeries
    if (!series || series.length === 0) {
      return []
    }

    var maxVal = 1
    for (var i = 0; i < series.length; i++) {
      if (series[i].count > maxVal) {
        maxVal = series[i].count
      }
    }

    var denom = series.length > 1 ? series.length - 1 : 1
    var stepX = (CHART_WIDTH - CHART_PAD_X * 2) / denom

    return series.map(function(day, idx) {
      return {
        dateKey: day.dateKey,
        label: day.label,
        count: day.count,
        x: CHART_PAD_X + idx * stepX,
        y: CHART_HEIGHT - (day.count / maxVal) * 112
      }
    })
  })

  var linePath = computed(function() {
    return buildSmoothChartPath(chartPoints.value)
  })

  var areaPath = computed(function() {
    var pts = chartPoints.value
    if (!pts.length || !linePath.value) {
      return ''
    }
    var last = pts[pts.length - 1]
    var first = pts[0]
    return linePath.value +
      ' L ' + last.x.toFixed(1) + ' ' + CHART_BASELINE_Y +
      ' L ' + first.x.toFixed(1) + ' ' + CHART_BASELINE_Y + ' Z'
  })

  var activePoint = computed(function() {
    if (activeIndex.value === null) {
      return null
    }
    return chartPoints.value[activeIndex.value] || null
  })

  var tooltipStyle = computed(function() {
    if (!activePoint.value) {
      return undefined
    }
    return {
      left: (activePoint.value.x / CHART_WIDTH) * 100 + '%',
      top: (activePoint.value.y / 150) * 100 + '%'
    }
  })

  var donutBackground = computed(function() {
    var pct = extended.value.numberOneArtist ? extended.value.numberOneArtist.sharePercent : 0
    return 'conic-gradient(var(--bs-primary) 0% ' + pct + '%, var(--theme-elevation-3) ' + pct + '% 100%)'
  })

  var maxHourCount = computed(function() {
    return Math.max.apply(null, extended.value.hourlyDistribution.concat([1]))
  })

  function hourBarHeight(cnt) {
    if (cnt <= 0) {
      return '8%'
    }
    return Math.max(12, Math.round((cnt / maxHourCount.value) * 100)) + '%'
  }

  var maxDecadeCount = computed(function() {
    var counts = extended.value.decades.map(function(d) { return d.count })
    return Math.max.apply(null, counts.concat([1]))
  })

  function decadeBarHeight(cnt) {
    if (cnt <= 0) {
      return '10%'
    }
    return Math.max(16, Math.round((cnt / maxDecadeCount.value) * 100)) + '%'
  }

  function heatmapClass(val) {
    if (!val || extended.value.maxHeatmapCell <= 0) {
      return ''
    }
    var ratio = val / extended.value.maxHeatmapCell
    if (ratio >= 0.66) {
      return 'hm-3'
    }
    if (ratio >= 0.33) {
      return 'hm-2'
    }
    return 'hm-1'
  }

  var activeTabLabel = computed(function() {
    return activeTab.value
  })

  var activeTableRows = computed(function() {
    return extended.value.topTables[activeTab.value] || []
  })

  watch(selectedPeriod, function(next) {
    router.replace({ name: 'statistics', query: { period: next } })
    loadHistory()
  })

  onMounted(function() {
    loadCatalogContext()
    loadHistory()
  })
</script>

<style scoped>
  .stats-page {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding-top: calc(56px + env(safe-area-inset-top, 0px) + 20px);
    padding-bottom: 48px;
  }

  .stats-page-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .stats-page-title-wrap {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .back-btn {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    border: 1px solid var(--theme-border);
    background: var(--theme-elevation-2);
    color: var(--theme-text);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 16px;
  }

  .back-btn:hover {
    background: var(--theme-elevation-3);
  }

  .stats-page-h1 {
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    margin: 0;
  }

  .stats-page-sub {
    font-size: 12px;
    color: var(--theme-text-muted);
  }

  .stats-page-filters {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--theme-text-muted);
  }

  .cockpit-stats-card {
    position: relative;
    background:
      radial-gradient(circle at 85% 15%, rgba(var(--bs-primary-rgb), 0.11) 0%, transparent 55%),
      linear-gradient(180deg, rgba(255, 255, 255, 0.02) 0%, rgba(255, 255, 255, 0) 100%),
      var(--theme-elevation-1);
    border: 1px solid var(--theme-border);
    border-radius: var(--theme-radius-lg);
    padding: 26px 28px 22px;
    box-shadow: var(--theme-shadow-2);
    overflow: hidden;
  }

  .hero-split {
    display: grid;
    grid-template-columns: 320px 1fr;
    gap: 24px;
    align-items: center;
  }

  .stats-eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--bs-primary);
    margin-bottom: 6px;
  }

  .stats-headline {
    font-size: clamp(2rem, 4vw, 2.75rem);
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: -0.025em;
    color: var(--theme-text);
    margin-bottom: 8px;
  }

  .stats-subtitle {
    font-size: 14px;
    line-height: 1.45;
    color: var(--theme-text-muted);
    margin-bottom: 16px;
  }

  .stats-kpis {
    display: flex;
    gap: 28px;
    flex-wrap: wrap;
  }

  .kpi-item {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .kpi-label {
    font-size: 12px;
    color: var(--theme-text-muted);
  }

  .kpi-value {
    font-size: 19px;
    font-weight: 700;
    color: var(--theme-text);
  }

  .chart-wrap {
    position: relative;
    width: 100%;
    padding-top: 6px;
  }

  .chart-svg {
    width: 100%;
    height: 150px;
    display: block;
    overflow: visible;
  }

  .chart-dot {
    cursor: pointer;
    transition: fill-opacity 0.12s ease, stroke-opacity 0.12s ease;
  }

  .chart-labels {
    display: flex;
    justify-content: space-between;
    margin-top: 6px;
    padding: 0 4px;
    font-size: 12px;
    color: var(--theme-text-muted);
  }

  .chart-tooltip {
    position: absolute;
    background: var(--theme-elevation-3);
    border: 1px solid var(--theme-border-strong);
    color: var(--theme-text);
    font-size: 12px;
    font-weight: 600;
    padding: 5px 9px;
    border-radius: 8px;
    pointer-events: none;
    transform: translate(-50%, -120%);
    white-space: nowrap;
    box-shadow: var(--theme-shadow-1);
    opacity: 0;
    transition: opacity 0.12s ease;
    z-index: 2;
  }

  .chart-tooltip.visible {
    opacity: 1;
  }

  .stats-grid-4 {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
  }

  .stats-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1.25fr;
    gap: 14px;
  }

  .mini-card {
    background: var(--theme-elevation-1);
    border: 1px solid var(--theme-border);
    border-radius: var(--theme-radius-md);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .mini-card-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--theme-text-muted);
  }

  .donut-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .donut-ring {
    width: 68px;
    height: 68px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .donut-inner {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--theme-elevation-1);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 700;
    line-height: 1.05;
  }

  .donut-inner span {
    font-size: 9px;
    font-weight: 500;
    color: var(--theme-text-muted);
  }

  .play-artist-btn {
    align-self: flex-start;
    background: var(--bs-primary);
    color: #fff;
    border: none;
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .mini-bars {
    display: flex;
    align-items: flex-end;
    gap: 4px;
    height: 54px;
    margin-top: auto;
  }

  .mini-bar {
    flex: 1;
    border-radius: 3px 3px 0 0;
    background: var(--theme-elevation-3);
  }

  .mini-bar.peak {
    background: var(--bs-primary);
  }

  .decade-labels {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--theme-text-muted);
  }

  .genre-stack {
    height: 10px;
    border-radius: 999px;
    overflow: hidden;
    display: flex;
    gap: 2px;
  }

  .genre-legend {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 10px;
    font-size: 11px;
    color: var(--theme-text-muted);
  }

  .legend-dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    margin-right: 5px;
  }

  .artist-bar-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .artist-bar-row {
    display: grid;
    grid-template-columns: 1fr 56px;
    align-items: center;
    gap: 10px;
    font-size: 12px;
  }

  .artist-bar-fill {
    height: 24px;
    border-radius: 6px;
    background: var(--theme-elevation-2);
    overflow: hidden;
    position: relative;
    display: flex;
    align-items: center;
    padding: 0 10px;
    font-weight: 600;
  }

  .artist-bar-fill > span {
    position: relative;
    z-index: 1;
  }

  .artist-bar-bg {
    position: absolute;
    inset: 0 auto 0 0;
    background: linear-gradient(90deg, rgba(var(--bs-primary-rgb), 0.78), rgba(var(--bs-primary-rgb), 0.4));
    border-radius: 6px;
  }

  .heatmap-legend {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 10px;
    color: var(--theme-text-muted);
  }

  .heatmap-legend .hm-cell {
    width: 10px;
    height: 10px;
  }

  .heatmap-grid {
    display: grid;
    grid-template-columns: 32px repeat(24, 1fr);
    gap: 3px;
    align-items: center;
    font-size: 10px;
    color: var(--theme-text-muted);
  }

  .hm-cell {
    aspect-ratio: 1;
    border-radius: 3px;
    background: var(--theme-elevation-2);
  }

  .hm-1 { background: rgba(var(--bs-primary-rgb), 0.25); }
  .hm-2 { background: rgba(var(--bs-primary-rgb), 0.55); }
  .hm-3 { background: var(--bs-primary); }

  .most-played-strip {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 12px;
  }

  .track-rank-card {
    position: relative;
    background: var(--theme-elevation-1);
    border: 1px solid var(--theme-border);
    border-radius: var(--theme-radius-md);
    padding: 8px;
  }

  .rank-badge {
    position: absolute;
    top: 12px;
    left: 12px;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    background: rgba(9, 9, 11, 0.85);
    color: #fff;
    font-size: 11px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--theme-border-strong);
    z-index: 1;
  }

  .strip-cover {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 8px;
    overflow: hidden;
    background: var(--theme-elevation-2);
    margin-bottom: 8px;
  }

  .strip-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .strip-cover-fallback {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
    color: var(--theme-text-muted);
  }

  .strip-name {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .strip-plays {
    font-size: 12px;
    color: var(--theme-text-muted);
  }

  .top-tracks-tabs {
    display: inline-flex;
    gap: 4px;
    background: var(--theme-elevation-2);
    padding: 3px;
    border-radius: 8px;
    border: 1px solid var(--theme-border);
  }

  .tab-pill {
    background: transparent;
    border: none;
    color: var(--theme-text-muted);
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 6px;
    cursor: pointer;
  }

  .tab-pill.active {
    background: var(--theme-elevation-3);
    color: var(--theme-text);
    font-weight: 600;
  }

  .tracks-table-row {
    display: grid;
    grid-template-columns: 28px 1fr 56px 120px;
    align-items: center;
    gap: 12px;
    padding: 8px 4px;
    border-bottom: 1px solid var(--theme-border);
    font-size: 13px;
  }

  .tracks-table-head {
    color: var(--theme-text-muted);
    font-size: 11px;
  }

  .tracks-table-row:last-child {
    border-bottom: none;
  }

  .table-thumb {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .share-bar-bg {
    height: 5px;
    border-radius: 999px;
    background: var(--theme-elevation-3);
    overflow: hidden;
  }

  .share-bar-fill {
    height: 100%;
    background: var(--bs-primary);
    border-radius: 999px;
  }

  .empty-state {
    padding: 32px 16px;
    text-align: center;
    color: var(--theme-text-muted);
    font-size: 14px;
    border: 1px dashed var(--theme-border-strong);
    border-radius: var(--theme-radius-md);
    background: rgba(255, 255, 255, 0.015);
  }

  @media (max-width: 960px) {
    .hero-split,
    .stats-grid-2 {
      grid-template-columns: 1fr;
    }
    .stats-grid-4 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .most-played-strip {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
</style>
