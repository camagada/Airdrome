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

/**
 * Return true only when `play({ deferFadeIn: true })` should start at gain 0
 * (AudioContext is running and an unstarted crossfade coordinator owns fade-in).
 *
 * @param {{ contextState: string, crossfadeState: Object|null }} options
 * @returns {boolean}
 */
export function shouldZeroFadeInOnPlay(options) {
  if (!options || options.contextState !== 'running') {
    return false
  }

  var state = options.crossfadeState
  return !!(state && state.coordinator && !state.coordinator.hasStarted())
}

/**
 * Detach all event handlers and cancel stall retries on a pipeline.
 *
 * @param {Object|null} pipeline
 * @param {Object|null} [controller]
 * @returns {void}
 */
export function detachPipelineEventHandlers(pipeline, controller) {
  if (!pipeline) {
    return
  }

  if (pipeline.stallController) {
    pipeline.stallController.cancel()
    if (controller && controller._stallController === pipeline.stallController) {
      controller._stallController = null
    }
  }

  if (!pipeline.audio) {
    return
  }

  pipeline.audio.onended = null
  pipeline.audio.onerror = null
  pipeline.audio.onstalled = null
  pipeline.audio.onpause = null
  pipeline.audio.onplay = null
  pipeline.audio.ontimeupdate = null
  pipeline.audio.ondurationchange = null
  pipeline.audio.onplaying = null
  pipeline.audio.onwaiting = null
  pipeline.audio.onseeked = null
  pipeline.audio.onloadedmetadata = null
}

/**
 * Cancel any in-progress crossfade, restore active pipeline gain, and release
 * the outgoing pipeline.
 *
 * @param {Object} options
 * @returns {void}
 */
export function cancelCrossfadeTransition(options) {
  if (options.activePipeline) {
    restorePipelineGain(options.activePipeline, options.volume, options.getCurrentTime)
  }

  var state = options.crossfadeState

  if (!state) {
    return
  }

  if (state.coordinator) {
    state.coordinator.cancel()
  }

  if (state.outgoingPipeline) {
    if (state.outgoingPipeline._fadeCancel) {
      state.outgoingPipeline._fadeCancel.cancel()
      state.outgoingPipeline._fadeCancel = null
    }
    if (typeof options.detachHandlers === 'function') {
      options.detachHandlers(state.outgoingPipeline)
    }
    if (typeof options.releasePipeline === 'function') {
      options.releasePipeline(state.outgoingPipeline)
    }
  }
}

/**
 * Serialize `seek()` calls with `_seekToken` and `changeToken` so overlapping
 * seeks never leave concurrent fadeOut/fadeIn ramps on `fadeNode.gain`.
 *
 * @param {Object} controller
 * @param {number} value
 * @returns {Promise<void>}
 */
export async function executeSerializedSeek(controller, value) {
  controller._cancelCrossfade()
  var token = controller.changeToken
  var seekToken = (controller._seekToken || 0) + 1
  controller._seekToken = seekToken

  var pipeline = controller.getActivePipeline()
  var wasPlaying = !pipeline.audio.paused

  if (wasPlaying) {
    await controller.fadeOut(controller.fadeTime / 2)

    if (token !== controller.changeToken || seekToken !== controller._seekToken) {
      return
    }
  }

  pipeline.audio.currentTime = value

  if (token !== controller.changeToken || seekToken !== controller._seekToken) {
    return
  }

  if (wasPlaying && !pipeline.audio.paused) {
    await controller.fadeIn(controller.fadeTime / 2)
  }
}

/**
 * Return an existing Web Audio pipeline attached to `audio` only if it has not
 * been disposed.
 *
 * @param {Object} audio
 * @param {{ volume: number, replayGain: number, stereoWidth: boolean }} settings
 * @returns {Object|null}
 */
export function getReusableWebAudioPipeline(audio, settings) {
  if (!audio || !audio._webAudioPipeline || audio._webAudioPipeline.disposed) {
    return null
  }

  var existing = audio._webAudioPipeline
  existing.volumeNode.gain.value = settings.volume
  existing.replayGainNode.gain.value = settings.replayGain
  existing.fadeNode.gain.value = 1
  existing.stereoWidth.setEnabled(settings.stereoWidth === true)
  return existing
}

/**
 * Mark a Web Audio pipeline as disposed and clear `audio._webAudioPipeline`.
 *
 * @param {Object} audio
 * @param {Object} webPipeline
 * @returns {void}
 */
export function invalidateWebAudioPipeline(audio, webPipeline) {
  if (webPipeline) {
    webPipeline.disposed = true
  }

  if (audio && audio._webAudioPipeline === webPipeline) {
    audio._webAudioPipeline = null
  }
}
