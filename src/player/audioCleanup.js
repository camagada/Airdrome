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
