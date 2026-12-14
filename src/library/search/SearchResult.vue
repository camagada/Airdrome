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
      <AlbumList :items="result.albums" />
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
    useQueueFeedback
  } from '@/library/queueActions'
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
        var albums = result.value.albums.slice(0, 10)

        for (var i = 0; i < albums.length; i++) {
          var fullAlbum = await api.getAlbumDetails(albums[i].id)

          if (fullAlbum && fullAlbum.tracks && fullAlbum.tracks.length) {
            tracks = radio.takeUpToX(tracks, fullAlbum.tracks)

            if (tracks.length >= 100) {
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
        var artists = result.value.artists.slice(0, 10)

        for (var i = 0; i < artists.length; i++) {
          var artistTracks = []
          var iterator = api.getTracksByArtist(artists[i].id)

          while (true) {
            var item = await iterator.next()

            if (item.done) {
              break
            }

            artistTracks = artistTracks.concat(item.value)

            if (artistTracks.length >= 20) {
              if (typeof iterator.return === 'function') {
                await iterator.return()
              }

              break
            }
          }

          tracks = tracks.concat(artistTracks.slice(0, 20))

          if (tracks.length >= 100) {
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
