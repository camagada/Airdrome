// Queue.vue
<template>
  <div
    class="main-content playing-page"
    :class="{ 'is-aurora-playing': isAuroraPlaying }"
    :style="auroraVars"
  >
    <div
      v-if="carouselItems.length && currentQueueTrack"
      class="stage-ambient"
      aria-hidden="true"
    />

    <div class="playing-content">
      <ConfirmDialog ref="confirmDialog" />
      <!-- Header -->
      <div class="d-flex justify-content-between align-items-center my-3">
        <div class="d-inline-flex align-items-center">
          <Icon icon="playlist" class="title-color me-2" />
          <span class="main-title">
            Playing
          </span>
        </div>
        <div>
          <b-button v-longpress-tooltip variant="transparent" class="me-2" :disabled="!allTracks.length" title="Recycle" @click="play(0)">
            <Icon icon="recycle" />
          </b-button>
          <b-button v-longpress-tooltip variant="transparent" class="me-2" :disabled="!allTracks.length" title="Shuffle" @click="shuffle">
            <Icon icon="random" />
          </b-button>
          <!-- With a selection, the trash button removes the selected tracks instead of clearing the queue -->
          <b-button
            v-if="selectedIndexes.length"
            v-longpress-tooltip
            variant="transparent"
            class="me-2"
            :title="'Remove ' + selectedIndexes.length + ' selected'"
            @click="removeSelected"
          >
            <Icon icon="trash" />
          </b-button>
          <b-button v-else v-longpress-tooltip variant="transparent" class="me-2" :disabled="!allTracks.length" title="Delete" @click="clear">
            <Icon icon="trash" />
          </b-button>
        </div>
      </div>

      <!-- Cover Flow Carousel -->
      <section
        v-if="carouselItems.length && currentQueueTrack"
        class="carousel-section"
        aria-label="Queue album covers"
      >
        <div class="carousel-stage">
          <button
            type="button"
            class="carousel-nav"
            aria-label="Previous track in queue"
            title="Previous track"
            :disabled="queueIndex <= 0"
            @click="prevCover"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          <div class="carousel-track">
            <div
              v-for="entry in carouselItems"
              :key="(entry.track.id || 'track') + '-' + entry.index"
              class="album-slot"
              :class="{
                'is-active': entry.isActive,
                'is-near': entry.isNear
              }"
            >
              <div v-if="entry.isActive" class="fx-aurora-wrap" aria-hidden="true">
                <div class="aurora-spin" />
              </div>
              <button
                type="button"
                class="cover-card"
                :class="{
                  'is-active': entry.isActive,
                  'is-near': entry.isNear
                }"
                :aria-label="(entry.track.title || 'Track') + ' (' + (entry.index + 1) + ' of ' + allTracks.length + ')'"
                :aria-current="entry.isActive ? 'true' : undefined"
                @click="play(entry.index)"
              >
                <img
                  :src="entry.track.image || fallbackImage"
                  :alt="entry.track.album || entry.track.title || 'Album cover'"
                  loading="lazy"
                  decoding="async"
                >
                <span v-if="entry.isActive" class="cover-badge">PLAYING</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            class="carousel-nav"
            aria-label="Next track in queue"
            title="Next track"
            :disabled="!canGoNext"
            @click="nextCover"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>

        <div class="carousel-caption">
          <div class="carousel-caption-title">
            {{ carouselCaptionTitle }}
          </div>
          <div class="carousel-caption-sub">
            {{ carouselCaptionSub }}
          </div>
        </div>
      </section>

      <TrackList
        v-if="visibleTracks.length"
        :tracks="visibleTracks"
        active-by="index"
        :show-image="true"
        :index-offset="startIndex"
        :play-strategy="playFromList"
        :selectable="selectedIndexes.length > 0"
        :selected="selectedIndexes"
        :selection-total="Math.max(0, allTracks.length - startIndex)"
        @toggle-select="toggleSelect"
        @toggle-select-all="toggleSelectAll"
      >
        <template #actions="slotProps">
          <TrackMenuItem
            icon="check"
            @click="toggleSelect(slotProps.index)"
          >
            <template v-if="selectedIndexes.indexOf(slotProps.index) !== -1">
              Deselect
            </template>
            <template v-else>
              Select
            </template>
          </TrackMenuItem>
          <hr class="dropdown-divider">
          <TrackMenuItem
            icon="x"
            variant="danger"
            @click="remove(slotProps.index)"
          >
            Remove
          </TrackMenuItem>
        </template>
      </TrackList>

      <EmptyIndicator v-else />
      <InfiniteLoader
        :loading="loading"
        :has-more="hasMore"
        @load-more="loadMore"
      />
    </div>
  </div>
</template>

<script>
  import { defineComponent, ref, computed, watch, onActivated, onDeactivated, onMounted, onBeforeUnmount } from 'vue'
  import { usePlayerStore } from '@/player/store'
  import { buildCoverFlowWindow } from '@/player/coverFlow'
  import { extractImagePalette, DEFAULT_AURORA_PALETTE } from '@/player/auroraColors'
  import { auroraState } from '@/player/auroraState'
  import fallbackImage from '@/shared/assets/fallback.svg'
  import TrackList from '@/library/track/TrackList.vue'
  import TrackMenuItem from '@/shared/components/TrackMenuItem.vue'
  import EmptyIndicator from '@/shared/components/EmptyIndicator.vue'
  import ConfirmDialog from '@/shared/components/ConfirmDialog.vue'
  import { longPressTooltip } from '@/shared/tooltips'

  // Number of already-played tracks kept visible above the current one.
  var HISTORY_SIZE = 2

  export default defineComponent({
    components: {
      TrackList: TrackList,
      TrackMenuItem: TrackMenuItem,
      EmptyIndicator: EmptyIndicator,
      ConfirmDialog: ConfirmDialog,
    },

    directives: {
      'longpress-tooltip': longPressTooltip,
    },

    setup: function () {
      var playerStore = usePlayerStore()

      var loading = ref(false)
      var visibleTracks = ref([])
      var chunkSize = ref(20)
      var nextIndex = ref(0)
      var hasMore = ref(true)
      var confirmDialog = ref(null)
      var selectedIndexes = ref([])

      var allTracks = computed(function () {
        return playerStore.queue
      })

      var queueIndex = computed(function () {
        return playerStore.queueIndex
      })

      var currentQueueTrack = computed(function () {
        if (queueIndex.value >= 0 && queueIndex.value < allTracks.value.length) {
          return allTracks.value[queueIndex.value]
        }

        return null
      })

      var carouselItems = computed(function () {
        return buildCoverFlowWindow(allTracks.value, queueIndex.value, 2)
      })

      var canGoNext = computed(function () {
        return playerStore.hasNext || playerStore.repeat
      })

      var isPageVisible = ref(true)

      var isAuroraPlaying = computed(function () {
        return isPageVisible.value &&
          playerStore.isPlaying &&
          !!currentQueueTrack.value &&
          carouselItems.value.length > 0
      })

      var auroraVars = computed(function () {
        return {
          '--c1': auroraState.c1,
          '--c2': auroraState.c2,
          '--c3': auroraState.c3,
          '--fx-opacity': '0.85',
          '--fx-scale': '1',
          '--fx-duration': '1.8s',
          '--fx-play-state': isAuroraPlaying.value ? 'running' : 'paused'
        }
      })

      var paletteRequestId = 0

      watch(
        function () {
          return currentQueueTrack.value && currentQueueTrack.value.image
        },
        function (imageUrl) {
          paletteRequestId += 1
          var reqId = paletteRequestId

          if (!imageUrl) {
            auroraState.c1 = DEFAULT_AURORA_PALETTE.c1
            auroraState.c2 = DEFAULT_AURORA_PALETTE.c2
            auroraState.c3 = DEFAULT_AURORA_PALETTE.c3
            return
          }

          extractImagePalette(imageUrl).then(function (palette) {
            if (reqId !== paletteRequestId) {
              return
            }

            auroraState.c1 = palette.c1
            auroraState.c2 = palette.c2
            auroraState.c3 = palette.c3
          })
        },
        { immediate: true }
      )

      watch(
        isAuroraPlaying,
        function (active) {
          auroraState.active = active
        },
        { immediate: true }
      )

      onMounted(function () {
        isPageVisible.value = true
      })

      onActivated(function () {
        isPageVisible.value = true
      })

      onDeactivated(function () {
        isPageVisible.value = false
        auroraState.active = false
      })

      onBeforeUnmount(function () {
        isPageVisible.value = false
        auroraState.active = false
      })

      var carouselCaptionTitle = computed(function () {
        var t = currentQueueTrack.value

        if (!t) {
          return ''
        }

        if (t.album) {
          return t.title + ' — ' + t.album
        }

        return t.title || ''
      })

      var carouselCaptionSub = computed(function () {
        var t = currentQueueTrack.value

        if (!t) {
          return ''
        }

        var artist = ''

        if (t.artists && t.artists.length) {
          artist = t.artists.map(function (a) {
            return a.name
          }).filter(Boolean).join(', ')
        }

        var pos = 'Track #' + (queueIndex.value + 1) + ' of ' + allTracks.value.length

        if (artist) {
          return artist + ' • ' + pos
        }

        return pos
      })

      function prevCover() {
        if (queueIndex.value > 0) {
          play(queueIndex.value - 1)
        }
      }

      function nextCover() {
        playerStore.next(true)
      }

      // First queue index displayed: at most HISTORY_SIZE tracks before the
      // current one. Kept fixed so clicking a track never shifts the rows.
      function computeStartIndex() {
        return Math.max(0, queueIndex.value - HISTORY_SIZE)
      }

      var startIndex = ref(computeStartIndex())

      onActivated(function () {
        startIndex.value = computeStartIndex()
      })

      watch(queueIndex, function (index) {
        if (index < startIndex.value) {
          startIndex.value = computeStartIndex()
        }
      })

      function reset() {
        visibleTracks.value = []
        nextIndex.value = 0
        hasMore.value = true
      }

      function appendNextChunk() {
        var from = startIndex.value + nextIndex.value
        var nextChunk = allTracks.value.slice(from, from + chunkSize.value)

        for (var i = 0; i < nextChunk.length; i++) {
          visibleTracks.value.push(nextChunk[i])
        }

        nextIndex.value += nextChunk.length
        hasMore.value = startIndex.value + nextIndex.value < allTracks.value.length
      }

      function loadMore() {
        appendNextChunk()
      }

      function play(index) {
        playerStore.setShuffle(false)

        if (index === queueIndex.value) {
          return playerStore.play()
        }

        return playerStore.playTrackListIndex(index)
      }

      function playFromList(index) {
        return playerStore.playTrackListIndex(startIndex.value + index)
      }

      function toggleSelect(index) {
        var position = selectedIndexes.value.indexOf(index)

        if (position !== -1) {
          selectedIndexes.value = selectedIndexes.value.filter(function (item) {
            return item !== index
          })
        } else {
          selectedIndexes.value = selectedIndexes.value.concat([index])
        }
      }

      function toggleSelectAll() {
        var total = Math.max(0, allTracks.value.length - startIndex.value)

        if (selectedIndexes.value.length >= total) {
          selectedIndexes.value = []
          return
        }

        var selection = []

        for (var i = 0; i < total; i++) {
          selection.push(i)
        }

        selectedIndexes.value = selection
      }

      function remove(index) {
        selectedIndexes.value = selectedIndexes.value
          .filter(function (item) {
            return item !== index
          })
          .map(function (item) {
            if (item > index) {
              return item - 1
            }

            return item
          })

        playerStore.removeFromQueue(startIndex.value + index)
      }

      async function removeSelected() {
        if (!confirmDialog.value || !selectedIndexes.value.length) {
          return
        }

        var count = selectedIndexes.value.length
        var plural = ''

        if (count > 1) {
          plural = 's'
        }

        var message = 'About to remove ' + count + ' track' + plural +
          ' from the play queue : continue?'

        var userConfirmed = await confirmDialog.value.open('Remove', message)

        if (!userConfirmed) {
          return
        }

        var queueIndexes = selectedIndexes.value.map(function (item) {
          return startIndex.value + item
        }).sort(function (a, b) {
          return b - a
        })

        selectedIndexes.value = []

        for (var i = 0; i < queueIndexes.length; i++) {
          await playerStore.removeFromQueue(queueIndexes[i])
        }
      }

      watch(startIndex, function () {
        selectedIndexes.value = []
      })

      watch(function () {
        return allTracks.value.length
      }, function (length, previous) {
        if (length > previous) {
          selectedIndexes.value = []
        }
      })

      async function clear() {
        if (!confirmDialog.value) {
          return
        }

        var userConfirmed = await confirmDialog.value.open(
          'Clear the play queue',
          'About to clear the play queue : continue?'
        )

        if (userConfirmed) {
          playerStore.clearQueue()
        }
      }

      function shuffleQueue() {
        playerStore.shuffleQueue()
      }

      watch(
        function () {
          return [allTracks.value, allTracks.value.length, startIndex.value]
        },
        function () {
          reset()
          appendNextChunk()
        },
        { immediate: true }
      )

      return {
        playerStore: playerStore,
        loading: loading,
        visibleTracks: visibleTracks,
        chunkSize: chunkSize,
        nextIndex: nextIndex,
        hasMore: hasMore,
        allTracks: allTracks,
        queueIndex: queueIndex,
        currentQueueTrack: currentQueueTrack,
        carouselItems: carouselItems,
        canGoNext: canGoNext,
        isAuroraPlaying: isAuroraPlaying,
        auroraVars: auroraVars,
        carouselCaptionTitle: carouselCaptionTitle,
        carouselCaptionSub: carouselCaptionSub,
        fallbackImage: fallbackImage,
        prevCover: prevCover,
        nextCover: nextCover,
        startIndex: startIndex,
        confirmDialog: confirmDialog,
        selectedIndexes: selectedIndexes,
        reset: reset,
        loadMore: loadMore,
        appendNextChunk: appendNextChunk,
        play: play,
        playFromList: playFromList,
        toggleSelect: toggleSelect,
        toggleSelectAll: toggleSelectAll,
        remove: remove,
        removeSelected: removeSelected,
        clear: clear,
        shuffle: shuffleQueue,
      }
    },
  })
</script>

<style scoped>
  .playing-page {
    position: relative;
    overflow: hidden;
  }

  .stage-ambient {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.45s ease, background 0.6s ease;
    z-index: 0;
  }

  .playing-page.is-aurora-playing .stage-ambient {
    opacity: calc(0.75 * var(--fx-opacity, 0.85));
    background:
      radial-gradient(ellipse 68% 44% at 50% 18%, var(--c1), transparent 76%),
      radial-gradient(ellipse 62% 48% at 72% 48%, var(--c2), transparent 78%),
      radial-gradient(ellipse 58% 46% at 24% 64%, var(--c3), transparent 80%),
      linear-gradient(
        to bottom,
        color-mix(in srgb, var(--c1) 34%, transparent) 0%,
        color-mix(in srgb, var(--c2) 22%, transparent) 42%,
        color-mix(in srgb, var(--c3) 12%, transparent) 74%,
        color-mix(in srgb, var(--c1) 5%, transparent) 100%
      );
    filter: blur(44px);
    -webkit-mask-image: linear-gradient(
      to bottom,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.72) 48%,
      rgba(0, 0, 0, 0.38) 80%,
      rgba(0, 0, 0, 0.16) 100%
    );
    mask-image: linear-gradient(
      to bottom,
      rgba(0, 0, 0, 1) 0%,
      rgba(0, 0, 0, 0.72) 48%,
      rgba(0, 0, 0, 0.38) 80%,
      rgba(0, 0, 0, 0.16) 100%
    );
    animation: auroraAmbientBreath var(--fx-duration, 1.8s) ease-in-out infinite alternate;
    animation-play-state: var(--fx-play-state, running);
  }

  .playing-content {
    position: relative;
    z-index: 1;
  }

  .carousel-section {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 8px 0 18px;
  }

  .carousel-stage {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    perspective: 900px;
    min-height: 200px;
    position: relative;
  }

  .carousel-nav {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 1px solid var(--theme-border-strong, rgba(255, 255, 255, 0.16));
    background: var(--theme-elevation-1, rgba(18, 18, 22, 0.85));
    color: var(--theme-text, #f4f4f5);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    z-index: 5;
    transition: background 0.15s, border-color 0.15s, opacity 0.15s;
  }

  .carousel-nav:hover:not(:disabled) {
    background: var(--theme-elevation-2, rgba(255, 255, 255, 0.14));
    border-color: var(--bs-primary);
  }

  .carousel-nav:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .carousel-track {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    overflow: visible;
    padding: 22px 18px;
  }

  .album-slot {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .fx-aurora-wrap {
    position: absolute;
    inset: -18px;
    border-radius: 26px;
    overflow: hidden;
    filter: blur(16px);
    opacity: 0;
    pointer-events: none;
    z-index: 1;
    transition: opacity 0.45s ease;
  }

  .playing-page.is-aurora-playing .album-slot.is-active .fx-aurora-wrap {
    opacity: calc(0.9 * var(--fx-opacity, 0.85));
  }

  .aurora-spin {
    position: absolute;
    inset: -45%;
    background: conic-gradient(from 0deg, var(--c1), var(--c2), var(--c3), transparent 65%, var(--c1));
    animation: auroraSpinSlow calc(var(--fx-duration, 1.8s) * 2.4) linear infinite;
    animation-play-state: var(--fx-play-state, running);
    will-change: transform;
  }

  .playing-page.is-aurora-playing .cover-card.is-active {
    border-color: rgba(255, 255, 255, 0.38);
    box-shadow: 0 0 28px rgba(0, 0, 0, 0.85);
  }

  @keyframes auroraSpinSlow {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
  }

  @keyframes auroraAmbientBreath {
    0% { transform: scale(0.98); }
    100% { transform: scale(1.05); }
  }

  .cover-card {
    width: 122px;
    height: 122px;
    padding: 0;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
    cursor: pointer;
    position: relative;
    flex-shrink: 0;
    opacity: 0.48;
    transform: scale(0.88);
    transition: transform 0.3s ease, opacity 0.3s ease, box-shadow 0.3s ease, border-color 0.3s ease;
    background: var(--theme-elevation-1, #141418);
  }

  .cover-card.is-near {
    opacity: 0.78;
    transform: scale(0.94);
  }

  .cover-card.is-active {
    width: 176px;
    height: 176px;
    opacity: 1;
    transform: scale(1);
    border: 2px solid #4ade80;
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.65), 0 0 28px rgba(74, 222, 128, 0.18);
    z-index: 3;
  }

  .cover-card img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-badge {
    position: absolute;
    bottom: 7px;
    left: 7px;
    background: rgba(0, 0, 0, 0.76);
    color: #4ade80;
    font-size: 10px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid rgba(74, 222, 128, 0.4);
    letter-spacing: 0.03em;
  }

  .carousel-caption {
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-width: 100%;
    padding: 0 12px;
  }

  .carousel-caption-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--theme-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .carousel-caption-sub {
    font-size: 13px;
    color: var(--theme-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (max-width: 768px) {
    .carousel-stage {
      min-height: 160px;
      gap: 8px;
    }

    .carousel-track {
      gap: 8px;
    }

    .cover-card {
      width: 82px;
      height: 82px;
    }

    .cover-card.is-active {
      width: 132px;
      height: 132px;
    }
  }
</style>
