// shared/cacheHelpers.js
//
// Pure helpers for HTTP 429 Retry-After parsing and exponential backoff.
// Kept free of browser/Pinia globals so unit tests can import it directly.

var DEFAULT_BACKOFF_BASE_MS = 2000
var DEFAULT_BACKOFF_MAX_MS = 30000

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
