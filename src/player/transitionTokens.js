// player/transitionTokens.js
//
// Coordinates transition tokens between direct track switches (next/back)
// and pre-buffered manual switches (playTrackList/playTrackListIndex).

/**
 * Create a shared coordinator for `transitionToken` and `manualSwitchToken`.
 *
 * @returns {Object}
 */
export function createTransitionCoordinator() {
  var transitionToken = 0
  var manualSwitchToken = 0

  function nextSwitchToken() {
    manualSwitchToken += 1
    return manualSwitchToken
  }

  function isSwitchTokenCurrent(token) {
    return token === manualSwitchToken
  }

  function invalidateSwitch() {
    manualSwitchToken += 1
    return manualSwitchToken
  }

  function beginTransition() {
    transitionToken += 1
    return transitionToken
  }

  function isTransitionCurrent(token) {
    return token === transitionToken
  }

  /**
   * Run an async transition guarded by `transitionToken`, only clearing
   * `inTransition` when this token is still the latest.
   *
   * @param {function(boolean): void} setInTransition
   * @param {function(number): Promise<*>} work
   * @returns {Promise<*>}
   */
  async function runTransition(setInTransition, work) {
    var token = beginTransition()
    setInTransition(true)

    try {
      var result = await work(token)
      if (isTransitionCurrent(token)) {
        setInTransition(false)
      }
      return result
    } catch (error) {
      if (isTransitionCurrent(token)) {
        setInTransition(false)
      }
      throw error
    }
  }

  return {
    nextSwitchToken: nextSwitchToken,
    isSwitchTokenCurrent: isSwitchTokenCurrent,
    invalidateSwitch: invalidateSwitch,
    beginTransition: beginTransition,
    isTransitionCurrent: isTransitionCurrent,
    runTransition: runTransition
  }
}
