// coverQueue.js
//
// Concurrency-limited queue with in-flight deduplication and light 429 backoff
// for cover art requests.

export var DEFAULT_COVER_CONCURRENCY = 3
export var DEFAULT_COVER_DELAY_MS = 35
export var DEFAULT_COVER_BACKOFF_MS = 600

/**
 * Parse Retry-After header (seconds) into milliseconds, bounded by maxMs.
 *
 * @param {string|null|undefined} header
 * @param {number} [maxMs]
 * @returns {number|null}
 */
export function parseCoverRetryAfterMs(header, maxMs) {
  if (!header) {
    return null
  }

  var cap = maxMs != null ? maxMs : 5000
  var raw = String(header).trim()

  if (/^\d+(\.\d+)?$/.test(raw)) {
    return Math.min(cap, Math.max(200, Math.round(Number(raw) * 1000)))
  }

  return null
}

/**
 * Create a concurrency-limited queue for cover art fetches.
 *
 * @param {Object} [options]
 * @param {number} [options.maxConcurrent]
 * @param {number} [options.delayMs]
 * @param {number} [options.maxRetries]
 * @param {number} [options.baseBackoffMs]
 * @param {Function} [options.sleepFn]
 * @returns {{ enqueue: Function, getActiveCount: Function, getPendingCount: Function }}
 */
export function createCoverArtQueue(options) {
  var settings = options || {}
  var maxConcurrent = settings.maxConcurrent != null
    ? Math.max(1, settings.maxConcurrent)
    : DEFAULT_COVER_CONCURRENCY
  var delayMs = settings.delayMs != null ? settings.delayMs : DEFAULT_COVER_DELAY_MS
  var maxRetries = settings.maxRetries != null ? settings.maxRetries : 1
  var baseBackoffMs = settings.baseBackoffMs != null
    ? settings.baseBackoffMs
    : DEFAULT_COVER_BACKOFF_MS
  var sleepFn = settings.sleepFn || function(ms) {
    return new Promise(function(resolve) {
      setTimeout(resolve, ms)
    })
  }

  var activeCount = 0
  var pending = []
  var inFlight = new Map()

  function pump() {
    while (activeCount < maxConcurrent && pending.length > 0) {
      var task = pending.shift()
      runTask(task)
    }
  }

  async function runTask(task) {
    activeCount += 1

    try {
      var attempt = 0
      var result = null

      while (true) {
        result = await task.fn()

        if (result && result.status === 429 && attempt < maxRetries) {
          attempt += 1
          var retryHeader = result.headers && result.headers.get
            ? result.headers.get('Retry-After')
            : null
          var waitMs = parseCoverRetryAfterMs(retryHeader) ||
            (baseBackoffMs * Math.pow(2, attempt - 1))

          await sleepFn(waitMs)
          continue
        }

        break
      }

      if (delayMs > 0 && pending.length > 0) {
        await sleepFn(delayMs)
      }

      task.resolve(result)
    } catch (error) {
      task.reject(error)
    } finally {
      activeCount -= 1
      pump()
    }
  }

  function enqueue(key, fn) {
    if (key && inFlight.has(key)) {
      return inFlight.get(key)
    }

    var promise = new Promise(function(resolve, reject) {
      pending.push({
        fn: fn,
        resolve: resolve,
        reject: reject
      })
      pump()
    })

    if (key) {
      inFlight.set(key, promise)
      promise.then(
        function() { inFlight.delete(key) },
        function() { inFlight.delete(key) }
      )
    }

    return promise
  }

  return {
    enqueue: enqueue,
    getActiveCount: function() { return activeCount },
    getPendingCount: function() { return pending.length }
  }
}
