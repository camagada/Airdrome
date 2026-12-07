// SearchForm.vue
<template>
  <form class="search-pill" @submit.prevent="search">
    <svg
      class="search-pill-icon"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
    <input
      ref="inputRef"
      v-model="query"
      class="search-pill-input"
      type="search"
      placeholder="Search music, albums or artists..."
      aria-label="Search"
    >
    <span class="kbd-hint d-none d-md-inline-flex" aria-hidden="true">/</span>
  </form>
</template>

<script>
  import { defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRouter, useRoute } from 'vue-router'

  export default defineComponent({
    setup: function () {
      var router = useRouter()
      var route = useRoute()

      /** Current search input. */
      var query = ref('')
      var inputRef = ref(null)
      var clearTimeoutId = null

      async function search() {
        var trimmed = query.value.trim()

        if (!trimmed) {
          await clearSearch()
          return
        }

        await router.push({
          name: 'search',
          query: { query: trimmed },
        })
      }

      async function clearSearch() {
        // Only act if we are currently on the search route
        if (route.name === 'search') {
          await router.replace({ name: 'discover' })
        }
      }

      function isEditableTarget(target) {
        if (!target) {
          return false
        }

        var tagName = target.tagName ? target.tagName.toUpperCase() : ''

        if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
          return true
        }

        return !!target.isContentEditable
      }

      function handleKeydown(event) {
        if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
          return
        }

        if (isEditableTarget(event.target)) {
          return
        }

        if (inputRef.value) {
          event.preventDefault()
          inputRef.value.focus()
        }
      }

      watch(query, function (newVal, oldVal) {
        if (oldVal && !newVal.trim()) {
          if (clearTimeoutId) {
            clearTimeout(clearTimeoutId)
          }

          clearTimeoutId = window.setTimeout(clearSearch, 300)
        }
      })

      onMounted(function () {
        window.addEventListener('keydown', handleKeydown)
      })

      onBeforeUnmount(function () {
        window.removeEventListener('keydown', handleKeydown)

        if (clearTimeoutId) {
          clearTimeout(clearTimeoutId)
          clearTimeoutId = null
        }
      })

      return {
        query: query,
        inputRef: inputRef,
        search: search,
      }
    },
  })
</script>

<style scoped>
  .search-pill {
    flex: 1;
    min-width: 0;
    height: 38px;
    background: var(--theme-elevation-1);
    border: 1px solid var(--theme-border);
    border-radius: 999px;
    display: flex;
    align-items: center;
    padding: 0 12px 0 14px;
    gap: 10px;
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }

  .search-pill:focus-within {
    background: var(--theme-elevation-2);
    border-color: var(--bs-primary);
  }

  .search-pill-icon {
    color: var(--bs-secondary-color, #9aa3b2);
    flex-shrink: 0;
  }

  .search-pill-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--theme-text);
    font-size: 13px;
    outline: none;
  }

  .search-pill-input::placeholder {
    color: var(--bs-secondary-color, #9aa3b2);
    opacity: 0.75;
  }

  .kbd-hint {
    font-size: 11px;
    line-height: 1.3;
    color: var(--bs-secondary-color, #9aa3b2);
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.08);
    padding: 1px 6px;
    border-radius: 5px;
    flex-shrink: 0;
    user-select: none;
  }
</style>
