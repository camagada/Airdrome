// connect.js
//
// Airdrome Connect client: WebSocket device sync, remote control mode,
// and playback transfer across devices on the same account.

import { reactive, computed } from 'vue'
import { isIosWebKit } from './audioStability.js'

var STORAGE_DEVICE_ID = 'connect.deviceId'
var STORAGE_ENABLED = 'connect.enabled'
var STORAGE_DEVICE_NAME = 'connect.deviceName'
var STORAGE_ALLOW_REMOTE = 'connect.allowRemote'
var STORAGE_SERVER_ORIGIN = 'connect.serverOrigin'

var MAX_QUEUE_SYNC = 250

/**
 * Detect a friendly platform key and default device name.
 *
 * @param {string} [ua]
 * @returns {{ platform: string, defaultName: string }}
 */
export function detectPlatformInfo(ua) {
  var agent = ua != null
    ? String(ua)
    : (typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '')

  if (/iPad/i.test(agent)) {
    return { platform: 'ios', defaultName: 'iPad' }
  }
  if (/iPhone|iPod/i.test(agent) || isIosWebKit()) {
    return { platform: 'ios', defaultName: 'iPhone' }
  }
  if (/Android/i.test(agent)) {
    return { platform: 'android', defaultName: 'Android' }
  }
  if (/Edg\//i.test(agent)) {
    return { platform: 'desktop', defaultName: 'Desktop Edge' }
  }
  if (/Firefox\//i.test(agent)) {
    return { platform: 'desktop', defaultName: 'Desktop Firefox' }
  }
  if (/Chrome\//i.test(agent)) {
    return { platform: 'desktop', defaultName: 'Desktop Chrome' }
  }
  if (/Safari\//i.test(agent)) {
    return { platform: 'desktop', defaultName: 'Desktop Safari' }
  }
  return { platform: 'desktop', defaultName: 'Desktop' }
}

/**
 * Build a stable accountKey without exposing any password.
 *
 * @param {string|null|undefined} username
 * @param {string|null|undefined} serverUrl
 * @returns {string}
 */
export function buildAccountKey(username, serverUrl) {
  var user = String(username || '').trim().toLowerCase()
  var server = String(serverUrl || '').trim().replace(/\/+$/, '').toLowerCase()
  if (!user || !server) {
    return ''
  }
  return user + '@' + server
}

/**
 * Detect whether the app is running inside a native shell (Tauri / Capacitor)
 * where `window.location.host` is a local virtual host (`tauri.localhost`, etc.).
 *
 * @param {Object|null} [win]
 * @param {Object|null} [loc]
 * @returns {boolean}
 */
export function isNativeShell(win, loc) {
  var w = win !== undefined ? win : (typeof window !== 'undefined' ? window : null)
  var l = loc !== undefined ? loc : (w && w.location ? w.location : null)

  if (w && '__TAURI_INTERNALS__' in w) {
    return true
  }

  if (w && w.Capacitor && typeof w.Capacitor.isNativePlatform === 'function' && w.Capacitor.isNativePlatform()) {
    return true
  }

  if (l) {
    var host = String(l.hostname || '').toLowerCase()
    var proto = String(l.protocol || '').toLowerCase()
    if (
      host === 'tauri.localhost' ||
      host === 'asset.localhost' ||
      proto === 'tauri:' ||
      proto === 'capacitor:' ||
      proto === 'file:'
    ) {
      return true
    }
  }

  return false
}

/**
 * Normalize an origin or WebSocket URL into a `ws(s)://<host>/ws/connect` URL.
 *
 * @param {string} raw
 * @returns {string}
 */
export function normalizeConnectWsUrl(raw) {
  var val = String(raw || '').trim()
  if (!val || val.charAt(0) === '$') {
    return ''
  }

  if (val.indexOf('ws://') === 0 || val.indexOf('wss://') === 0) {
    return val.replace(/\/+$/, '')
  }

  if (val.indexOf('http://') !== 0 && val.indexOf('https://') !== 0) {
    val = 'https://' + val
  }

  try {
    var parsed = new URL(val)
    var wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:'
    return wsProto + '//' + parsed.host + '/ws/connect'
  } catch (error) {
    return ''
  }
}

/**
 * Resolve the shared Airdrome Connect WebSocket URL.
 * Priority: explicit `wsUrl` -> `window.env.CONNECT_URL` / `CONNECT_ORIGIN`
 * -> saved `connect.serverOrigin` -> `window.location` (only in web/PWA, never Tauri/Capacitor).
 *
 * @param {Object} [options]
 * @returns {string}
 */
export function resolveConnectWsUrl(options) {
  var opts = options || {}

  if (typeof opts.wsUrl === 'string' && opts.wsUrl) {
    return opts.wsUrl
  }

  var win = opts.win !== undefined ? opts.win : (typeof window !== 'undefined' ? window : null)
  var loc = opts.loc !== undefined ? opts.loc : (win && win.location ? win.location : null)
  var storage = opts.storage !== undefined
    ? opts.storage
    : (typeof localStorage !== 'undefined' ? localStorage : null)

  var envObj = win && win.env ? win.env : null
  var envConnect = envObj && (envObj.CONNECT_URL || envObj.CONNECT_ORIGIN)
    ? String(envObj.CONNECT_URL || envObj.CONNECT_ORIGIN).trim()
    : ''

  if (envConnect && envConnect.charAt(0) !== '$') {
    var envWs = normalizeConnectWsUrl(envConnect)
    if (envWs) {
      return envWs
    }
  }

  var savedOrigin = storage ? String(storage.getItem(STORAGE_SERVER_ORIGIN) || '').trim() : ''
  if (savedOrigin) {
    var savedWs = normalizeConnectWsUrl(savedOrigin)
    if (savedWs) {
      return savedWs
    }
  }

  if (!isNativeShell(win, loc) && loc && loc.host) {
    var proto = loc.protocol === 'https:' ? 'wss:' : 'ws:'
    var webOrigin = loc.origin || ((loc.protocol || 'http:') + '//' + loc.host)

    if (storage && webOrigin) {
      try {
        storage.setItem(STORAGE_SERVER_ORIGIN, webOrigin)
      } catch (err) {
        /* ignore quota errors */
      }
    }

    return proto + '//' + loc.host + '/ws/connect'
  }

  return ''
}

/**
 * Derive the HTTP(S) base URL corresponding to `resolveConnectWsUrl`.
 *
 * @param {Object} [options]
 * @returns {string}
 */
export function resolveConnectHttpBaseUrl(options) {
  var wsUrl = resolveConnectWsUrl(options)
  if (!wsUrl) {
    return ''
  }
  return wsUrl.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:')
}

/**
 * Pick lightweight track fields for WebSocket state sync.
 *
 * @param {Object|null|undefined} track
 * @returns {Object|null}
 */
export function compactTrackForConnect(track) {
  if (!track || typeof track !== 'object') {
    return null
  }
  return {
    id: track.id,
    title: track.title || '',
    album: track.album || '',
    albumId: track.albumId || null,
    artists: Array.isArray(track.artists) ? track.artists : [],
    duration: Number(track.duration) || 0,
    image: track.image || '',
    url: track.url || '',
    trackNumber: track.trackNumber || 0,
    discNumber: track.discNumber || 0,
    year: track.year || 0,
    size: track.size || 0,
  }
}

/**
 * Resolve or create a persistent device ID in localStorage.
 *
 * @returns {string}
 */
function getOrCreateDeviceId() {
  if (typeof localStorage === 'undefined') {
    return 'dev-' + Math.random().toString(36).slice(2, 10)
  }
  var existing = localStorage.getItem(STORAGE_DEVICE_ID)
  if (existing) {
    return existing
  }
  var generated = 'dev-' + Math.random().toString(36).slice(2, 10) + '-' + Date.now().toString(36)
  localStorage.setItem(STORAGE_DEVICE_ID, generated)
  return generated
}

function readBoolStorage(key, defaultValue) {
  if (typeof localStorage === 'undefined') {
    return defaultValue
  }
  var raw = localStorage.getItem(key)
  if (raw === null) {
    return defaultValue
  }
  return raw !== 'false'
}

function readStringStorage(key, defaultValue) {
  if (typeof localStorage === 'undefined') {
    return defaultValue
  }
  var raw = localStorage.getItem(key)
  return raw ? raw : defaultValue
}

var platformInfo = detectPlatformInfo()

export var connectState = reactive({
  deviceId: getOrCreateDeviceId(),
  platform: platformInfo.platform,
  enabled: readBoolStorage(STORAGE_ENABLED, true),
  deviceName: readStringStorage(STORAGE_DEVICE_NAME, platformInfo.defaultName),
  allowRemote: readBoolStorage(STORAGE_ALLOW_REMOTE, true),
  connected: false,
  devices: [],
  remoteTargetId: null,
  accountKey: '',
  serverOrigin: readStringStorage(STORAGE_SERVER_ORIGIN, ''),
})

/**
 * Currently targeted remote device (or null in local mode).
 */
export var activeRemoteDevice = computed(function() {
  if (!connectState.remoteTargetId) {
    return null
  }
  for (var i = 0; i < connectState.devices.length; i += 1) {
    if (connectState.devices[i].deviceId === connectState.remoteTargetId) {
      return connectState.devices[i]
    }
  }
  return null
})

/**
 * Other online devices on the same account (excluding this device).
 */
export var otherConnectDevices = computed(function() {
  return connectState.devices.filter(function(d) {
    return d.deviceId !== connectState.deviceId
  })
})

/**
 * Create a testable Connect client controller.
 *
 * @param {Object} [deps]
 * @returns {Object}
 */
export function createConnectClient(deps) {
  var d = deps || {}
  var socket = null
  var reconnectTimer = null
  var publishTimer = null
  var reconnectAttempt = 0
  var isManualStop = false
  var storeRef = null
  var mainStoreRef = null

  var pendingHistoryRequests = new Map()
  var historyReqSeq = 0

  function getWsUrl() {
    return resolveConnectWsUrl({ wsUrl: d.wsUrl })
  }

  function createSocket(url) {
    if (typeof d.createWebSocket === 'function') {
      return d.createWebSocket(url)
    }
    if (typeof WebSocket !== 'undefined') {
      return new WebSocket(url)
    }
    return null
  }

  function clearTimers() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (publishTimer) {
      clearInterval(publishTimer)
      publishTimer = null
    }
  }

  function buildStatePayload(type) {
    var st = storeRef || {}
    var queueList = Array.isArray(st.queue)
      ? st.queue.slice(0, MAX_QUEUE_SYNC).map(compactTrackForConnect).filter(Boolean)
      : []

    return {
      type: type || 'state',
      accountKey: connectState.accountKey,
      deviceId: connectState.deviceId,
      deviceName: connectState.deviceName,
      platform: connectState.platform,
      allowRemote: connectState.allowRemote,
      isPlaying: !!st.isPlaying,
      track: compactTrackForConnect(st.track),
      currentTime: Number(st.currentTime) || 0,
      duration: Number(st.duration) || 0,
      volume: st.volume != null ? Number(st.volume) : 1,
      queue: queueList,
      queueIndex: Number.isInteger(st.queueIndex) ? st.queueIndex : -1,
      updatedAt: Date.now(),
    }
  }

  function sendPayload(payload) {
    if (!socket || socket.readyState !== 1) {
      return false
    }
    try {
      socket.send(JSON.stringify(payload))
      return true
    } catch (error) {
      return false
    }
  }

  function publishState(type) {
    if (!connectState.enabled || !connectState.accountKey) {
      return false
    }
    return sendPayload(buildStatePayload(type || 'state'))
  }

  function syncPeriodicTimer() {
    if (publishTimer) {
      clearInterval(publishTimer)
      publishTimer = null
    }
    if (connectState.connected && storeRef && storeRef.isPlaying) {
      publishTimer = setInterval(function() {
        publishState('state')
      }, 1000)
    }
  }

  async function executeIncomingCommand(msg) {
    if (!connectState.allowRemote || !storeRef) {
      return
    }

    var action = msg.action
    var payload = msg.payload || {}

    if (action === 'play') {
      await storeRef.play({ localOnly: true })
    } else if (action === 'pause' || action === 'pauseRemote') {
      await storeRef.pause({ localOnly: true })
    } else if (action === 'togglePlay' || action === 'playPause') {
      await storeRef.playPause({ localOnly: true })
    } else if (action === 'next') {
      await storeRef.next(true, undefined, { localOnly: true })
    } else if (action === 'prev') {
      await storeRef.back({ localOnly: true })
    } else if (action === 'seek') {
      if (Number.isFinite(Number(payload.time))) {
        storeRef.seek(Number(payload.time), { localOnly: true })
      }
    } else if (action === 'setVolume') {
      if (Number.isFinite(Number(payload.volume))) {
        storeRef.setVolume(Number(payload.volume), { localOnly: true })
      }
    } else if (action === 'playTrackList') {
      if (Array.isArray(payload.tracks)) {
        await storeRef.playTrackList(payload.tracks, payload.index, { localOnly: true })
      }
    } else if (action === 'playTrackListIndex') {
      if (Number.isInteger(payload.index)) {
        await storeRef.playTrackListIndex(payload.index, { localOnly: true })
      }
    }

    publishState('state')
  }

  function handleMessage(rawData) {
    var msg
    try {
      msg = JSON.parse(rawData)
    } catch (error) {
      return
    }

    if (!msg || typeof msg !== 'object') {
      return
    }

    if (msg.type === 'devices' && Array.isArray(msg.devices)) {
      connectState.devices = msg.devices

      // Return to local mode automatically if target device went offline.
      if (connectState.remoteTargetId) {
        var stillOnline = msg.devices.some(function(dev) {
          return dev.deviceId === connectState.remoteTargetId
        })
        if (!stillOnline) {
          connectState.remoteTargetId = null
        }
      }
      return
    }

    if (msg.type === 'playHistory' && msg.requestId) {
      var pending = pendingHistoryRequests.get(msg.requestId)
      if (pending) {
        pendingHistoryRequests.delete(msg.requestId)
        clearTimeout(pending.timer)
        pending.resolve(Array.isArray(msg.records) ? msg.records : [])
      }
      return
    }

    if (msg.type === 'command') {
      executeIncomingCommand(msg).catch(function(error) {
        console.warn('[connect] remote command failed', error)
      })
    }
  }

  function scheduleReconnect() {
    if (isManualStop || !connectState.enabled || !connectState.accountKey) {
      return
    }
    if (reconnectTimer) {
      return
    }
    var delayMs = Math.min(30000, 1000 * Math.pow(2, reconnectAttempt))
    reconnectAttempt += 1
    reconnectTimer = setTimeout(function() {
      reconnectTimer = null
      openConnection()
    }, delayMs)
  }

  function openConnection() {
    if (!connectState.enabled || !connectState.accountKey) {
      return
    }
    if (socket && (socket.readyState === 0 || socket.readyState === 1)) {
      return
    }

    var wsUrl = getWsUrl()
    if (!wsUrl) {
      return
    }

    isManualStop = false
    var ws = createSocket(wsUrl)
    if (!ws) {
      return
    }

    socket = ws

    ws.onopen = function() {
      reconnectAttempt = 0
      connectState.connected = true
      publishState('register')
      syncPeriodicTimer()
    }

    ws.onmessage = function(event) {
      handleMessage(event.data)
    }

    ws.onclose = function() {
      if (socket === ws) {
        socket = null
      }
      connectState.connected = false
      syncPeriodicTimer()
      scheduleReconnect()
    }

    ws.onerror = function() {
      // Close event handles cleanup and reconnect backoff.
    }
  }

  function disconnect() {
    isManualStop = true
    clearTimers()
    connectState.connected = false
    connectState.devices = []
    connectState.remoteTargetId = null

    if (socket) {
      try {
        socket.close()
      } catch (error) {
        // Ignore close errors.
      }
      socket = null
    }
  }

  function updateAuth(username, serverUrl) {
    var nextKey = buildAccountKey(username, serverUrl)
    if (nextKey === connectState.accountKey) {
      return
    }
    connectState.accountKey = nextKey
    if (!nextKey || !connectState.enabled) {
      disconnect()
      return
    }
    disconnect()
    openConnection()
  }

  function init(playerStore, mainStore) {
    storeRef = playerStore
    mainStoreRef = mainStore || null
    if (mainStoreRef && mainStoreRef.isLoggedIn) {
      updateAuth(mainStoreRef.username, mainStoreRef.server)
    }
  }

  function setEnabled(enabled) {
    connectState.enabled = !!enabled
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_ENABLED, String(connectState.enabled))
    }
    if (!connectState.enabled) {
      disconnect()
    } else if (connectState.accountKey) {
      openConnection()
    }
  }

  function setDeviceName(name) {
    var trimmed = String(name || '').trim() || platformInfo.defaultName
    connectState.deviceName = trimmed.slice(0, 80)
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_DEVICE_NAME, connectState.deviceName)
    }
    publishState('state')
  }

  function setAllowRemote(allow) {
    connectState.allowRemote = !!allow
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_ALLOW_REMOTE, String(connectState.allowRemote))
    }
    publishState('state')
  }

  function setServerOrigin(origin) {
    var trimmed = String(origin || '').trim()
    connectState.serverOrigin = trimmed
    if (typeof localStorage !== 'undefined') {
      if (trimmed) {
        localStorage.setItem(STORAGE_SERVER_ORIGIN, trimmed)
      } else {
        localStorage.removeItem(STORAGE_SERVER_ORIGIN)
      }
    }
    if (connectState.enabled && connectState.accountKey) {
      disconnect()
      openConnection()
    }
  }

  function recordPlay(entry) {
    if (!connectState.enabled || !connectState.accountKey || !entry || !entry.trackId) {
      return Promise.resolve(false)
    }

    if (sendPayload({
      type: 'play',
      accountKey: connectState.accountKey,
      entry: entry
    })) {
      return Promise.resolve(true)
    }

    var httpBase = resolveConnectHttpBaseUrl({ wsUrl: d.wsUrl })
    var fetchImpl = d.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null)
    if (!httpBase || !fetchImpl) {
      return Promise.resolve(false)
    }

    return fetchImpl(httpBase + '/play-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountKey: connectState.accountKey,
        entry: entry
      })
    }).then(function(res) {
      return !!(res && res.ok)
    }).catch(function() {
      return false
    })
  }

  function fetchPlayHistoryHttp(sinceMs) {
    var httpBase = resolveConnectHttpBaseUrl({ wsUrl: d.wsUrl })
    var fetchImpl = d.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null)
    if (!httpBase || !fetchImpl) {
      return Promise.resolve(null)
    }

    var url = httpBase + '/play-history?accountKey=' +
      encodeURIComponent(connectState.accountKey) +
      '&sinceMs=' + encodeURIComponent(String(sinceMs))

    return fetchImpl(url)
      .then(function(res) {
        if (!res || !res.ok) {
          return null
        }
        return res.json()
      })
      .then(function(json) {
        return json && Array.isArray(json.records) ? json.records : null
      })
      .catch(function() {
        return null
      })
  }

  async function getPlayHistorySince(sinceMs) {
    if (!connectState.enabled || !connectState.accountKey) {
      return null
    }

    var lower = Number.isFinite(sinceMs) ? sinceMs : 0
    var timeoutMs = Number.isFinite(d.historyTimeoutMs) ? d.historyTimeoutMs : 2500

    if (socket && socket.readyState === 1) {
      var wsRecords = await new Promise(function(resolve) {
        historyReqSeq += 1
        var reqId = 'hist-' + historyReqSeq
        var timer = setTimeout(function() {
          if (pendingHistoryRequests.has(reqId)) {
            pendingHistoryRequests.delete(reqId)
            resolve(null)
          }
        }, timeoutMs)

        pendingHistoryRequests.set(reqId, {
          timer: timer,
          resolve: resolve
        })

        var sent = sendPayload({
          type: 'getPlayHistory',
          requestId: reqId,
          accountKey: connectState.accountKey,
          sinceMs: lower
        })

        if (!sent) {
          pendingHistoryRequests.delete(reqId)
          clearTimeout(timer)
          resolve(null)
        }
      })

      if (Array.isArray(wsRecords)) {
        return wsRecords
      }
    }

    return await fetchPlayHistoryHttp(lower)
  }

  function setRemoteTarget(deviceId) {
    if (!deviceId || deviceId === connectState.deviceId) {
      connectState.remoteTargetId = null
      return
    }
    connectState.remoteTargetId = deviceId
  }

  function sendRemoteCommand(action, payload, targetId) {
    var target = targetId || connectState.remoteTargetId
    if (!target) {
      return false
    }
    return sendPayload({
      type: 'command',
      targetDeviceId: target,
      action: action,
      payload: payload != null ? payload : null,
    })
  }

  async function transferFromDevice(deviceId) {
    var source = null
    for (var i = 0; i < connectState.devices.length; i += 1) {
      if (connectState.devices[i].deviceId === deviceId) {
        source = connectState.devices[i]
        break
      }
    }

    if (!source || !storeRef) {
      return false
    }

    var tracks = Array.isArray(source.queue) && source.queue.length
      ? source.queue.slice()
      : (source.track ? [source.track] : [])

    if (!tracks.length) {
      return false
    }

    var idx = Number.isInteger(source.queueIndex) &&
      source.queueIndex >= 0 &&
      source.queueIndex < tracks.length
      ? source.queueIndex
      : 0

    var resumeTime = Number(source.currentTime) || 0

    connectState.remoteTargetId = null
    sendRemoteCommand('pause', null, deviceId)

    await storeRef.playTrackList(tracks, idx, { localOnly: true })
    if (resumeTime > 1) {
      storeRef.seek(resumeTime, { localOnly: true })
    }
    publishState('state')
    return true
  }

  return {
    state: connectState,
    activeRemoteDevice: activeRemoteDevice,
    otherDevices: otherConnectDevices,
    init: init,
    updateAuth: updateAuth,
    openConnection: openConnection,
    disconnect: disconnect,
    publishState: publishState,
    syncPeriodicTimer: syncPeriodicTimer,
    setEnabled: setEnabled,
    setDeviceName: setDeviceName,
    setAllowRemote: setAllowRemote,
    setServerOrigin: setServerOrigin,
    recordPlay: recordPlay,
    getPlayHistorySince: getPlayHistorySince,
    setRemoteTarget: setRemoteTarget,
    sendRemoteCommand: sendRemoteCommand,
    transferFromDevice: transferFromDevice,
    handleMessage: handleMessage,
  }
}

export var connectClient = createConnectClient()
