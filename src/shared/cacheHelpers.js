// shared/cacheHelpers.js
//
// Pure helpers for HTTP 429 Retry-After parsing and exponential backoff.
// Kept free of browser/Pinia globals so unit tests can import it directly.

var DEFAULT_BACKOFF_BASE_MS = 2000
var DEFAULT_BACKOFF_MAX_MS = 30000
export var DEFAULT_IMAGE_REVALIDATE_TTL_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Parse an HTTP `Retry-After` header value (delta-seconds or HTTP-date) into
 * milliseconds. Returns `null` when the header is missing or invalid.
 *
 * @param {string|null|undefined} headerValue
 * @param {number} [nowMs]
 * @returns {number|null}
 */
export function parseRetryAfterMs(headerValue, nowMs) {
  if (headerValue == null) {
    return null
  }

  var raw = String(headerValue).trim()

  if (!raw) {
    return null
  }

  if (/^\d+(\.\d+)?$/.test(raw)) {
    var seconds = Number(raw)

    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000)
    }
  }

  var parsedDate = Date.parse(raw)

  if (Number.isFinite(parsedDate)) {
    var now = nowMs != null ? nowMs : Date.now()
    return Math.max(0, parsedDate - now)
  }

  return null
}

/**
 * Compute retry delay in milliseconds for an HTTP 429 response, honoring
 * `Retry-After` when present or falling back to capped exponential backoff.
 *
 * @param {number} attempt 1-based retry attempt count.
 * @param {string|null|undefined} retryAfterHeader
 * @param {number} [nowMs]
 * @param {number} [baseMs]
 * @param {number} [maxMs]
 * @returns {number}
 */
export function computeBackoffMs(attempt, retryAfterHeader, nowMs, baseMs, maxMs) {
  var base = baseMs != null ? baseMs : DEFAULT_BACKOFF_BASE_MS
  var max = maxMs != null ? maxMs : DEFAULT_BACKOFF_MAX_MS
  var headerDelay = parseRetryAfterMs(retryAfterHeader, nowMs)

  if (headerDelay !== null) {
    return Math.min(max, Math.max(0, headerDelay))
  }

  var exp = Math.max(0, (attempt || 1) - 1)
  return Math.min(max, base * Math.pow(2, exp))
}

/**
 * Determine whether a cached image response should be revalidated in the
 * background based on its `Date` header or the in-memory `lastCheckedMs` map.
 *
 * @param {string|null|undefined} dateHeader
 * @param {number|null|undefined} lastCheckedMs
 * @param {number} [nowMs]
 * @param {number} [ttlMs]
 * @returns {boolean}
 */
export function shouldRevalidateCachedImage(dateHeader, lastCheckedMs, nowMs, ttlMs) {
  var now = nowMs != null ? nowMs : Date.now()
  var ttl = ttlMs != null ? ttlMs : DEFAULT_IMAGE_REVALIDATE_TTL_MS

  if (lastCheckedMs != null && Number.isFinite(Number(lastCheckedMs))) {
    if ((now - Number(lastCheckedMs)) < ttl) {
      return false
    }
  }

  if (dateHeader) {
    var parsed = Date.parse(dateHeader)

    if (Number.isFinite(parsed)) {
      return (now - parsed) >= ttl
    }
  }

  return lastCheckedMs == null ? true : (now - Number(lastCheckedMs)) >= ttl
}

/**
 * Append or replace a `_cb` cache-busting query parameter on a URL.
 *
 * @param {string|null|undefined} url
 * @param {number} [timestamp]
 * @returns {string|null|undefined}
 */
export function withCacheBuster(url, timestamp) {
  if (!url) {
    return url
  }

  var ts = timestamp != null ? timestamp : Date.now()
  var clean = String(url).replace(/([?&])_cb=\d+(&?)/, function(_, sep, trailing) {
    return trailing ? sep : ''
  })

  return clean + (clean.indexOf('?') === -1 ? '?' : '&') + '_cb=' + ts
}

/**
 * Return true when an error is Chromium's CacheStorage `AbortError: Operation too large`.
 *
 * @param {any} error
 * @returns {boolean}
 */
export function isCacheTooLargeError(error) {
  if (!error) {
    return false
  }

  if (error.name === 'AbortError') {
    return true
  }

  return /operation too large/i.test(String(error.message || ''))
}

/**
 * Safely call `cache.keys(...)`, returning `null` instead of rejecting when
 * the cache is too large (`AbortError: Operation too large`) or fails.
 *
 * @param {Cache} cache
 * @param {Request|string} [request]
 * @param {CacheQueryOptions} [options]
 * @returns {Promise<Request[]|null>}
 */
export async function safeCacheKeys(cache, request, options) {
  if (!cache || typeof cache.keys !== 'function') {
    return []
  }

  try {
    if (request !== undefined) {
      return await cache.keys(request, options)
    }
    return await cache.keys()
  } catch (error) {
    if (!isCacheTooLargeError(error)) {
      console.warn('[cache] cache.keys() failed', error)
    }
    return null
  }
}

/**
 * Fallback membership check using O(1) `cache.match(url)` lookups when
 * `cache.keys()` fails on an oversized CacheStorage bucket.
 *
 * @param {Cache} cache
 * @param {string[]} urls
 * @returns {Promise<Set<string>>}
 */
export async function collectPresentUrlsViaMatch(cache, urls) {
  var present = new Set()

  if (!cache || typeof cache.match !== 'function' || !Array.isArray(urls)) {
    return present
  }

  for (var i = 0; i < urls.length; i++) {
    var url = urls[i]
    if (!url) {
      continue
    }

    try {
      var hit = await cache.match(url)
      if (hit) {
        present.add(url)
      }
    } catch (error) {
      // Ignore per-entry match errors
    }
  }

  return present
}
