// PeriodSelect.vue
<template>
  <div ref="wrapRef" class="period-dropdown-wrap" :class="{ open: isOpen }">
    <button
      type="button"
      class="period-select-btn"
      :aria-expanded="isOpen"
      aria-haspopup="listbox"
      @click.stop="toggleOpen"
    >
      <span>{{ currentLabel }}</span>
      <svg class="period-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="6 9 12 15 18 9" />
      </svg>
    </button>

    <div v-if="isOpen" class="period-menu" role="listbox" aria-label="Period">
      <button
        v-for="opt in options"
        :key="opt.key"
        type="button"
        class="period-option"
        :class="{ active: opt.key === modelValue }"
        role="option"
        :aria-selected="opt.key === modelValue"
        @click="selectPeriod(opt.key)"
      >
        <span>{{ opt.label }}</span>
        <span v-if="opt.key === modelValue">✓</span>
      </button>
    </div>
  </div>
</template>

<script setup>
  import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
  import { LISTENING_PERIODS, PERIOD_META } from './listeningStats'

  var props = defineProps({
    modelValue: {
      type: String,
      default: '7d'
    }
  })

  var emit = defineEmits(['update:modelValue'])

  var isOpen = ref(false)
  var wrapRef = ref(null)

  var options = LISTENING_PERIODS.map(function(key) {
    return PERIOD_META[key]
  })

  var currentLabel = computed(function() {
    var meta = PERIOD_META[props.modelValue] || PERIOD_META['7d']
    return meta.label
  })

  function toggleOpen() {
    isOpen.value = !isOpen.value
  }

  function selectPeriod(key) {
    isOpen.value = false
    emit('update:modelValue', key)
  }

  function onDocumentClick(event) {
    if (!isOpen.value || !wrapRef.value) {
      return
    }
    if (!wrapRef.value.contains(event.target)) {
      isOpen.value = false
    }
  }

  onMounted(function() {
    document.addEventListener('click', onDocumentClick)
  })

  onBeforeUnmount(function() {
    document.removeEventListener('click', onDocumentClick)
  })
</script>

<style scoped>
  .period-dropdown-wrap {
    position: relative;
  }

  .period-select-btn {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 132px;
    height: 36px;
    padding: 0 13px;
    background: var(--theme-elevation-2);
    color: var(--theme-text);
    border: 1px solid var(--bs-primary);
    border-radius: 10px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    box-shadow: 0 0 0 2px rgba(var(--bs-primary-rgb), 0.24);
    transition: background-color 0.15s, border-color 0.15s, box-shadow 0.15s;
  }

  .period-select-btn:hover {
    background: var(--theme-elevation-3);
  }

  .period-chevron {
    width: 14px;
    height: 14px;
    opacity: 0.85;
    transition: transform 0.15s ease;
  }

  .period-dropdown-wrap.open .period-chevron {
    transform: rotate(180deg);
  }

  .period-menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    min-width: 160px;
    background: var(--theme-elevation-2);
    border: 1px solid var(--theme-border-strong);
    border-radius: 10px;
    padding: 4px;
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55);
    z-index: 40;
  }

  .period-option {
    width: 100%;
    background: transparent;
    border: none;
    color: var(--theme-text-muted);
    font-family: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    padding: 8px 10px;
    border-radius: 7px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    transition: background-color 0.12s, color 0.12s;
  }

  .period-option:hover {
    background: rgba(255, 255, 255, 0.06);
    color: var(--theme-text);
  }

  .period-option.active {
    background: rgba(var(--bs-primary-rgb), 0.18);
    color: var(--theme-text);
    font-weight: 600;
  }
</style>
