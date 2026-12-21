import { youtubeMuteHolds } from './youtube-mute.js'

// One bounded attempt spans metadata, iframe readiness, loading, seeking and
// playback. In particular, BUFFERING is not permission to wait indefinitely.
export const VIDEO_RECOVERY_MS = 20000
export const VIDEO_STALL_RETRY_MS = 4000
export const VIDEO_AD_WAIT_MS = 180000
export const VIDEO_SEEK_BUFFER_MS = 10000

export function isYoutubeAdPlaying(player = window.ytPlayer) {
  try { return window.CupitorYouTubeAds?.isPlaying(player?.getIframe?.()) === true }
  catch (_) { return false }
}

export function getYoutubeVideoId(player) {
  try {
    const id = player?.getVideoData?.()?.video_id
    if (id) return id
  } catch (_) {}
  try {
    const url = new URL(player.getVideoUrl())
    return url.searchParams.get('v') ||
      (url.hostname === 'youtu.be' ? url.pathname.split('/')[1] :
        /^\/(?:embed|shorts)\/([^/]+)\/?$/.exec(url.pathname)?.[1]) || null
  } catch (_) { return null }
}

// Player must not treat an ignored seek as success. A clip is positioned when
// the requested video reports a time inside the landing window of the last
// positioning command (seekTo, or the load itself when positionedByLoad) and
// the clock then advances across two samples. YouTube lands slightly after the
// target and keeps playing, so the window opens to the right by the time that
// has passed since the command. Ignored seeks retry while loading settles,
// then the caller reloads at startSeconds within the attempt's recovery budget.
export const LANDING_LEAD_CAP_S = 3
// A load that sits UNSTARTED at the clip start this long is asked to play.
export const UNSTARTED_NUDGE_MS = 2000

function playbackRate(player) {
  const rate = Number(player.getPlaybackRate?.())
  return Math.min(2, Math.max(0.25, Number.isFinite(rate) && rate > 0 ? rate : 1))
}

// positionedByLoad: the video was just loaded with startSeconds=start, so
// YouTube positions it by itself. No seek is sent while it is still loading;
// one is sent afterwards only if the position is not already in the window.
export function confirmRecordingSeek({ player, videoId, start, requirePlaying = false, positionedByLoad = false,
  isCurrent, isForeground = () => true, now = () => Date.now(),
  isAdPlaying = () => isYoutubeAdPlaying(player),
  setTimer = setTimeout, clearTimer = clearTimeout, timeoutMs = 3000, tolerance = 0.5 }) {
  const target = Number(start)
  return new Promise((resolve, reject) => {
    let timer, settled = 0, lastSeek = -Infinity, lastTime = null
    const began = now()
    let lastProgress = began, lastSample = began, bestDistance = Infinity, lastCheck = began, wasAd = false, adWait = 0
    let wasLoading = false, loadWait = 0
    let byLoad = positionedByLoad, anchor = byLoad ? began : null
    let sampled = null, windowTime = null, lastNudge = -Infinity
    // quietAt: the last moment after the command when the player was seen not
    // playing. The landing window grows only with playing time since then.
    // unstartedSince: when the current UNSTARTED spell began.
    let quietAt = anchor, unstartedSince = null
    const finish = (error, success = false) => {
      clearTimer(timer)
      if (error) reject(error)
      else resolve(success)
    }
    // Reads the player. near: the requested video is inside the landing
    // window of the last positioning command. inWindow: near, in a state that
    // counts as landed.
    const sample = () => {
      try {
        const state = player.getPlayerState()
        const time = player.getCurrentTime()
        if (anchor == null || !Number.isFinite(time) || (videoId && getYoutubeVideoId(player) !== videoId)) {
          return { near: false, inWindow: false, time }
        }
        // Only a playing clock moves away from the target, and only since the
        // player was last seen not playing after the command.
        if (state !== 1) quietAt = now()
        const lead = state === 1
          ? Math.min(LANDING_LEAD_CAP_S, Math.max(0, now() - Math.max(anchor, quietAt ?? anchor)) / 1000 * playbackRate(player)) : 0
        const near = time >= target - tolerance && time <= target + tolerance + lead
        return { near, time, inWindow: near && (requirePlaying ? state === 1 : [1, 2, 5].includes(state)) }
      } catch (_) { return { near: false, inWindow: false, time: NaN } }
    }
    const tick = () => {
      if (!isCurrent()) return finish(null)
      if (!isForeground()) { timer = setTimer(tick, 100); return }
      if (!Number.isFinite(target) || target < 0) {
        return finish(Object.assign(new Error('Invalid clip timestamp'), { kind: 'invalid-clip' }))
      }
      const checkTime = now(), elapsed = checkTime - lastCheck, ad = isAdPlaying()
      if (ad || wasAd) lastProgress += elapsed
      if (ad) {
        adWait += elapsed
        settled = 0; lastTime = null; lastSeek = -Infinity; bestDistance = Infinity; wasLoading = false
        sampled = null; windowTime = null; anchor = null; quietAt = null; byLoad = false
      }
      lastCheck = checkTime
      wasAd = ad
      if (adWait >= VIDEO_AD_WAIT_MS) {
        return finish(Object.assign(new Error('Advertisement did not finish'), { kind: 'ad-timeout' }))
      }
      if (ad) { timer = setTimer(tick, 100); return }
      let state, time, loaded = false
      try {
        state = player.getPlayerState()
        time = player.getCurrentTime()
        loaded = (!videoId || getYoutubeVideoId(player) === videoId) && Number.isFinite(time)
      } catch (_) {}
      // Both UNSTARTED and BUFFERING occur during asynchronous preparation.
      // The requested video ID can also arrive after the load command has
      // returned. Repeated seeks/reloads here can restart that preparation;
      // seeking before the ID arrives can move the previous video instead.
      // Bound identity preparation and the subsequent seek separately. A
      // slow identity must not consume the seek's entire settling allowance.
      // Switching player states or retrying a seek never resets either phase;
      // the caller's shared attempt still enforces the overall 20s deadline.
      const loading = !loaded || state === -1 || state === 3
      if (loading || wasLoading) lastProgress += elapsed
      if (loading) loadWait += elapsed
      wasLoading = loading
      unstartedSince = state === -1 ? (unstartedSince ?? checkTime) : null
      if (loadWait >= VIDEO_SEEK_BUFFER_MS) {
        return finish(Object.assign(new Error('Could not seek to the clip timestamp'), { kind: 'seek-failed' }))
      }
      // YouTube can land on an earlier keyframe. Let muted playback advance
      // into the clip rather than seeking back to that keyframe every second.
      // Only forward progress near the target earns more time; a frozen clock,
      // another video or repeated jumps still exhaust the recovery budget.
      const distance = target - time
      const nearTarget = loaded && distance >= -tolerance && distance <= 10
      const maxStep = Math.max(1, (checkTime - lastSample) / 1000 * 4 + 0.5)
      const approaching = nearTarget && state === 1 && lastTime != null &&
        time > lastTime + 0.01 && time - lastTime <= maxStep && distance < bestDistance - 0.01
      if (approaching) { lastProgress = checkTime; bestDistance = distance }
      if (time !== lastTime) lastSample = checkTime
      lastTime = loaded ? time : null
      // A new clock value inside the landing window is progress; a frozen
      // clock is not.
      const before = sample()
      if (before.inWindow && before.time !== windowTime) lastProgress = checkTime
      windowTime = before.inWindow ? before.time : null
      if (now() - lastProgress >= timeoutMs) {
        return finish(Object.assign(new Error('Could not seek to the clip timestamp'), { kind: 'seek-failed' }))
      }
      // The command is sent before a cached timestamp is trusted, including
      // when adjacent clips share the same video and start time. Iframe
      // timestamps can arrive seconds apart, so an advancing or in-window
      // clock waits for its next value instead of being rewound; a frozen
      // clock fails at the no-progress deadline. After a load that positioned
      // the clip, nothing is sent until loading ends.
      const advancing = nearTarget && state === 1 && lastSeek !== -Infinity &&
        checkTime - lastProgress < timeoutMs
      if (loaded && now() - lastSeek >= 1000 && !advancing && !(byLoad ? before.near : before.inWindow) &&
        (!loading || (lastSeek === -Infinity && !byLoad))) {
        if (lastSeek === -Infinity) loadWait = 0
        lastSeek = anchor = quietAt = now()
        byLoad = false
        settled = 0; sampled = null; windowTime = null
        try { player.seekTo(target, true) } catch (_) {}
        // Some embeds acknowledge a load in PAUSED/CUED rather than
        // autoplaying. Start them while preparation is still muted, then
        // verify the actual position before the caller restores sound.
        try {
          if (requirePlaying && (!videoId || getYoutubeVideoId(player) === videoId) &&
            [-1, 0, 2, 5].includes(player.getPlayerState())) player.playVideo()
        } catch (_) {}
      } else if (byLoad && requirePlaying && now() - lastNudge >= 1000 &&
        ((!loading && [0, 2, 5].includes(state)) ||
          (state === -1 && loaded && before.near && unstartedSince != null &&
            checkTime - unstartedSince >= UNSTARTED_NUDGE_MS))) {
        // A paused or cued load, or one left UNSTARTED at the clip start, is
        // started without repositioning it.
        lastNudge = now()
        try { player.playVideo() } catch (_) {}
      }
      const after = sample()
      if (!after.inWindow) { settled = 0; sampled = null }
      else if (sampled == null || after.time < sampled) { settled = 1; sampled = after.time }
      else if (after.time > sampled || !requirePlaying) { settled++; sampled = after.time }
      if (settled >= 2) return finish(null, true)
      timer = setTimer(tick, 100)
    }
    tick()
  })
}

export function createRecordingVideoAttempt({ videoId, isCurrent, isPaused = () => false, now = Date.now,
  isAdPlaying = () => isYoutubeAdPlaying(),
  setTimer = setTimeout, clearTimer = clearTimeout, timeoutMs = VIDEO_RECOVERY_MS, muteHolds = youtubeMuteHolds }) {
  let ended = null, timer = null, lastProgress = now(), lastCheck = now(), lastSample = now(), lastTime = null, played = false, requested = false, recovering = false
  let finishWait
  let mutedPlayer = null, release = null
  let adWait = 0, wasAd = false
  const releaseMute = (pause = false) => {
    const player = mutedPlayer
    const done = release
    mutedPlayer = null
    release = null
    if (!player) return
    // Cancelling or failing a load must pause before restoring sound.
    if (pause) { try { player.pauseVideo() } catch (_) {} }
    if (done) done()
  }
  const finished = new Promise(resolve => { finishWait = resolve })
  const finish = (kind, code) => {
    if (ended) return
    ended = Object.assign(new Error(kind === 'timeout' ? 'Video did not make progress within 20 seconds' : kind), { kind, code })
    if (timer != null) clearTimer(timer)
    timer = null
    releaseMute(true)
    finishWait(ended)
  }
  const active = () => !ended && isCurrent()
  const tick = () => {
    if (!isCurrent()) { finish('cancelled'); return }
    const time = now()
    const ad = isAdPlaying()
    if (isPaused() || ad || wasAd) { lastProgress += time - lastCheck; lastTime = null }
    if (ad && !isPaused()) adWait += time - lastCheck
    wasAd = ad
    lastCheck = time
    if (adWait >= VIDEO_AD_WAIT_MS) { finish('ad-timeout'); return }
    if (now() - lastProgress >= timeoutMs) { finish('timeout'); return }
    timer = setTimer(tick, 100)
  }
  timer = setTimer(tick, 100)
  return {
    videoId,
    active,
    get requested() { return requested },
    get played() { return played },
    get recovering() { return recovering },
    request() { requested = true },
    noteError() { recovering = true; lastTime = null },
    preparePlayer(player) {
      if (!active() || !player || typeof player.isMuted !== 'function' || typeof player.mute !== 'function') return
      try {
        if (mutedPlayer === player) { player.mute(); return }
        releaseMute(true)
        release = muteHolds.hold(player)
        mutedPlayer = player
      } catch (_) {}
    },
    releaseMute() { if (active()) releaseMute() },
    cancel() { finish('cancelled') },
    fail(kind = 'unavailable', code) { finish(kind, code) },
    // An initial seek landing is not playback. Require two increasing samples
    // from the requested video while it reports PLAYING, not a stale timestamp
    // from a previous clip, a paused error screen or a seek in progress.
    observe(time, state, loadedId) {
      if (!active() || isPaused() || isAdPlaying() || state !== 1 || loadedId !== videoId || !Number.isFinite(time)) { lastTime = null; return }
      const maxStep = Math.max(2, (now() - lastSample) / 1000 * 4 + 1)
      if (lastTime == null || time < lastTime || time - lastTime > maxStep) {
        lastTime = time
        lastSample = now()
      } else if (time > lastTime + 0.05) {
        played = true
        recovering = false
        lastProgress = now()
        lastTime = time
        lastSample = lastProgress
      }
    },
    wait(operation) {
      return Promise.race([Promise.resolve(operation), finished.then(reason => { throw reason })]).then(value => {
        if (!active()) { finish('cancelled'); throw ended }
        return value
      })
    },
    dispose() { finish('cancelled') },
  }
}
