// server/self-updater.mjs
//
// Self-update runner for Airdrome web deployments.
// Pulls the release from GitHub, builds `dist/`, and publishes to `/var/www/airdrome/`
// while preserving `env.js`, `catalog/`, and `.well-known/`.

import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'

var SAFE_VERSION_RE = /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/

/**
 * Validate a target release version/tag string before passing to git.
 *
 * @param {string} version
 * @returns {string|null}
 */
export function normalizeUpdateVersion(version) {
  if (typeof version !== 'string') {
    return null
  }

  var trimmed = version.trim()

  if (!SAFE_VERSION_RE.test(trimmed)) {
    return null
  }

  return trimmed.charAt(0) === 'v' ? trimmed : 'v' + trimmed
}

function defaultExec(cmd, args, cwd) {
  return new Promise(function (resolve, reject) {
    execFile(cmd, args, { cwd: cwd, maxBuffer: 10 * 1024 * 1024 }, function (err, stdout, stderr) {
      if (err) {
        var msg = (stderr || stdout || err.message || 'Command failed').trim()
        reject(new Error(msg))
        return
      }
      resolve({ stdout: stdout || '', stderr: stderr || '' })
    })
  })
}

async function defaultPublishDist(repoDir, webRoot) {
  var distDir = path.join(repoDir, 'dist')
  var targetAssets = path.join(webRoot, 'assets')

  await fs.rm(targetAssets, { recursive: true, force: true })

  var entries = await fs.readdir(distDir, { withFileTypes: true })

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i]
    if (entry.name === 'env.js' || entry.name === 'catalog' || entry.name === '.well-known') {
      continue
    }

    var srcPath = path.join(distDir, entry.name)
    var destPath = path.join(webRoot, entry.name)
    await fs.cp(srcPath, destPath, { recursive: true, force: true })
  }
}

/**
 * Create a state-tracked self-updater for Airdrome.
 *
 * @param {Object} [options]
 * @param {string} [options.repoDir]
 * @param {string} [options.webRoot]
 * @param {Function} [options.execFn]
 * @param {Function} [options.publishFn]
 * @param {Function} [options.nowFn]
 * @returns {Object}
 */
export function createSelfUpdater(options) {
  var opts = options || {}
  var repoDir = opts.repoDir || process.cwd()
  var webRoot = opts.webRoot || '/var/www/airdrome'
  var execFn = opts.execFn || defaultExec
  var publishFn = opts.publishFn || defaultPublishDist
  var nowFn = opts.nowFn || function () { return Date.now() }

  var state = {
    status: 'idle',
    percent: 0,
    label: '',
    targetVersion: null,
    error: null,
    startedAt: null,
    finishedAt: null
  }

  function getStatus() {
    return Object.assign({}, state)
  }

  async function runSteps(tag) {
    try {
      state.percent = 15
      state.label = 'Baixando pacote da release…'
      await execFn('git', ['fetch', '--tags', 'origin'], repoDir)
      var beforeHead = (await execFn('git', ['rev-parse', 'HEAD'], repoDir)).stdout.trim()
      await execFn('git', ['pull', '--ff-only', 'origin', 'master'], repoDir)
      var afterHead = (await execFn('git', ['rev-parse', 'HEAD'], repoDir)).stdout.trim()

      state.percent = 45
      state.label = 'Verificando arquivos da release…'
      if (beforeHead !== afterHead) {
        var diffOut = (await execFn('git', ['diff', '--name-only', beforeHead, afterHead], repoDir)).stdout
        if (diffOut.indexOf('package-lock.json') !== -1) {
          await execFn('npm', ['ci'], repoDir)
        }
      }

      state.percent = 72
      state.label = 'Aplicando arquivos…'
      await execFn('npm', ['run', 'build'], repoDir)

      state.percent = 92
      state.label = 'Reiniciando Airdrome…'
      await publishFn(repoDir, webRoot)

      state.status = 'done'
      state.percent = 100
      state.label = 'Atualização concluída'
      state.targetVersion = tag
      state.error = null
      state.finishedAt = nowFn()
    } catch (error) {
      state.status = 'error'
      state.label = 'Falha ao atualizar'
      state.error = error && error.message ? error.message : 'Update failed'
      state.finishedAt = nowFn()
    }
  }

  function startUpdate(targetVersion) {
    if (state.status === 'updating') {
      return { ok: true, started: false, state: getStatus() }
    }

    var tag = normalizeUpdateVersion(targetVersion)

    if (!tag) {
      return { ok: false, error: 'Invalid target version', state: getStatus() }
    }

    state.status = 'updating'
    state.percent = 8
    state.label = 'Baixando pacote da release…'
    state.targetVersion = tag
    state.error = null
    state.startedAt = nowFn()
    state.finishedAt = null

    void runSteps(tag)

    return { ok: true, started: true, state: getStatus() }
  }

  return {
    startUpdate: startUpdate,
    getStatus: getStatus
  }
}
