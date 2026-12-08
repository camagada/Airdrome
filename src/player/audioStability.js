// audioStability.js
//
// Helpers for iOS Web Audio bypass, AudioContext recovery, and stream stall retries.

export var MAX_STREAM_RETRIES = 3
export var BASE_RETRY_DELAY_MS = 1000

/**
 * Detect iOS / iPadOS Safari & WebKit browsers.
 *
 * @param {Object} [nav]
 * @returns {boolean}
 */
export function isIosWebKit(nav) {
  var targetNav = nav

  if (!targetNav && typeof navigator !== 'undefined') {
    targetNav = navigator
  }

  if (!targetNav) {
    return false
  }

  var ua = targetNav.userAgent || ''
  var platform = targetNav.platform || ''
  var maxTouchPoints = targetNav.maxTouchPoints || 0

  if (/iPhone|iPad|iPod/i.test(ua)) {
    return true
  }

  if (platform === 'MacIntel' && maxTouchPoints > 1) {
    return true
  }

  return false
}

/**
 * Return true when iOS should bypass Web Audio and use HTMLAudioElement directly.
 *
 * @param {Object} options
 * @param {boolean} options.isIos
 * @param {number} options.replayGainMode
 * @param {boolean} options.stereoWidthEnabled
 * @param {boolean} [options.crossfadeEnabled]
 * @returns {boolean}
 */
export function shouldBypassWebAudio(options) {
  if (!options || !options.isIos) {
    return false
  }

  if (options.replayGainMode !== 0) {
    return false
  }

  if (options.stereoWidthEnabled) {
    return false
  }

  if (options.crossfadeEnabled) {
    return false
  }

  return true
}

/**
 * Compute exponential backoff delay for stream stall retries.
 *
 * @param {number} attempt - 1-based retry attempt.
 * @param {number} [baseMs]
 * @returns {number}
 */
export function computeStreamRetryDelayMs(attempt, baseMs) {
  var base = baseMs != null ? baseMs : BASE_RETRY_DELAY_MS
  var exp = Math.max(0, attempt - 1)

  return base * Math.pow(2, exp)
}

/**
 * Try resuming an AudioContext safely without throwing on gesture restrictions.
 *
 * @param {AudioContext|null} context
 * @returns {Promise<boolean>}
 */
export async function safeResumeAudioContext(context) {
  if (!context || context.state === 'running') {
    return false
  }

  try {
    await context.resume()
    return true
  } catch (error) {
    return false
  }
}

/**
 * Attach AudioContext statechange and document visibilitychange recovery handlers.
 *
 * @param {Object} options
 * @param {Function} options.getContext
 * @param {Function} options.shouldResume
 * @param {Object} [options.doc]
 * @returns {{ attachContext: Function, cleanup: Function }}
 */
export function createAudioContextRecovery(options) {
  var doc = options.doc !== undefined
    ? options.doc
    : (typeof document !== 'undefined' ? document : null)

  function tryResume() {
    var context = options.getContext()

    if (!context || !options.shouldResume()) {
      return Promise.resolve(false)
    }

    if (context.state === 'interrupted' || context.state === 'suspended') {
      return safeResumeAudioContext(context)
    }

    return Promise.resolve(false)
  }

  function onVisibilityChange() {
    if (doc && doc.visibilityState === 'visible') {
      tryResume()
    }
  }

  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', onVisibilityChange)
  }

  function attachContext(context) {
    if (!context) {
      return
    }

    context.onstatechange = function() {
      console.info('[ctx] state ->', context.state)
      if (context.state === 'interrupted' || context.state === 'suspended') {
        tryResume()
      }
    }
  }

  function cleanup() {
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }

  return {
    attachContext: attachContext,
    tryResume: tryResume,
    cleanup: cleanup
  }
}

/**
 * Manage stalled / transient network retries for an active audio element.
 *
 * @param {Object} options
 * @param {HTMLAudioElement} options.audio
 * @param {string} options.streamUrl
 * @param {Function} options.isActive
 * @param {Function} [options.onMaxRetries]
 * @param {number} [options.maxRetries]
 * @param {number} [options.baseDelayMs]
 * @param {Function} [options.setTimer]
 * @param {Function} [options.clearTimer]
 * @returns {Object}
 */
export function createStallRetryController(options) {
  var audio = options.audio
  var maxRetries = options.maxRetries != null ? options.maxRetries : MAX_STREAM_RETRIES
  var baseDelayMs = options.baseDelayMs != null ? options.baseDelayMs : BASE_RETRY_DELAY_MS
  var setTimer = options.setTimer || setTimeout
  var clearTimer = options.clearTimer || clearTimeout

  var retryCount = 0
  var retryTimer = null

  function cancel() {
    if (retryTimer !== null) {
      clearTimer(retryTimer)
      retryTimer = null
    }
  }

  function reset() {
    cancel()
    retryCount = 0
  }

  function reloadStreamAtTime() {
    var resumeTime = isFinite(audio.currentTime) && audio.currentTime > 0
      ? audio.currentTime
      : 0

    audio.src = options.streamUrl

    if (typeof audio.addEventListener === 'function' && resumeTime > 0) {
      var onLoaded = function() {
        if (typeof audio.removeEventListener === 'function') {
          audio.removeEventListener('loadedmetadata', onLoaded)
        }
        try {
          audio.currentTime = resumeTime
        } catch (error) {
          // Ignore seek errors on unseekable streams.
        }
      }
      audio.addEventListener('loadedmetadata', onLoaded)
    }

    try {
      audio.load()
    } catch (error) {
      // Ignore load errors; onerror handles fatal failures.
    }

    if (resumeTime > 0) {
      try {
        audio.currentTime = resumeTime
      } catch (error) {
        // Metadata handler will restore currentTime once ready.
      }
    }

    var playPromise = audio.play()
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(function() {
        // Ignore AbortError or gesture rejections during recovery.
      })
    }
  }

  function scheduleRetry(event) {
    if (!options.isActive()) {
      return false
    }

    if (retryTimer !== null) {
      return true
    }

    if (retryCount >= maxRetries) {
      if (options.onMaxRetries) {
        options.onMaxRetries(event)
      }
      return false
    }

    retryCount += 1
    var delay = computeStreamRetryDelayMs(retryCount, baseDelayMs)

    retryTimer = setTimer(function() {
      retryTimer = null
      if (!options.isActive()) {
        return
      }
      reloadStreamAtTime()
    }, delay)

    return true
  }

  return {
    scheduleRetry: scheduleRetry,
    cancel: cancel,
    reset: reset,
    getRetryCount: function() { return retryCount }
  }
}
