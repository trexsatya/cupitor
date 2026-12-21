import { createRecordingVideoAttempt, confirmRecordingSeek, getYoutubeVideoId, isYoutubeAdPlaying, VIDEO_RECOVERY_MS, VIDEO_AD_WAIT_MS, VIDEO_SEEK_BUFFER_MS } from './recording-video'

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(0) })
afterEach(() => jest.useRealTimers())

function setup(options = {}) {
  const state = { current: true, paused: false }
  const attempt = createRecordingVideoAttempt({ videoId: 'wanted', isCurrent: () => state.current, isPaused: () => state.paused, ...options })
  const result = attempt.wait(new Promise(() => {})).catch(e => e)
  return { attempt, result, state }
}

test('a pending metadata/ready/load/seek wait is bounded by one 20-second budget', async () => {
  const { attempt, result } = setup()
  jest.advanceTimersByTime(VIDEO_RECOVERY_MS - 100)
  expect(attempt.active()).toBe(true)
  jest.advanceTimersByTime(100)
  expect((await result).kind).toBe('timeout')
  expect(attempt.active()).toBe(false)
  expect(jest.getTimerCount()).toBe(0)
})

test.each([-1, 0, 2, 3, 5])('state %s and a stale playhead do not prove playback or extend recovery', async state => {
  const { attempt, result } = setup()
  for (let i = 0; i < 20; i++) {
    attempt.observe(100 + i, state, 'wanted')
    jest.advanceTimersByTime(1000)
  }
  expect(attempt.played).toBe(false)
  expect((await result).kind).toBe('timeout')
})

test('a different video or initial seek jump cannot extend the deadline', async () => {
  const { attempt, result } = setup()
  attempt.observe(0, 1, 'wanted')
  attempt.observe(150, 1, 'wanted')
  attempt.observe(151, 1, 'old-video')
  expect(attempt.played).toBe(false)
  jest.advanceTimersByTime(VIDEO_RECOVERY_MS)
  expect((await result).kind).toBe('timeout')
})

test('real playback refreshes recovery and a later endless buffer is still bounded', async () => {
  const { attempt, result } = setup()
  attempt.observe(100, 1, 'wanted')
  for (let i = 1; i <= 30; i++) {
    jest.advanceTimersByTime(1000)
    attempt.observe(100 + i, 1, 'wanted')
  }
  expect(attempt.played).toBe(true)
  expect(attempt.active()).toBe(true)
  attempt.observe(130, 3, 'wanted')
  jest.advanceTimersByTime(VIDEO_RECOVERY_MS)
  expect((await result).kind).toBe('timeout')
})

test('navigation/stop cancels a pending operation and late completion cannot revive it', async () => {
  const { attempt, result } = setup()
  attempt.cancel()
  expect((await result).kind).toBe('cancelled')
  attempt.observe(1, 1, 'wanted')
  attempt.observe(2, 1, 'wanted')
  expect(attempt.active()).toBe(false)
  expect(jest.getTimerCount()).toBe(0)
})

test('a recoverable error after playback stays in recovery until genuine progress resumes', async () => {
  const { attempt, result } = setup()
  attempt.observe(1, 1, 'wanted')
  attempt.observe(1.1, 1, 'wanted')
  expect(attempt.played).toBe(true)
  attempt.noteError()
  attempt.observe(1.1, 2, 'wanted')
  expect(attempt.recovering).toBe(true)
  attempt.observe(1.1, 1, 'wanted')
  attempt.observe(1.2, 1, 'wanted')
  expect(attempt.recovering).toBe(false)
  attempt.noteError()
  jest.advanceTimersByTime(VIDEO_RECOVERY_MS)
  expect((await result).kind).toBe('timeout')
})

test('loss of ownership also settles the wait and cancels the timer', async () => {
  const { attempt, result, state } = setup()
  state.current = false
  jest.advanceTimersByTime(100)
  expect((await result).kind).toBe('cancelled')
  expect(jest.getTimerCount()).toBe(0)
})

test('an explicit pause freezes the recovery budget without marking playback failed', async () => {
  const { attempt, result, state } = setup()
  jest.advanceTimersByTime(10000)
  state.paused = true
  jest.advanceTimersByTime(60000)
  expect(attempt.active()).toBe(true)
  state.paused = false
  jest.advanceTimersByTime(10000)
  expect((await result).kind).toBe('timeout')
})

test('confirmed errors settle each attempt even when the same video is retried', async () => {
  for (let i = 0; i < 2; i++) {
    const { attempt, result } = setup()
    attempt.request()
    expect(attempt.requested).toBe(true)
    attempt.fail('unavailable', 100)
    const error = await result
    expect(error.kind).toBe('unavailable')
    expect(error.code).toBe(100)
  }
})

function seekSetup({ start = 120, acceptAfter = 1, ...options } = {}) {
  const state = { id: 'wanted', time: 0, playerState: 1, current: true, foreground: true }
  const player = {
    getVideoData: () => ({ video_id: state.id }), getCurrentTime: () => state.time,
    getPlayerState: () => state.playerState,
    seekTo: jest.fn(target => { if (player.seekTo.mock.calls.length >= acceptAfter) state.time = target }),
  }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start,
    isCurrent: () => state.current, isForeground: () => state.foreground, ...options }).catch(e => e)
  return { state, player, result }
}

test('a seek succeeds only after two settled samples from the requested video', async () => {
  const { result, player } = seekSetup()
  let resolved = false
  result.then(() => { resolved = true })
  await Promise.resolve()
  expect(resolved).toBe(false)
  jest.advanceTimersByTime(100)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledWith(120, true)
  expect(jest.getTimerCount()).toBe(0)
})

test('ignored initial seeks retry and can recover without playing from zero', async () => {
  const { result, player } = seekSetup({ acceptAfter: 3 })
  jest.advanceTimersByTime(2100)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(3)
})

test.each([100, 300, 1250, 2000])('a clip landing on an earlier keyframe advances with %sms samples without repeated rewinds', async sampleMs => {
  let base = 0, began = 0
  const player = {
    getVideoData: () => ({ video_id: 'kD3FqenlrDA' }),
    getPlayerState: () => 1,
    getCurrentTime: () => base + Math.floor((Date.now() - began) / sampleMs) * sampleMs / 1000,
    seekTo: jest.fn(() => { base = 185; began = Date.now() }),
  }
  const result = confirmRecordingSeek({ player, videoId: 'kD3FqenlrDA', start: 187,
    requirePlaying: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(5000)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
})

test.each([1600, 4500])('a buffering seek gets %sms to settle without another seek restarting it', async bufferMs => {
  let readyAt = Infinity, time = 0
  const player = {
    getVideoData: () => ({ video_id: 'wanted' }),
    getPlayerState: () => Date.now() >= readyAt ? 1 : 3,
    getCurrentTime: () => Date.now() >= readyAt ? time + (Date.now() - readyAt) / 1000 : 0,
    seekTo: jest.fn(target => { time = target; readyAt = Date.now() + bufferMs }),
  }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120,
    requirePlaying: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(6000)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
})

test('an unstarted iframe can finish asynchronous preparation without being restarted every second', async () => {
  // Original saved clip: Tillåt mig tvivla – Ord, krysta (2831–2841).
  // UNSTARTED is a normal load state too; repeated seeks reset this pending
  // response just as they do a BUFFERING response.
  let readyAt = Infinity, target = 0
  const player = {
    getVideoData: () => ({ video_id: 'zyTgocvh4cA' }),
    getPlayerState: () => Date.now() >= readyAt ? 1 : -1,
    getCurrentTime: () => Date.now() >= readyAt ? target + (Date.now() - readyAt) / 1000 : 0,
    seekTo: jest.fn(value => { target = value; readyAt = Date.now() + 4500 }),
    playVideo: jest.fn(),
  }
  const result = confirmRecordingSeek({ player, videoId: 'zyTgocvh4cA', start: 2831,
    requirePlaying: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(4800)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
})

test('a pending video identity must settle before a seek can move the previous video', async () => {
  const began = Date.now()
  let time = 0, seekAt = 0
  const player = {
    getVideoData: () => ({ video_id: Date.now() - began < 4500 ? 'previous' : 'zyTgocvh4cA' }),
    getPlayerState: () => Date.now() - began < 4500 ? -1 : 1,
    getCurrentTime: () => time ? time + (Date.now() - seekAt) / 1000 : 0,
    seekTo: jest.fn(value => { time = value; seekAt = Date.now() }),
  }
  const result = confirmRecordingSeek({ player, videoId: 'zyTgocvh4cA', start: 2831,
    requirePlaying: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(4300)
  expect(player.seekTo).not.toHaveBeenCalled()
  jest.advanceTimersByTime(500)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
})

test('delayed identity and a subsequent seek can both finish inside the shared recovery deadline', async () => {
  let readyAt = Infinity, target = 0
  const player = {
    getVideoData: () => ({ video_id: Date.now() < 8000 ? 'previous' : 'zyTgocvh4cA' }),
    getPlayerState: () => Date.now() >= readyAt ? 1 : -1,
    getCurrentTime: () => Date.now() >= readyAt ? target + (Date.now() - readyAt) / 1000 : 0,
    seekTo: jest.fn(value => { target = value; readyAt = Date.now() + 8000 }),
    playVideo: jest.fn(),
  }
  const attempt = createRecordingVideoAttempt({videoId: 'zyTgocvh4cA', isCurrent: () => true})
  const result = attempt.wait(confirmRecordingSeek({ player, videoId: 'zyTgocvh4cA', start: 2831,
    requirePlaying: true, isCurrent: attempt.active })).catch(e => e)
  jest.advanceTimersByTime(16500)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
  attempt.dispose()
})

test('endless buffering has a separate bounded wait and never proves a successful seek', async () => {
  const { result, state, player } = seekSetup({ requirePlaying: true })
  state.playerState = 3
  jest.advanceTimersByTime(VIDEO_SEEK_BUFFER_MS)
  expect((await result).kind).toBe('seek-failed')
  expect(player.seekTo).toHaveBeenCalledTimes(1)
  expect(jest.getTimerCount()).toBe(0)
})

test('navigation cancels a buffering seek without issuing more commands', async () => {
  const { result, state, player } = seekSetup({ requirePlaying: true })
  state.playerState = 3
  jest.advanceTimersByTime(2000)
  state.current = false
  jest.advanceTimersByTime(VIDEO_SEEK_BUFFER_MS)
  expect(await result).toBe(false)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
  expect(jest.getTimerCount()).toBe(0)
})

test('repeated jumps near the target do not count as continued keyframe progress', async () => {
  const player = {
    getVideoData: () => ({ video_id: 'wanted' }), getPlayerState: () => 1,
    getCurrentTime: () => 118 + Math.floor(Date.now() / 500) % 2,
    seekTo: jest.fn(),
  }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120,
    requirePlaying: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(6000)
  expect((await result).kind).toBe('seek-failed')
  expect(jest.getTimerCount()).toBe(0)
})

test.each([120, 1])('a video stuck at zero never reports seek success for target %s', async start => {
  const { result } = seekSetup({ start, acceptAfter: Infinity })
  jest.advanceTimersByTime(3000)
  expect((await result).kind).toBe('seek-failed')
  expect(jest.getTimerCount()).toBe(0)
})

test.each([-1, NaN, Infinity])('invalid target %s fails without a retry loop or player commands', async start => {
  const { result, player } = seekSetup({ start })
  expect((await result).kind).toBe('invalid-clip')
  expect(player.seekTo).not.toHaveBeenCalled()
  expect(jest.getTimerCount()).toBe(0)
})

test('a matching cached timestamp from the previous video cannot satisfy a seek', async () => {
  const { result, state } = seekSetup()
  state.id = 'previous'
  jest.advanceTimersByTime(VIDEO_SEEK_BUFFER_MS)
  expect((await result).kind).toBe('seek-failed')
})

test.each([-1, 2, 3, 5])('a fresh load cannot confirm a cached timestamp while in state %s', async playerState => {
  const { result, state } = seekSetup({ requirePlaying: true })
  state.playerState = playerState
  jest.advanceTimersByTime([-1, 3].includes(playerState) ? VIDEO_SEEK_BUFFER_MS : 3000)
  expect((await result).kind).toBe('seek-failed')
})

test('a superseded seek cancels without any further player commands', async () => {
  const { result, state, player } = seekSetup({ acceptAfter: Infinity })
  state.current = false
  jest.advanceTimersByTime(10000)
  expect(await result).toBe(false)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
  expect(jest.getTimerCount()).toBe(0)
})

test.each([-1, 2, 5])('a new load in state %s is started during silent preparation before verifying its position', async playerState => {
  const state = { time: 0, playerState, at: 0 }
  const player = { getVideoData: () => ({ video_id: 'wanted' }),
    getCurrentTime: () => state.time ? state.time + (Date.now() - state.at) / 1000 : 0,
    getPlayerState: () => state.playerState, seekTo: t => { state.time = t; state.at = Date.now() },
    playVideo: jest.fn(() => { state.playerState = 1 }) }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120,
    requirePlaying: true, isCurrent: () => true })
  jest.advanceTimersByTime(100)
  expect(await result).toBe(true)
  expect(player.playVideo).toHaveBeenCalledTimes(1)
})

test('seeking stays parked in the background and uses the foreground clock on return', async () => {
  let activeTime = 0
  const { result, state, player } = seekSetup({ acceptAfter: 2, now: () => activeTime })
  state.foreground = false
  jest.advanceTimersByTime(60000)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
  state.foreground = true
  activeTime = 1000
  jest.advanceTimersByTime(200)
  expect(await result).toBe(true)
})

function mutePlayer(muted = false) {
  return { isMuted: () => muted, mute: jest.fn(() => { muted = true }),
    unMute: jest.fn(() => { muted = false }), pauseVideo: jest.fn() }
}

test('load/seek retries keep sound off until positioning is confirmed', () => {
  const { attempt } = setup()
  const player = mutePlayer()
  attempt.preparePlayer(player)
  attempt.preparePlayer(player)
  expect(player.isMuted()).toBe(true)
  attempt.releaseMute()
  expect(player.isMuted()).toBe(false)
  attempt.dispose()
  expect(player.unMute).toHaveBeenCalledTimes(1)
})

test('an intentionally muted player stays muted after preparation', () => {
  const { attempt } = setup()
  const player = mutePlayer(true)
  attempt.preparePlayer(player)
  attempt.releaseMute()
  expect(player.isMuted()).toBe(true)
  expect(player.unMute).not.toHaveBeenCalled()
})

test('cancelling preparation pauses before restoring sound and cannot unmute a replacement', () => {
  const { attempt } = setup()
  const player = mutePlayer()
  attempt.preparePlayer(player)
  attempt.cancel()
  expect(player.pauseVideo.mock.invocationCallOrder[0]).toBeLessThan(player.unMute.mock.invocationCallOrder[0])
  player.mute()
  attempt.releaseMute()
  attempt.dispose()
  expect(player.isMuted()).toBe(true)
  expect(player.unMute).toHaveBeenCalledTimes(1)
})

test('the canonical player ID wins, with the video URL as a fallback', () => {
  const player = { getVideoUrl: () => 'https://www.youtube.com/watch?v=requested',
    getVideoData: () => ({ video_id: 'still-loaded' }) }
  expect(getYoutubeVideoId(player)).toBe('still-loaded')
  expect(getYoutubeVideoId({ ...player, getVideoData: () => ({}) })).toBe('requested')
})

test('small forward steps at slow playback count as genuine progress', () => {
  const { attempt } = setup()
  for (let i = 0; i < 250; i++) {
    attempt.observe(40 + i * 0.025, 1, 'wanted')
    jest.advanceTimersByTime(100)
  }
  expect(attempt.played).toBe(true)
  expect(attempt.active()).toBe(true)
  attempt.dispose()
})

test('ads cannot settle a seek, trigger retries or consume its content timeout', async () => {
  let ad = true
  const { result, state, player } = seekSetup({ isAdPlaying: () => ad })
  state.time = 120 // Even a coincidentally matching ad timestamp is not content.
  jest.advanceTimersByTime(45000)
  expect(player.seekTo).not.toHaveBeenCalled()
  ad = false
  jest.advanceTimersByTime(200)
  expect(await result).toBe(true)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
})

test('an ad interrupting a pending seek parks retries and Stop still cancels', async () => {
  let ad = false
  const { result, state, player } = seekSetup({ acceptAfter: Infinity, isAdPlaying: () => ad })
  jest.advanceTimersByTime(500)
  ad = true
  jest.advanceTimersByTime(45000)
  expect(player.seekTo).toHaveBeenCalledTimes(1)
  state.current = false
  jest.advanceTimersByTime(100)
  expect(await result).toBe(false)
  expect(jest.getTimerCount()).toBe(0)
})

test('an ad freezes the shared recovery budget and cannot prove content progress', async () => {
  let ad = false
  const { attempt, result } = setup({ isAdPlaying: () => ad })
  jest.advanceTimersByTime(5000)
  ad = true
  for (let i = 0; i < 45; i++) {
    attempt.observe(i, 1, 'wanted')
    jest.advanceTimersByTime(1000)
  }
  expect(attempt.active()).toBe(true)
  expect(attempt.played).toBe(false)
  ad = false
  jest.advanceTimersByTime(14000)
  expect(attempt.active()).toBe(true)
  jest.advanceTimersByTime(1200)
  expect((await result).kind).toBe('timeout')
})

test('a stuck ad fails once after a separate bounded wait without a seek', async () => {
  const { result, player } = seekSetup({ isAdPlaying: () => true })
  const { result: attemptResult } = setup({ isAdPlaying: () => true })
  jest.advanceTimersByTime(VIDEO_AD_WAIT_MS)
  expect((await result).kind).toBe('ad-timeout')
  expect((await attemptResult).kind).toBe('ad-timeout')
  expect(player.seekTo).not.toHaveBeenCalled()
  expect(jest.getTimerCount()).toBe(0)
})

test('ad detection uses the current iframe and tolerates hosts without the bridge', () => {
  const frame = document.createElement('iframe')
  const player = { getIframe: () => frame }
  expect(isYoutubeAdPlaying(player)).toBe(false)
  window.CupitorYouTubeAds = { isPlaying: jest.fn(value => value === frame) }
  try { expect(isYoutubeAdPlaying(player)).toBe(true) }
  finally { delete window.CupitorYouTubeAds }
})

// YouTube lands after the target and keeps playing. `report` shapes what the
// iframe exposes (fine clock, coarse clock, stale values).
function landingPlayer({ id = 'wanted', target, landLead = 0.4, landDelay = 0, loadMs = 0, startsAt = 0,
  previous = 0, rate = 1, report = t => t, seekAccepted = true, positionedByLoad = false } = {}) {
  const s = { seeks: [], playCalls: 0 }
  let from = null, at = 0
  if (positionedByLoad) { from = target + landLead; at = loadMs }
  const pos = () => from == null ? previous : from + (Date.now() - at) / 1000 * rate
  const loading = () => Date.now() < loadMs
  s.player = {
    getVideoData: () => ({ video_id: id }),
    getPlayerState: () => loading() ? 3 : 1,
    getCurrentTime: () => loading() ? 0 : report(pos(), Date.now()),
    getPlaybackRate: () => rate,
    seekTo: jest.fn(t => {
      s.seeks.push({ t, at: Date.now(), state: s.player.getPlayerState() })
      if (seekAccepted) { from = t + landLead; at = Date.now() + landDelay }
    }),
    playVideo: jest.fn(),
  }
  if (!positionedByLoad && startsAt) { from = startsAt; at = loadMs }
  return s
}

test('a load that positioned the clip is not seeked while loading and lands without any seek', async () => {
  const s = landingPlayer({ target: 120, landLead: 0.3, loadMs: 1500, positionedByLoad: true })
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    positionedByLoad: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(1400)
  expect(s.player.seekTo).not.toHaveBeenCalled()
  jest.advanceTimersByTime(1000)
  expect(await result).toBe(true)
  expect(s.player.seekTo).not.toHaveBeenCalled()
})

test('a load that played from zero is seeked exactly once after loading ends, then lands', async () => {
  const s = landingPlayer({ target: 120, loadMs: 1500, startsAt: 0.2 })
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    positionedByLoad: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(1400)
  expect(s.player.seekTo).not.toHaveBeenCalled()
  jest.advanceTimersByTime(2500)
  expect(await result).toBe(true)
  expect(s.seeks.length).toBe(1)
  expect(s.seeks[0].at).toBeGreaterThanOrEqual(1500)
})

test('a paused load is started without repositioning it', async () => {
  const state = { time: 120.2, playerState: 5 }
  const player = { getVideoData: () => ({ video_id: 'wanted' }), getCurrentTime: () => state.time,
    getPlayerState: () => state.playerState, seekTo: jest.fn(),
    playVideo: jest.fn(() => { state.playerState = 1 }) }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120, requirePlaying: true,
    positionedByLoad: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(100)
  const timer = setInterval(() => { state.time += 0.1 }, 100)
  jest.advanceTimersByTime(600)
  clearInterval(timer)
  expect(await result).toBe(true)
  expect(player.playVideo).toHaveBeenCalledTimes(1)
  expect(player.seekTo).not.toHaveBeenCalled()
})

test('landing 0.45s after the target confirms when ticks are delayed by 300-700ms', async () => {
  const s = landingPlayer({ target: 120, landLead: 0.45 })
  let n = 0
  const setTimer = fn => setTimeout(fn, 300 + (n++ * 137) % 401)
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    isCurrent: () => true, setTimer }).catch(e => e)
  jest.advanceTimersByTime(4000)
  expect(await result).toBe(true)
  expect(s.seeks.length).toBe(1)
})

test.each([300, 700])('a coarse clock refreshed every 1000ms confirms a +0.4s landing inside timeoutMs (tick %sms)', async tickMs => {
  const s = landingPlayer({ target: 120, landLead: 0.4, report: (t, at) => {
    // the clock publishes its value once a second, offset from the seek
    const grid = Math.floor((at - 500) / 1000) * 1000 + 500
    return s.seeks.length && grid >= s.seeks[0].at ? 120 + 0.4 + (grid - s.seeks[0].at) / 1000 : 0
  } })
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    isCurrent: () => true, setTimer: fn => setTimeout(fn, tickMs) }).catch(e => e)
  jest.advanceTimersByTime(3000)
  expect(await result).toBe(true)
  expect(s.seeks.length).toBe(1)
})

test('an ignored seek that leaves the previous far position still fails', async () => {
  const s = landingPlayer({ target: 120, previous: 40, seekAccepted: false, startsAt: 40 })
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(4000)
  expect((await result).kind).toBe('seek-failed')
  expect(s.seeks.length).toBeGreaterThan(1)
})

test('a previous clip playing a few seconds after the target in the same video is not a landing', async () => {
  const s = landingPlayer({ target: 120, previous: 125, seekAccepted: false, startsAt: 125 })
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(4000)
  expect((await result).kind).toBe('seek-failed')
})

test('the wrong video never confirms even at the right position', async () => {
  const s = landingPlayer({ id: 'other', target: 120 })
  const result = confirmRecordingSeek({ player: s.player, videoId: 'wanted', start: 120, requirePlaying: true,
    positionedByLoad: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(VIDEO_SEEK_BUFFER_MS)
  expect((await result).kind).toBe('seek-failed')
  expect(s.player.seekTo).not.toHaveBeenCalled()
})

test('a frozen clock at the target never confirms playback', async () => {
  const state = { time: 120 }
  const player = { getVideoData: () => ({ video_id: 'wanted' }), getCurrentTime: () => state.time,
    getPlayerState: () => 1, seekTo: jest.fn() }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120, requirePlaying: true,
    isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(6000)
  expect((await result).kind).toBe('seek-failed')
})

test('an ignored seek that buffers and then plays on from just after the target is not a landing', async () => {
  // Same video paused at 121.2; YouTube ignores seekTo, buffers 1.2s after playVideo, then plays on from 121.2.
  const state = { playerState: 2, from: 121.2, playingAt: null }
  const player = { getVideoData: () => ({ video_id: 'wanted' }), getPlaybackRate: () => 1,
    getPlayerState: () => state.playerState,
    getCurrentTime: () => state.playingAt == null ? state.from : state.from + (Date.now() - state.playingAt) / 1000,
    seekTo: jest.fn(),
    playVideo: jest.fn(() => {
      if (state.playerState !== 2) return
      state.playerState = 3
      setTimeout(() => { state.playerState = 1; state.playingAt = Date.now() }, 1200)
    }) }
  let confirmedAt = null
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120, requirePlaying: true,
    isCurrent: () => true }).then(v => { confirmedAt = player.getCurrentTime(); return v }, e => e)
  jest.advanceTimersByTime(6000)
  const outcome = await result
  // Either it keeps failing, or it confirms only once the clock is back near 120 (never on 121.2+).
  if (outcome === true) expect(confirmedAt).toBeLessThanOrEqual(120.5)
  else expect(outcome.kind).toBe('seek-failed')
})

test('a load left UNSTARTED at the clip start is asked to play, without a seek, and lands', async () => {
  const state = { playerState: -1, time: 120, playingAt: null }
  const player = { getVideoData: () => ({ video_id: 'wanted' }), getPlaybackRate: () => 1,
    getPlayerState: () => state.playerState,
    getCurrentTime: () => state.playingAt == null ? state.time : state.time + (Date.now() - state.playingAt) / 1000,
    seekTo: jest.fn(),
    playVideo: jest.fn(() => { state.playerState = 1; state.playingAt = Date.now() }) }
  const result = confirmRecordingSeek({ player, videoId: 'wanted', start: 120, requirePlaying: true,
    positionedByLoad: true, isCurrent: () => true }).catch(e => e)
  jest.advanceTimersByTime(1800)
  expect(player.playVideo).not.toHaveBeenCalled()
  jest.advanceTimersByTime(1500)
  expect(await result).toBe(true)
  expect(player.playVideo).toHaveBeenCalledTimes(1)
  expect(player.seekTo).not.toHaveBeenCalled()
})
