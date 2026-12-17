import { createYoutubeMediaAdapter } from './youtube-media-adapter.js'

describe('holdAt', () => {
  const make = state => {
    const s = { state, time: 0, pauses: 0, muted: false }
    const player = { getPlayerState: () => s.state, getCurrentTime: () => s.time, seekTo: t => { s.time = t },
      pauseVideo: () => { s.pauses++; if (s.state === 1) s.state = 2 }, playVideo: () => { s.state = 1 },
      isMuted: () => s.muted, mute: () => { s.muted = true }, unMute: () => { s.muted = false } }
    return { s, media: createYoutubeMediaAdapter(() => player) }
  }
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())
  test('a playing video is paused at the time, with no watch after it', () => {
    const { s, media } = make(1)
    media.holdAt(30)
    expect([s.state, s.time]).toEqual([2, 30])
    s.state = 1; jest.advanceTimersByTime(3000)
    expect(s.state).toBe(1)
  })
  test('a video that had not started is paused once if the seek starts it', () => {
    const { s, media } = make(5)
    media.holdAt(30)
    expect([s.pauses, s.muted]).toEqual([0, true]) // a pause before it starts leaves YouTube stuck
    s.state = 1; s.time = 30.08; jest.advanceTimersByTime(200)
    expect([s.state, s.time, s.muted]).toEqual([2, 30, false])
    s.state = 1; jest.advanceTimersByTime(3000)
    expect(s.state).toBe(1)
  })
  test('a second line clicked before the video starts wins, and the sound comes back', () => {
    const { s, media } = make(5)
    media.holdAt(30); s.state = 3; media.holdAt(12); s.state = 1; jest.advanceTimersByTime(200)
    expect([s.state, s.time, s.muted]).toEqual([2, 12, false])
  })
  test('a video that never starts gets its sound back; a muted one stays muted', () => {
    const a = make(5); a.media.holdAt(30); jest.advanceTimersByTime(3000); expect(a.s.muted).toBe(false)
    const b = make(5); b.s.muted = true; b.media.holdAt(30); b.s.state = 1; jest.advanceTimersByTime(200); expect(b.s.muted).toBe(true)
  })
  test('a video that buffers for long is still held when it starts', () => {
    const { s, media } = make(5)
    media.holdAt(30); s.state = 3; jest.advanceTimersByTime(6000); s.state = 1; jest.advanceTimersByTime(200)
    expect([s.state, s.time, s.muted]).toEqual([2, 30, false])
  })
  test('play or cancelHold ends the watch', () => {
    const a = make(5); a.media.holdAt(30); a.media.play(); jest.advanceTimersByTime(3000)
    expect(a.s.state).toBe(1)
    const b = make(5); b.media.holdAt(30); b.media.cancelHold(); b.s.state = 1; jest.advanceTimersByTime(3000)
    expect(b.s.state).toBe(1)
  })
})
