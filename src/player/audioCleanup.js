// player/audioCleanup.js
//
// Pure helpers for immediate HTMLAudioElement / pipeline cleanup and
// changeToken-guarded fadeOut transitions.

/**
 * Pause and detach the media source on an HTMLAudioElement so the OS audio
 * mixer (PulseAudio/PipeWire) does not keep idle streams alive.
 *
 * @param {HTMLAudioElement|null} audioEl
 * @returns {void}
 */
export function cleanupAudioElement(audioEl) {
  if (!audioEl) {
    return
  }

  try {
    audioEl.pause()
    audioEl.volume = 0
    if (typeof audioEl.removeAttribute === 'function') {
      audioEl.removeAttribute('src')
    }
    audioEl.src = ''
    audioEl.load()
  } catch (error) {
    // Ignore cleanup errors.
  }
}

/**
 * Release an outgoing pipeline immediately.
 *
 * @param {Object|null} pipeline
 * @param {boolean} isIos
 * @returns {void}
 */
export function releaseAudioPipeline(pipeline, isIos) {
  if (!pipeline) {
    return
  }

  if (isIos) {
    cleanupAudioElement(pipeline.audio)
    return
  }

  if (pipeline.audio) {
    try {
      pipeline.audio.pause()
      pipeline.audio.volume = 0
      if (typeof pipeline.audio.removeAttribute === 'function') {
        pipeline.audio.removeAttribute('src')
      }
    } catch (error) {
      // Ignore cleanup errors.
    }
  }

  if (typeof pipeline.dispose === 'function') {
    pipeline.dispose()
  }
}

/**
 * Await an optional fadeOut and apply `replacePipeline(nextPipeline)` only if
 * `controller.changeToken` still matches `token`.
 *
 * @param {Object} controller
 * @param {number} token
 * @param {Object} nextPipeline
 * @param {Promise<void>|null} fadePromise
 * @param {boolean} isIos
 * @returns {Promise<boolean>}
 */
export async function commitPipelineAfterFade(controller, token, nextPipeline, fadePromise, isIos) {
  if (fadePromise) {
    await fadePromise
  }

  if (token !== controller.changeToken) {
    releaseAudioPipeline(nextPipeline, isIos)
    return false
  }

  controller.replacePipeline(nextPipeline)
  return true
}

/**
 * Decide whether `audio.load()` should be called after attaching a pipeline.
 * Avoids calling `audio.load()` on an already-preloaded buffer (which would
 * discard buffered data and trigger extra network requests/stalls) and on
 * reused iOS pipelines.
 *
 * @param {{ reusingIosPipeline: boolean, reusedPreloadedBuffer: boolean, readyState: number }} options
 * @returns {boolean}
 */
export function shouldCallAudioLoad(options) {
  if (!options) {
    return true
  }

  if (options.reusingIosPipeline) {
    return false
  }

  if (options.reusedPreloadedBuffer && options.readyState > 0) {
    return false
  }

  return true
}

/**
 * Restore active pipeline gain/volume to its audible target when a crossfade
 * is cancelled before `onIncomingPlaying()` completes.
 *
 * @param {Object|null} pipeline
 * @param {number} targetVolume
 * @param {function(): number} [getCurrentTime]
 * @returns {void}
 */
export function restorePipelineGain(pipeline, targetVolume, getCurrentTime) {
  if (!pipeline) {
    return
  }

  if (pipeline._fadeCancel) {
    pipeline._fadeCancel.cancel()
    pipeline._fadeCancel = null
  }

  if (pipeline.isDirect) {
    if (pipeline.audio && Number.isFinite(targetVolume)) {
      pipeline.audio.volume = targetVolume
    }
    return
  }

  if (pipeline.fadeNode && pipeline.fadeNode.gain) {
    var gain = pipeline.fadeNode.gain
    var now = typeof getCurrentTime === 'function' ? getCurrentTime() : 0

    if (typeof gain.cancelScheduledValues === 'function') {
      gain.cancelScheduledValues(0)
    }
    if (typeof gain.setValueAtTime === 'function') {
      gain.setValueAtTime(1, now)
    }
    gain.value = 1
  }
}
