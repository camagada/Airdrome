// shared/updateCheck.js
//
// Pure SemVer comparison and GitHub Releases update-check helpers.

export var DEFAULT_GITHUB_REPO = 'camagada/Airdrome'
export var FALLBACK_GITHUB_REPO = 'jpguillemin/Airdrome'
export var UPDATE_CACHE_KEY = 'airdrome_update_check_v1'
export var UPDATE_CHECK_TTL_MS = 30 * 60 * 1000

/**
 * Detect whether the app is running as an installed PWA (standalone,
 * window-controls-overlay, iOS Safari standalone, or Android TWA).
 *
 * @param {Object|null} [win]
 * @param {Object|null} [doc]
 * @returns {boolean}
 */
export function isPwaMode(win, doc) {
  var w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null)
  var d = doc !== undefined ? doc : (typeof document !== 'undefined' ? document : null)

  if (w && typeof w.matchMedia === 'function') {
    var standaloneMql = w.matchMedia('(display-mode: standalone)')
    var wcoMql = w.matchMedia('(display-mode: window-controls-overlay)')

    if ((standaloneMql && standaloneMql.matches === true) || (wcoMql && wcoMql.matches === true)) {
      return true
    }
  }

  if (w && w.navigator && w.navigator.standalone === true) {
    return true
  }

  if (d && typeof d.referrer === 'string' && d.referrer.indexOf('android-app://') === 0) {
    return true
  }

  return false
}

/**
 * Return the installed application version.
 *
 * @returns {string}
 */
export function getInstalledVersion() {
  if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) {
    return String(__APP_VERSION__)
  }

  return '7.4.2'
}

/**
 * Parse a SemVer-like string (e.g. "v7.4.2" or "7.4") into [major, minor, patch].
 *
 * @param {string} version
 * @returns {[number, number, number]|null}
 */
export function parseSemver(version) {
  if (version == null) {
    return null
  }

  var cleaned = String(version).trim().replace(/^v/i, '')
  var core = cleaned.split('-')[0].split('+')[0]

  if (!/^\d+(\.\d+){0,2}$/.test(core)) {
    return null
  }

  var parts = core.split('.')
  return [
    parseInt(parts[0] || '0', 10),
    parseInt(parts[1] || '0', 10),
    parseInt(parts[2] || '0', 10)
  ]
}

/**
 * Compare two SemVer strings. Returns 1 if a > b, -1 if a < b, 0 if equal.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareSemver(a, b) {
  var pa = parseSemver(a)
  var pb = parseSemver(b)

  if (!pa || !pb) {
    return 0
  }

  for (var i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) {
      return 1
    }

    if (pa[i] < pb[i]) {
      return -1
    }
  }

  return 0
}

/**
 * Return true when `latest` is strictly newer than `current`.
 *
 * @param {string} latest
 * @param {string} current
 * @returns {boolean}
 */
export function isNewerVersion(latest, current) {
  return compareSemver(latest, current) > 0
}

/**
 * Normalize a GitHub Releases API response payload.
 *
 * @param {Object} data
 * @returns {{ tagName: string, version: string, name: string, body: string, htmlUrl: string, publishedAt: string|null }|null}
 */
export function parseGithubRelease(data) {
  if (!data || !data.tag_name) {
    return null
  }

  var tagName = String(data.tag_name).trim()
  var parsed = parseSemver(tagName)

  if (!parsed) {
    return null
  }

  return {
    tagName: tagName,
    version: parsed.join('.'),
    name: data.name ? String(data.name) : tagName,
    body: data.body ? String(data.body) : '',
    htmlUrl: data.html_url ? String(data.html_url) : '',
    publishedAt: data.published_at ? String(data.published_at) : null
  }
}

/**
 * Check GitHub Releases for a newer version, using a 30-minute localStorage cache
 * unless `force` is true.
 *
 * @param {Object} [options]
 * @param {string} [options.currentVersion]
 * @param {string} [options.repo]
 * @param {boolean} [options.force]
 * @param {Storage} [options.storage]
 * @param {Function} [options.fetchImpl]
 * @param {number} [options.nowMs]
 * @param {number} [options.ttlMs]
 * @returns {Promise<{
 *   status: 'update-available'|'up-to-date'|'error',
 *   hasUpdate: boolean,
 *   currentVersion: string,
 *   latestVersion: string|null,
 *   release: Object|null,
 *   checkedAt: number,
 *   fromCache: boolean,
 *   error?: string
 * }>}
 */
export async function checkForUpdates(options) {
  var opts = options || {}
  var currentVersion = opts.currentVersion || getInstalledVersion()
  var repo = opts.repo || DEFAULT_GITHUB_REPO || FALLBACK_GITHUB_REPO
  var force = Boolean(opts.force)
  var storage = opts.storage !== undefined
    ? opts.storage
    : (typeof localStorage !== 'undefined' ? localStorage : null)
  var fetchImpl = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null)
  var nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  var ttlMs = Number.isFinite(opts.ttlMs) ? opts.ttlMs : UPDATE_CHECK_TTL_MS

  if (!force && storage) {
    try {
      var raw = storage.getItem(UPDATE_CACHE_KEY)

      if (raw) {
        var cached = JSON.parse(raw)

        if (
          cached &&
          cached.repo === repo &&
          cached.release &&
          Number.isFinite(cached.checkedAt) &&
          nowMs - cached.checkedAt < ttlMs
        ) {
          var cachedHasUpdate = isNewerVersion(cached.release.version, currentVersion)
          return {
            status: cachedHasUpdate ? 'update-available' : 'up-to-date',
            hasUpdate: cachedHasUpdate,
            currentVersion: currentVersion,
            latestVersion: cached.release.version,
            release: cached.release,
            checkedAt: cached.checkedAt,
            fromCache: true
          }
        }
      }
    } catch (err) {
      /* ignore malformed cache */
    }
  }

  if (!fetchImpl) {
    return {
      status: 'error',
      hasUpdate: false,
      currentVersion: currentVersion,
      latestVersion: null,
      release: null,
      checkedAt: nowMs,
      fromCache: false,
      error: 'Fetch unavailable'
    }
  }

  try {
    var url = 'https://api.github.com/repos/' + repo + '/releases/latest'
    var response = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json'
      }
    })

    if (!response || !response.ok) {
      throw new Error('HTTP ' + (response ? response.status : 'error'))
    }

    var json = await response.json()
    var release = parseGithubRelease(json)

    if (!release) {
      throw new Error('Invalid release payload')
    }

    if (storage) {
      try {
        storage.setItem(UPDATE_CACHE_KEY, JSON.stringify({
          repo: repo,
          checkedAt: nowMs,
          release: release
        }))
      } catch (storageErr) {
        /* ignore quota errors */
      }
    }

    var hasUpdate = isNewerVersion(release.version, currentVersion)

    return {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      hasUpdate: hasUpdate,
      currentVersion: currentVersion,
      latestVersion: release.version,
      release: release,
      checkedAt: nowMs,
      fromCache: false
    }
  } catch (error) {
    return {
      status: 'error',
      hasUpdate: false,
      currentVersion: currentVersion,
      latestVersion: null,
      release: null,
      checkedAt: nowMs,
      fromCache: false,
      error: error && error.message ? error.message : 'Network error'
    }
  }
}

/**
 * Trigger the local server self-update endpoint and poll until completion.
 *
 * @param {Object} options
 * @param {string} options.version
 * @param {Function} [options.onProgress]
 * @param {Function} [options.fetchImpl]
 * @param {Storage} [options.storage]
 * @param {number} [options.pollIntervalMs]
 * @param {number} [options.maxPolls]
 * @returns {Promise<{ ok: boolean, state?: Object, error?: string }>}
 */
export async function performAutoUpdate(options) {
  var opts = options || {}
  var version = opts.version ? String(opts.version).trim() : ''
  var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function() {}
  var fetchImpl = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null)
  var storage = opts.storage !== undefined
    ? opts.storage
    : (typeof localStorage !== 'undefined' ? localStorage : null)
  var pollIntervalMs = Number.isFinite(opts.pollIntervalMs) ? opts.pollIntervalMs : 500
  var maxPolls = Number.isFinite(opts.maxPolls) ? opts.maxPolls : 240

  if (!version) {
    return { ok: false, error: 'Missing target version' }
  }

  if (!fetchImpl) {
    return { ok: false, error: 'Fetch unavailable' }
  }

  var baseEndpoint = '/api/update'

  try {
    onProgress({ percent: 8, label: 'Baixando pacote da release…' })

    var startRes = await fetchImpl(baseEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: version })
    })

    if (startRes && startRes.status === 404) {
      baseEndpoint = '/ws/connect/update'
      startRes = await fetchImpl(baseEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: version })
      })
    }

    if (!startRes || !startRes.ok) {
      var errText = startRes ? ('HTTP ' + startRes.status) : 'Request failed'
      return { ok: false, error: errText }
    }

    var startJson = await startRes.json()

    if (!startJson || !startJson.ok) {
      return { ok: false, error: (startJson && startJson.error) || 'Failed to start update' }
    }

    for (var i = 0; i < maxPolls; i++) {
      await new Promise(function(resolve) {
        setTimeout(resolve, pollIntervalMs)
      })

      var statusRes = await fetchImpl(baseEndpoint + '/status')

      if (!statusRes || !statusRes.ok) {
        continue
      }

      var status = await statusRes.json()

      if (status && typeof status.percent === 'number') {
        onProgress({
          percent: status.percent,
          label: status.label || 'Atualizando…'
        })
      }

      if (status && status.status === 'done') {
        if (storage && typeof storage.removeItem === 'function') {
          try {
            storage.removeItem(UPDATE_CACHE_KEY)
          } catch (err) {
            /* ignore */
          }
        }
        return { ok: true, state: status }
      }

      if (status && status.status === 'error') {
        return { ok: false, error: status.error || 'Update failed', state: status }
      }
    }

    return { ok: false, error: 'Update timeout' }
  } catch (error) {
    return {
      ok: false,
      error: error && error.message ? error.message : 'Update error'
    }
  }
}
