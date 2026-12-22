// SearchResult.vue
<template>
  <div class="main-content">
    <div v-if="result.albums.length > 0" class="pb-2 pt-3">
      <div class="d-flex align-items-center justify-content-between">
        <router-link v-if="!type" :to="{params: {type: 'album'}, query: $route.query}" class="d-inline-flex align-items-center text-muted">
          <Icon icon="albums" class="title-color me-2" />
          <span class="section-title">
            Albums
          </span>
        </router-link>
        <div v-else class="d-inline-flex align-items-center">
          <Icon icon="albums" class="title-color me-2" />
          <span class="section-title">
            Albums
          </span>
        </div>
        <div class="search-header-actions">
          <b-button
            v-longpress-tooltip
            variant="transparent"
            class="search-queue-btn"
            :class="{ 'is-added': !!queueAddedMap.albums }"
            :disabled="queueInFlight.albums"
            title="Add albums to queue"
            aria-label="Add albums to queue"
            @click="queueAlbums()"
          >
            <Icon :icon="queueAddedMap.albums ? 'check' : 'plus'" />
          </b-button>
          <b-button
            v-longpress-tooltip
            variant="transparent"
            title="Albums Radio"
            @click="radioAlbums()"
          >
            <Icon icon="radio" />
          </b-button>
        </div>
      </div>
      <div v-if="albumYearGroups.length > 1" class="year-filter-bar" role="tablist" aria-label="Filter albums by year">
        <button
          type="button"
          class="year-chip"
          :class="{ active: selectedAlbumYear === 'all' }"
          @click="selectedAlbumYear = 'all'"
        >
          All
        </button>
        <button
          v-for="group in albumYearGroups"
          :key="'chip-' + group.key"
          type="button"
          class="year-chip"
          :class="{ active: selectedAlbumYear === group.key }"
          @click="selectedAlbumYear = group.key"
        >
          {{ group.label }}
        </button>
      </div>

      <div
        v-for="group in visibleAlbumYearGroups"
        :key="'group-' + group.key"
        class="year-group"
        :class="{ collapsed: !!collapsedYearGroups[group.key] }"
      >
        <div class="year-group-header">
          <button
            type="button"
            class="year-group-left"
            :aria-expanded="!collapsedYearGroups[group.key]"
            @click="toggleYearGroup(group.key)"
          >
            <span class="year-chevron" aria-hidden="true">▾</span>
            <span class="year-label">{{ group.label }}</span>
            <span class="year-pill">
              {{ group.albums.length }} {{ group.albums.length === 1 ? 'album' : 'albums' }}
            </span>
          </button>
          <button
            type="button"
            class="year-queue-btn"
            :class="{ 'is-added': !!queueAddedMap['year-' + group.key] }"
            :disabled="!!queueYearInFlight[group.key]"
            :title="'Add ' + group.label + ' albums to queue'"
            :aria-label="'Add ' + group.label + ' albums to queue'"
            @click.stop="queueYearAlbums(group)"
          >
            <Icon :icon="queueAddedMap['year-' + group.key] ? 'check' : 'plus'" />
            <span>{{ group.label }}</span>
          </button>
        </div>

        <AlbumList v-show="!collapsedYearGroups[group.key]" :items="group.albums" />
      </div>
    </div>

    <div v-if="result.artists.length > 0" class="pb-2 pt-3">
      <div class="d-flex align-items-center justify-content-between">
        <router-link v-if="!type" :to="{params: {type: 'artist'}, query: $route.query}" class="d-inline-flex align-items-center text-muted">
          <Icon icon="artists" class="title-color me-2" />
          <span class="section-title">
            Artists
          </span>
        </router-link>
        <div v-else class="d-inline-flex align-items-center">
          <Icon icon="artists" class="title-color me-2" />
          <span class="section-title">
            Artists
          </span>
        </div>
        <div class="search-header-actions">
          <b-button
            v-longpress-tooltip
            variant="transparent"
            class="search-queue-btn"
            :class="{ 'is-added': !!queueAddedMap.artists }"
            :disabled="queueInFlight.artists"
            title="Add artist top tracks to queue"
            aria-label="Add artist top tracks to queue"
            @click="queueArtists()"
          >
            <Icon :icon="queueAddedMap.artists ? 'check' : 'plus'" />
          </b-button>
          <b-button
            v-longpress-tooltip
            variant="transparent"
            title="Artists Radio"
            @click="radioArtists()"
          >
            <Icon icon="radio" />
          </b-button>
        </div>
      </div>
      <ArtistList :items="result.artists" />
    </div>

    <div v-if="result.tracks.length > 0" class="pb-2 pt-3">
      <div class="d-flex align-items-center justify-content-between">
        <router-link v-if="!type" :to="{params: {type: 'track'}, query: $route.query}" class="d-inline-flex align-items-center text-muted">
          <Icon icon="tracks" class="title-color me-2" />
          <span class="section-title">
            Tracks
          </span>
        </router-link>
        <div v-else class="d-inline-flex align-items-center">
          <Icon icon="tracks" class="title-color me-2" />
          <span class="section-title">
            Tracks
          </span>
        </div>
        <div class="search-header-actions">
          <b-button
            v-longpress-tooltip
            variant="transparent"
            class="search-queue-btn"
            :class="{ 'is-added': !!queueAddedMap.tracks }"
            title="Add all tracks to queue"
            aria-label="Add all tracks to queue"
            @click="queueTracks()"
          >
            <Icon :icon="queueAddedMap.tracks ? 'check' : 'plus'" />
          </b-button>
          <b-button
            v-longpress-tooltip
            variant="transparent"
            class="search-playlist-btn"
            title="Add all tracks to playlist"
            aria-label="Add all tracks to playlist"
            @click="openAddToPlaylistModal"
          >
            + Playlist
          </b-button>
        </div>
      </div>
      <TrackList :tracks="result.tracks" />
    </div>
    <EmptyIndicator v-if="!loading && !hasResult && !hasMore" label="No results" />
    <InfiniteLoader :loading="loading" :has-more="hasMore" @load-more="loadMore" />

    <AddTracksToPlaylistModal
      :visible="showAddToPlaylistModal"
      :tracks="result.tracks"
      :query="query"
      @close="showAddToPlaylistModal = false"
      @added="onTracksAddedToPlaylist"
    />

    <Teleport to="body">
      <div v-if="toastMessage" class="search-playlist-toast" role="status" aria-live="polite">
        <Icon icon="check" class="search-playlist-toast-icon" />
        <span>{{ toastMessage }}</span>
      </div>
    </Teleport>
  </div>
</template>
<script>
  import { defineComponent, inject, ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
  import AlbumList from '@/library/album/AlbumList.vue'
  import ArtistList from '@/library/artist/ArtistList.vue'
  import TrackList from '@/library/track/TrackList.vue'
  import AddTracksToPlaylistModal from '@/library/search/AddTracksToPlaylistModal.vue'
  import { useRadioStore } from '@/player/radio'
  import { usePlayerStore } from '@/player/store'
  import {
    queueSearchAlbums,
    queueSearchArtists,
    queueSearchTracks,
    groupAlbumsByYear,
    useQueueFeedback
  } from '@/library/queueActions'
  import {
    filterAlbumsExcludingArtists,
    filterArtistsExcludingArtists
  } from '@/library/artistAutoExclude'
  import { longPressTooltip } from '@/shared/tooltips'

  export default defineComponent({
    components: {
      AlbumList: AlbumList,
      ArtistList: ArtistList,
      TrackList: TrackList,
      AddTracksToPlaylistModal: AddTracksToPlaylistModal,
    },

    directives: {
      'longpress-tooltip': longPressTooltip
    },

    props: {
      /** Search terms. */
      query: { type: String, required: true },
      /** Optional result type filter (album, artist or track). */
      type: { type: String, default: null },
    },

    setup: function (props) {
      var api = inject('$api')
      var radio = useRadioStore()
      var playerStore = usePlayerStore()
      var queueFeedback = useQueueFeedback()
      var queueInFlight = reactive({
        albums: false,
        artists: false,
      })
      var queueYearInFlight = reactive({})
      var selectedAlbumYear = ref('all')
      var collapsedYearGroups = reactive({})

      var albumYearGroups = computed(function () {
        return groupAlbumsByYear(result.value.albums)
      })

      var visibleAlbumYearGroups = computed(function () {
        if (selectedAlbumYear.value === 'all') {
          return albumYearGroups.value
        }

        var filtered = albumYearGroups.value.filter(function (group) {
          return group.key === selectedAlbumYear.value
        })

        return filtered.length ? filtered : albumYearGroups.value
      })

      /** Search results grouped by media type. */
      var result = ref({
        albums: [],
        artists: [],
        tracks: [],
      })

      var loading = ref(false)
      var offset = ref(0)
      var hasMore = ref(true)
      var showAddToPlaylistModal = ref(false)
      var toastMessage = ref('')
      var toastTimer = null

      var key = computed(function () {
        return '' + props.type + props.query
      })

      var hasResult = computed(function () {
        return result.value.albums.length > 0 ||
          result.value.artists.length > 0 ||
          result.value.tracks.length > 0
      })

      watch(key, function () {
        result.value.albums = []
        result.value.artists = []
        result.value.tracks = []
        offset.value = 0
        hasMore.value = true
        loading.value = false
        selectedAlbumYear.value = 'all'
      }, { immediate: true })

      async function loadMore() {
        loading.value = true

        var res = await api.search(props.query, props.type, 20, offset.value)
        var size = res.albums.length + res.artists.length + res.tracks.length

        for (var i = 0; i < res.albums.length; i++) {
          result.value.albums.push(res.albums[i])
        }

        for (var j = 0; j < res.artists.length; j++) {
          result.value.artists.push(res.artists[j])
        }

        for (var k = 0; k < res.tracks.length; k++) {
          result.value.tracks.push(res.tracks[k])
        }

        offset.value += size
        hasMore.value = size >= 20
        loading.value = false
      }

      // Radio functions
      async function radioAlbums() {
        if (!result.value.albums.length) {
          return
        }

        var tracks = []
        var albums = filterAlbumsExcludingArtists(result.value.albums).slice(0, 15)

        for (var i = 0; i < albums.length; i++) {
          var fullAlbum = await api.getAlbumDetails(albums[i].id)

          if (fullAlbum && fullAlbum.tracks && fullAlbum.tracks.length) {
            tracks = radio.takeUpToX(tracks, fullAlbum.tracks, 200)

            if (tracks.length >= 200) {
              break
            }
          }
        }

        if (tracks.length) {
          await radio.playRandomOrTracks({ tracks: tracks })
        }
      }

      async function radioArtists() {
        if (!result.value.artists.length) {
          return
        }

        var tracks = []
        var artists = filterArtistsExcludingArtists(result.value.artists).slice(0, 15)

        for (var i = 0; i < artists.length; i++) {
          var artistTracks = []
          var iterator = api.getTracksByArtist(artists[i].id)

          while (true) {
            var item = await iterator.next()

            if (item.done) {
              break
            }

            artistTracks = artistTracks.concat(item.value)

            if (artistTracks.length >= 30) {
              if (typeof iterator.return === 'function') {
                await iterator.return()
              }

              break
            }
          }

          tracks = tracks.concat(artistTracks.slice(0, 30))

          if (tracks.length >= 200) {
            break
          }
        }

        if (tracks.length) {
          await radio.playRandomOrTracks({ tracks: tracks })
        }
      }

      async function queueAlbums() {
        if (queueInFlight.albums) {
          return
        }

        queueInFlight.albums = true
        try {
          var added = await queueSearchAlbums({
            albums: result.value.albums,
            getAlbumDetails: function (id) {
              return api.getAlbumDetails(id)
            },
            playerStore: playerStore
          })

          if (added) {
            queueFeedback.markAdded('albums')
          }
        } catch (error) {
          console.warn('[SearchResult] Failed to queue albums', error)
        } finally {
          queueInFlight.albums = false
        }
      }

      async function queueArtists() {
        if (queueInFlight.artists) {
          return
        }

        queueInFlight.artists = true
        try {
          var added = await queueSearchArtists({
            artists: result.value.artists,
            getArtistDetails: function (id) {
              return api.getArtistDetails(id)
            },
            playerStore: playerStore
          })

          if (added) {
            queueFeedback.markAdded('artists')
          }
        } catch (error) {
          console.warn('[SearchResult] Failed to queue artists', error)
        } finally {
          queueInFlight.artists = false
        }
      }

      function toggleYearGroup(yearKey) {
        collapsedYearGroups[yearKey] = !collapsedYearGroups[yearKey]
      }

      async function queueYearAlbums(group) {
        if (!group || !group.albums || !group.albums.length || queueYearInFlight[group.key]) {
          return
        }

        queueYearInFlight[group.key] = true
        try {
          var added = await queueSearchAlbums({
            albums: group.albums,
            getAlbumDetails: function (id) {
              return api.getAlbumDetails(id)
            },
            playerStore: playerStore
          })

          if (added) {
            queueFeedback.markAdded('year-' + group.key)
          }
        } catch (error) {
          console.warn('[SearchResult] Failed to queue year albums', error)
        } finally {
          queueYearInFlight[group.key] = false
        }
      }

      function queueTracks() {
        if (queueSearchTracks({
          tracks: result.value.tracks,
          playerStore: playerStore
        })) {
          queueFeedback.markAdded('tracks')
        }
      }

      function openAddToPlaylistModal() {
        if (!result.value.tracks.length) {
          return
        }

        showAddToPlaylistModal.value = true
      }

      function onTracksAddedToPlaylist(payload) {
        if (!payload) {
          return
        }

        var unit = payload.count === 1 ? 'track' : 'tracks'

        if (payload.created) {
          toastMessage.value = 'Playlist "' + payload.playlistName + '" created with ' +
            payload.count + ' ' + unit + '!'
        } else {
          toastMessage.value = payload.count + ' ' + unit + ' added to "' +
            payload.playlistName + '"!'
        }

        if (toastTimer) {
          clearTimeout(toastTimer)
        }

        toastTimer = setTimeout(function () {
          toastMessage.value = ''
          toastTimer = null
        }, 3200)
      }

      onBeforeUnmount(function () {
        if (toastTimer) {
          clearTimeout(toastTimer)
          toastTimer = null
        }
      })

      return {
        result: result,
        loading: loading,
        offset: offset,
        hasMore: hasMore,
        key: key,
        hasResult: hasResult,
        showAddToPlaylistModal: showAddToPlaylistModal,
        toastMessage: toastMessage,
        loadMore: loadMore,
        radioAlbums: radioAlbums,
        radioArtists: radioArtists,
        queueAlbums: queueAlbums,
        queueArtists: queueArtists,
        queueTracks: queueTracks,
        queueAddedMap: queueFeedback.addedMap,
        queueInFlight: queueInFlight,
        queueYearInFlight: queueYearInFlight,
        selectedAlbumYear: selectedAlbumYear,
        collapsedYearGroups: collapsedYearGroups,
        albumYearGroups: albumYearGroups,
        visibleAlbumYearGroups: visibleAlbumYearGroups,
        toggleYearGroup: toggleYearGroup,
        queueYearAlbums: queueYearAlbums,
        openAddToPlaylistModal: openAddToPlaylistModal,
        onTracksAddedToPlaylist: onTracksAddedToPlaylist,
      }
    },
  })
</script>

<style scoped>
  .search-header-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-right: 0.5rem;
  }

  .search-queue-btn.is-added {
    color: var(--bs-primary, #34d399);
  }

  .search-playlist-btn {
    font-size: 12px;
    font-weight: 500;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid var(--theme-border-strong, rgba(255, 255, 255, 0.16));
    white-space: nowrap;
  }

  .search-playlist-btn:hover {
    border-color: var(--bs-primary, #5b8cff);
  }

  .year-filter-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin: 10px 0 14px;
  }

  .year-chip {
    background: var(--theme-elevation-1, #141821);
    border: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
    color: var(--theme-text-muted, #9aa3b2);
    border-radius: 999px;
    padding: 4px 11px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }

  .year-chip:hover {
    background: var(--theme-elevation-2, #1c2230);
    color: var(--theme-text, #f3f5f8);
  }

  .year-chip.active {
    background: color-mix(in srgb, var(--bs-primary, #5b8cff) 18%, transparent);
    border-color: color-mix(in srgb, var(--bs-primary, #5b8cff) 55%, transparent);
    color: var(--theme-text, #f3f5f8);
  }

  .year-group {
    margin-bottom: 18px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
  }

  .year-group:last-child {
    border-bottom: none;
    margin-bottom: 0;
  }

  .year-group-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }

  .year-group-left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    background: transparent;
    border: none;
    color: var(--theme-text, #f3f5f8);
    padding: 2px 0;
    font-family: inherit;
  }

  .year-chevron {
    font-size: 11px;
    color: var(--theme-text-muted, #687385);
    transition: transform 0.15s ease;
  }

  .year-group.collapsed .year-chevron {
    transform: rotate(-90deg);
  }

  .year-label {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.01em;
    color: var(--theme-text, #f3f5f8);
  }

  .year-pill {
    font-size: 11px;
    font-weight: 600;
    color: var(--theme-text-muted, #9aa3b2);
    background: var(--theme-elevation-2, #1c2230);
    border: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
    border-radius: 999px;
    padding: 2px 8px;
  }

  .year-queue-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
    background: var(--theme-elevation-1, #141821);
    color: var(--theme-text-muted, #9aa3b2);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, border-color 0.15s;
  }

  .year-queue-btn:hover {
    background: color-mix(in srgb, var(--bs-primary, #5b8cff) 16%, transparent);
    border-color: var(--bs-primary, #5b8cff);
    color: var(--theme-text, #f3f5f8);
  }

  .year-queue-btn.is-added {
    background: rgba(52, 211, 153, 0.16);
    border-color: #34d399;
    color: #a7f3d0;
  }

  .search-playlist-toast {
    position: fixed;
    bottom: 84px;
    right: 22px;
    background: #16221e;
    border: 1px solid rgba(52, 211, 153, 0.45);
    color: #d1fae5;
    padding: 11px 16px;
    border-radius: 10px;
    font-size: 13px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    gap: 8px;
    z-index: 10050;
  }

  .search-playlist-toast-icon {
    color: #34d399;
    flex-shrink: 0;
  }
</style>
