// TopNav.vue
<template>
  <header class="top-nav">
    <div class="top-nav-left">
      <button
        v-longpress-tooltip
        type="button"
        class="logo-btn"
        title="Home"
        aria-label="Home"
        @click="handleLogoClick"
      >
        <span class="logo-wrapper">
          <span :class="['logo-mask', { spinning: isPlaying }]" />
        </span>
        <span class="brand-title d-none d-md-inline">AIRDROME</span>
      </button>

      <div class="nav-arrows d-none d-md-inline-flex">
        <button
          type="button"
          class="top-icon-btn"
          title="Back"
          aria-label="Back"
          @click="goBack"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <button
          type="button"
          class="top-icon-btn"
          title="Forward"
          aria-label="Forward"
          @click="goForward"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>
    </div>

    <div class="top-nav-center">
      <button
        type="button"
        class="top-icon-btn"
        :class="{ active: isDiscoverRoute }"
        title="Discover"
        aria-label="Discover"
        @click="goHome"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" />
        </svg>
      </button>
      <SearchForm />
    </div>

    <div class="top-nav-right">
      <button
        v-if="store.username"
        v-longpress-tooltip
        type="button"
        class="top-icon-btn"
        title="Settings"
        aria-label="Settings"
        @click="store.showSettings()"
      >
        <Icon icon="sliders" />
      </button>
    </div>
  </header>
</template>

<script>
  import { defineComponent, computed } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import SearchForm from '@/library/search/SearchForm.vue'
  import { useMainStore } from '@/shared/store'
  import { usePlayerStore } from '@/player/store'

  export default defineComponent({
    components: {
      SearchForm: SearchForm,
    },

    setup: function () {
      var store = useMainStore()
      var playerStore = usePlayerStore()
      var router = useRouter()
      var route = useRoute()

      var isPlaying = computed(function () {
        return playerStore.isPlaying && playerStore.track !== null
      })

      var isDiscoverRoute = computed(function () {
        return route.name === 'discover'
      })

      function handleLogoClick() {
        if (window.innerWidth >= 768) {
          router.push({ name: 'discover' })
        } else {
          store.toggleMenu()
        }
      }

      function goHome() {
        router.push({ name: 'discover' })
      }

      function goBack() {
        router.back()
      }

      function goForward() {
        router.forward()
      }

      return {
        store: store,
        isPlaying: isPlaying,
        isDiscoverRoute: isDiscoverRoute,
        handleLogoClick: handleLogoClick,
        goHome: goHome,
        goBack: goBack,
        goForward: goForward,
      }
    },
  })
</script>

<style scoped>
  .top-nav {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 56px;
    padding: 0 16px;
    background: var(--theme-elevation-0);
    border-bottom: 1px solid var(--theme-border);
    display: grid;
    grid-template-columns: 1fr minmax(240px, 440px) 1fr;
    align-items: center;
    gap: 16px;
    z-index: 1000;
  }

  .top-nav-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .top-nav-center {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .top-nav-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .logo-btn {
    background: transparent;
    border: none;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    cursor: pointer;
    padding: 4px;
    border-radius: 8px;
    color: var(--bs-secondary);
  }

  .logo-btn:hover .brand-title {
    color: var(--theme-text);
  }

  .logo-wrapper {
    width: 30px;
    height: 30px;
    display: flex;
    justify-content: center;
    align-items: center;
    flex-shrink: 0;
  }

  .logo-mask {
    width: 30px;
    height: 30px;
    background-color: var(--bs-primary);
    -webkit-mask: url('@/shared/assets/logo.svg') no-repeat center;
    mask: url('@/shared/assets/logo.svg') no-repeat center;
    -webkit-mask-size: contain;
    mask-size: contain;
  }

  .brand-title {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--bs-secondary);
    transition: color 0.15s ease;
  }

  .nav-arrows {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 4px;
  }

  .top-icon-btn {
    width: 32px;
    height: 32px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: rgba(255, 255, 255, 0.05);
    color: var(--bs-secondary-color, #9aa3b2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    transition: background-color 0.15s ease, color 0.15s ease;
  }

  .top-icon-btn:hover {
    background: rgba(255, 255, 255, 0.12);
    color: var(--theme-text);
  }

  .top-icon-btn.active {
    background: rgba(255, 255, 255, 0.1);
    color: var(--theme-text);
  }

  .spinning {
    animation: spin 2s linear infinite;
    transform-origin: center;
    backface-visibility: hidden;
    will-change: transform;
    transition: transform 0.3s ease-in-out;
  }

  @keyframes spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
  }

  @media (max-width: 767.98px) {
    .top-nav {
      grid-template-columns: auto 1fr auto;
      gap: 10px;
      padding: 0 12px;
    }
  }
</style>
