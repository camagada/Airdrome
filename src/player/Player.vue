// Player.vue
<template>
  <div
    class="player"
    :class="{ visible: track || isRemoteControl }"
  >
    <div
      class="player-shape"
      @contextmenu.prevent="onInfoContextMenu"
      @mousedown="onInfoMouseDown"
      @mousemove="onInfoMouseMove"
      @mouseup="onInfoMouseUp"
      @mouseleave="onInfoMouseUp"
      @touchstart.passive="onInfoTouchStart"
      @touchmove.passive="onInfoTouchMove"
      @touchend="onInfoTouchEnd"
      @touchcancel="onInfoTouchEnd"
      @click.capture="onInfoClickCapture"
    >
      <div
        v-if="remoteDevice"
        class="connect-remote-banner"
        @click.stop
      >
        <span>Controlando: {{ remoteDevice.deviceName }}</span>
      </div>

      <!-- Thin interactive progress bar at the top of the player -->
      <div
        ref="progressBarEl"
        class="player-progress-bar"
        role="slider"
        aria-label="Track progress"
        aria-valuemin="0"
        :aria-valuemax="duration"
        :aria-valuenow="Math.round(displayTime)"
        tabindex="0"
        @pointerdown="onProgressPointerDown"
        @keydown="onProgressKeyDown"
      >
        <div
          class="player-progress-fill"
          :style="{ width: progressPercent + '%' }"
        />
      </div>

      <!-- Main 3-column player bar -->
      <div class="player-bar">
        <!-- Left: Cover, Title, Artist -->
        <div class="player-left">
          <template v-if="track">
            <div
              ref="coverEl"
              class="player-cover-wrap"
              :class="{ clickable: !!track.albumId }"
              @click.stop="onAlbumClick"
              @mouseenter="showPreview"
              @mouseleave="hidePreview"
            >
              <img
                v-if="track.image"
                :src="track.image"
                class="player-cover"
                alt=""
              >
              <img
                v-else
                src="@/shared/assets/fallback.svg"
                class="player-cover"
                alt=""
              >
            </div>

            <div class="player-track-meta">
              <router-link
                v-if="track.albumId"
                :to="{ name: 'album', params: { id: track.albumId } }"
                class="player-title player-link"
                @click.stop
              >
                {{ track.title }}
              </router-link>
              <div v-else class="player-title">
                {{ track.title }}
              </div>

              <router-link
                v-if="track.artists && track.artists.length && track.artists[0].id"
                :to="{ name: 'artist', params: { id: track.artists[0].id } }"
                class="player-artist player-link"
                @click.stop
              >
                {{ artistLabel }}
              </router-link>
              <div v-else-if="artistLabel" class="player-artist">
                {{ artistLabel }}
              </div>
            </div>
          </template>
        </div>

        <!-- Center: Shuffle, Prev, Play/Pause, Next, Repeat -->
        <div class="player-center">
          <button
            v-longpress-tooltip
            type="button"
            class="icon-btn"
            :class="{ 'is-active': shuffleActive }"
            aria-label="Shuffle"
            title="Shuffle"
            @click.stop="toggleShuffle"
          >
            <Icon icon="shuffle" />
          </button>

          <button
            v-longpress-tooltip
            type="button"
            class="icon-btn"
            aria-label="Previous track"
            title="Previous track"
            @click.stop="back"
          >
            <Icon icon="skip-start" />
          </button>

          <button
            v-longpress-tooltip
            type="button"
            class="play-btn"
            :class="{ 'is-buffering': isBuffering }"
            :aria-label="playTitle"
            :title="playTitle"
            @click.stop="playPause"
          >
            <span class="ring-spinner" aria-hidden="true" />
            <Icon :icon="playIcon" />
          </button>

          <button
            v-longpress-tooltip
            type="button"
            class="icon-btn"
            aria-label="Next track"
            title="Next track"
            @click.stop="next"
          >
            <Icon icon="skip-end" />
          </button>

          <button
            v-longpress-tooltip
            type="button"
            class="icon-btn"
            :class="{
              'is-active': repeatMode !== 'off',
              'repeat-one': repeatMode === 'one'
            }"
            :aria-label="repeatTitle"
            :title="repeatTitle"
            @click.stop="toggleRepeat"
          >
            <Icon icon="repeat" />
          </button>
        </div>

        <!-- Right: Time, Favourite, Volume, More actions -->
        <div class="player-right">
          <span class="player-time">{{ formattedTime }}</span>

          <button
            v-longpress-tooltip
            type="button"
            class="fav-btn"
            :class="{ liked: isFavourite }"
            aria-label="Like"
            title="Like"
            @click.stop="toggleFavourite"
          >
            <Icon :icon="favouriteIcon" />
          </button>

          <div ref="volumeWrapEl" class="volume-wrap">
            <button
              v-longpress-tooltip
              type="button"
              class="circle-btn"
              aria-label="Volume"
              title="Volume"
              @click.stop="toggleVolumePopover"
            >
              <Icon :icon="volumeIcon" />
            </button>

            <div
              v-if="volumeOpen"
              class="volume-popover"
              @click.stop
            >
              <button
                type="button"
                class="volume-mute-btn"
                :aria-label="isMuted ? 'Unmute' : 'Mute'"
                :title="isMuted ? 'Unmute' : 'Mute'"
                @click.stop="toggleMute"
              >
                <Icon :icon="volumeIcon" />
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="activeVolume"
                aria-label="Volume slider"
                class="volume-range"
                @input="onVolumeInput"
              >
              <span class="volume-value">{{ volumePercent }}%</span>
            </div>
          </div>

          <button
            v-if="connectState.enabled"
            v-longpress-tooltip
            type="button"
            class="circle-btn connect-devices-btn"
            :class="{
              'connect-active': !!remoteDevice,
              'has-other-devices': otherDevices.length > 0
            }"
            aria-label="Dispositivos"
            title="Dispositivos"
            @click.stop="openConnectPicker"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="4" y="2" width="16" height="20" rx="2" />
              <circle cx="12" cy="14" r="4" />
              <line x1="12" y1="6" x2="12.01" y2="6" />
            </svg>
          </button>

          <div class="more-wrap">
            <OverflowMenu direction="up" class="player-overflow-btn">
              <TrackMenuItem icon="playlist" class="on-top" @click="goToQueue">
                Queue
              </TrackMenuItem>
              <TrackMenuItem
                v-if="track && track.albumId"
                icon="albums"
                class="on-top"
                @click="onAlbumClick"
              >
                Go to Album
              </TrackMenuItem>
              <TrackMenuItem
                v-if="track && track.artists && track.artists.length && track.artists[0].id"
                icon="artists"
                class="on-top"
                @click="goToArtist"
              >
                Go to Artist
              </TrackMenuItem>
              <TrackMenuItem icon="info" class="on-top" @click="openInfo">
                Track Info
              </TrackMenuItem>
              <hr class="dropdown-divider">
              <TrackMenuItem
                v-if="track && track.replayGain"
                icon="music-note"
                class="on-top"
                @click="toggleReplayGain"
              >
                ReplayGain ({{ replayGainLabel }})
              </TrackMenuItem>
              <TrackMenuItem
                :icon="stereoWidthEnabled ? 'soundwave-circle-filled' : 'soundwave-circle'"
                class="on-top"
                @click="toggleStereoWidth"
              >
                Stereo width {{ stereoWidthEnabled ? 'On' : 'Off' }}
              </TrackMenuItem>
            </OverflowMenu>
          </div>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="connectPickerOpen"
        class="connect-modal-overlay"
        @click="connectPickerOpen = false"
      />
      <div
        v-if="connectPickerOpen"
        class="connect-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Dispositivos"
        @click.stop
      >
        <div class="connect-modal-header">
          <span class="connect-modal-title">Dispositivos</span>
          <span
            class="connect-mode-badge"
            :class="{ green: !!remoteDevice }"
          >
            {{ remoteDevice ? 'Modo: Controle Remoto' : 'Modo: Local' }}
          </span>
        </div>

        <div class="connect-modal-body">
          <div
            class="connect-device-card"
            :class="{ active: !remoteDevice }"
          >
            <div class="connect-device-top">
              <div class="connect-device-meta">
                <div class="connect-device-icon">
                  {{ connectState.platform === 'ios' || connectState.platform === 'android' ? '📱' : '💻' }}
                </div>
                <div class="connect-device-text">
                  <div class="connect-device-name">
                    {{ connectState.deviceName }} (Este dispositivo)
                  </div>
                  <div class="connect-device-sub">
                    {{ localDeviceSubtitle }}
                  </div>
                </div>
              </div>
              <span v-if="!remoteDevice" class="connect-mode-badge green">Ativo</span>
            </div>
            <div v-if="remoteDevice" class="connect-device-actions">
              <button
                type="button"
                class="connect-btn primary"
                @click="switchToLocal"
              >
                Tocar neste dispositivo
              </button>
            </div>
          </div>

          <div
            v-if="!otherDevices.length"
            class="connect-empty"
          >
            {{ connectState.connected ? 'Nenhum outro dispositivo online nesta conta.' : 'Conectando ao Airdrome Connect...' }}
          </div>

          <div
            v-for="device in otherDevices"
            :key="device.deviceId"
            class="connect-device-card"
            :class="{ active: remoteDevice && remoteDevice.deviceId === device.deviceId }"
          >
            <div class="connect-device-top">
              <div class="connect-device-meta">
                <div class="connect-device-icon">
                  {{ device.platform === 'ios' || device.platform === 'android' ? '📱' : '💻' }}
                </div>
                <div class="connect-device-text">
                  <div class="connect-device-name">
                    {{ device.deviceName }}
                  </div>
                  <div class="connect-device-sub">
                    {{ formatDeviceSubtitle(device) }}
                  </div>
                </div>
              </div>
              <span
                class="connect-mode-badge"
                :class="{ green: remoteDevice && remoteDevice.deviceId === device.deviceId }"
              >
                {{ remoteDevice && remoteDevice.deviceId === device.deviceId ? 'Ativo' : 'Online' }}
              </span>
            </div>
            <div class="connect-device-actions">
              <button
                type="button"
                class="connect-btn green"
                :disabled="device.allowRemote === false"
                @click="controlDevice(device.deviceId)"
              >
                Controlar
              </button>
              <button
                v-if="device.track || (device.queue && device.queue.length)"
                type="button"
                class="connect-btn"
                @click="transferHere(device.deviceId)"
              >
                Trazer música para cá
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <TrackInfoDialog
        :visible="infoVisible"
        :track="track"
        @close="infoVisible = false"
      />
    </Teleport>

    <!-- album cover preview (teleported so it is never clipped by the player) -->
    <Teleport to="body">
      <Transition name="cover-preview">
        <img
          v-if="previewVisible && track && track.image"
          :src="track.image"
          :style="previewStyle"
          class="cover-preview"
          alt=""
        >
      </Transition>
    </Teleport>
  </div>
</template>

<script>
  import { defineComponent, watch, ref, computed, onMounted, onBeforeUnmount } from 'vue'
  import { ReplayGainMode } from './audio'
  import { useFavouriteStore } from '@/library/favourite/store'
  import { usePlayerStore } from '@/player/store'
  import { formatDuration } from '@/shared/utils'
  import { useRouter, useRoute } from 'vue-router'
  import TrackInfoDialog from '@/player/TrackInfoDialog.vue'
  import {
    connectClient,
    connectState,
    activeRemoteDevice,
    otherConnectDevices
  } from './connect'

  export default defineComponent({
    name: 'Player',
    components: {
      TrackInfoDialog: TrackInfoDialog,
    },
    setup: function () {
      var router = useRouter()
      var route = useRoute()
      var playerStore = usePlayerStore()
      var favouriteStore = useFavouriteStore()

      var progressBarEl = ref(null)
      var volumeWrapEl = ref(null)
      var dragging = ref(false)
      var dragTime = ref(0)
      var volumeOpen = ref(false)
      var previousVolume = ref(1.0)

      var infoVisible = ref(false)
      var infoPressTimer = null
      var infoPressStart = { x: 0, y: 0 }
      var infoLongPressFired = false
      var INFO_LONG_PRESS_MS = 500
      var INFO_MOVE_TOLERANCE = 8

      var track = computed(function () {
        return playerStore.activeTrack
      })

      var isPlaying = computed(function () {
        return playerStore.activeIsPlaying
      })

      var isBuffering = computed(function () {
        return playerStore.activeIsBuffering
      })

      var isRemoteControl = computed(function () {
        return playerStore.isRemoteControl
      })

      var connectPickerOpen = ref(false)

      var shuffleActive = computed(function () {
        return playerStore.shuffle
      })

      var repeatMode = computed(function () {
        return playerStore.repeatMode || (playerStore.repeat ? 'all' : 'off')
      })

      var repeatTitle = computed(function () {
        if (repeatMode.value === 'one') {
          return 'Repeat: One'
        }

        if (repeatMode.value === 'all') {
          return 'Repeat: All'
        }

        return 'Repeat: Off'
      })

      var replayGainMode = computed(function () {
        return playerStore.replayGainMode
      })

      var replayGainLabel = computed(function () {
        if (replayGainMode.value === ReplayGainMode.Track) {
          return 'Track'
        }

        if (replayGainMode.value === ReplayGainMode.Album) {
          return 'Album'
        }

        return 'Off'
      })

      var stereoWidthEnabled = computed(function () {
        return playerStore.stereoWidthEnabled
      })

      var duration = computed(function () {
        return Number(playerStore.activeDuration || 0)
      })

      var displayTime = computed(function () {
        if (dragging.value) {
          return dragTime.value
        }

        return Number(playerStore.activeCurrentTime || 0)
      })

      var progressPercent = computed(function () {
        if (duration.value <= 0) {
          return 0
        }

        return Math.min(100, Math.max(0, (displayTime.value / duration.value) * 100))
      })

      var formattedTime = computed(function () {
        return formatDuration(displayTime.value) + ' / ' + formatDuration(duration.value)
      })

      var artistLabel = computed(function () {
        if (!track.value || !track.value.artists || !track.value.artists.length) {
          return ''
        }

        return track.value.artists.map(function (a) {
          return a.name
        }).filter(Boolean).join(', ')
      })

      var activeVolume = computed(function () {
        return Number(playerStore.activeVolume != null ? playerStore.activeVolume : 1)
      })

      var isMuted = computed(function () {
        return activeVolume.value <= 0.001
      })

      var volumeIcon = computed(function () {
        return isMuted.value ? 'mute' : 'volume'
      })

      var volumePercent = computed(function () {
        return Math.round(activeVolume.value * 100)
      })

      var localDeviceSubtitle = computed(function () {
        if (activeRemoteDevice.value) {
          return connectState.connected ? 'Conectado • Sem áudio local' : 'Modo controle remoto'
        }
        if (playerStore.track && playerStore.track.title) {
          var artist = ''
          if (playerStore.track.artists && playerStore.track.artists.length) {
            artist = playerStore.track.artists.map(function (a) {
              return a.name
            }).filter(Boolean).join(', ')
          }
          return 'Tocando agora: ' + playerStore.track.title + (artist ? ' — ' + artist : '')
        }
        return connectState.connected ? 'Conectado • Tocando localmente' : 'Tocando localmente'
      })

      function formatDeviceSubtitle(device) {
        if (!device || !device.track) {
          return 'Online • Sem reprodução'
        }
        var artist = ''
        if (device.track.artists && device.track.artists.length) {
          artist = device.track.artists.map(function (a) {
            return a.name
          }).filter(Boolean).join(', ')
        }
        var prefix = device.isPlaying ? 'Tocando: ' : 'Pausado: '
        var timePart = formatDuration(Number(device.currentTime || 0)) +
          ' / ' + formatDuration(Number(device.duration || 0))
        return prefix + device.track.title + (artist ? ' — ' + artist : '') + ' (' + timePart + ')'
      }

      function openConnectPicker() {
        connectPickerOpen.value = !connectPickerOpen.value
      }

      function switchToLocal() {
        connectClient.setRemoteTarget(null)
        connectPickerOpen.value = false
      }

      function controlDevice(deviceId) {
        connectClient.setRemoteTarget(deviceId)
        connectPickerOpen.value = false
      }

      async function transferHere(deviceId) {
        connectPickerOpen.value = false
        await connectClient.transferFromDevice(deviceId)
      }

      var isMobile = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0

      // Album cover hover preview
      var coverEl = ref(null)
      var previewVisible = ref(false)
      var previewStyle = ref({})

      var PREVIEW_SIZE = 250
      var PREVIEW_MARGIN = 8
      var PREVIEW_DELAY = 1500
      var previewTimer = null

      function clearPreviewTimer() {
        if (previewTimer) {
          clearTimeout(previewTimer)
          previewTimer = null
        }
      }

      function showPreview() {
        if (isMobile) {
          return
        }

        clearPreviewTimer()
        previewTimer = window.setTimeout(openPreview, PREVIEW_DELAY)
      }

      function openPreview() {
        previewTimer = null

        if (!track.value || !track.value.image || !coverEl.value) {
          return
        }

        var rect = coverEl.value.getBoundingClientRect()
        var size = Math.min(
          PREVIEW_SIZE,
          window.innerWidth - PREVIEW_MARGIN * 2,
          rect.top - PREVIEW_MARGIN * 2
        )
        var left = Math.min(
          Math.max(rect.left, PREVIEW_MARGIN),
          window.innerWidth - size - PREVIEW_MARGIN
        )
        var top = rect.top - size - PREVIEW_MARGIN

        previewStyle.value = {
          width: size + 'px',
          height: size + 'px',
          left: left + 'px',
          top: top + 'px',
        }

        previewVisible.value = true
      }

      function hidePreview() {
        clearPreviewTimer()
        previewVisible.value = false
      }

      var isFavourite = computed(function () {
        return !!track.value && favouriteStore.get('track', track.value.id)
      })

      var playIcon = computed(function () {
        return isPlaying.value ? 'pause' : 'play'
      })

      var favouriteIcon = computed(function () {
        return isFavourite.value ? 'heart-fill' : 'heart'
      })

      var playTitle = computed(function () {
        return isPlaying.value ? 'Pause' : 'Play'
      })

      var documentTitle = computed(function () {
        var title = null
        var artist = null
        var album = null

        if (track.value) {
          title = track.value.title
          album = track.value.album

          if (track.value.artists) {
            artist = track.value.artists.map(function (item) {
              return item.name
            }).join(', ')
          }
        }

        return [title, artist || album, 'Airdrome'].filter(function (value) {
          return !!value
        }).join(' • ')
      })

      watch(
        documentTitle,
        function (value) {
          document.title = value
        },
        { immediate: true }
      )

      function onAlbumClick() {
        var currentTrack = track.value

        if (!currentTrack || !currentTrack.albumId) {
          return
        }

        if (route.name === 'album' && String(route.params.id) === String(currentTrack.albumId)) {
          router.back()
        } else {
          router.push({ name: 'album', params: { id: currentTrack.albumId } })
        }
      }

      function goToArtist() {
        if (!track.value || !track.value.artists || !track.value.artists.length) {
          return
        }

        var artistId = track.value.artists[0].id

        if (artistId) {
          router.push({ name: 'artist', params: { id: artistId } })
        }
      }

      function goToQueue() {
        router.push({ name: 'queue' })
      }

      function seekFromClientX(clientX) {
        if (!progressBarEl.value || duration.value <= 0) {
          return 0
        }

        var rect = progressBarEl.value.getBoundingClientRect()

        if (rect.width <= 0) {
          return 0
        }

        var ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
        return ratio * duration.value
      }

      function onProgressPointerDown(event) {
        if (duration.value <= 0) {
          return
        }

        dragging.value = true
        dragTime.value = seekFromClientX(event.clientX)

        var onMove = function (moveEvent) {
          dragTime.value = seekFromClientX(moveEvent.clientX)
        }

        var onUp = function (upEvent) {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)

          var finalTime = seekFromClientX(upEvent.clientX)
          dragging.value = false
          playerStore.seek(finalTime)
        }

        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      }

      function onProgressKeyDown(event) {
        if (duration.value <= 0) {
          return
        }

        var step = 5

        if (event.key === 'ArrowRight') {
          event.preventDefault()
          playerStore.seek(Math.min(duration.value, displayTime.value + step))
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault()
          playerStore.seek(Math.max(0, displayTime.value - step))
        } else if (event.key === 'Home') {
          event.preventDefault()
          playerStore.seek(0)
        } else if (event.key === 'End') {
          event.preventDefault()
          playerStore.seek(duration.value)
        }
      }

      function toggleVolumePopover() {
        volumeOpen.value = !volumeOpen.value
      }

      function onVolumeInput(event) {
        var val = Number(event.target.value)

        if (Number.isFinite(val)) {
          if (val > 0) {
            previousVolume.value = val
          }

          playerStore.setVolume(val)
        }
      }

      function toggleMute() {
        if (isMuted.value) {
          var restore = previousVolume.value > 0.05 ? previousVolume.value : 0.8
          playerStore.setVolume(restore)
        } else {
          previousVolume.value = activeVolume.value || 1
          playerStore.setVolume(0)
        }
      }

      function onDocumentClick(event) {
        if (volumeOpen.value && volumeWrapEl.value && !volumeWrapEl.value.contains(event.target)) {
          volumeOpen.value = false
        }
      }

      function playPause() {
        playerStore.playPause()
      }

      function next() {
        playerStore.next(true)
      }

      function back() {
        playerStore.back()
      }

      function toggleShuffle() {
        playerStore.toggleShuffle()
      }

      function toggleReplayGain() {
        playerStore.toggleReplayGain()
      }

      function toggleStereoWidth() {
        playerStore.toggleStereoWidth()
      }

      function toggleRepeat() {
        playerStore.toggleRepeat()
      }

      function toggleFavourite() {
        if (track.value) {
          favouriteStore.toggle('track', track.value.id)
        }
      }

      function isInfoInteractive(target) {
        if (!target || !target.closest) {
          return false
        }

        return !!target.closest(
          'button, a, input, textarea, select, .player-progress-bar, .volume-wrap, .more-wrap, .overflow-menu-wrap, .btn-close'
        )
      }

      function clearInfoPress() {
        if (infoPressTimer) {
          clearTimeout(infoPressTimer)
          infoPressTimer = null
        }
      }

      function openInfo() {
        if (!track.value) {
          return
        }

        hidePreview()
        infoVisible.value = true
      }

      function onInfoContextMenu(event) {
        if (isInfoInteractive(event.target)) {
          return
        }

        openInfo()
      }

      function onInfoMouseDown(event) {
        infoLongPressFired = false
        clearInfoPress()

        if (event.button !== 0 || isInfoInteractive(event.target)) {
          return
        }

        infoPressStart = { x: event.clientX, y: event.clientY }

        infoPressTimer = window.setTimeout(function () {
          infoPressTimer = null
          infoLongPressFired = true
          openInfo()
        }, INFO_LONG_PRESS_MS)
      }

      function onInfoMouseMove(event) {
        if (!infoPressTimer) {
          return
        }

        if (
          Math.abs(event.clientX - infoPressStart.x) > INFO_MOVE_TOLERANCE ||
          Math.abs(event.clientY - infoPressStart.y) > INFO_MOVE_TOLERANCE
        ) {
          clearInfoPress()
        }
      }

      function onInfoMouseUp() {
        clearInfoPress()
      }

      function onInfoTouchStart(event) {
        infoLongPressFired = false
        clearInfoPress()

        if (isInfoInteractive(event.target)) {
          return
        }

        var touch = event.touches[0]

        if (!touch) {
          return
        }

        infoPressStart = { x: touch.clientX, y: touch.clientY }

        infoPressTimer = window.setTimeout(function () {
          infoPressTimer = null
          infoLongPressFired = true
          openInfo()
        }, INFO_LONG_PRESS_MS)
      }

      function onInfoTouchMove(event) {
        if (!infoPressTimer) {
          return
        }

        var touch = event.touches[0]

        if (!touch) {
          return
        }

        if (
          Math.abs(touch.clientX - infoPressStart.x) > INFO_MOVE_TOLERANCE ||
          Math.abs(touch.clientY - infoPressStart.y) > INFO_MOVE_TOLERANCE
        ) {
          clearInfoPress()
        }
      }

      function onInfoTouchEnd() {
        clearInfoPress()
      }

      function onInfoClickCapture(event) {
        if (!infoLongPressFired) {
          return
        }

        infoLongPressFired = false
        event.preventDefault()
        event.stopPropagation()
      }

      onMounted(function () {
        document.addEventListener('click', onDocumentClick)
      })

      onBeforeUnmount(function () {
        document.removeEventListener('click', onDocumentClick)
        clearPreviewTimer()
        clearInfoPress()
      })

      return {
        playerStore: playerStore,
        progressBarEl: progressBarEl,
        volumeWrapEl: volumeWrapEl,
        track: track,
        artistLabel: artistLabel,
        duration: duration,
        displayTime: displayTime,
        progressPercent: progressPercent,
        formattedTime: formattedTime,
        shuffleActive: shuffleActive,
        repeatMode: repeatMode,
        repeatTitle: repeatTitle,
        replayGainLabel: replayGainLabel,
        stereoWidthEnabled: stereoWidthEnabled,
        isFavourite: isFavourite,
        isBuffering: isBuffering,
        playIcon: playIcon,
        favouriteIcon: favouriteIcon,
        playTitle: playTitle,
        volumeOpen: volumeOpen,
        activeVolume: activeVolume,
        isMuted: isMuted,
        volumeIcon: volumeIcon,
        volumePercent: volumePercent,
        isRemoteControl: isRemoteControl,
        connectState: connectState,
        remoteDevice: activeRemoteDevice,
        otherDevices: otherConnectDevices,
        connectPickerOpen: connectPickerOpen,
        localDeviceSubtitle: localDeviceSubtitle,
        formatDeviceSubtitle: formatDeviceSubtitle,
        openConnectPicker: openConnectPicker,
        switchToLocal: switchToLocal,
        controlDevice: controlDevice,
        transferHere: transferHere,
        infoVisible: infoVisible,
        openInfo: openInfo,
        onInfoContextMenu: onInfoContextMenu,
        onInfoMouseDown: onInfoMouseDown,
        onInfoMouseMove: onInfoMouseMove,
        onInfoMouseUp: onInfoMouseUp,
        onInfoTouchStart: onInfoTouchStart,
        onInfoTouchMove: onInfoTouchMove,
        onInfoTouchEnd: onInfoTouchEnd,
        onInfoClickCapture: onInfoClickCapture,
        coverEl: coverEl,
        previewVisible: previewVisible,
        previewStyle: previewStyle,
        showPreview: showPreview,
        hidePreview: hidePreview,
        onAlbumClick: onAlbumClick,
        goToArtist: goToArtist,
        goToQueue: goToQueue,
        onProgressPointerDown: onProgressPointerDown,
        onProgressKeyDown: onProgressKeyDown,
        toggleVolumePopover: toggleVolumePopover,
        onVolumeInput: onVolumeInput,
        toggleMute: toggleMute,
        playPause: playPause,
        next: next,
        back: back,
        toggleShuffle: toggleShuffle,
        toggleReplayGain: toggleReplayGain,
        toggleStereoWidth: toggleStereoWidth,
        toggleRepeat: toggleRepeat,
        toggleFavourite: toggleFavourite,
      }
    },
  })
</script>

<style scoped>
  .player {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1000;
    height: 0;
    max-height: 0;
    transition: max-height 0.35s ease;
    background: transparent;
    pointer-events: none;
  }

  .player.visible {
    height: auto;
    max-height: 190px;
    pointer-events: auto;
  }

  .player-shape {
    width: 100%;
    background: var(--theme-elevation-1, #242424);
    border-top: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
    box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.45);
    overflow: visible;
  }

  /* Thin interactive progress bar at the top */
  .player-progress-bar {
    position: relative;
    width: 100%;
    height: 3px;
    background: rgba(255, 255, 255, 0.12);
    cursor: pointer;
    transition: height 0.12s ease;
    outline: none;
  }

  .player-progress-bar:hover,
  .player-progress-bar:focus-visible {
    height: 5px;
  }

  .player-progress-fill {
    height: 100%;
    width: 0%;
    background: var(--theme-text, #e5e5e5);
    position: relative;
    transition: width 0.1s linear;
  }

  .player-progress-bar:hover .player-progress-fill::after,
  .player-progress-bar:focus-visible .player-progress-fill::after {
    content: "";
    position: absolute;
    right: -5px;
    top: 50%;
    transform: translateY(-50%);
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
  }

  /* 3-column grid layout */
  .player-bar {
    height: 68px;
    padding: 0 16px;
    display: grid;
    grid-template-columns: minmax(180px, 1fr) auto minmax(180px, 1fr);
    align-items: center;
    gap: 16px;
  }

  /* Left: Cover, Title, Artist */
  .player-left {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .player-cover-wrap {
    flex-shrink: 0;
  }

  .player-cover-wrap.clickable {
    cursor: pointer;
  }

  .player-cover {
    display: block;
    width: 66px;
    height: 40px;
    border-radius: 2px;
    object-fit: cover;
    background: var(--theme-elevation-0, #141414);
    border: 1px solid var(--theme-border, rgba(255, 255, 255, 0.08));
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-user-drag: none;
  }

  .player-track-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .player-title {
    font-size: 14px;
    font-weight: 500;
    color: var(--theme-text, #f5f5f5);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .player-artist {
    font-size: 13px;
    color: var(--theme-text-muted, #a0a0a0);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .player-link {
    text-decoration: none;
    transition: color 0.15s ease;
  }

  .player-link:hover {
    color: var(--bs-primary);
  }

  /* Center: Transport */
  .player-center {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
  }

  .icon-btn {
    background: transparent;
    border: none;
    color: var(--theme-text, #f5f5f5);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    font-size: 18px;
    transition: background 0.15s, color 0.15s, transform 0.1s;
    position: relative;
    padding: 0;
  }

  .icon-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  .icon-btn:active {
    transform: scale(0.94);
  }

  .icon-btn.is-active {
    color: var(--bs-primary, #60a5fa);
  }

  .icon-btn.is-active::after {
    content: "";
    position: absolute;
    bottom: 2px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--bs-primary, #60a5fa);
  }

  .icon-btn.repeat-one::before {
    content: "1";
    position: absolute;
    font-size: 9px;
    font-weight: 700;
    color: var(--bs-primary, #60a5fa);
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
  }

  .play-btn {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1.5px solid rgba(255, 255, 255, 0.16);
    background: var(--theme-elevation-2, #363636);
    color: var(--theme-text, #f5f5f5);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    transition: background 0.15s, transform 0.1s, border-color 0.2s, box-shadow 0.2s;
    padding: 0;
  }

  .play-btn .ring-spinner {
    position: absolute;
    inset: -4px;
    border-radius: 50%;
    border: 2.5px solid transparent;
    border-top-color: var(--bs-primary, #63c98a);
    border-right-color: color-mix(in srgb, var(--bs-primary, #63c98a) 45%, transparent);
    opacity: 0;
    pointer-events: none;
  }

  .play-btn.is-buffering {
    border-color: color-mix(in srgb, var(--bs-primary, #63c98a) 35%, transparent);
    box-shadow: 0 0 14px color-mix(in srgb, var(--bs-primary, #63c98a) 22%, transparent);
  }

  .play-btn.is-buffering .ring-spinner {
    opacity: 1;
    animation: playBtnSpin 0.85s linear infinite;
  }

  @keyframes playBtnSpin {
    to { transform: rotate(360deg); }
  }

  .play-btn:hover {
    background: var(--theme-border-strong, #454545);
  }

  .play-btn:active {
    transform: scale(0.95);
  }

  /* Right: Time, Fav, Volume, More */
  .player-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    position: relative;
  }

  .player-time {
    font-size: 13px;
    color: var(--theme-text-muted, #a0a0a0);
    font-variant-numeric: tabular-nums;
    margin-right: 6px;
    white-space: nowrap;
  }

  .fav-btn {
    width: 34px;
    height: 34px;
    border-radius: 6px;
    background: transparent;
    border: none;
    color: var(--theme-text, #f5f5f5);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    padding: 0;
    transition: background 0.15s, color 0.15s;
  }

  .fav-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  .fav-btn.liked {
    color: #ef4444;
  }

  .circle-btn {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: none;
    background: var(--theme-elevation-2, #363636);
    color: var(--theme-text, #f5f5f5);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 17px;
    padding: 0;
    transition: background 0.15s, transform 0.1s;
  }

  .circle-btn:hover {
    background: var(--theme-border-strong, #454545);
  }

  .circle-btn:active {
    transform: scale(0.95);
  }

  .connect-devices-btn {
    position: relative;
  }

  .connect-devices-btn.has-other-devices::after {
    content: '';
    position: absolute;
    top: 4px;
    right: 4px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #1aa3b0;
  }

  .connect-devices-btn.connect-active {
    border: 1px solid #63c98a;
    color: #63c98a;
  }

  .connect-devices-btn.connect-active::after {
    background: #63c98a;
  }

  .connect-remote-banner {
    background: rgba(99, 201, 138, 0.16);
    color: #63c98a;
    font-size: 12px;
    font-weight: 600;
    padding: 5px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .connect-modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
    z-index: 9998;
  }

  .connect-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(28rem, 94vw);
    max-height: 82vh;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    background: var(--theme-elevation-1, #121216);
    border: 1px solid var(--theme-border-strong, rgba(255, 255, 255, 0.16));
    border-radius: 14px;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7);
    z-index: 9999;
    color: var(--theme-text, #f4f4f5);
  }

  .connect-modal-header {
    padding: 14px 18px;
    border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.09));
    background: var(--theme-elevation-2, #1a1a20);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .connect-modal-title {
    font-size: 15px;
    font-weight: 600;
  }

  .connect-mode-badge {
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(26, 163, 176, 0.16);
    color: #1aa3b0;
    font-weight: 600;
    white-space: nowrap;
  }

  .connect-mode-badge.green {
    background: rgba(99, 201, 138, 0.16);
    color: #63c98a;
  }

  .connect-modal-body {
    padding: 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .connect-device-card {
    padding: 12px;
    border-radius: 10px;
    background: var(--theme-elevation-2, #1a1a20);
    border: 1px solid var(--theme-border, rgba(255, 255, 255, 0.09));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .connect-device-card.active {
    border-color: #63c98a;
    background: rgba(99, 201, 138, 0.08);
  }

  .connect-device-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .connect-device-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .connect-device-icon {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: var(--theme-elevation-3, #24242c);
    display: grid;
    place-items: center;
    font-size: 16px;
    flex-shrink: 0;
  }

  .connect-device-text {
    min-width: 0;
  }

  .connect-device-name {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .connect-device-sub {
    font-size: 12px;
    color: var(--theme-text-muted, #a1a1aa);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .connect-device-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .connect-btn {
    border: 1px solid var(--theme-border-strong, rgba(255, 255, 255, 0.16));
    background: var(--theme-elevation-3, #24242c);
    color: var(--theme-text, #f4f4f5);
    padding: 6px 11px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }

  .connect-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .connect-btn.primary {
    background: #1aa3b0;
    border-color: #1aa3b0;
    color: #061316;
    font-weight: 600;
  }

  .connect-btn.green {
    background: #63c98a;
    border-color: #63c98a;
    color: #07190e;
    font-weight: 600;
  }

  .connect-empty {
    font-size: 12px;
    color: var(--theme-text-muted, #a1a1aa);
    text-align: center;
    padding: 10px 6px;
  }

  .volume-wrap,
  .more-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .volume-popover {
    position: absolute;
    bottom: calc(100% + 12px);
    right: 0;
    background: var(--theme-elevation-1, #2a2a2a);
    border: 1px solid var(--theme-border-strong, rgba(255, 255, 255, 0.16));
    border-radius: 10px;
    padding: 10px 12px;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 180px;
    z-index: 1050;
  }

  .volume-mute-btn {
    background: transparent;
    border: none;
    color: var(--theme-text, #f5f5f5);
    cursor: pointer;
    padding: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 16px;
  }

  .volume-range {
    flex: 1;
    accent-color: var(--bs-primary, #ffffff);
    cursor: pointer;
  }

  .volume-value {
    font-size: 12px;
    color: var(--theme-text-muted, #a0a0a0);
    width: 34px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  :deep(.player-overflow-btn .btn) {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--theme-elevation-2, #363636);
    color: var(--theme-text, #f5f5f5);
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  :deep(.player-overflow-btn .btn:hover) {
    background: var(--theme-border-strong, #454545);
    color: var(--theme-text, #f5f5f5);
  }

  /* Cover hover preview (teleported to body) */
  .cover-preview {
    position: fixed;
    z-index: 2000;
    object-fit: cover;
    border-radius: var(--theme-radius-md);
    box-shadow: var(--theme-shadow-2);
    pointer-events: none;
  }

  .cover-preview-enter-active,
  .cover-preview-leave-active {
    transition: opacity 0.15s ease, transform 0.15s ease;
  }

  .cover-preview-enter-from,
  .cover-preview-leave-to {
    opacity: 0;
    transform: translateY(6px) scale(0.97);
  }

  /* Mobile */
  @media (max-width: 768px) {
    .player {
      bottom: var(--mobile-nav-height);
    }

    .player-bar {
      grid-template-columns: 1fr auto;
      height: auto;
      padding: 10px 12px;
      gap: 10px;
    }

    .player-center {
      grid-column: 1 / -1;
      order: 3;
      gap: 14px;
    }

    .player-time {
      display: none;
    }
  }
</style>
