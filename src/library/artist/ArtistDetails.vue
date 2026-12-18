<template>
  <div v-if="artist" class="main-content">
    <div class="header-wrapper header-wrapper--hero">
      <Header
        variant="hero"
        :image="heroImage"
        :hover="'Play/Pause'"
        class="cursor-pointer can-select"
        @click="shuffleNow"
      >
        <div class="header-title-wrapper">
          <div class="header-title-row">
            <div class="header-title">
              {{ artist.name }}
            </div>
            <span v-if="isAutoExcluded" class="auto-disabled-pill" aria-live="polite">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
              </svg>
              Fora de rádios e buscas automáticas
            </span>
          </div>
        </div>

        <div class="header-info-wrapper">
          <div class="header-info-one">
            <span class="text-nowrap">
              <strong>{{ artist.albumCount }}</strong> albums
            </span>
            <span class="mx-2">•</span>
            <span class="text-nowrap">
              <strong>{{ artist.trackCount }}</strong> tracks
            </span>
          </div>

          <div class="header-info-two">
            <template v-if="artist.genres.length > 0">
              <span v-for="(genreItem, index) in artist.genres" :key="genreItem.name">
                <span v-if="index > 0">, </span>
                <router-link :to="{name: 'genre', params: { id: genreItem.name }}">
                  {{ genreItem.name }}
                </router-link>
              </span>
            </template>
          </div>
        </div>

        <div class="text-nowrap">
          <b-button v-if="artist.trackCount > 0" v-longpress-tooltip variant="transparent" class="header-buttons" title="Play Artist Top Tracks" @click="playNow">
            <Icon icon="play" />
          </b-button>
          <b-button v-if="artist.trackCount > 0" v-longpress-tooltip variant="transparent" class="header-buttons" title="Artist Shuffle" @click="shuffleNow">
            <Icon icon="random" />
          </b-button>
          <b-button v-if="artist.trackCount > 0" v-longpress-tooltip variant="transparent" class="header-buttons" title="Artist Radio" @click="RadioNow">
            <Icon icon="radio" />
          </b-button>
          <b-button v-if="artist.trackCount > 0" v-longpress-tooltip variant="transparent" class="header-buttons" title="Like Artist" @click="toggleFavourite">
            <Icon :icon="favouriteIcon" />
          </b-button>
          <b-button
            v-longpress-tooltip
            variant="transparent"
            class="header-buttons"
            :class="{ 'is-auto-blocked': isAutoExcluded }"
            :aria-pressed="isAutoExcluded ? 'true' : 'false'"
            :title="isAutoExcluded ? 'Reativar em rádios e buscas automáticas' : 'Desativar em rádios e buscas automáticas'"
            :aria-label="isAutoExcluded ? 'Reativar em rádios e buscas automáticas' : 'Desativar em rádios e buscas automáticas'"
            @click="toggleAutoExclude"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
            </svg>
          </b-button>
          <ExternalLink :href="listenBrainzUrl" class="btn btn-link header-buttons" title="MusicBrainz">
            <IconMusicBrainz />
          </ExternalLink>
          <OverflowMenu direction="up" variant="transparent" class="header-buttons">
            <TrackMenuItem v-if="artist.trackCount > 0" icon="plus" class="on-top" @click="addToQueue">
              Queue
            </TrackMenuItem>
            <TrackMenuItem v-if="artist.trackCount > 0" icon="plus" class="on-top" @click="addToPlaylist">
              Playlist
            </TrackMenuItem>
            <TrackMenuItem icon="refresh" class="on-top" @click="refreshCover">
              Refresh cover
            </TrackMenuItem>
            <TrackMenuItem icon="close" class="on-top" @click="toggleAutoExclude">
              {{ isAutoExcluded ? 'Reativar no automático' : 'Desativar do automático' }}
            </TrackMenuItem>
          </OverflowMenu>
        </div>
      </Header>
    </div>
    <div class="content-wrapper content-wrapper--hero">
      <template v-if="artist.topTracks.length > 0">
        <div class="d-flex justify-content-between mt-3 mb-2">
          <div class="d-inline-flex align-items-center">
            <Icon icon="tracks" class="title-color me-2" />
            <span class="section-title">
              Top tracks
            </span>
          </div>
        </div>
        <TrackList
          :tracks="artist.topTracks"
          :no-artist="true"
        />
      </template>
      <template v-if="artist.albums.length > 0">
        <div class="d-inline-flex align-items-center">
          <Icon icon="albums" class="title-color me-2" />
          <span class="section-title">
            Albums
          </span>
        </div>
        <AlbumList :items="artist.albums" tile-size="90" :with-artist="false" :with-date="true" :allow-h-scroll="true" />
      </template>
      <template v-if="artist.similarArtist.length > 0">
        <div class="d-inline-flex align-items-center">
          <Icon icon="artists" class="title-color me-2" />
          <span class="section-title">
            Similar artists
          </span>
        </div>
        <ArtistList :items="artist.similarArtist" tile-size="90" allow-h-scroll />
      </template>
      <template v-if="artist.description">
        <div class="d-inline-flex align-items-center">
          <Icon icon="info" class="title-color me-2" />
          <span class="section-title">
            Background info
          </span>
        </div>
        <span class="d-flex justify-content-between adapt-text mb-2 can-select" style="text-align: justify;">
          {{ artist.description }}
        </span>
      </template>
    </div>
    <Teleport to="body">
      <EditPlaylistModal
        v-if="showPlaylistModal"
        :playlist="playlistDraft"
        mode="add"
        @add-to-playlist="addToExistingPlaylist"
        @create-playlist="createPlaylist"
        @close="showPlaylistModal = false"
      />
    </Teleport>

    <ChooseCoverModal
      :visible="showCoverModal"
      :artist="artist"
      :applying="isRefreshingCover"
      @close="showCoverModal = false"
      @apply="onApplyCover"
      @reset="onResetCover"
    />

    <Teleport to="body">
      <div
        v-if="autoToastMessage"
        class="artist-auto-toast"
        :class="{ warn: autoToastWarn }"
        role="status"
        aria-live="polite"
      >
        <span class="artist-auto-toast-dot" aria-hidden="true" />
        <span>{{ autoToastMessage }}</span>
      </div>
    </Teleport>
  </div>
</template>
<script>
  import { defineComponent, ref, onMounted, onBeforeUnmount, inject, computed } from 'vue'
  import AlbumList from '@/library/album/AlbumList.vue'
  import ArtistList from '@/library/artist/ArtistList.vue'
  import TrackList from '@/library/track/TrackList.vue'
  import EditPlaylistModal from '@/library/playlist/EditPlaylistModal.vue'
  import ChooseCoverModal from '@/library/album/ChooseCoverModal.vue'
  import { useFavouriteStore } from '@/library/favourite/store'
  import { usePlaylistStore } from '@/library/playlist/store'
  import { useMainStore } from '@/shared/store'
  import { usePlayerStore } from '@/player/store'
  import { useCacheStore } from '@/shared/cache'
  import IconMusicBrainz from '@/shared/components/IconMusicBrainz.vue'
  import { useRadioStore } from '@/player/radio'
  import { longPressTooltip } from '@/shared/tooltips'
  import { useLoader } from '@/shared/loader'
  import { getArtistListenBrainzUrl } from '@/shared/musicbrainz'
  import { pickArtistHeroImage } from '@/shared/catalogHelpers'
  import { applyArtistCustomCover, resetArtistCoverOverride } from '@/shared/refreshCover'
  import {
    isArtistExcludedFromAuto,
    toggleArtistExcludedFromAuto,
    excludedMapRef
  } from '@/library/artistAutoExclude'

  export default defineComponent({
    components: {
      IconMusicBrainz: IconMusicBrainz,
      AlbumList: AlbumList,
      ArtistList: ArtistList,
      TrackList: TrackList,
      EditPlaylistModal: EditPlaylistModal,
      ChooseCoverModal: ChooseCoverModal,
    },

    directives: {
      'longpress-tooltip': longPressTooltip
    },

    props: {
      /** Artist identifier from the route. */
      id: { type: String, required: true },
    },

    setup: function (props) {
      var mainStore = useMainStore()
      var favouriteStore = useFavouriteStore()
      var playlistStore = usePlaylistStore()
      var playerStore = usePlayerStore()
      var cacheStore = useCacheStore()
      var loader = useLoader()
      var radioStore = useRadioStore()

      /** Artist details, null while they are being fetched. */
      var artist = ref(null)
      var api = inject('$api')

      /** MusicBrainz / ListenBrainz URL displayed in the header. */
      var listenBrainzUrl = ref(null)

      var heroImage = computed(function () {
        return pickArtistHeroImage(artist.value, 1000)
      })

      var isFavourite = computed(function () {
        return favouriteStore.get('artist', props.id)
      })

      var isAutoExcluded = computed(function () {
        var map = excludedMapRef.value
        return isArtistExcludedFromAuto(
          props.id,
          artist.value ? artist.value.name : '',
          map
        )
      })

      var autoToastMessage = ref('')
      var autoToastWarn = ref(false)
      var autoToastTimer = null

      function showAutoToast(message, isWarn) {
        autoToastMessage.value = message
        autoToastWarn.value = !!isWarn

        if (autoToastTimer) {
          clearTimeout(autoToastTimer)
        }

        autoToastTimer = setTimeout(function () {
          autoToastMessage.value = ''
          autoToastTimer = null
        }, 3000)
      }

      onBeforeUnmount(function () {
        if (autoToastTimer) {
          clearTimeout(autoToastTimer)
          autoToastTimer = null
        }
      })

      function toggleAutoExclude() {
        if (!artist.value) {
          return
        }

        var nowExcluded = toggleArtistExcludedFromAuto({
          id: artist.value.id || props.id,
          name: artist.value.name || '',
        })

        if (nowExcluded) {
          showAutoToast(
            artist.value.name + ' desativado de rádios e buscas automáticas (play manual continua ativo).',
            true
          )
        } else {
          showAutoToast(
            artist.value.name + ' reativado para rádios e buscas automáticas.',
            false
          )
        }
      }

      var favouriteIcon = computed(function () {
        if (isFavourite.value) {
          return 'heart-fill'
        }

        return 'heart'
      })

      async function playNow() {
        return await playerStore.playNow(artist.value.topTracks)
      }

      async function shuffleNow() {
        return await radioStore.shuffleArtist(props.id)
      }

      async function RadioNow() {
        return await radioStore.radioArtist(props.id)
      }

      async function toggleFavourite() {
        return await favouriteStore.toggle('artist', props.id)
      }

      function toggleAlbumSortOrder() {
        return mainStore.toggleArtistAlbumSortOrder()
      }

      // "Playlist +": open a form to pick an existing playlist or create a new
      // one (name pre-filled with the artist name), then add all tracks of the
      // artist (from all their albums). Tracks are only fetched once the
      // target playlist is known.
      var showPlaylistModal = ref(false)

      /** Draft playlist used to prefill the playlist creation form. */
      var playlistDraft = computed(function () {
        var name = ''

        if (artist.value && artist.value.name) {
          name = artist.value.name
        }

        return {
          name: name,
          comment: '',
          isPublic: false,
        }
      })

      /**
       * Collect the IDs of every track of the artist.
       *
       * @returns {Promise<string[]>}
       */
      async function fetchAllTrackIds() {
        var ids = []
        var iterator = api.getTracksByArtist(props.id)

        while (true) {
          var item = await iterator.next()

          if (item.done) {
            break
          }

          var tracks = item.value

          for (var i = 0; i < tracks.length; i++) {
            ids.push(tracks[i].id)
          }
        }

        return ids
      }

      function addToQueue() {
        if (artist.value && artist.value.topTracks && artist.value.topTracks.length) {
          playerStore.addToQueue(artist.value.topTracks)
        }
      }

      async function addToPlaylist() {
        if (!artist.value) {
          return
        }

        if (playlistStore.playlists === null) {
          loader.showLoading()

          try {
            await playlistStore.load()
          } catch (err) {
            console.error(err)
            return
          } finally {
            loader.hideLoading()
          }
        }

        showPlaylistModal.value = true
      }

      async function addToExistingPlaylist(playlistId) {
        showPlaylistModal.value = false
        loader.showLoading()

        try {
          var ids = await fetchAllTrackIds()
          await playlistStore.addUniqueTracks(playlistId, ids)
        } catch (err) {
          console.error(err)
        } finally {
          loader.hideLoading()
        }
      }

      async function createPlaylist(name) {
        showPlaylistModal.value = false
        loader.showLoading()

        try {
          var ids = await fetchAllTrackIds()
          await playlistStore.addToPlaylistByName(name, ids)
        } catch (err) {
          console.error(err)
        } finally {
          loader.hideLoading()
        }
      }

      var showCoverModal = ref(false)
      var isRefreshingCover = ref(false)

      function refreshCover() {
        showCoverModal.value = true
      }

      async function onApplyCover(candidate) {
        if (!artist.value || !candidate || !candidate.imageUrl || isRefreshingCover.value) {
          return
        }

        isRefreshingCover.value = true
        loader.showLoading()

        try {
          var updated = await applyArtistCustomCover({
            artist: artist.value,
            imageUrl: candidate.imageUrl,
            api: api,
            cacheStore: cacheStore
          })

          if (updated) {
            artist.value = updated
          }

          showCoverModal.value = false
        } catch (error) {
          console.error('[ArtistDetails] Failed to apply custom cover:', error)
        } finally {
          isRefreshingCover.value = false
          loader.hideLoading()
        }
      }

      async function onResetCover() {
        if (isRefreshingCover.value) {
          return
        }

        isRefreshingCover.value = true
        loader.showLoading()

        try {
          var restored = await resetArtistCoverOverride({
            artistId: props.id,
            coverArt: artist.value ? artist.value.coverArt : null,
            api: api,
            cacheStore: cacheStore
          })

          if (restored) {
            artist.value = restored
          }

          showCoverModal.value = false
        } catch (error) {
          console.error('[ArtistDetails] Failed to reset cover:', error)
        } finally {
          isRefreshingCover.value = false
          loader.hideLoading()
        }
      }

      // Fetch artist details
      async function fetchArtist() {
        loader.showLoading()

        try {
          artist.value = await api.getArtistDetails(props.id)

          if (artist.value.musicBrainzUrl) {
            listenBrainzUrl.value = artist.value.musicBrainzUrl
          } else {
            try {
              listenBrainzUrl.value = await getArtistListenBrainzUrl(artist.value.name)
            } catch (err) {
              listenBrainzUrl.value = null
            }
          }
        } finally {
          loader.hideLoading()
        }
      }

      fetchArtist()

      return {
        mainStore: mainStore,
        favouriteStore: favouriteStore,
        playlistStore: playlistStore,
        playerStore: playerStore,
        artist: artist,
        heroImage: heroImage,
        isFavourite: isFavourite,
        isAutoExcluded: isAutoExcluded,
        autoToastMessage: autoToastMessage,
        autoToastWarn: autoToastWarn,
        toggleAutoExclude: toggleAutoExclude,
        favouriteIcon: favouriteIcon,
        playNow: playNow,
        shuffleNow: shuffleNow,
        RadioNow: RadioNow,
        toggleFavourite: toggleFavourite,
        toggleAlbumSortOrder: toggleAlbumSortOrder,
        addToQueue: addToQueue,
        addToPlaylist: addToPlaylist,
        addToExistingPlaylist: addToExistingPlaylist,
        createPlaylist: createPlaylist,
        showPlaylistModal: showPlaylistModal,
        playlistDraft: playlistDraft,
        showCoverModal: showCoverModal,
        isRefreshingCover: isRefreshingCover,
        refreshCover: refreshCover,
        onApplyCover: onApplyCover,
        onResetCover: onResetCover,
        listenBrainzUrl: listenBrainzUrl,
      }
    },
  })
</script>

<style scoped>
  .header-title-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .auto-disabled-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(245, 158, 11, 0.16);
    border: 1px solid rgba(245, 158, 11, 0.42);
    color: #fcd34d;
    font-size: 12px;
    font-weight: 600;
    backdrop-filter: blur(6px);
  }

  .header-buttons.is-auto-blocked {
    color: #f59e0b !important;
    background: rgba(245, 158, 11, 0.16) !important;
    border: 1px solid rgba(245, 158, 11, 0.45);
    border-radius: 999px;
  }

  .header-buttons.is-auto-blocked:hover {
    color: #fcd34d !important;
    background: rgba(245, 158, 11, 0.24) !important;
  }

  .artist-auto-toast {
    position: fixed;
    bottom: 84px;
    right: 22px;
    background: var(--theme-elevation-2, #1a1a1f);
    border: 1px solid var(--theme-border-strong, rgba(255, 255, 255, 0.14));
    color: var(--theme-text, #f4f4f5);
    padding: 12px 16px;
    border-radius: 12px;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.55);
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 10px;
    z-index: 10050;
    max-width: 380px;
  }

  .artist-auto-toast-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--bs-primary, #1aa3b0);
    flex: 0 0 auto;
  }

  .artist-auto-toast.warn .artist-auto-toast-dot {
    background: #f59e0b;
  }
</style>
