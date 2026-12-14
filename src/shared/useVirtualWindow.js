// shared/useVirtualWindow.js
//
// Lightweight window-scroll virtualization composable for long track tables
// and tile grids. Preserves native window scrolling and Bootstrap/CSS Grid layouts.

import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'

/**
 * Pure range calculation for virtualized list/grid windows.
 *
 * @param {Object} params
 * @param {number} params.totalItems
 * @param {number} params.columns
 * @param {number} params.rowHeight
 * @param {number} params.containerTopDocument
 * @param {number} params.scrollY
 * @param {number} params.viewportHeight
 * @param {number} params.overscanRows
 * @param {number} params.threshold
 * @returns {{ startIndex: number, endIndex: number, topPadding: number, bottomPadding: number }}
 */
export function computeVirtualRange(params) {
  var totalItems = params.totalItems || 0
  var columns = Math.max(1, params.columns || 1)
  var rowHeight = Math.max(1, params.rowHeight || 48)
  var overscanRows = params.overscanRows != null ? params.overscanRows : 4
  var threshold = params.threshold != null ? params.threshold : 60

  if (totalItems <= threshold) {
    return {
      startIndex: 0,
      endIndex: totalItems,
      topPadding: 0,
      bottomPadding: 0
    }
  }

  var totalRows = Math.ceil(totalItems / columns)
  var relativeTop = params.scrollY - params.containerTopDocument
  var visibleStartRow = Math.floor(relativeTop / rowHeight)
  var visibleEndRow = Math.ceil((relativeTop + params.viewportHeight) / rowHeight)

  var startRow = Math.min(totalRows, Math.max(0, visibleStartRow - overscanRows))
  var endRow = Math.min(totalRows, Math.max(startRow, visibleEndRow + overscanRows))

  var startIndex = startRow * columns
  var endIndex = Math.min(totalItems, endRow * columns)
  var topPadding = startRow * rowHeight
  var bottomPadding = Math.max(0, (totalRows - endRow) * rowHeight)

  return {
    startIndex: startIndex,
    endIndex: endIndex,
    topPadding: topPadding,
    bottomPadding: bottomPadding
  }
}

/**
 * Composable that computes a virtualized slice of `getItems()` using the
 * browser window scroll position.
 *
 * @param {Object} options
 * @param {function(): Array} options.getItems
 * @param {function(): HTMLElement|null} options.getContainer
 * @param {function(): boolean} [options.isDisabled]
 * @param {function(): number} [options.getTileSize]
 * @param {number} [options.defaultRowHeight]
 * @param {number} [options.gridGap]
 * @param {number} [options.overscanRows]
 * @param {number} [options.threshold]
 * @returns {Object}
 */
export function useVirtualWindow(options) {
  var defaultRowHeight = options.defaultRowHeight || 48
  var gridGap = options.gridGap != null ? options.gridGap : 12
  var overscanRows = options.overscanRows != null ? options.overscanRows : 5
  var threshold = options.threshold != null ? options.threshold : 60

  var scrollY = ref(typeof window !== 'undefined' ? window.scrollY : 0)
  var viewportHeight = ref(typeof window !== 'undefined' ? window.innerHeight : 800)
  var containerTop = ref(0)
  var containerWidth = ref(0)
  var measuredRowHeight = ref(defaultRowHeight)
  var rafId = null
  var resizeObserver = null

  var columns = computed(function() {
    if (!options.getTileSize) {
      return 1
    }

    var tileSize = options.getTileSize() || 140
    var activeSize = typeof window !== 'undefined' && window.innerWidth <= 768
      ? Math.round(tileSize * 0.85)
      : tileSize
    var width = containerWidth.value || (typeof window !== 'undefined' ? window.innerWidth : 1024)

    return Math.max(1, Math.floor((width + gridGap) / (activeSize + gridGap)))
  })

  function measure() {
    var el = options.getContainer()

    if (!el) {
      return
    }

    var rect = el.getBoundingClientRect()
    containerTop.value = rect.top + window.scrollY
    containerWidth.value = el.clientWidth || rect.width

    // Calibrate rowHeight only at the top of the list so a single wrapped
    // row mid-scroll never rescales topPadding and causes the window to jump.
    if (range.value.startIndex === 0) {
      var firstItem = el.querySelector('.tile, tr:not(.virtual-spacer)')

      if (firstItem) {
        var h = firstItem.getBoundingClientRect().height

        if (h > 10) {
          measuredRowHeight.value = options.getTileSize ? h + gridGap : h
        }
      }
    }
  }

  function onScroll() {
    if (rafId !== null) {
      return
    }

    rafId = window.requestAnimationFrame(function() {
      rafId = null
      scrollY.value = window.scrollY
      viewportHeight.value = window.innerHeight
      measure()
    })
  }

  function onResize() {
    viewportHeight.value = window.innerHeight
    measure()
  }

  var range = computed(function() {
    var items = options.getItems() || []

    if (options.isDisabled && options.isDisabled()) {
      return {
        startIndex: 0,
        endIndex: items.length,
        topPadding: 0,
        bottomPadding: 0
      }
    }

    return computeVirtualRange({
      totalItems: items.length,
      columns: columns.value,
      rowHeight: measuredRowHeight.value,
      containerTopDocument: containerTop.value,
      scrollY: scrollY.value,
      viewportHeight: viewportHeight.value,
      overscanRows: overscanRows,
      threshold: threshold
    })
  })

  var visibleEntries = computed(function() {
    var items = options.getItems() || []
    var r = range.value
    var slice = []

    for (var i = r.startIndex; i < r.endIndex; i++) {
      slice.push({
        item: items[i],
        index: i
      })
    }

    return slice
  })

  watch(
    function() {
      var items = options.getItems()
      return items ? items.length : 0
    },
    function() {
      nextTick(measure)
    }
  )

  onMounted(function() {
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })

    nextTick(function() {
      measure()

      var el = options.getContainer()

      if (el && typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(measure)
        resizeObserver.observe(el)
      }
    })
  })

  onBeforeUnmount(function() {
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', onResize)

    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }

    if (resizeObserver) {
      resizeObserver.disconnect()
      resizeObserver = null
    }
  })

  return {
    range: range,
    visibleEntries: visibleEntries,
    topPadding: computed(function() { return range.value.topPadding }),
    bottomPadding: computed(function() { return range.value.bottomPadding })
  }
}
