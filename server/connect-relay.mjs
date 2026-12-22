// connect-relay.mjs
//
// Lightweight RFC 6455 WebSocket relay for Airdrome Connect.
// Uses only built-in Node modules (node:http, node:crypto).

import http from 'node:http'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createSelfUpdater } from './self-updater.mjs'
import { createPlayHistoryDb } from './play-history-db.mjs'

var WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
var MAX_PAYLOAD_BYTES = 2 * 1024 * 1024 // 2 MB cap per frame

/**
 * Compute the Sec-WebSocket-Accept header value for an RFC 6455 handshake.
 *
 * @param {string} key
 * @returns {string}
 */
export function computeWebSocketAccept(key) {
  return crypto
    .createHash('sha1')
    .update(String(key || '') + WS_MAGIC_GUID)
    .digest('base64')
}

/**
 * Encode a payload into an unmasked server-to-client RFC 6455 frame.
 *
 * @param {number} opcode - 0x1 text, 0x8 close, 0x9 ping, 0xA pong.
 * @param {Buffer|string} [data]
 * @returns {Buffer}
 */
export function encodeWsFrame(opcode, data) {
  var payload = Buffer.isBuffer(data)
    ? data
    : Buffer.from(data != null ? String(data) : '', 'utf8')
  var len = payload.length
  var header

  if (len < 126) {
    header = Buffer.alloc(2)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = len
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }

  return Buffer.concat([header, payload])
}

/**
 * Decode complete RFC 6455 frames from a TCP buffer.
 * Returns { frames, rest, error }.
 *
 * @param {Buffer} buffer
 * @returns {{ frames: Array<{ fin: boolean, opcode: number, payload: Buffer }>, rest: Buffer, error: string|null }}
 */
export function decodeWsFrames(buffer) {
  var frames = []
  var offset = 0

  while (offset + 2 <= buffer.length) {
    var b0 = buffer[offset]
    var b1 = buffer[offset + 1]
    var fin = (b0 & 0x80) !== 0
    var opcode = b0 & 0x0f
    var masked = (b1 & 0x80) !== 0
    var payloadLen = b1 & 0x7f
    var cursor = offset + 2

    if (payloadLen === 126) {
      if (cursor + 2 > buffer.length) {
        break
      }
      payloadLen = buffer.readUInt16BE(cursor)
      cursor += 2
    } else if (payloadLen === 127) {
      if (cursor + 8 > buffer.length) {
        break
      }
      var bigLen = buffer.readBigUInt64BE(cursor)
      if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
        return { frames: frames, rest: Buffer.alloc(0), error: 'Frame too large' }
      }
      payloadLen = Number(bigLen)
      cursor += 8
    }

    if (payloadLen > MAX_PAYLOAD_BYTES) {
      return { frames: frames, rest: Buffer.alloc(0), error: 'Frame too large' }
    }

    var maskOffset = cursor
    if (masked) {
      cursor += 4
    }

    if (cursor + payloadLen > buffer.length) {
      break
    }

    var payload = Buffer.allocUnsafe(payloadLen)
    if (masked) {
      for (var i = 0; i < payloadLen; i += 1) {
        payload[i] = buffer[cursor + i] ^ buffer[maskOffset + (i % 4)]
      }
    } else {
      buffer.copy(payload, 0, cursor, cursor + payloadLen)
    }

    frames.push({
      fin: fin,
      opcode: opcode,
      payload: payload,
    })

    offset = cursor + payloadLen
  }

  return {
    frames: frames,
    rest: buffer.subarray(offset),
    error: null,
  }
}

/**
 * Sanitize incoming device state payload before storing/broadcasting.
 *
 * @param {Object} msg
 * @returns {Object}
 */
function sanitizeDeviceState(msg) {
  return {
    deviceId: String(msg.deviceId || ''),
    deviceName: String(msg.deviceName || 'Airdrome Device').slice(0, 80),
    platform: String(msg.platform || 'desktop').slice(0, 32),
    allowRemote: msg.allowRemote !== false,
    isPlaying: !!msg.isPlaying,
    track: msg.track || null,
    currentTime: Number.isFinite(Number(msg.currentTime)) ? Number(msg.currentTime) : 0,
    duration: Number.isFinite(Number(msg.duration)) ? Number(msg.duration) : 0,
    volume: Number.isFinite(Number(msg.volume)) ? Number(msg.volume) : 1,
    queue: Array.isArray(msg.queue) ? msg.queue : [],
    queueIndex: Number.isInteger(msg.queueIndex) ? msg.queueIndex : -1,
    updatedAt: Number.isFinite(Number(msg.updatedAt)) ? Number(msg.updatedAt) : Date.now(),
  }
}

/**
 * Create an HTTP + WebSocket Connect relay server instance.
 *
 * @param {Object} [options]
 * @param {number} [options.pingIntervalMs]
 * @returns {http.Server}
 */
export function createConnectRelayServer(options) {
  var opts = options || {}
  var pingIntervalMs = opts.pingIntervalMs != null ? opts.pingIntervalMs : 25000

  /** @type {Map<string, Map<string, Object>>} */
  var accounts = new Map()
  var updater = options && options.updater ? options.updater : createSelfUpdater()
  var playHistoryDb = options && options.playHistoryDb ? options.playHistoryDb : createPlayHistoryDb()

  /** @type {Set<Object>} */
  var allClients = new Set()

  function sendJson(client, data) {
    if (!client || client.closed || !client.socket || client.socket.destroyed) {
      return
    }

    try {
      client.socket.write(encodeWsFrame(0x1, JSON.stringify(data)))
    } catch (error) {
      // Ignore write errors; close handler cleans up.
    }
  }

  function broadcastDevices(accountKey) {
    if (!accountKey) {
      return
    }

    var bucket = accounts.get(accountKey)
    if (!bucket || bucket.size === 0) {
      return
    }

    var list = []
    bucket.forEach(function (entry) {
      if (entry.state) {
        list.push(entry.state)
      }
    })

    var payload = {
      type: 'devices',
      devices: list,
    }

    bucket.forEach(function (entry) {
      sendJson(entry, payload)
    })
  }

  function removeClient(client) {
    if (!client || client.closed) {
      return
    }

    client.closed = true
    allClients.delete(client)

    if (client.accountKey && client.deviceId) {
      var bucket = accounts.get(client.accountKey)
      if (bucket && bucket.get(client.deviceId) === client) {
        bucket.delete(client.deviceId)
        if (bucket.size === 0) {
          accounts.delete(client.accountKey)
        } else {
          broadcastDevices(client.accountKey)
        }
      }
    }
  }

  function handleMessage(client, text) {
    var msg
    try {
      msg = JSON.parse(text)
    } catch (error) {
      return
    }

    if (!msg || typeof msg !== 'object') {
      return
    }

    if (msg.type === 'register' || msg.type === 'state') {
      var accountKey = String(msg.accountKey || client.accountKey || '').trim()
      var deviceId = String(msg.deviceId || client.deviceId || '').trim()

      if (!accountKey || !deviceId) {
        return
      }

      // If client switched account/device, detach previous registration cleanly.
      if (
        (client.accountKey && client.accountKey !== accountKey) ||
        (client.deviceId && client.deviceId !== deviceId)
      ) {
        var oldBucket = accounts.get(client.accountKey)
        if (oldBucket && oldBucket.get(client.deviceId) === client) {
          oldBucket.delete(client.deviceId)
          if (oldBucket.size === 0) {
            accounts.delete(client.accountKey)
          } else {
            broadcastDevices(client.accountKey)
          }
        }
      }

      client.accountKey = accountKey
      client.deviceId = deviceId
      client.state = sanitizeDeviceState({
        deviceId: deviceId,
        deviceName: msg.deviceName,
        platform: msg.platform,
        allowRemote: msg.allowRemote,
        isPlaying: msg.isPlaying,
        track: msg.track,
        currentTime: msg.currentTime,
        duration: msg.duration,
        volume: msg.volume,
        queue: msg.queue,
        queueIndex: msg.queueIndex,
        updatedAt: msg.updatedAt,
      })

      var bucket = accounts.get(accountKey)
      if (!bucket) {
        bucket = new Map()
        accounts.set(accountKey, bucket)
      }

      var previous = bucket.get(deviceId)
      if (previous && previous !== client) {
        previous.accountKey = null
        previous.deviceId = null
        try {
          previous.socket.end(encodeWsFrame(0x8, Buffer.alloc(0)))
        } catch (error) {
          previous.socket.destroy()
        }
      }

      bucket.set(deviceId, client)
      broadcastDevices(accountKey)
      return
    }

    if (msg.type === 'command') {
      if (!client.accountKey || !client.deviceId) {
        return
      }

      var targetDeviceId = String(msg.targetDeviceId || '').trim()
      if (!targetDeviceId) {
        return
      }

      var accountBucket = accounts.get(client.accountKey)
      if (!accountBucket) {
        return
      }

      var target = accountBucket.get(targetDeviceId)
      if (!target || target.closed) {
        return
      }

      if (target.state && target.state.allowRemote === false) {
        return
      }

      sendJson(target, {
        type: 'command',
        fromDeviceId: client.deviceId,
        action: String(msg.action || ''),
        payload: msg.payload != null ? msg.payload : null,
      })
      return
    }

    if (msg.type === 'play') {
      var playAccountKey = String(msg.accountKey || client.accountKey || '').trim()
      if (!playAccountKey || !msg.entry) {
        return
      }
      playHistoryDb.recordPlayEntry(playAccountKey, msg.entry)
      return
    }

    if (msg.type === 'getPlayHistory') {
      var histAccountKey = String(msg.accountKey || client.accountKey || '').trim()
      var records = histAccountKey
        ? playHistoryDb.getPlayHistorySince(histAccountKey, msg.sinceMs)
        : []
      sendJson(client, {
        type: 'playHistory',
        requestId: msg.requestId || null,
        accountKey: histAccountKey,
        records: records
      })
    }
  }

  var server = http.createServer(function (req, res) {
    var reqUrl = (req.url || '').split('?')[0]

    if (reqUrl === '/health' || reqUrl === '/ws/connect/health') {
      var deviceCount = 0
      accounts.forEach(function (bucket) {
        deviceCount += bucket.size
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        ok: true,
        accounts: accounts.size,
        devices: deviceCount,
      }))
      return
    }

    if ((reqUrl === '/api/play-history' || reqUrl === '/ws/connect/play-history') && req.method === 'GET') {
      var parsedReqUrl = new URL(req.url || '/', 'http://127.0.0.1')
      var qAccount = parsedReqUrl.searchParams.get('accountKey') || ''
      var qSince = Number(parsedReqUrl.searchParams.get('sinceMs') || '0')
      var list = playHistoryDb.getPlayHistorySince(qAccount, qSince)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, records: list }))
      return
    }

    if ((reqUrl === '/api/play-history' || reqUrl === '/ws/connect/play-history') && req.method === 'POST') {
      var playChunks = []
      var playBytes = 0

      req.on('data', function (chunk) {
        playBytes += chunk.length
        if (playBytes <= 32768) {
          playChunks.push(chunk)
        }
      })

      req.on('end', function () {
        var playPayload = {}
        try {
          var rawPlay = Buffer.concat(playChunks).toString('utf8')
          if (rawPlay) {
            playPayload = JSON.parse(rawPlay)
          }
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }))
          return
        }

        var saved = playHistoryDb.recordPlayEntry(playPayload.accountKey, playPayload.entry)
        res.writeHead(saved ? 201 : 400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: !!saved, record: saved }))
      })
      return
    }

    if ((reqUrl === '/api/update/status' || reqUrl === '/ws/connect/update/status') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(updater.getStatus()))
      return
    }

    if ((reqUrl === '/api/update' || reqUrl === '/ws/connect/update') && req.method === 'POST') {
      var bodyChunks = []
      var bodyBytes = 0

      req.on('data', function (chunk) {
        bodyBytes += chunk.length
        if (bodyBytes <= 16384) {
          bodyChunks.push(chunk)
        }
      })

      req.on('end', function () {
        var payload = {}
        try {
          var rawBody = Buffer.concat(bodyChunks).toString('utf8')
          if (rawBody) {
            payload = JSON.parse(rawBody)
          }
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }))
          return
        }

        var result = updater.startUpdate(payload.version)
        res.writeHead(result.ok ? 202 : 400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(result))
      })
      return
    }

    res.writeHead(426, { 'Content-Type': 'text/plain' })
    res.end('WebSocket upgrade required')
  })

  server.on('upgrade', function (req, socket) {
    var upgradeHeader = String(req.headers.upgrade || '').toLowerCase()
    var wsKey = req.headers['sec-websocket-key']

    if (upgradeHeader !== 'websocket' || !wsKey) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n')
      socket.destroy()
      return
    }

    var accept = computeWebSocketAccept(wsKey)
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n' +
      '\r\n'
    )

    var client = {
      socket: socket,
      accountKey: null,
      deviceId: null,
      state: null,
      buffer: Buffer.alloc(0),
      fragments: [],
      alive: true,
      closed: false,
    }

    allClients.add(client)

    socket.on('data', function (chunk) {
      client.alive = true
      client.buffer = Buffer.concat([client.buffer, chunk])

      var decoded = decodeWsFrames(client.buffer)
      client.buffer = decoded.rest

      if (decoded.error) {
        try {
          socket.end(encodeWsFrame(0x8, Buffer.alloc(0)))
        } catch (error) {
          socket.destroy()
        }
        removeClient(client)
        return
      }

      for (var i = 0; i < decoded.frames.length; i += 1) {
        var frame = decoded.frames[i]

        if (frame.opcode === 0x8) {
          try {
            socket.end(encodeWsFrame(0x8, Buffer.alloc(0)))
          } catch (error) {
            socket.destroy()
          }
          removeClient(client)
          return
        }

        if (frame.opcode === 0x9) {
          if (!socket.destroyed) {
            socket.write(encodeWsFrame(0xA, frame.payload))
          }
          continue
        }

        if (frame.opcode === 0xA) {
          client.alive = true
          continue
        }

        if (frame.opcode === 0x1 || frame.opcode === 0x0) {
          client.fragments.push(frame.payload)
          if (frame.fin) {
            var fullText = Buffer.concat(client.fragments).toString('utf8')
            client.fragments = []
            handleMessage(client, fullText)
          }
        }
      }
    })

    socket.on('close', function () {
      removeClient(client)
    })

    socket.on('error', function () {
      removeClient(client)
    })
  })

  var pingTimer = null
  if (pingIntervalMs > 0) {
    pingTimer = setInterval(function () {
      allClients.forEach(function (client) {
        if (!client.alive) {
          removeClient(client)
          client.socket.destroy()
          return
        }

        client.alive = false
        if (!client.socket.destroyed) {
          try {
            client.socket.write(encodeWsFrame(0x9, Buffer.alloc(0)))
          } catch (error) {
            removeClient(client)
            client.socket.destroy()
          }
        }
      })
    }, pingIntervalMs)

    if (typeof pingTimer.unref === 'function') {
      pingTimer.unref()
    }
  }

  server.on('close', function () {
    if (pingTimer) {
      clearInterval(pingTimer)
      pingTimer = null
    }
    allClients.forEach(function (client) {
      client.closed = true
      if (client.socket && !client.socket.destroyed) {
        client.socket.destroy()
      }
    })
    allClients.clear()
    accounts.clear()
  })

  return server
}

// Start standalone server when executed directly.
var isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  var host = process.env.HOST || '127.0.0.1'
  var port = Number(process.env.PORT || 8081)
  var relay = createConnectRelayServer()

  relay.listen(port, host, function () {
    console.info('[connect-relay] listening on ws://' + host + ':' + port + '/ws/connect')
  })
}
