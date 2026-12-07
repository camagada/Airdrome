// AddTracksToPlaylistModal.vue
<template>
  <Teleport to="body">
    <div v-if="visible" class="search-playlist-modal-wrapper">
      <div class="modal-overlay" @click="onBackdropClick" />
      <div
        class="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="searchAddToPlaylistTitle"
      >
        <div class="modal-content">
          <div class="modal-header">
            <div class="modal-heading">
              <h5 id="searchAddToPlaylistTitle" class="modal-title">
                Add to Playlist
              </h5>
              <div class="modal-subtitle">
                {{ subtitle }}
              </div>
            </div>
            <button
              type="button"
              class="btn-close-modal"
              aria-label="Close"
              title="Close"
              :disabled="submitting"
              @click="close"
            >
              &times;
            </button>
          </div>

          <div class="modal-tabs">
            <button
              type="button"
              class="modal-tab"
              :class="{ active: activeTab === 'existing' }"
              :disabled="submitting"
              @click="switchTab('existing')"
            >
              Existing playlist
            </button>
            <button
              type="button"
              class="modal-tab"
              :class="{ active: activeTab === 'new' }"
              :disabled="submitting"
              @click="switchTab('new')"
            >
              + New playlist
            </button>
          </div>

          <div class="modal-body">
            <div v-if="errorMessage" class="alert alert-danger py-2 px-3 mb-2 small" role="alert">
              {{ errorMessage }}
            </div>

            <div v-if="loadingPlaylists" class="playlist-state-box">
              <Icon icon="spin" class="me-2" />
              Loading playlists…
            </div>

            <div v-else-if="activeTab === 'existing'" class="playlist-pane">
              <input
                v-model="filterQuery"
                type="text"
                class="playlist-filter form-control"
                placeholder="Filter playlists..."
                :disabled="submitting"
              >
              <div v-if="filteredPlaylists.length" class="playlist-list">
                <button
                  v-for="item in filteredPlaylists"
                  :key="item.id"
                  type="button"
                  class="playlist-item"
                  :disabled="submitting"
                  @click="selectExistingPlaylist(item)"
                >
                  <span class="playlist-item-name text-truncate">{{ item.name }}</span>
                  <span v-if="item.trackCount != null" class="playlist-item-meta">
                    {{ formatTrackCount(item.trackCount) }}
                  </span>
                </button>
              </div>
              <div v-else class="playlist-state-box">
                No playlists found
              </div>
            </div>

            <div v-else class="playlist-pane">
              <form class="new-playlist-form" @submit.prevent="submitNewPlaylist">
                <div>
                  <label class="field-label" for="searchNewPlaylistInput">
                    New playlist name
                  </label>
                  <input
                    id="searchNewPlaylistInput"
                    ref="newNameInput"
                    v-model="newPlaylistName"
                    type="text"
                    class="playlist-filter form-control mb-0"
                    placeholder="e.g. Favorites"
                    :disabled="submitting"
                  >
                </div>
                <button
                  type="submit"
                  class="btn btn-primary w-100"
                  :disabled="submitting || !newPlaylistName.trim() || !trackIds.length"
                >
                  <Icon v-if="submitting" icon="spin" class="me-2" />
                  {{ createButtonLabel }}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script>
  import { computed, defineComponent, nextTick, ref, watch } from 'vue'
  import { usePlaylistStore } from '@/library/playlist/store'
  import {
    extractTrackIds,
    filterPlaylistsByName,
    suggestPlaylistName,
  } from '@/library/search/searchPlaylistHelpers'

  export default defineComponent({
    props: {
      /** Controls modal visibility. */
      visible: { type: Boolean, default: false },
      /** Tracks to add to the selected or newly created playlist. */
      tracks: { type: Array, default: function () { return [] } },
      /** Current search query used to label the modal and prefill new playlist name. */
      query: { type: String, default: '' },
    },

    emits: ['close', 'added'],

    setup: function (props, context) {
      var emit = context.emit
      var playlistStore = usePlaylistStore()

      var activeTab = ref('existing')
      var filterQuery = ref('')
      var newPlaylistName = ref('')
      var loadingPlaylists = ref(false)
      var submitting = ref(false)
      var errorMessage = ref('')
      var newNameInput = ref(null)

      var trackIds = computed(function () {
        return extractTrackIds(props.tracks)
      })

      var subtitle = computed(function () {
        var countLabel = formatTrackCount(trackIds.value.length)
        var cleanQuery = (props.query || '').trim()

        if (cleanQuery) {
          return countLabel + ' from "' + cleanQuery + '"'
        }

        return countLabel
      })

      var filteredPlaylists = computed(function () {
        return filterPlaylistsByName(playlistStore.playlists, filterQuery.value)
      })

      var createButtonLabel = computed(function () {
        return 'Create playlist & add ' + formatTrackCount(trackIds.value.length)
      })

      function formatTrackCount(count) {
        if (count === 1) {
          return '1 track'
        }

        return count + ' tracks'
      }

      async function ensurePlaylistsLoaded() {
        if (playlistStore.playlists !== null) {
          return
        }

        loadingPlaylists.value = true

        try {
          await playlistStore.load()
        } catch (error) {
          console.error('[playlist] Failed to load playlists:', error)
          errorMessage.value = 'Could not load playlists. Please try again.'
        } finally {
          loadingPlaylists.value = false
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

          activeTab.value = 'existing'
          filterQuery.value = ''
          errorMessage.value = ''
          newPlaylistName.value = suggestPlaylistName(props.query)
          ensurePlaylistsLoaded()
        }
      )

      function switchTab(tab) {
        activeTab.value = tab
        errorMessage.value = ''

        if (tab === 'new') {
          nextTick(function () {
            if (newNameInput.value) {
              newNameInput.value.focus()
            }
          })
        }
      }

      function close() {
        if (submitting.value) {
          return
        }

        emit('close')
      }

      function onBackdropClick() {
        close()
      }

      async function selectExistingPlaylist(playlist) {
        if (submitting.value || !playlist || !trackIds.value.length) {
          return
        }

        submitting.value = true
        errorMessage.value = ''

        try {
          var ids = trackIds.value.slice()
          await playlistStore.addTracks(playlist.id, ids)
          emit('added', {
            playlistName: playlist.name,
            count: ids.length,
            created: false,
          })
          emit('close')
        } catch (error) {
          console.error('[playlist] Failed to add search tracks to playlist:', error)
          errorMessage.value = 'Could not add tracks to "' + playlist.name + '".'
        } finally {
          submitting.value = false
        }
      }

      async function submitNewPlaylist() {
        var cleanName = (newPlaylistName.value || '').trim()

        if (submitting.value || !cleanName || !trackIds.value.length) {
          return
        }

        submitting.value = true
        errorMessage.value = ''

        try {
          var ids = trackIds.value.slice()
          await playlistStore.create(cleanName, ids)
          emit('added', {
            playlistName: cleanName,
            count: ids.length,
            created: true,
          })
          emit('close')
        } catch (error) {
          console.error('[playlist] Failed to create playlist from search tracks:', error)
          errorMessage.value = 'Could not create playlist "' + cleanName + '".'
        } finally {
          submitting.value = false
        }
      }

      return {
        activeTab: activeTab,
        filterQuery: filterQuery,
        newPlaylistName: newPlaylistName,
        loadingPlaylists: loadingPlaylists,
        submitting: submitting,
        errorMessage: errorMessage,
        newNameInput: newNameInput,
        trackIds: trackIds,
        subtitle: subtitle,
        filteredPlaylists: filteredPlaylists,
        createButtonLabel: createButtonLabel,
        formatTrackCount: formatTrackCount,
        switchTab: switchTab,
        close: close,
        onBackdropClick: onBackdropClick,
        selectExistingPlaylist: selectExistingPlaylist,
        submitNewPlaylist: submitNewPlaylist,
      }
    },
  })
</script>

<style scoped>
  .search-playlist-modal-wrapper {
    position: relative;
    z-index: 9999;
  }

  .modal-overlay {
    position: fixed;
    inset: 0;
    background-color: rgba(0, 0, 0, 0.58);
    backdrop-filter: blur(3px);
    z-index: 9999;
  }

  .modal-dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background-color: var(--theme-elevation-1);
    border-radius: 12px;
    max-width: 380px;
    width: 90%;
    z-index: 10000;
    border: 1px solid var(--theme-elevation-2);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
    overflow: hidden;
  }

  .modal-header {
    padding: 14px 16px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .modal-heading {
    min-width: 0;
  }

  .modal-title {
    font-size: 15px;
    font-weight: 600;
    margin: 0;
  }

  .modal-subtitle {
    font-size: 12px;
    color: var(--bs-secondary-color, #9aa3b2);
    margin-top: 2px;
    word-break: break-word;
  }

  .btn-close-modal {
    background: transparent;
    border: none;
    color: var(--bs-secondary-color, #9aa3b2);
    width: 28px;
    height: 28px;
    border-radius: 6px;
    cursor: pointer;
    display: grid;
    place-items: center;
    font-size: 18px;
    line-height: 1;
    flex-shrink: 0;
  }

  .btn-close-modal:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
    color: var(--bs-body-color, #f3f5f8);
  }

  .modal-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    padding: 10px 16px 0;
    gap: 6px;
  }

  .modal-tab {
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: var(--bs-secondary-color, #9aa3b2);
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }

  .modal-tab.active {
    background: rgba(var(--bs-primary-rgb, 91, 140, 255), 0.16);
    border-color: rgba(var(--bs-primary-rgb, 91, 140, 255), 0.45);
    color: var(--bs-body-color, #f3f5f8);
  }

  .modal-body {
    padding: 14px 16px 16px;
  }

  .playlist-filter {
    margin-bottom: 10px;
    font-size: 13px;
  }

  .playlist-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 220px;
    overflow-y: auto;
  }

  .playlist-item {
    width: 100%;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 8px 12px;
    color: var(--bs-body-color, #f3f5f8);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    cursor: pointer;
    text-align: left;
    transition: background 0.12s, border-color 0.12s;
  }

  .playlist-item:hover:not(:disabled) {
    background: var(--theme-elevation-2);
    border-color: rgba(255, 255, 255, 0.08);
  }

  .playlist-item:disabled {
    opacity: 0.6;
    cursor: wait;
  }

  .playlist-item-name {
    font-size: 13px;
    font-weight: 500;
  }

  .playlist-item-meta {
    font-size: 11px;
    color: var(--bs-secondary-color, #9aa3b2);
    flex-shrink: 0;
  }

  .playlist-state-box {
    padding: 18px 12px;
    font-size: 13px;
    color: var(--bs-secondary-color, #9aa3b2);
    text-align: center;
  }

  .new-playlist-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field-label {
    font-size: 12px;
    color: var(--bs-secondary-color, #9aa3b2);
    display: block;
    margin-bottom: 6px;
  }
</style>
