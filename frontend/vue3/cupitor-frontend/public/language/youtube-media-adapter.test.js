import { createYoutubeMediaAdapter } from './youtube-media-adapter.js'

describe('holdAt', () => {
  const make = state => {
    const s = { state, time: 0, pauses: 0 }
    const player = { getPlayerState: () => s.state, getCurrentTime: () => s.time, seekTo: t => { s.time = t },
      pauseVideo: () => { s.pauses++; if (s.state === 1) s.state = 2 }, playVideo: () => { s.state = 1 } }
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
    media.holdAt(30); s.state = 1; jest.advanceTimersByTime(200)
    expect(s.state).toBe(2)
    s.state = 1; jest.advanceTimersByTime(3000)
    expect(s.state).toBe(1)
  })
  test('play or cancelHold ends the watch', () => {
    const a = make(5); a.media.holdAt(30); a.media.play(); jest.advanceTimersByTime(3000)
    expect(a.s.state).toBe(1)
    const b = make(5); b.media.holdAt(30); b.media.cancelHold(); b.s.state = 1; jest.advanceTimersByTime(3000)
    expect(b.s.state).toBe(1)
  })
})
