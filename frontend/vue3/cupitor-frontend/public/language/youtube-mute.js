// Several parts of the page silence the YouTube player for a moment: Practice
// while it cues a card, Player while it loads and seeks a clip. They share one
// record per player of the user's own mute setting, so one part can never take
// another part's temporary mute for the user's choice and leave the player
// muted.
//
// Each hold() mutes the player. When the last hold is released, the player is
// unmuted again unless the user had muted it.
//
// isMuted() can report what the player iframe last told the page, so it may
// lag behind an unMute() call. If the player does not yet report the unmute
// when the last hold ends, the value this module knows is kept for a short
// while instead of asking the player. Once the player reports it, a later
// mute is the user's and is kept.
export function createYoutubeMuteHolds({ now = Date.now, settleMs = 1500 } = {}) {
  const states = new WeakMap()

  function hold(player) {
    if (!player || typeof player.mute !== 'function' || typeof player.isMuted !== 'function') return () => {}
    let state = states.get(player)
    if (!state) {
      state = { holds: new Set(), userMuted: null, changedAt: -Infinity, reported: true }
      states.set(player, state)
    }
    if (!state.holds.size && (state.userMuted == null || state.reported || now() - state.changedAt >= settleMs)) {
      try { state.userMuted = !!player.isMuted() } catch (_) { state.userMuted = false }
    }
    const token = {}
    state.holds.add(token)
    try { player.mute() } catch (_) {}
    let released = false
    return function release() {
      if (released) return
      released = true
      state.holds.delete(token)
      if (state.holds.size) return
      if (state.userMuted) return
      try { player.unMute() } catch (_) {}
      state.changedAt = now()
      try { state.reported = player.isMuted() === false } catch (_) { state.reported = false }
    }
  }

  return { hold }
}

export const youtubeMuteHolds = createYoutubeMuteHolds()
