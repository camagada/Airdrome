// theme.js
//
// Shared theme helpers. Kept outside main.js so components can apply a theme
// without duplicating the hex-to-RGB conversion.

/**
 * Convert a 6-digit hex color to an "r, g, b" string for CSS variables.
 *
 * @param {string} hex
 * @returns {string}
 */
export function hexToRgb(hex) {
  var value = hex.replace('#', '')
  var number = parseInt(value, 16)
  var red = (number >> 16) & 255
  var green = (number >> 8) & 255
  var blue = number & 255

  return red + ', ' + green + ', ' + blue
}

export var INTERFACE_SCALES = [85, 90, 95, 100, 110]

/**
 * Return the default interface scale percentage for the current runtime.
 *
 * @param {boolean} isTauri
 * @returns {number}
 */
export function getDefaultInterfaceScale(isTauri) {
  return isTauri ? 90 : 100
}

/**
 * Normalize an arbitrary scale value to one of `INTERFACE_SCALES`.
 *
 * @param {*} value
 * @param {number} [fallback]
 * @returns {number}
 */
export function normalizeInterfaceScale(value, fallback) {
  var numeric = Number(value)

  if (Number.isFinite(numeric) && INTERFACE_SCALES.indexOf(numeric) !== -1) {
    return numeric
  }

  var fb = Number(fallback)

  if (Number.isFinite(fb) && INTERFACE_SCALES.indexOf(fb) !== -1) {
    return fb
  }

  return 100
}

/**
 * Apply an interface scale percentage to the root element and persist it.
 *
 * @param {number} scale
 * @param {number} [fallback]
 * @returns {number}
 */
export function applyInterfaceScale(scale, fallback) {
  var normalized = normalizeInterfaceScale(scale, fallback)

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.style.fontSize = normalized + '%'
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('interfaceScale', String(normalized))
  }

  return normalized
}

/**
 * Load the saved interface scale from storage, or fall back to runtime default.
 *
 * @param {boolean} [isTauri]
 * @returns {number}
 */
export function loadSavedInterfaceScale(isTauri) {
  var fallback = getDefaultInterfaceScale(Boolean(isTauri))
  var raw = typeof localStorage !== 'undefined' ? localStorage.getItem('interfaceScale') : null

  if (raw === null || raw === '') {
    return fallback
  }

  return normalizeInterfaceScale(raw, fallback)
}

/**
 * Apply the saved (or default) interface scale on app startup.
 *
 * @param {boolean} [isTauri]
 * @returns {number}
 */
export function setupInterfaceScale(isTauri) {
  var scale = loadSavedInterfaceScale(isTauri)

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.style.fontSize = scale + '%'
  }

  return scale
}

/**
 * Apply an accent color to the document and persist it.
 *
 * @param {string} color
 * @returns {void}
 */
export function applyTheme(color) {
  document.documentElement.style.setProperty('--bs-primary', color)
  document.documentElement.style.setProperty('--bs-primary-rgb', hexToRgb(color))
  localStorage.setItem('themeColor', color)
}
