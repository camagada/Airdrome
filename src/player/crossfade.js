// crossfade.js
//
// Pure helpers for crossfade settings, trigger conditions, and direct-mode volume ramps.

export var MIN_CROSSFADE_DURATION = 1
export var MAX_CROSSFADE_DURATION = 12
export var DEFAULT_CROSSFADE_DURATION = 6

var STORAGE_ENABLED_KEY = 'player.crossfadeEnabled'
var STORAGE_DURATION_KEY = 'player.crossfadeDuration'

/**
 * Clamp a crossfade duration in seconds to [1, 12], defaulting to 6.
 *
 * @param {number|string} value
 * @returns {number}
 */
export function clampCrossfadeDuration(value) {
  var num = Number(value)

  if (!isFinite(num) || num <= 0) {
    return DEFAULT_CROSSFADE_DURATION
  }

  var rounded = Math.round(num)

  if (rounded < MIN_CROSSFADE_DURATION) {
    return MIN_CROSSFADE_DURATION
  }

  if (rounded > MAX_CROSSFADE_DURATION) {
    return MAX_CROSSFADE_DURATION
  }

  return rounded
}

/**
 * Load persisted crossfade settings from storage.
 *
 * @param {Object} [storage]
 * @returns {{ enabled: boolean, duration: number }}
 */
export function loadCrossfadeSettings(storage) {
  var target = storage

  if (!target && typeof localStorage !== 'undefined') {
    target = localStorage
  }

  if (!target) {
    return {
      enabled: false,
      duration: DEFAULT_CROSSFADE_DURATION
    }
  }

  var enabled = target.getItem(STORAGE_ENABLED_KEY) === 'true'
  var rawDuration = target.getItem(STORAGE_DURATION_KEY)
  var duration = rawDuration != null
    ? clampCrossfadeDuration(rawDuration)
    : DEFAULT_CROSSFADE_DURATION

  return {
    enabled: enabled,
    duration: duration
  }
}

/**
 * Determine whether crossfade should start for the current playback position.
 *
 * @param {Object} params
 * @param {boolean} params.enabled
 * @param {number} params.durationSec
 * @param {number} params.trackDuration
 * @param {number} params.currentTime
 * @param {boolean} params.hasNext
 * @param {boolean} params.inTransition
 * @param {boolean} params.isPlaying
 * @returns {boolean}
 */
export function shouldTriggerCrossfade(params) {
  if (!params || !params.enabled || !params.isPlaying || params.inTransition || !params.hasNext) {
    return false
  }

  var durationSec = params.durationSec
  var trackDuration = params.trackDuration
  var currentTime = params.currentTime

  if (!isFinite(durationSec) || durationSec <= 0) {
    return false
  }

  if (!isFinite(trackDuration) || trackDuration <= durationSec + 2) {
    return false
  }

  if (!isFinite(currentTime) || currentTime < 0) {
    return false
  }

  return (trackDuration - currentTime) <= durationSec
}

/**
 * Smoothly interpolate audio.volume in direct mode without creating an AudioContext.
 *
 * @param {Object} options
 * @param {Function} options.setVolume
 * @param {number} options.from
 * @param {number} options.to
 * @param {number} options.durationSec
 * @param {Function} [options.setTimer]
 * @param {Function} [options.clearTimer]
 * @param {Function} [options.onComplete]
 * @returns {{ cancel: Function }}
 */
export function createDirectVolumeRamp(options) {
  var setTimer = options.setTimer || setInterval
  var clearTimer = options.clearTimer || clearInterval
  var durationMs = Math.max(0, (options.durationSec || 0) * 1000)
  var from = options.from
  var to = options.to
  var stepMs = 50
  var cancelled = false
  var timerId = null

  if (durationMs <= 0) {
    options.setVolume(to)
    if (options.onComplete) {
      options.onComplete()
    }
    return { cancel: function() {} }
  }

  var totalSteps = Math.max(1, Math.round(durationMs / stepMs))
  var step = 0

  options.setVolume(from)

  timerId = setTimer(function() {
    if (cancelled) {
      return
    }

    step += 1
    var ratio = Math.min(1, step / totalSteps)
    var nextVol = from + (to - from) * ratio
    options.setVolume(Math.max(0, Math.min(1, nextVol)))

    if (ratio >= 1) {
      clearTimer(timerId)
      timerId = null
      if (options.onComplete) {
        options.onComplete()
      }
    }
  }, stepMs)

  return {
    cancel: function() {
      cancelled = true
      if (timerId !== null) {
        clearTimer(timerId)
        timerId = null
      }
    }
  }
}

/**
 * Coordinate parallel crossfade so outgoing fade-out starts only once the
 * incoming track actually begins playing.
 *
 * @param {Object} options
 * @param {number} options.durationSec
 * @param {Function} options.startFadeIn
 * @param {Function} options.startFadeOut
 * @param {Function} options.onComplete
 * @param {Function} [options.setTimer]
 * @param {Function} [options.clearTimer]
 * @returns {{ onIncomingPlaying: Function, cancel: Function, hasStarted: Function }}
 */
export function createCrossfadeCoordinator(options) {
  var setTimer = options.setTimer || setTimeout
  var clearTimer = options.clearTimer || clearTimeout
  var started = false
  var cancelled = false
  var timerId = null

  function onIncomingPlaying() {
    if (cancelled || started) {
      return false
    }

    started = true
    options.startFadeIn(options.durationSec)
    options.startFadeOut(options.durationSec)

    timerId = setTimer(function() {
      timerId = null
      if (!cancelled && options.onComplete) {
        options.onComplete()
      }
    }, Math.max(0, options.durationSec * 1000))

    return true
  }

  function cancel() {
    if (cancelled) {
      return
    }
    cancelled = true
    if (timerId !== null) {
      clearTimer(timerId)
      timerId = null
    }
  }

  return {
    onIncomingPlaying: onIncomingPlaying,
    cancel: cancel,
    hasStarted: function() { return started }
  }
}
