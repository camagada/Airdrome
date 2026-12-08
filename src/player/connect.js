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

  function getWsUrl() {
    if (typeof d.wsUrl === 'string') {
      return d.wsUrl
    }
    if (typeof window === 'undefined' || !window.location) {
      return ''
    }
    var proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return proto + '//' + window.location.host + '/ws/connect'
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
    setRemoteTarget: setRemoteTarget,
    sendRemoteCommand: sendRemoteCommand,
    transferFromDevice: transferFromDevice,
    handleMessage: handleMessage,
  }
}

export var connectClient = createConnectClient()
