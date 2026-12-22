// ListeningStatsCard.vue
<template>
  <section class="section-wrapper" aria-label="Listening activity">
    <div class="d-flex align-items-center justify-content-between mb-3 flex-wrap gap-3">
      <div class="d-inline-flex align-items-center">
        <Icon icon="most" class="title-color me-2" />
        <span class="section-title">Listening activity</span>
      </div>

      <div class="listening-header-actions">
        <PeriodSelect v-model="selectedPeriod" />
        <router-link
          :to="{ name: 'statistics', query: { period: selectedPeriod } }"
          class="all-stats-btn text-decoration-none"
        >
          <span>All statistics</span>
          <svg class="all-stats-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </router-link>
      </div>
    </div>

    <div class="cockpit-stats-card">
      <div class="stats-eyebrow">{{ stats.eyebrow }}</div>
      <div class="stats-headline">
        {{ stats.totalPlays.toLocaleString() }} {{ stats.totalPlays === 1 ? 'play' : 'plays' }}
      </div>
      <p class="stats-subtitle">
        <template v-if="stats.totalPlays > 0 && stats.busiestDay">
          {{ stats.averagePerDay }} a day on average. {{ stats.busiestDay.fullDate }} was your busiest day.
        </template>
        <template v-else>
          Sem reproduções registradas neste período.
        </template>
      </p>

      <div class="stats-kpis">
        <div class="kpi-item">
          <span class="kpi-label">Per day</span>
          <span class="kpi-value">{{ stats.averagePerDay }}</span>
        </div>
        <div class="kpi-item">
          <span class="kpi-label">Busiest day</span>
          <span class="kpi-value">{{ stats.busiestDay ? stats.busiestDay.label : '—' }}</span>
        </div>
      </div>

      <template v-if="stats.totalPlays > 0">
        <div v-if="highlights.length > 0" class="top-highlights">
          <component
            :is="item.to ? 'router-link' : 'div'"
            v-for="item in highlights"
            :key="item.role"
            :to="item.to || undefined"
            class="highlight-tile text-decoration-none"
          >
            <div class="highlight-cover" :style="item.image && !failedImages[item.role] ? undefined : { background: item.fallbackBg }">
              <img
                v-if="item.image && !failedImages[item.role]"
                :src="item.image"
                :alt="item.name"
                loading="lazy"
                @error="onImageError(item.role)"
              >
              <span v-else class="highlight-fallback">{{ item.name }}</span>
            </div>
            <div class="highlight-name" :title="item.name">{{ item.name }}</div>
            <div class="highlight-role">{{ item.role }}</div>
          </component>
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
          <svg
            class="chart-svg"
            viewBox="0 0 800 150"
            preserveAspectRatio="none"
            role="img"
            aria-label="Daily plays chart"
          >
            <defs>
              <linearGradient id="listeningStatsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--bs-primary)" stop-opacity="0.48" />
                <stop offset="100%" stop-color="var(--bs-primary)" stop-opacity="0.0" />
              </linearGradient>
            </defs>
            <path v-if="areaPath" :d="areaPath" fill="url(#listeningStatsAreaGrad)" />
            <path
              v-if="linePath"
              :d="linePath"
              fill="none"
              stroke="var(--bs-primary)"
              stroke-width="3"
              stroke-linecap="round"
            />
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
                @focus="activeIndex = idx"
                @blur="activeIndex = null"
              />
            </g>
          </svg>
          <div class="chart-labels">
            <span v-for="day in stats.dailySeries" :key="day.dateKey">{{ day.label }}</span>
          </div>
        </div>
      </template>

      <div v-else class="empty-state">
        Nenhuma reprodução registrada neste período ainda. Ouça algumas faixas para gerar seu resumo semanal.
      </div>
    </div>
  </section>
</template>

<script setup>
  import { ref, computed, inject, watch, onMounted, onActivated } from 'vue'
  import { getPlayHistorySince } from '@/shared/libraryDb'
  import { connectClient, connectState } from '@/player/connect'
  import { getCoverOverride, getArtistCoverOverride } from '@/shared/coverOverrides'
  import {
    computeListeningStats,
    getListeningWindowStart,
    buildSmoothChartPath
  } from './listeningStats'
  import PeriodSelect from './PeriodSelect.vue'

  var CHART_WIDTH = 800
  var CHART_HEIGHT = 138
  var CHART_PAD_X = 16
  var CHART_BASELINE_Y = 145

  var props = defineProps({
    refreshTrigger: {
      type: Number,
      default: 0
    }
  })

  var api = inject('$api')

  var selectedPeriod = ref('7d')
  var stats = ref(computeListeningStats([], { period: '7d' }))
  var artistImageUrl = ref(null)
  var activeIndex = ref(null)
  var failedImages = ref({})
  var loadToken = 0

  function onImageError(role) {
    failedImages.value = Object.assign({}, failedImages.value, { [role]: true })
  }

  function resolveCoverUrl(coverArt) {
    if (!coverArt || !api || typeof api.getCoverArtUrl !== 'function') {
      return null
    }

    var override = getCoverOverride({ coverArt: coverArt })

    if (override) {
      return override
    }

    return api.getCoverArtUrl({ coverArt: coverArt }, 240) || null
  }

  async function resolveArtistImage(artist) {
    if (!artist || !artist.id) {
      artistImageUrl.value = null
      return
    }

    var override = getArtistCoverOverride({ artistId: artist.id })

    if (override) {
      artistImageUrl.value = override
      return
    }

    if (api && typeof api.getArtistDetails === 'function') {
      try {
        var details = await api.getArtistDetails(artist.id)

        if (details && details.image) {
          artistImageUrl.value = details.image
          return
        }
      } catch (err) {
        /* fallback to track coverArt below */
      }
    }

    artistImageUrl.value = resolveCoverUrl(artist.coverArt)
  }

  async function loadStats() {
    var currentToken = ++loadToken

    try {
      var sinceMs = getListeningWindowStart(Date.now(), selectedPeriod.value)
      var records = null

      if (connectState.accountKey) {
        records = await connectClient.getPlayHistorySince(sinceMs)
      }

      if (!Array.isArray(records)) {
        records = await getPlayHistorySince(sinceMs)
      }

      if (currentToken !== loadToken) {
        return
      }

      var computedStats = computeListeningStats(records, { period: selectedPeriod.value })
      stats.value = computedStats
      failedImages.value = {}
      activeIndex.value = null

      if (computedStats.topArtist) {
        resolveArtistImage(computedStats.topArtist)
      } else {
        artistImageUrl.value = null
      }
    } catch (err) {
      console.warn('[ListeningStats] failed to load play history', err)
    }
  }

  var highlights = computed(function() {
    var items = []

    if (stats.value.topArtist) {
      var artist = stats.value.topArtist
      items.push({
        role: 'Top artist',
        name: artist.name,
        image: artistImageUrl.value || resolveCoverUrl(artist.coverArt),
        fallbackBg: 'linear-gradient(135deg, #3f3f46, #18181b)',
        to: artist.id ? { name: 'artist', params: { id: artist.id } } : null
      })
    }

    if (stats.value.topAlbum) {
      var album = stats.value.topAlbum
      items.push({
        role: 'Top album',
        name: album.name,
        image: resolveCoverUrl(album.coverArt || album.id),
        fallbackBg: 'linear-gradient(135deg, #0f172a, #1d4ed8)',
        to: album.id ? { name: 'album', params: { id: album.id } } : null
      })
    }

    if (stats.value.topTrack) {
      var track = stats.value.topTrack
      items.push({
        role: 'Top track',
        name: track.name,
        image: resolveCoverUrl(track.coverArt),
        fallbackBg: 'linear-gradient(135deg, #991b1b, #450a0a)',
        to: null
      })
    }

    return items
  })

  var chartPoints = computed(function() {
    var series = stats.value.dailySeries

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

  onMounted(loadStats)
  onActivated(loadStats)

  watch(
    function() {
      return [props.refreshTrigger, selectedPeriod.value]
    },
    function() {
      loadStats()
    }
  )
</script>

<style scoped>
  .listening-header-actions {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
  }

  .all-stats-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: transparent;
    border: none;
    color: var(--theme-text);
    font-size: 13px;
    font-weight: 600;
    padding: 6px 4px;
    border-radius: 8px;
    cursor: pointer;
    transition: color 0.15s, transform 0.15s;
  }

  .all-stats-btn:hover {
    color: var(--bs-primary);
  }

  .all-stats-arrow {
    width: 14px;
    height: 14px;
    transition: transform 0.15s ease;
  }

  .all-stats-btn:hover .all-stats-arrow {
    transform: translateX(2px);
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
    max-width: 460px;
    margin-bottom: 18px;
  }

  .stats-kpis {
    display: flex;
    gap: 28px;
    margin-bottom: 22px;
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

  .top-highlights {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 22px;
  }

  .highlight-tile {
    width: 104px;
    display: flex;
    flex-direction: column;
    transition: transform 0.16s ease;
  }

  .highlight-tile:hover {
    transform: translateY(-2px);
  }

  .highlight-cover {
    width: 104px;
    height: 104px;
    border-radius: 10px;
    border: 1px solid var(--theme-border-strong);
    overflow: hidden;
    margin-bottom: 8px;
    box-shadow: var(--theme-shadow-1);
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--theme-elevation-2);
  }

  .highlight-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .highlight-fallback {
    font-weight: 700;
    font-size: 13px;
    color: #fff;
    text-align: center;
    padding: 8px;
    word-break: break-word;
  }

  .highlight-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--theme-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .highlight-role {
    font-size: 12px;
    color: var(--theme-text-muted);
    margin-top: 2px;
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

  .empty-state {
    padding: 28px 16px;
    text-align: center;
    color: var(--theme-text-muted);
    font-size: 14px;
    border: 1px dashed var(--theme-border-strong);
    border-radius: var(--theme-radius-md);
    background: rgba(255, 255, 255, 0.015);
  }

  @media (max-width: 768px) {
    .cockpit-stats-card {
      padding: 20px 18px 18px;
    }
  }
</style>
