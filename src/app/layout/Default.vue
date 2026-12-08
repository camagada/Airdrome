// Default.vue
<template>
  <div>
    <div v-if="showThemeWallpaper" class="bg-aurora" aria-hidden="true" />
    <div class="min-vh-100 d-flex app-shell">
      <Sidebar />
      <main class="container-fluid py-2">
        <TopNav />
        <slot />
        <Player />
        <MobileNavBar />
      </main>
    </div>
    <SettingsDialog
      :visible="store.settingsVisible"
      @close="store.hideSettings()"
    />
  </div>
</template>

<script>
  import { defineComponent, computed } from 'vue'
  import { useRoute } from 'vue-router'
  import TopNav from '@/app/TopNav.vue'
  import Sidebar from '@/app/Sidebar.vue'
  import Player from '@/player/Player.vue'
  import MobileNavBar from '@/app/MobileNavBar.vue'
  import SettingsDialog from '@/app/SettingsDialog.vue'
  import { useMainStore } from '@/shared/store'

  export default defineComponent({
    components: {
      TopNav: TopNav,
      Sidebar: Sidebar,
      Player: Player,
      MobileNavBar: MobileNavBar,
      SettingsDialog: SettingsDialog,
    },

    setup: function () {
      var store = useMainStore()
      var route = useRoute()

      var showThemeWallpaper = computed(function () {
        return route.name !== 'queue'
      })

      return {
        store: store,
        showThemeWallpaper: showThemeWallpaper,
      }
    },
  })
</script>

<style scoped>
  .bg-aurora {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 0;
    background:
      radial-gradient(90% 45% at 15% 0%, color-mix(in srgb, var(--bs-primary, #63c98a) 14%, transparent) 0%, transparent 70%),
      radial-gradient(80% 45% at 95% 85%, color-mix(in srgb, var(--bs-primary, #63c98a) 9%, transparent) 0%, transparent 70%);
  }

  .app-shell {
    position: relative;
    z-index: 1;
  }

  main {
    margin-bottom: 80px;
    overflow-x: hidden;
  }
  @media (max-width: 767px) {
    main {
      margin-bottom: calc(180px + env(safe-area-inset-bottom, 0px)); /* Player + MobileNav */
    }
  }
</style>
