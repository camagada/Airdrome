<template>
  <Teleport to="body">
    <div v-if="visible" class="cover-modal-backdrop" @click.self="$emit('close')">
      <div
        class="cover-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chooseCoverModalTitle"
      >
        <div class="cover-modal-header">
          <div class="cover-modal-heading">
            <h2 id="chooseCoverModalTitle" class="cover-modal-title">
              Choose cover
            </h2>
            <p v-if="subtitle" class="cover-modal-subtitle">
              {{ subtitle }}
            </p>
          </div>
          <button
            type="button"
            class="cover-modal-close"
            aria-label="Close"
            @click="$emit('close')"
          >
            &times;
          </button>
        </div>

        <div class="cover-modal-search">
          <div class="cover-search-row">
            <input
              v-model="query"
              type="text"
              class="cover-search-input"
              placeholder="Search artist or album..."
              @keydown.enter.prevent="searchCovers"
            >
            <button
              type="button"
              class="btn btn-primary cover-btn-primary"
              :disabled="loading || !query.trim()"
              @click="searchCovers"
            >
              Search
            </button>
          </div>

          <div class="cover-filter-row">
            <div class="cover-source-tabs">
              <button
                type="button"
                class="cover-source-tab"
                :class="{ active: activeSource === 'all' }"
                @click="activeSource = 'all'"
              >
                All ({{ candidates.length }})
              </button>
              <button
                type="button"
                class="cover-source-tab"
                :class="{ active: activeSource === 'itunes' }"
                @click="activeSource = 'itunes'"
              >
                iTunes ({{ itunesCount }})
              </button>
              <button
                type="button"
                class="cover-source-tab"
                :class="{ active: activeSource === 'caa' }"
                @click="activeSource = 'caa'"
              >
                Cover Art Archive ({{ caaCount }})
              </button>
            </div>
            <span class="cover-local-note">Saved locally in browser</span>
          </div>
        </div>

        <div class="cover-modal-body">
          <div v-if="warnings.length && filteredCandidates.length" class="cover-warning-banner">
            Some sources were unavailable: {{ warnings.join(' • ') }}
          </div>

          <div v-if="loading" class="cover-state-box">
            <Icon icon="spin" class="me-2" />
            Searching iTunes and Cover Art Archive…
          </div>

          <div v-else-if="!filteredCandidates.length" class="cover-state-box">
            <div v-if="warnings.length && !candidates.length">
              Could not reach external cover sources. Try again or refine your search.
            </div>
            <div v-else>
              No covers found for this query. Try editing the artist or album name above.
            </div>
          </div>

          <div v-else class="cover-grid">
            <button
              v-for="item in filteredCandidates"
              :key="item.id"
              type="button"
              class="cover-card"
              :class="{ selected: selectedId === item.id }"
              @click="selectedId = item.id"
            >
              <div class="cover-thumb">
                <img
                  :src="item.thumbUrl"
                  :alt="item.title"
                  loading="lazy"
                  decoding="async"
                >
                <span class="cover-source-badge" :class="item.source">
                  {{ item.sourceName }}
                </span>
                <span class="cover-selected-check">
                  ✓
                </span>
              </div>
              <div class="cover-info-title" :title="item.title">
                {{ item.title }}
              </div>
              <div class="cover-info-meta">
                <span class="text-truncate">{{ item.artist }}</span>
                <span class="flex-shrink-0">{{ item.resolution }}</span>
              </div>
            </button>
          </div>
        </div>

        <div class="cover-modal-footer">
          <button
            type="button"
            class="btn btn-sm cover-btn-ghost"
            :disabled="applying"
            @click="$emit('reset')"
          >
            Reset to Subsonic original
          </button>
          <div class="cover-footer-right">
            <button
              type="button"
              class="btn btn-sm cover-btn-ghost"
              :disabled="applying"
              @click="$emit('close')"
            >
              Cancel
            </button>
            <button
              type="button"
              class="btn btn-sm btn-primary cover-btn-primary"
              :disabled="!selectedCandidate || applying"
              @click="confirmApply"
            >
              Apply cover
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script>
  import { defineComponent, ref, computed, watch } from 'vue'
  import { searchExternalCovers } from '@/shared/coverSearch'

  export default defineComponent({
    name: 'ChooseCoverModal',

    props: {
      visible: { type: Boolean, required: true },
      album: { type: Object, default: null },
      artist: { type: Object, default: null },
      fallbackArtist: { type: String, default: '' },
      fallbackAlbum: { type: String, default: '' },
      applying: { type: Boolean, default: false },
    },

    emits: ['close', 'apply', 'reset'],

    setup: function (props, context) {
      var emit = context.emit
      var query = ref('')
      var activeSource = ref('all')
      var loading = ref(false)
      var candidates = ref([])
      var warnings = ref([])
      var selectedId = ref(null)
      var searchToken = 0

      var artistName = computed(function () {
        if (props.artist && props.artist.name) {
          return props.artist.name
        }

        if (props.album && props.album.artists && props.album.artists.length && props.album.artists[0].name) {
          return props.album.artists[0].name
        }

        return props.fallbackArtist || ''
      })

      var albumName = computed(function () {
        if (props.album && props.album.name) {
          return props.album.name
        }

        return props.fallbackAlbum || ''
      })

      var subtitle = computed(function () {
        if (artistName.value && albumName.value) {
          return artistName.value + ' — ' + albumName.value
        }

        return albumName.value || artistName.value || ''
      })

      var itunesCount = computed(function () {
        var count = 0

        for (var i = 0; i < candidates.value.length; i++) {
          if (candidates.value[i].source === 'itunes') {
            count += 1
          }
        }

        return count
      })

      var caaCount = computed(function () {
        var count = 0

        for (var i = 0; i < candidates.value.length; i++) {
          if (candidates.value[i].source === 'caa') {
            count += 1
          }
        }

        return count
      })

      var filteredCandidates = computed(function () {
        if (activeSource.value === 'all') {
          return candidates.value
        }

        return candidates.value.filter(function (item) {
          return item.source === activeSource.value
        })
      })

      var selectedCandidate = computed(function () {
        if (!selectedId.value) {
          return null
        }

        for (var i = 0; i < candidates.value.length; i++) {
          if (candidates.value[i].id === selectedId.value) {
            return candidates.value[i]
          }
        }

        return null
      })

      async function searchCovers() {
        var q = query.value.trim()

        if (!q) {
          return
        }

        var token = searchToken + 1
        searchToken = token
        loading.value = true
        warnings.value = []
        selectedId.value = null

        try {
          var res = await searchExternalCovers(q)

          if (token !== searchToken) {
            return
          }

          candidates.value = res.candidates
          warnings.value = res.errors
        } catch (err) {
          if (token === searchToken) {
            candidates.value = []
            warnings.value = [err && err.message ? err.message : 'Search failed']
          }
        } finally {
          if (token === searchToken) {
            loading.value = false
          }
        }
      }

      function confirmApply() {
        if (selectedCandidate.value) {
          emit('apply', selectedCandidate.value)
        }
      }

      watch(
        function () {
          return props.visible
        },
        function (isVisible) {
          if (!isVisible) {
            return
          }

          activeSource.value = 'all'
          selectedId.value = null
          candidates.value = []
          warnings.value = []

          var initialParts = []

          if (artistName.value) {
            initialParts.push(artistName.value)
          }

          if (albumName.value) {
            initialParts.push(albumName.value)
          }

          query.value = initialParts.join(' ')

          if (query.value.trim()) {
            searchCovers()
          }
        }
      )

      return {
        query: query,
        activeSource: activeSource,
        loading: loading,
        candidates: candidates,
        warnings: warnings,
        selectedId: selectedId,
        subtitle: subtitle,
        itunesCount: itunesCount,
        caaCount: caaCount,
        filteredCandidates: filteredCandidates,
        selectedCandidate: selectedCandidate,
        searchCovers: searchCovers,
        confirmApply: confirmApply,
      }
    },
  })
</script>

<style scoped>
  .cover-modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(6, 8, 12, 0.72);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    z-index: 10020;
  }

  .cover-modal {
    width: 100%;
    max-width: 720px;
    max-height: 88vh;
    background: var(--theme-elevation-1);
    color: var(--theme-text);
    border: 1px solid var(--theme-border-strong);
    border-radius: var(--theme-radius-lg, 14px);
    box-shadow: var(--theme-shadow-2, 0 24px 64px rgba(0, 0, 0, 0.65));
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .cover-modal-header {
    padding: 16px 20px 12px;
    border-bottom: 1px solid var(--theme-border);
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .cover-modal-heading {
    min-width: 0;
  }

  .cover-modal-title {
    margin: 0;
    font-size: 1.125rem;
    font-weight: 700;
  }

  .cover-modal-subtitle {
    margin: 3px 0 0;
    font-size: 0.82rem;
    color: var(--theme-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cover-modal-close {
    background: transparent;
    border: none;
    color: var(--theme-text-muted);
    font-size: 1.4rem;
    line-height: 1;
    cursor: pointer;
    padding: 2px 8px;
    border-radius: var(--theme-radius-sm, 6px);
  }

  .cover-modal-close:hover {
    background: var(--theme-elevation-2);
    color: var(--theme-text);
  }

  .cover-modal-search {
    padding: 12px 20px;
    border-bottom: 1px solid var(--theme-border);
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: rgba(255, 255, 255, 0.015);
  }

  .cover-search-row {
    display: flex;
    gap: 8px;
  }

  .cover-search-input {
    flex: 1;
    min-width: 0;
    background: var(--theme-background, var(--theme-elevation-2));
    border: 1px solid var(--theme-border-strong);
    border-radius: var(--theme-radius-sm, 6px);
    padding: 8px 12px;
    color: var(--theme-text);
    font-size: 0.88rem;
    outline: none;
  }

  .cover-search-input:focus {
    border-color: var(--bs-primary);
  }

  .cover-filter-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cover-source-tabs {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .cover-source-tab {
    background: var(--theme-elevation-2);
    border: 1px solid var(--theme-border);
    color: var(--theme-text-muted);
    border-radius: 999px;
    padding: 4px 12px;
    font-size: 0.76rem;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
  }

  .cover-source-tab.active {
    background: rgba(var(--bs-primary-rgb), 0.16);
    border-color: var(--bs-primary);
    color: var(--theme-text);
    font-weight: 600;
  }

  .cover-local-note {
    font-size: 0.75rem;
    color: var(--theme-text-muted);
  }

  .cover-modal-body {
    padding: 16px 20px;
    overflow-y: auto;
    flex: 1;
  }

  .cover-warning-banner {
    font-size: 0.78rem;
    color: var(--theme-text-muted);
    background: var(--theme-elevation-2);
    border: 1px solid var(--theme-border);
    border-radius: var(--theme-radius-sm, 6px);
    padding: 8px 12px;
    margin-bottom: 12px;
  }

  .cover-state-box {
    padding: 40px 16px;
    text-align: center;
    color: var(--theme-text-muted);
    font-size: 0.88rem;
  }

  .cover-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 12px;
  }

  .cover-card {
    background: var(--theme-elevation-2);
    border: 2px solid transparent;
    border-radius: var(--theme-radius-md, 10px);
    padding: 8px;
    cursor: pointer;
    transition: transform 0.12s, border-color 0.15s, background 0.15s;
    display: flex;
    flex-direction: column;
    gap: 6px;
    text-align: left;
    color: inherit;
  }

  .cover-card:hover {
    transform: translateY(-1px);
    border-color: var(--theme-border-strong);
  }

  .cover-card.selected {
    border-color: var(--bs-primary);
    background: rgba(var(--bs-primary-rgb), 0.12);
  }

  .cover-thumb {
    width: 100%;
    aspect-ratio: 1 / 1;
    border-radius: var(--theme-radius-sm, 6px);
    overflow: hidden;
    position: relative;
    background: var(--theme-background, #0c0e13);
  }

  .cover-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-source-badge {
    position: absolute;
    top: 6px;
    left: 6px;
    font-size: 0.64rem;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(12, 14, 19, 0.85);
    border: 1px solid rgba(255, 255, 255, 0.16);
    color: #fff;
  }

  .cover-source-badge.itunes {
    color: #fda4af;
  }

  .cover-source-badge.caa {
    color: #93c5fd;
  }

  .cover-selected-check {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 22px;
    height: 22px;
    border-radius: 999px;
    background: var(--bs-primary);
    color: #fff;
    font-size: 0.75rem;
    font-weight: 700;
    display: none;
    align-items: center;
    justify-content: center;
  }

  .cover-card.selected .cover-selected-check {
    display: flex;
  }

  .cover-info-title {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--theme-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .cover-info-meta {
    font-size: 0.72rem;
    color: var(--theme-text-muted);
    display: flex;
    justify-content: space-between;
    gap: 6px;
  }

  .cover-modal-footer {
    padding: 12px 20px;
    border-top: 1px solid var(--theme-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    background: rgba(255, 255, 255, 0.015);
  }

  .cover-footer-right {
    display: flex;
    gap: 8px;
  }

  .cover-btn-ghost {
    background: transparent;
    border: 1px solid var(--theme-border-strong);
    color: var(--theme-text);
    border-radius: var(--theme-radius-sm, 6px);
    padding: 6px 12px;
    font-size: 0.82rem;
  }

  .cover-btn-ghost:hover:not(:disabled) {
    background: var(--theme-elevation-2);
  }

  .cover-btn-primary {
    font-size: 0.82rem;
    font-weight: 600;
  }

  @media (max-width: 600px) {
    .cover-grid {
      grid-template-columns: repeat(2, 1fr);
    }
  }
</style>
