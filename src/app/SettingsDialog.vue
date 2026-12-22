// SettingsDialog.vue
<template>
  <div>
    <div v-if="visible" class="settings-overlay" @click="$emit('close')" />

    <div
      v-if="visible"
      class="settings-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div class="settings-body">
        <section class="settings-section">
          <div class="settings-fields">
            <div class="settings-field settings-field-row">
              <div class="settings-field-label">
                Theme
              </div>
              <div class="settings-swatches">
                <button
                  v-longpress-tooltip
                  v-for="color in colors"
                  :key="color.value"
                  class="theme-swatch"
                  :style="swatchStyle(color)"
                  :title="color.name"
                  @click="setTheme(color.value)"
                />
              </div>
            </div>

            <div class="settings-field settings-field-row">
              <div class="settings-field-label">
                Interface scale
              </div>
              <div class="settings-quality">
                <button
                  v-for="scale in interfaceScales"
                  :key="scale"
                  type="button"
                  class="btn btn-sm settings-quality-button"
                  :class="{
                    'btn-outline-active': interfaceScale === scale,
                    'btn-outline-inactive': interfaceScale !== scale
                  }"
                  :title="scale + '%'"
                  :aria-pressed="interfaceScale === scale"
                  @click="setInterfaceScale(scale)"
                >
                  {{ scale }}%
                </button>
              </div>
            </div>

            <div class="settings-field settings-field-row">
              <div class="settings-field-label">
                Bitrate
              </div>
              <div class="settings-quality">
                <button
                  v-longpress-tooltip
                  v-for="option in [
                    { icon: 'verylow', value: 64 },
                    { icon: 'low', value: 96 },
                    { icon: 'medium', value: 132 },
                    { icon: 'high', value: 192 }
                  ]"
                  :key="option.value"
                  class="btn btn-sm settings-quality-button"
                  :class="{
                    'btn-outline-active': streamQuality === option.value,
                    'btn-outline-inactive': streamQuality !== option.value
                  }"
                  :title="'Streaming rate ' + option.value + ' kbps'"
                  @click="setStreamQuality(option.value)"
                >
                  <Icon :icon="option.icon" />
                </button>
              </div>
            </div>

            <div class="settings-field settings-field-row">
              <div class="settings-field-label">
                ReplayGain
              </div>
              <div class="settings-quality">
                <button
                  v-longpress-tooltip
                  v-for="option in replayGainOptions"
                  :key="option.value"
                  class="btn btn-sm settings-quality-button"
                  :class="{
                    'btn-outline-active': replayGainMode === option.value,
                    'btn-outline-inactive': replayGainMode !== option.value
                  }"
                  :title="option.title"
                  @click="setReplayGainMode(option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>

            <div class="settings-field settings-field-row">
              <div class="settings-field-label">
                Stereo width
              </div>
              <div
                class="cache-toggle"
                :class="{ active: stereoWidthEnabled }"
                @click.stop="toggleStereoWidth"
              >
                <div class="cache-toggle-knob" />
              </div>
            </div>

            <div class="settings-field">
              <div class="crossfade-top">
                <div class="crossfade-title-group">
                  <span class="settings-field-label">Crossfade</span>
                  <span class="duration-badge">
                    {{ crossfadeEnabled ? crossfadeDuration + 's' : 'Off' }}
                  </span>
                </div>
                <div
                  class="cache-toggle"
                  :class="{ active: crossfadeEnabled }"
                  role="switch"
                  :aria-checked="crossfadeEnabled"
                  aria-label="Toggle Crossfade"
                  @click.stop="toggleCrossfade"
                >
                  <div class="cache-toggle-knob" />
                </div>
              </div>

              <div class="crossfade-box" :class="{ disabled: !crossfadeEnabled }">
                <div class="range-row">
                  <span class="range-bound">1s</span>
                  <input
                    type="range"
                    min="1"
                    max="12"
                    step="1"
                    :value="crossfadeDuration"
                    :disabled="!crossfadeEnabled"
                    class="crossfade-slider"
                    aria-label="Crossfade duration"
                    @input="onCrossfadeInput"
                  >
                  <span class="range-bound">12s</span>
                </div>
              </div>
            </div>
          </div>

        </section>

        <section class="settings-section">
          <div class="settings-info">
            <div class="settings-info-row">
              <span>Audio cache</span>
              <span>{{ cacheSize }} MB</span>
            </div>
            <div class="settings-info-row">
              <span>Local catalog</span>
              <span>
                <template v-if="catalogStatus === 'importing'">
                  Importing snapshot…<Icon icon="spin" class="ms-1" />
                </template>
                <template v-else-if="catalogStatus === 'syncing'">
                  {{ catalogSyncProgress }}<Icon icon="spin" class="ms-1" />
                </template>
                <template v-else-if="catalogReady">
                  {{ catalogSummary }}
                </template>
                <template v-else>
                  Not synced
                </template>
              </span>
            </div>
          </div>

          <div class="settings-row" @click.stop>
            <div class="settings-row-text">
              <span class="settings-row-label">Image cache</span>
              <span class="settings-row-value">
                <template v-if="isCachingImages">
                  {{ imageCacheProgress }}<Icon icon="spin" class="ms-1" />
                </template>
                <template v-else-if="imageCachedCount !== null && imageCachedCount > 0">
                  {{ imageCachedCount }} images
                </template>
                <template v-else>
                  {{ imageCacheEnabled ? 'Enabled' : 'Disabled' }}
                </template>
              </span>
            </div>
            <div
              class="cache-toggle ms-3"
              :class="{ active: imageCacheEnabled }"
              @click.stop="toggleImageCache"
            >
              <div class="cache-toggle-knob" />
            </div>
          </div>

          <div class="settings-row" @click.stop>
            <div class="settings-row-text">
              <span class="settings-row-label">Artist images</span>
              <span class="settings-row-value">
                {{ artistImagesEnabled ? 'Online (Deezer)' : 'Disabled' }}
              </span>
            </div>
            <div
              class="cache-toggle ms-3"
              :class="{ active: artistImagesEnabled }"
              @click.stop="toggleArtistImages"
            >
              <div class="cache-toggle-knob" />
            </div>
          </div>

          <div class="connect-section-label">
            Dispositivos / Connect
          </div>

          <div class="settings-row connect-row-highlight" @click.stop>
            <div class="settings-row-text">
              <span class="settings-row-label">Airdrome Connect</span>
              <span class="settings-row-value">
                Sincronizar e controlar outros dispositivos da conta
              </span>
            </div>
            <div
              class="cache-toggle ms-3"
              :class="{ active: connectState.enabled }"
              role="switch"
              :aria-checked="connectState.enabled"
              aria-label="Toggle Airdrome Connect"
              @click.stop="toggleConnectEnabled"
            >
              <div class="cache-toggle-knob" />
            </div>
          </div>

          <div class="settings-row connect-row-highlight" @click.stop>
            <div class="settings-row-text">
              <span class="settings-row-label">Nome deste dispositivo</span>
              <span class="settings-row-value">
                Exibido na lista de aparelhos online
              </span>
            </div>
            <input
              v-model="connectDeviceNameInput"
              type="text"
              maxlength="80"
              class="connect-name-input"
              aria-label="Nome deste dispositivo"
              @change="saveConnectDeviceName"
              @blur="saveConnectDeviceName"
            >
          </div>

          <div class="settings-row connect-row-highlight" @click.stop>
            <div class="settings-row-text">
              <span class="settings-row-label">Permitir controle remoto</span>
              <span class="settings-row-value">
                Outros dispositivos podem pausar ou trocar faixas aqui
              </span>
            </div>
            <div
              class="cache-toggle ms-3"
              :class="{ active: connectState.allowRemote }"
              role="switch"
              :aria-checked="connectState.allowRemote"
              aria-label="Permitir controle remoto"
              @click.stop="toggleConnectAllowRemote"
            >
              <div class="cache-toggle-knob" />
            </div>
          </div>

          <div class="settings-row connect-row-highlight" @click.stop>
            <div class="settings-row-text">
              <span class="settings-row-label">Servidor Connect (URL)</span>
              <span class="settings-row-value">
                Opcional no desktop/app para apontar ao relay
              </span>
            </div>
            <input
              v-model="connectServerOriginInput"
              type="text"
              placeholder="http://192.168.0.10:8080"
              class="connect-name-input"
              aria-label="Servidor Connect"
              @change="saveConnectServerOrigin"
              @blur="saveConnectServerOrigin"
            >
          </div>

          <ul class="settings-menu">
            <TrackMenuItem @click="resyncCatalog">
              Sync catalog<Icon icon="refresh" />
            </TrackMenuItem>
            <TrackMenuItem @click="rescan">
              Scan server<Icon icon="refresh" />
            </TrackMenuItem>
            <TrackMenuItem @click="clearAllCache">
              Clear cache<Icon icon="trash" />
            </TrackMenuItem>
          </ul>

          <ul class="settings-menu settings-menu-account">
            <TrackMenuItem @click="logout">
              Log out<Icon icon="logout" />
            </TrackMenuItem>
            <TrackMenuItem @click="showAboutModal = true">
              About<Icon icon="info" />
            </TrackMenuItem>
          </ul>
        </section>
      </div>
    </div>

    <ConfirmDialog ref="confirmDialog" />

    <Teleport to="body">
      <About :visible="showAboutModal" @close="showAboutModal = false" />
    </Teleport>
  </div>
</template>

<script>
  import { defineComponent, ref, inject, onMounted, onBeforeUnmount, computed, watch } from 'vue'
  import { useRouter, useRoute } from 'vue-router'
  import About from './About.vue'
  import { useAuth } from '@/auth/service'
  import { sleep } from '@/shared/utils'
  import { useLoader } from '@/shared/loader'
  import { useCacheStore } from '@/shared/cache'
  import { useLibrarySyncStore } from '@/shared/librarySync'
  import ConfirmDialog from '@/shared/components/ConfirmDialog.vue'
  import { pushReload } from '@/shared/reload'
  import {
    INTERFACE_SCALES,
    applyInterfaceScale,
    applyTheme,
    loadSavedInterfaceScale
  } from '@/shared/theme'
  import { streamQuality, setStreamQuality } from '@/shared/streamQuality'
  import { ReplayGainMode } from '@/player/audio'
  import { usePlayerStore } from '@/player/store'
  import { connectClient, connectState } from '@/player/connect'

  export default defineComponent({
    components: {
      About: About,
      ConfirmDialog: ConfirmDialog,
    },

    props: {
      /** Whether the settings dialog is visible. */
      visible: { type: Boolean, required: true },
    },

    emits: ['close'],

    setup: function (props, context) {
      var auth = useAuth()
      var cacheStore = useCacheStore()
      var librarySync = useLibrarySyncStore()
      var playerStore = usePlayerStore()
      var router = useRouter()
      var route = useRoute()
      var confirmDialog = ref(null)

      /** Backend API injected by the app. */
      var api = inject('$api')

      /** Theme color choices injected by the app. */
      var colors = inject('themeColors')

      var currentColor = ref(
        getComputedStyle(document.documentElement).getPropertyValue('--bs-primary')
      )

      /**
       * Style object for a theme color swatch.
       *
       * @param {Object} color
       * @returns {Object}
       */
      function swatchStyle(color) {
        var selected = currentColor.value === color.value
        var border = selected ? '2px solid var(--theme-text)' : '1px solid var(--theme-border-strong)'

        return {
          backgroundColor: color.value,
          border: border,
          boxShadow: selected ? '0 0 0 3px rgba(var(--bs-primary-rgb), 0.2)' : 'none',
        }
      }

      /**
       * Apply a theme color and persist it.
       *
       * @param {string} color
       * @returns {void}
       */
      function setTheme(color) {
        currentColor.value = color
        applyTheme(color)
      }

      var interfaceScales = INTERFACE_SCALES
      var interfaceScale = ref(loadSavedInterfaceScale('__TAURI_INTERNALS__' in window))

      /**
       * Apply an interface scale percentage and persist it.
       *
       * @param {number} scale
       * @returns {void}
       */
      function setInterfaceScale(scale) {
        interfaceScale.value = applyInterfaceScale(scale, interfaceScale.value)
      }

      /** ReplayGain modes offered by the settings dialog. */
      var replayGainOptions = [
        { value: ReplayGainMode.None, label: 'Off', title: 'No ReplayGain' },
        { value: ReplayGainMode.Track, label: 'Track', title: 'Track ReplayGain' },
        { value: ReplayGainMode.Album, label: 'Album', title: 'Album ReplayGain' }
      ]

      var replayGainMode = computed(function () {
        return playerStore.replayGainMode
      })

      var stereoWidthEnabled = computed(function () {
        return playerStore.stereoWidthEnabled
      })

      var crossfadeEnabled = computed(function () {
        return playerStore.crossfadeEnabled
      })

      var crossfadeDuration = computed(function () {
        return playerStore.crossfadeDuration
      })

      /**
       * Select a ReplayGain mode.
       *
       * @param {number} mode
       * @returns {void}
       */
      function setReplayGainMode(mode) {
        playerStore.setReplayGainMode(mode)
      }

      /** Toggle the stereo width stage. */
      function toggleStereoWidth() {
        playerStore.toggleStereoWidth()
      }

      /** Toggle crossfade between tracks. */
      function toggleCrossfade() {
        playerStore.toggleCrossfade()
      }

      /** Update crossfade duration from the range slider. */
      function onCrossfadeInput(event) {
        playerStore.setCrossfadeDuration(event.target.value)
      }

      /** Audio cache size in megabytes. */
      var cacheSize = ref(0)

      /**
       * Refresh the displayed audio cache size.
       *
       * @returns {Promise<void>}
       */
      async function updateCacheSize() {
        cacheSize.value = await cacheStore.getCacheSizeMB()
      }

      onMounted(function () {
        updateCacheSize()

        cacheStore.getImageCachedCount().then(function (count) {
          cacheStore.imageCachedCount = count
        })

        window.addEventListener('audioCached', updateCacheSize)
        window.addEventListener('audioCacheDeleted', updateCacheSize)
        window.addEventListener('audioCacheClearedAll', updateCacheSize)

        if (imageCacheEnabled.value) {
          runImageCacheAtStartup()
        }

        document.addEventListener('keydown', onKey)
      })

      onBeforeUnmount(function () {
        window.removeEventListener('audioCached', updateCacheSize)
        window.removeEventListener('audioCacheDeleted', updateCacheSize)
        window.removeEventListener('audioCacheClearedAll', updateCacheSize)
        document.removeEventListener('keydown', onKey)
      })

      function onKey(event) {
        if (props.visible && event.key === 'Escape') {
          context.emit('close')
        }
      }

      var isScanning = ref(false)
      var showAboutModal = ref(false)

      watch(
        function () {
          return props.visible
        },
        function (visible) {
          if (!visible) {
            showAboutModal.value = false
          }
        }
      )

      /**
       * Start a server scan and poll until it finishes.
       *
       * @returns {Promise<void>}
       */
      async function rescan() {
        if (isScanning.value) {
          return
        }

        var loader = useLoader()
        loader.showLoading()
        isScanning.value = true

        try {
          await api.scan()

          var scanning = false

          do {
            await sleep(1000)
            scanning = await api.getScanStatus()

            if (imageCacheEnabled.value) {
              cacheAllImages()
            }
          } while (scanning)

          pushReload()
        } finally {
          loader.hideLoading()
          isScanning.value = false
        }
      }

      /**
       * Delete every cached audio file after user confirmation.
       *
       * @returns {Promise<void>}
       */
      async function clearAllCache() {
        if (!confirmDialog.value) {
          return
        }

        var userConfirmed = await confirmDialog.value.open(
          'Delete cache',
          'About to delete all cached audio files : continue?'
        )

        if (!userConfirmed) {
          return
        }

        var loader = useLoader()
        loader.showLoading()

        try {
          var success = await cacheStore.clearAllAudioCache()

          if (success) {
            var query = Object.assign({}, route.query || {})
            query.t = Date.now().toString()

            router.replace({
              name: route.name,
              params: Object.assign({}, route.params || {}),
              query: query,
            })
          } else {
            alert('No cache found to clear.')
          }

          await updateCacheSize()
        } catch (err) {
          console.error('Error clearing cache:', err)
        } finally {
          loader.hideLoading()
        }
      }

      /**
       * Collect every artist and album image URL, then cache them.
       *
       * @returns {Promise<void>}
       */
      async function cacheAllImages() {
        if (cacheStore.isCachingImages) {
          return
        }

        var PAGE_SIZE = 500
        var index
        var urls = []
        var page
        var i

        cacheStore.beginImageCacheCollection()

        try {
          var artists = await api.getArtists()

          for (i = 0; i < artists.length; i++) {
            if (artists[i].image) {
              urls.push(artists[i].image)
            }
          }

          for (index = 0; index < 20; index++) {
            page = await api.getAlbums('a-z', PAGE_SIZE, index * PAGE_SIZE)

            for (var j = 0; j < page.length; j++) {
              if (page[j].image) {
                urls.push(page[j].image)
              }
            }

            if (page.length < PAGE_SIZE) {
              break
            }
          }

          await cacheStore.cacheImages(urls)
        } catch (err) {
          console.warn('[cache] image collection failed:', err)
        } finally {
          cacheStore.isCachingImages = false
          cacheStore.imageCacheTotal = null
        }
      }

      var isCachingImages = computed(function () {
        return cacheStore.isCachingImages
      })
      var imageCachedCount = computed(function () {
        return cacheStore.imageCachedCount
      })
      var imageCacheTotal = computed(function () {
        return cacheStore.imageCacheTotal
      })

      var imageCacheProgress = computed(function () {
        var count = imageCachedCount.value

        if (imageCacheTotal.value === null) {
          return 'collecting…'
        }

        if (count === null || count === undefined) {
          count = 0
        }

        return count + '/' + imageCacheTotal.value
      })

      // ── Image cache toggle ──────────────────────────────────────────────
      var imageCacheEnabled = ref(localStorage.getItem('imageCacheEnabled') === 'true')

      /**
       * Delay the initial image cache pass so startup stays responsive.
       *
       * @returns {Promise<void>}
       */
      async function runImageCacheAtStartup() {
        await sleep(5000)
        await cacheAllImages()
      }

      /**
       * Enable or disable image caching.
       *
       * @returns {Promise<void>}
       */
      async function toggleImageCache() {
        imageCacheEnabled.value = !imageCacheEnabled.value
        localStorage.setItem('imageCacheEnabled', String(imageCacheEnabled.value))

        if (imageCacheEnabled.value) {
          cacheAllImages()
        } else {
          await cacheStore.clearImageCache()
        }
      }

      /**
       * Log out after user confirmation.
       *
       * @returns {Promise<void>}
       */
      async function logout() {
        if (!confirmDialog.value) {
          return
        }

        var userConfirmed = await confirmDialog.value.open(
          'Logout',
          'About to end Airdrome session : continue?'
        )

        if (!userConfirmed) {
          return
        }

        auth.logout()
        router.go(0)
      }

      var catalogStatus = computed(function () {
        return librarySync.status
      })
      var catalogReady = computed(function () {
        return librarySync.ready
      })
      var catalogSummary = computed(function () {
        return librarySync.albumsCount + ' albums • ' + librarySync.tracksCount + ' tracks'
      })
      var catalogSyncProgress = computed(function () {
        if (librarySync.progressTotal > 0) {
          return 'Syncing ' + librarySync.progressCurrent + '/' + librarySync.progressTotal
        }

        return 'Syncing…'
      })

      async function resyncCatalog() {
        await librarySync.startBackgroundSync(api, { force: true })
        api.clearArtistsCache()
      }

      var artistImagesEnabled = computed(function () {
        return librarySync.artistImagesEnabled
      })

      async function toggleArtistImages() {
        var next = !librarySync.artistImagesEnabled
        await librarySync.setArtistImagesEnabled(next)
        api.clearArtistsCache()

        if (next && imageCacheEnabled.value) {
          var urls = Object.values(librarySync.artistImages || {})

          if (urls.length > 0 && !cacheStore.isCachingImages) {
            void cacheStore.cacheImages(urls)
          }
        }
      }

      var connectDeviceNameInput = ref(connectState.deviceName)
      var connectServerOriginInput = ref(connectState.serverOrigin)

      watch(
        function () {
          return connectState.deviceName
        },
        function (nextName) {
          connectDeviceNameInput.value = nextName
        }
      )

      watch(
        function () {
          return connectState.serverOrigin
        },
        function (nextOrigin) {
          connectServerOriginInput.value = nextOrigin
        }
      )

      function toggleConnectEnabled() {
        connectClient.setEnabled(!connectState.enabled)
      }

      function toggleConnectAllowRemote() {
        connectClient.setAllowRemote(!connectState.allowRemote)
      }

      function saveConnectDeviceName() {
        connectClient.setDeviceName(connectDeviceNameInput.value)
      }

      function saveConnectServerOrigin() {
        connectClient.setServerOrigin(connectServerOriginInput.value)
      }

      return {
        colors: colors,
        setTheme: setTheme,
        swatchStyle: swatchStyle,
        interfaceScales: interfaceScales,
        interfaceScale: interfaceScale,
        setInterfaceScale: setInterfaceScale,
        streamQuality: streamQuality,
        setStreamQuality: setStreamQuality,
        replayGainOptions: replayGainOptions,
        replayGainMode: replayGainMode,
        setReplayGainMode: setReplayGainMode,
        stereoWidthEnabled: stereoWidthEnabled,
        toggleStereoWidth: toggleStereoWidth,
        crossfadeEnabled: crossfadeEnabled,
        crossfadeDuration: crossfadeDuration,
        toggleCrossfade: toggleCrossfade,
        onCrossfadeInput: onCrossfadeInput,
        cacheSize: cacheSize,
        showAboutModal: showAboutModal,
        rescan: rescan,
        clearAllCache: clearAllCache,
        logout: logout,
        confirmDialog: confirmDialog,
        isCachingImages: isCachingImages,
        imageCacheProgress: imageCacheProgress,
        imageCachedCount: imageCachedCount,
        imageCacheEnabled: imageCacheEnabled,
        toggleImageCache: toggleImageCache,
        catalogStatus: catalogStatus,
        catalogReady: catalogReady,
        catalogSummary: catalogSummary,
        catalogSyncProgress: catalogSyncProgress,
        resyncCatalog: resyncCatalog,
        artistImagesEnabled: artistImagesEnabled,
        toggleArtistImages: toggleArtistImages,
        connectState: connectState,
        connectDeviceNameInput: connectDeviceNameInput,
        connectServerOriginInput: connectServerOriginInput,
        toggleConnectEnabled: toggleConnectEnabled,
        toggleConnectAllowRemote: toggleConnectAllowRemote,
        saveConnectDeviceName: saveConnectDeviceName,
        saveConnectServerOrigin: saveConnectServerOrigin,
      }
    },
  })
</script>

<style scoped>
  .settings-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.6);
    z-index: 9998;
  }

  .settings-dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    width: min(30rem, 94vw);
    max-height: 86vh;
    overflow: hidden;
    background: var(--theme-elevation-1);
    border: 1px solid var(--theme-border-strong);
    border-radius: var(--theme-radius-lg);
    box-shadow: var(--theme-shadow-2);
    z-index: 9999;
    font-size: 0.9rem;
  }

  .settings-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.5rem;
  }

  .settings-body::-webkit-scrollbar {
    width: 6px;
  }

  .settings-body::-webkit-scrollbar-button {
    display: none;
    width: 0;
    height: 0;
    background: transparent;
    -webkit-appearance: none;
  }

  .settings-body::-webkit-scrollbar-thumb {
    background: var(--theme-border-strong);
    border-radius: 999px;
  }

  .settings-body::-webkit-scrollbar-track {
    background: transparent;
  }

  @supports not selector(::-webkit-scrollbar) {
    .settings-body {
      scrollbar-width: none;
    }
  }

  .settings-section {
    padding: 0.5rem;
    border: 1px solid var(--theme-border);
    border-radius: 0.65rem;
    background: var(--theme-elevation-0);
  }

  .settings-section-title {
    margin-bottom: 0.35rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--theme-text-muted);
  }

  .settings-fields {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .settings-field {
    min-width: 0;
  }

  .settings-field + .settings-field {
    padding-top: 0.5rem;
    border-top: 1px solid var(--theme-border);
  }

  .settings-field-label {
    margin-bottom: 0.35rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--theme-text-muted);
  }

  .settings-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .theme-swatch {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    cursor: pointer;
    outline: none;
    padding: 0;
    background: transparent;
    transition: transform 0.15s ease;
  }

  .theme-swatch:hover {
    transform: scale(1.12);
  }

  .settings-quality {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .settings-quality-button {
    min-width: 2.25rem;
  }

  .settings-field-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  .settings-field-row .settings-field-label {
    margin-bottom: 0;
    white-space: nowrap;
  }

  .settings-field-row .settings-quality {
    justify-content: flex-end;
  }

  .settings-field-row .settings-swatches {
    justify-content: flex-end;
  }

  .settings-info {
    display: flex;
    flex-direction: column;
  }

  .settings-info-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.5rem 0;
    font-size: 0.8rem;
    border-bottom: 1px solid var(--theme-border);
  }

  .settings-info-row:last-child {
    border-bottom: 0;
  }

  .settings-info-row span:first-child {
    color: var(--theme-text-muted);
  }

  .settings-info-row span:last-child {
    text-align: right;
  }

  .settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.5rem;
    border-radius: 0.5rem;
    transition: background 0.15s ease;
  }

  .settings-row:hover {
    background: var(--theme-elevation-2);
  }

  .settings-row-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .settings-row-label {
    font-size: 0.8rem;
  }

  .settings-row-value {
    margin-top: 0.05rem;
    font-size: 0.7rem;
    color: var(--theme-text-muted);
  }

  .settings-menu {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .settings-menu :deep(.dropdown-item) {
    width: 100%;
    padding: 0.5rem;
    border-radius: 0.5rem;
    font-size: 0.8rem;
    color: var(--theme-text);
    background: transparent;
  }

  .settings-menu :deep(.dropdown-item:hover),
  .settings-menu :deep(.dropdown-item:focus) {
    background: var(--theme-elevation-2);
    color: var(--bs-primary);
  }

  .settings-menu :deep(.dropdown-item .icon) {
    opacity: 0.75;
  }

  .settings-menu-account {
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--theme-border);
  }

  .btn-outline-active,
  .btn-outline-active:hover,
  .btn-outline-active:focus {
    background-color: rgba(var(--bs-primary-rgb), 0.15);
    border-color: var(--bs-primary);
  }

  .btn-outline-inactive,
  .btn-outline-inactive:hover,
  .btn-outline-inactive:focus {
    border-color: var(--bs-secondary);
  }

  .cache-toggle {
    flex-shrink: 0;
    width: 34px;
    height: 18px;
    border-radius: 9px;
    background: var(--theme-elevation-4);
    position: relative;
    cursor: pointer;
    transition: background 0.2s;
  }

  .cache-toggle.active {
    background: var(--bs-primary);
  }

  .cache-toggle-knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.2s;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  }

  .cache-toggle.active .cache-toggle-knob {
    transform: translateX(16px);
  }

  .crossfade-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .crossfade-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .crossfade-title-group .settings-field-label {
    margin-bottom: 0;
  }

  .duration-badge {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(var(--bs-primary-rgb), 0.16);
    color: var(--bs-primary);
    border: 1px solid rgba(var(--bs-primary-rgb), 0.35);
  }

  .crossfade-box {
    margin-top: 8px;
    background: var(--theme-elevation-2);
    border: 1px solid var(--theme-border);
    border-radius: var(--theme-radius-md);
    padding: 12px 14px;
    transition: opacity 0.18s ease;
  }

  .crossfade-box.disabled {
    opacity: 0.45;
    pointer-events: none;
  }

  .range-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .range-bound {
    font-size: 11px;
    color: var(--theme-text-muted);
    width: 24px;
    text-align: center;
    flex-shrink: 0;
  }

  .crossfade-slider {
    flex: 1;
    -webkit-appearance: none;
    appearance: none;
    height: 5px;
    border-radius: 999px;
    background: var(--theme-elevation-4);
    outline: none;
    cursor: pointer;
  }

  .crossfade-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--bs-primary);
    border: 2px solid #fff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
    cursor: pointer;
  }

  .crossfade-slider::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--bs-primary);
    border: 2px solid #fff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
    cursor: pointer;
  }

  .connect-section-label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--theme-text-muted);
    margin: 12px 0 8px;
  }

  .connect-row-highlight {
    border: 1px solid rgba(26, 163, 176, 0.45);
    background: rgba(26, 163, 176, 0.06);
  }

  .connect-name-input {
    background: var(--theme-elevation-0, #09090b);
    border: 1px solid var(--theme-border-strong);
    color: var(--theme-text);
    padding: 6px 10px;
    border-radius: 8px;
    font-size: 13px;
    width: 155px;
    flex-shrink: 0;
  }
</style>
