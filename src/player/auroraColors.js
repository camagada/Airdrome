// auroraColors.js
//
// Dominant palette extraction from album cover images for the Aurora Orbital effect.

export var DEFAULT_AURORA_PALETTE = {
  c1: '#00e5ff',
  c2: '#ec4899',
  c3: '#4ade80'
}

var paletteCache = new Map()

/**
 * Format RGB integers as a CSS hex color string.
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {string}
 */
function rgbToHex(r, g, b) {
  var hr = Math.max(0, Math.min(255, Math.round(r))).toString(16).padStart(2, '0')
  var hg = Math.max(0, Math.min(255, Math.round(g))).toString(16).padStart(2, '0')
  var hb = Math.max(0, Math.min(255, Math.round(b))).toString(16).padStart(2, '0')

  return '#' + hr + hg + hb
}

/**
 * Compute squared Euclidean distance between two RGB colors.
 *
 * @param {Object} a
 * @param {Object} b
 * @returns {number}
 */
function colorDistanceSq(a, b) {
  var dr = a.r - b.r
  var dg = a.g - b.g
  var db = a.b - b.b

  return dr * dr + dg * dg + db * db
}

/**
 * Extract up to 3 distinct vibrant colors from RGBA pixel data.
 * Falls back to DEFAULT_AURORA_PALETTE when pixels are empty or uniform.
 *
 * @param {ArrayLike<number>} pixels
 * @returns {{ c1: string, c2: string, c3: string }}
 */
export function extractPaletteFromPixels(pixels) {
  if (!pixels || pixels.length < 4) {
    return Object.assign({}, DEFAULT_AURORA_PALETTE)
  }

  var buckets = new Map()

  for (var i = 0; i + 3 < pixels.length; i += 4) {
    var a = pixels[i + 3]
    if (a < 128) {
      continue
    }

    var r = pixels[i]
    var g = pixels[i + 1]
    var b = pixels[i + 2]
    var max = Math.max(r, g, b)
    var min = Math.min(r, g, b)
    var luma = (max + min) / 2

    // Skip near-black and near-white pixels so dark-mode glow stays colorful.
    if (luma < 24 || luma > 235) {
      continue
    }

    var sat = max === 0 ? 0 : (max - min) / max
    var weight = 1 + sat * 4

    // Quantize to 24-step buckets (approx 11 levels per channel)
    var qr = Math.floor(r / 24)
    var qg = Math.floor(g / 24)
    var qb = Math.floor(b / 24)
    var key = qr + ',' + qg + ',' + qb

    var entry = buckets.get(key)
    if (!entry) {
      entry = { rSum: 0, gSum: 0, bSum: 0, count: 0, score: 0 }
      buckets.set(key, entry)
    }

    entry.rSum += r
    entry.gSum += g
    entry.bSum += b
    entry.count += 1
    entry.score += weight
  }

  if (!buckets.size) {
    return Object.assign({}, DEFAULT_AURORA_PALETTE)
  }

  var sorted = Array.from(buckets.values()).sort(function(x, y) {
    return y.score - x.score
  })

  var picked = []
  var minDistSq = 45 * 45

  for (var j = 0; j < sorted.length && picked.length < 3; j++) {
    var item = sorted[j]
    var candidate = {
      r: item.rSum / item.count,
      g: item.gSum / item.count,
      b: item.bSum / item.count
    }

    var tooClose = false
    for (var k = 0; k < picked.length; k++) {
      if (colorDistanceSq(candidate, picked[k]) < minDistSq) {
        tooClose = true
        break
      }
    }

    if (!tooClose) {
      picked.push(candidate)
    }
  }

  if (!picked.length) {
    return Object.assign({}, DEFAULT_AURORA_PALETTE)
  }

  return {
    c1: rgbToHex(picked[0].r, picked[0].g, picked[0].b),
    c2: picked[1] ? rgbToHex(picked[1].r, picked[1].g, picked[1].b) : DEFAULT_AURORA_PALETTE.c2,
    c3: picked[2] ? rgbToHex(picked[2].r, picked[2].g, picked[2].b) : DEFAULT_AURORA_PALETTE.c3
  }
}

/**
 * Extract and cache a 3-color palette from an album cover URL.
 *
 * @param {string|null|undefined} imageUrl
 * @returns {Promise<{ c1: string, c2: string, c3: string }>}
 */
export function extractImagePalette(imageUrl) {
  if (!imageUrl || typeof Image === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(Object.assign({}, DEFAULT_AURORA_PALETTE))
  }

  if (paletteCache.has(imageUrl)) {
    return Promise.resolve(paletteCache.get(imageUrl))
  }

  return new Promise(function(resolve) {
    var img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = function() {
      try {
        var size = 24
        var canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        var ctx = canvas.getContext('2d', { willReadFrequently: true })

        if (!ctx) {
          resolve(Object.assign({}, DEFAULT_AURORA_PALETTE))
          return
        }

        ctx.drawImage(img, 0, 0, size, size)
        var data = ctx.getImageData(0, 0, size, size).data
        var palette = extractPaletteFromPixels(data)
        paletteCache.set(imageUrl, palette)
        resolve(palette)
      } catch (error) {
        resolve(Object.assign({}, DEFAULT_AURORA_PALETTE))
      }
    }

    img.onerror = function() {
      resolve(Object.assign({}, DEFAULT_AURORA_PALETTE))
    }

    img.src = imageUrl
  })
}
