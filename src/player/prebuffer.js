// prebuffer.js
//
// In-memory Blob pre-buffering and iOS codec selection helpers.

/**
 * Select the audio transcoding codec for the current platform.
 * Avoids opus on iOS/iPadOS Safari/WebKit where background Range/streaming
 * can stall transitions; prefers mp3 for broad iOS compatibility.
 *
 * @param {Object} options
 * @param {boolean} options.isIos
 * @param {boolean} options.canPlayOpus
 * @param {boolean} options.canPlayAac
 * @returns {string}
 */
export function selectAudioCodec(options) {
  if (!options) {
    return 'mp3'
  }

  if (options.isIos) {
    return 'mp3'
  }

  if (options.canPlayOpus) {
    return 'opus'
  }

  if (options.canPlayAac) {
    return 'aac'
  }

  return 'mp3'
}

/**
 * Decide whether timeupdate should start pre-buffering the next track.
 *
 * @param {Object} params
 * @param {number} params.currentTime
 * @param {number} params.duration
 * @param {boolean} params.hasNextUrl
 * @param {boolean} params.alreadyBuffered
 * @returns {boolean}
 */
export function shouldTriggerPrebuffer(params) {
  if (!params || !params.hasNextUrl || params.alreadyBuffered) {
    return false
  }

  var currentTime = params.currentTime
  var duration = params.duration

  if (isFinite(currentTime) && currentTime >= 10) {
    return true
  }

  if (isFinite(duration) && duration > 0 && isFinite(currentTime) && (duration - currentTime) <= 45) {
    return true
  }

  return false
}

/**
 * Manage an in-memory Blob object URL for the next track with abort support
 * and safe revocation (never revoking an active audio.src URL).
 *
 * @param {Object} [options]
 * @param {Function} [options.fetchFn]
 * @param {Function} [options.createObjectURL]
 * @param {Function} [options.revokeObjectURL]
 * @param {Function} [options.AbortControllerClass]
 * @returns {Object}
 */
export function createMemoryPrebuffer(options) {
  var settings = options || {}
  var fetchFn = settings.fetchFn || (typeof fetch !== 'undefined' ? fetch : null)
  var createObjectURL = settings.createObjectURL ||
    (typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL.bind(URL) : null)
  var revokeObjectURL = settings.revokeObjectURL ||
    (typeof URL !== 'undefined' && URL.revokeObjectURL ? URL.revokeObjectURL.bind(URL) : null)
  var AbortControllerClass = settings.AbortControllerClass ||
    (typeof AbortController !== 'undefined' ? AbortController : null)

  var entry = null
  var inFlightUrl = null
  var inFlightPromise = null
  var abortController = null
  var activeSrcUrl = null
  var pendingRevokeUrl = null

  function safeRevoke(blobUrl) {
    if (!blobUrl || !revokeObjectURL) {
      return
    }

    if (blobUrl === activeSrcUrl) {
      pendingRevokeUrl = blobUrl
      return
    }

    if (blobUrl === pendingRevokeUrl) {
      pendingRevokeUrl = null
    }

    try {
      revokeObjectURL(blobUrl)
    } catch (error) {
      // Ignore revocation errors.
    }
  }

  function markActiveSrc(url) {
    var prevActive = activeSrcUrl
    var prevPending = pendingRevokeUrl
    activeSrcUrl = url || null

    if (prevActive && prevActive !== activeSrcUrl && prevActive.indexOf('blob:') === 0) {
      safeRevoke(prevActive)
    }

    if (prevPending && prevPending !== activeSrcUrl && prevPending !== prevActive) {
      pendingRevokeUrl = null
      safeRevoke(prevPending)
    }
  }

  function cancelInFlight() {
    if (abortController) {
      try {
        abortController.abort()
      } catch (error) {
        // Ignore abort errors.
      }
      abortController = null
    }
    inFlightUrl = null
    inFlightPromise = null
  }

  function hasBuffered(url) {
    return !!(entry && entry.originalUrl === url)
  }

  function preload(url) {
    if (!url || !fetchFn || !createObjectURL) {
      return Promise.resolve(null)
    }

    if (url.indexOf('blob:') === 0 || url.indexOf('data:') === 0) {
      return Promise.resolve(null)
    }

    if (entry && entry.originalUrl === url) {
      return Promise.resolve(entry.blobUrl)
    }

    if (inFlightUrl === url && inFlightPromise) {
      return inFlightPromise
    }

    cancelInFlight()

    var controller = AbortControllerClass ? new AbortControllerClass() : null
    abortController = controller
    inFlightUrl = url

    var fetchOpts = controller ? { signal: controller.signal } : undefined

    var promise = Promise.resolve()
      .then(function() {
        return fetchFn(url, fetchOpts)
      })
      .then(function(response) {
        if (!response || !response.ok) {
          return null
        }

        return response.blob()
      })
      .then(function(blob) {
        if (!blob) {
          return null
        }

        if ((controller && controller.signal && controller.signal.aborted) || inFlightUrl !== url) {
          return null
        }

        var blobUrl = createObjectURL(blob)

        if (entry && entry.blobUrl !== blobUrl) {
          safeRevoke(entry.blobUrl)
        }

        entry = {
          originalUrl: url,
          blobUrl: blobUrl
        }

        return blobUrl
      })
      .catch(function() {
        return null
      })
      .then(function(result) {
        if (inFlightUrl === url) {
          inFlightUrl = null
          inFlightPromise = null
          if (abortController === controller) {
            abortController = null
          }
        }
        return result
      })

    inFlightPromise = promise
    return promise
  }

  function consume(originalUrl) {
    if (!entry || entry.originalUrl !== originalUrl) {
      return null
    }

    var blobUrl = entry.blobUrl
    entry = null
    markActiveSrc(blobUrl)
    return blobUrl
  }

  function clear(keepActiveSrc) {
    cancelInFlight()

    if (entry) {
      safeRevoke(entry.blobUrl)
      entry = null
    }

    if (!keepActiveSrc) {
      markActiveSrc(null)
    }
  }

  return {
    preload: preload,
    consume: consume,
    hasBuffered: hasBuffered,
    isPreloading: function(url) { return inFlightUrl === url },
    markActiveSrc: markActiveSrc,
    cancelInFlight: cancelInFlight,
    clear: clear
  }
}

/**
 * Resolve crossfade duration (in seconds) for a manual track/playlist switch.
 * Returns 0 on iOS (instant swap on the unlocked HTMLAudioElement), or
 * configured crossfadeDuration / default 2s on desktop.
 *
 * @param {Object} options
 * @param {boolean} options.isIos
 * @param {boolean} options.crossfadeEnabled
 * @param {number} options.crossfadeDuration
 * @param {number} [options.defaultSwitchSec]
 * @returns {number}
 */
export function resolveSwitchCrossfadeDuration(options) {
  if (!options || options.isIos) {
    return 0
  }

  if (options.crossfadeEnabled && isFinite(options.crossfadeDuration) && options.crossfadeDuration > 0) {
    return options.crossfadeDuration
  }

  return options.defaultSwitchSec != null ? options.defaultSwitchSec : 2
}

/**
 * Coordinate a pre-buffered manual track/playlist switch with token cancellation.
 *
 * @param {Object} options
 * @param {Function} options.nextToken - Returns a monotonically increasing token.
 * @param {Function} options.isCurrentToken - Checks whether a token is still latest.
 * @param {boolean} options.isPlaying
 * @param {boolean} options.hasCurrentTrack
 * @param {string|null|undefined} options.targetUrl
 * @param {Function} options.prebufferFn - async (url) => string|null
 * @param {Function} [options.cancelPrebufferFn]
 * @param {Function} options.getCrossfadeDuration - () => number
 * @param {Function} options.commitAndLoad - async (loadOptions) => void
 * @param {Function} [options.onBufferingChange] - (isBuffering, token) => void
 * @returns {Promise<boolean>} True if committed, false if superseded.
 */
export async function runPrebufferedSwitch(options) {
  var token = options.nextToken()

  if (!options.isPlaying || !options.hasCurrentTrack || !options.targetUrl) {
    if (options.cancelPrebufferFn) {
      options.cancelPrebufferFn()
    }
    if (options.onBufferingChange) {
      options.onBufferingChange(false, token)
    }
    await options.commitAndLoad({ fade: true })
    return true
  }

  if (options.onBufferingChange) {
    options.onBufferingChange(true, token)
  }

  try {
    try {
      await options.prebufferFn(options.targetUrl)
    } catch (error) {
      // Best-effort prebuffer: fall back to normal loadTrack on failure.
    }

    if (!options.isCurrentToken(token)) {
      return false
    }

    var crossfadeSec = options.getCrossfadeDuration()

    if (crossfadeSec > 0) {
      await options.commitAndLoad({ fade: false, crossfade: crossfadeSec })
    } else {
      await options.commitAndLoad({ fade: true })
    }

    return true
  } finally {
    if (options.onBufferingChange) {
      options.onBufferingChange(false, token)
    }
  }
}
