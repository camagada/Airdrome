// Sidebar.vue
<template>
  <div class="main-content sidebar-container">
    <div
      class="sidebar-ambient d-none d-md-block"
      :class="{ 'is-active': auroraState.active }"
      :style="sidebarAmbientStyle"
      aria-hidden="true"
    />
    <div class="sidebar-fixed d-none d-md-block">
      <SidebarNav />
    </div>
    <div
      v-if="store.menuVisible"
      class="offcanvas-wrapper d-md-none"
      @click="store.hideMenu"
    >
      <div
        class="offcanvas-panel"
        @click.stop
      >
        <SidebarNav />
      </div>
    </div>
  </div>
</template>

<script>
  import { defineComponent, computed, watch } from 'vue'
  import SidebarNav from './SidebarNav.vue'
  import { useMainStore } from '@/shared/store'
  import { auroraState } from '@/player/auroraState'
  import { useRoute } from 'vue-router'

  export default defineComponent({
    components: {
      SidebarNav: SidebarNav,
    },
    setup: function () {
      var store = useMainStore()
      var route = useRoute()

      watch(
        function () {
          return route.fullPath
        },
        function () {
          store.hideMenu()
        }
      )

      var sidebarAmbientStyle = computed(function () {
        return {
          '--c1': auroraState.c1,
          '--c2': auroraState.c2,
          '--fx-opacity': '0.85'
        }
      })

      return {
        store: store,
        auroraState: auroraState,
        sidebarAmbientStyle: sidebarAmbientStyle,
      }
    },
  })
</script>

<style>
  .sidebar-container {
    position: relative;
    overflow: hidden;
    background: var(--theme-elevation-0);
    min-height: 100vh;
  }

  .sidebar-ambient {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.45s ease, background 0.6s ease;
    background:
      radial-gradient(ellipse 95% 48% at 100% 28%, var(--c1), transparent 72%),
      radial-gradient(ellipse 85% 55% at 100% 62%, var(--c2), transparent 78%),
      linear-gradient(to left, color-mix(in srgb, var(--c1) 20%, transparent), transparent 65%);
    filter: blur(28px);
    z-index: 501;
  }

  .sidebar-ambient.is-active {
    opacity: calc(0.28 * var(--fx-opacity, 0.85));
  }

  @media (min-width: 768px) {
    .sidebar-container {
      border-right: 1px solid var(--theme-border);
    }
  }

  .sidebar-container .sidebar-fixed {
    padding-bottom: 16px;
    width: 190px;
    position: sticky;
    top: 56px;
    max-height: calc(100vh - 146px);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.25) transparent;
    z-index: 500;
    background: var(--theme-elevation-0);
  }

  .sidebar-container .sidebar-fixed::-webkit-scrollbar {
    width: 6px;
  }

  .sidebar-container .sidebar-fixed::-webkit-scrollbar-button {
    display: none;
    width: 0;
    height: 0;
  }

  .sidebar-container .sidebar-fixed::-webkit-scrollbar-thumb {
    background-color: rgba(255, 255, 255, 0.25);
    border-radius: 999px;
  }

  .sidebar-container .sidebar-fixed::-webkit-scrollbar-thumb:hover {
    background-color: rgba(255, 255, 255, 0.4);
  }

  .sidebar-container .sidebar-fixed::-webkit-scrollbar-track {
    background: transparent;
  }

  .offcanvas {
    z-index: 600;
  }

  .offcanvas-wrapper {
    position: fixed;
    inset: 0;
    z-index: 600;
    background: rgba(0, 0, 0, 0.6); /* backdrop */
    backdrop-filter: blur(6px);
  }

  .offcanvas-panel {
    width: 50%;
    max-width: 280px;
    height: calc(100% - 56px);
    margin-top: 56px;
    background: var(--theme-elevation-0);
    overflow-y: auto;
    padding-bottom: 140px;
  }

  @media (max-width: 768px) {
    .offcanvas.offcanvas-start {
      width: 50% !important; /* half the screen */
      background: rgba(0, 0, 0, 0.8);
      backdrop-filter: blur(6px);
    }
  }
</style>
