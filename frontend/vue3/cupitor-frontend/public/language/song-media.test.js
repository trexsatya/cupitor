import { createSongMedia } from './song-media.js'

function fakeElement(over = {}) {
  return {
    currentTime: 0, duration: NaN, muted: false,
    play: jest.fn(() => Promise.resolve()), pause: jest.fn(),
    ...over,
  }
}
function fakeYoutube(over = {}) {
  const p = {
    t: 0, muted: false, dur: 100,
    getCurrentTime: () => p.t, seekTo: jest.fn((t) => { p.t = t }),
    playVideo: jest.fn(), pauseVideo: jest.fn(),
    getDuration: () => p.dur,
    mute: jest.fn(() => { p.muted = true }), unMute: jest.fn(() => { p.muted = false }),
    isMuted: () => p.muted,
    ...over,
  }
  return p
}

describe('local element', () => {
  test('kind, time and seek round-trip', () => {
    const el = fakeElement()
    const m = createSongMedia({ element: () => el })
    expect(m.kind).toBe('local')
    m.seek(12.5)
    expect(el.currentTime).toBe(12.5)
    expect(m.time()).toBe(12.5)
  })
  test('play and pause reach the element', () => {
    const el = fakeElement()
    const m = createSongMedia({ element: () => el })
    m.play(); m.pause()
    expect(el.play).toHaveBeenCalled()
    expect(el.pause).toHaveBeenCalled()
  })
  test('a rejected play() does not throw', async () => {
    const el = fakeElement({ play: () => Promise.reject(new Error('x')) })
    const m = createSongMedia({ element: () => el })
    expect(() => m.play()).not.toThrow()
    await Promise.resolve()
  })
  test('duration is null for NaN and Infinity, a number otherwise', () => {
    const el = fakeElement()
    const m = createSongMedia({ element: () => el })
    expect(m.duration()).toBeNull()
    el.duration = Infinity
    expect(m.duration()).toBeNull()
    el.duration = 183.2
    expect(m.duration()).toBe(183.2)
  })
  test('two holds and one release stay muted; both releases unmute', () => {
    const el = fakeElement()
    const m = createSongMedia({ element: () => el })
    const a = m.holdMute(); const b = m.holdMute()
    expect(el.muted).toBe(true)
    a()
    expect(el.muted).toBe(true)
    b()
    expect(el.muted).toBe(false)
  })
  test('a release function works once', () => {
    const el = fakeElement()
    const m = createSongMedia({ element: () => el })
    const a = m.holdMute(); const b = m.holdMute()
    a(); a()
    expect(el.muted).toBe(true)
    b()
    expect(el.muted).toBe(false)
  })
  test('an element muted before the hold stays muted after release', () => {
    const el = fakeElement({ muted: true })
    const m = createSongMedia({ element: () => el })
    const r = m.holdMute()
    r()
    expect(el.muted).toBe(true)
  })
  test('holds are shared across interface objects over the same element', () => {
    const el = fakeElement()
    const a = createSongMedia({ element: () => el }).holdMute()
    const b = createSongMedia({ element: () => el }).holdMute()
    a()
    expect(el.muted).toBe(true)
    b()
    expect(el.muted).toBe(false)
  })
  test('a missing element is harmless', () => {
    const m = createSongMedia({ element: () => null })
    expect(m.time()).toBe(0)
    expect(m.duration()).toBeNull()
    expect(() => { m.seek(1); m.play(); m.pause(); m.holdMute()() }).not.toThrow()
  })
})

describe('youtube player', () => {
  test('kind, time and seek round-trip', () => {
    const p = fakeYoutube()
    const m = createSongMedia({ youtube: () => p })
    expect(m.kind).toBe('youtube')
    m.seek(7)
    expect(p.seekTo).toHaveBeenCalledWith(7, true)
    expect(m.time()).toBe(7)
  })
  test('play, pause and duration', () => {
    const p = fakeYoutube()
    const m = createSongMedia({ youtube: () => p })
    m.play(); m.pause()
    expect(p.playVideo).toHaveBeenCalled()
    expect(p.pauseVideo).toHaveBeenCalled()
    expect(m.duration()).toBe(100)
    p.dur = NaN
    expect(m.duration()).toBeNull()
  })
  test('mute goes through the shared YouTube holds', () => {
    const p = fakeYoutube()
    const m = createSongMedia({ youtube: () => p })
    const a = m.holdMute(); const b = m.holdMute()
    expect(p.muted).toBe(true)
    a()
    expect(p.muted).toBe(true)
    b()
    expect(p.unMute).toHaveBeenCalled()
  })
  test('a player that throws is harmless for seek and pause', () => {
    const p = fakeYoutube({ seekTo: () => { throw new Error('x') }, pauseVideo: () => { throw new Error('x') } })
    const m = createSongMedia({ youtube: () => p })
    expect(() => { m.seek(1); m.pause() }).not.toThrow()
  })
})

describe('playing()', () => {
  test('local is true only while not paused and not ended', () => {
    const m = (o) => createSongMedia({ element: () => fakeElement(o) })
    expect(m({ paused: false, ended: false }).playing()).toBe(true)
    expect(m({ paused: true, ended: false }).playing()).toBe(false)
    expect(m({ paused: false, ended: true }).playing()).toBe(false)
    expect(createSongMedia({ element: () => null }).playing()).toBe(false)
  })
  test('youtube is true only in state 1 and false when the call throws', () => {
    const m = (st) => createSongMedia({ youtube: () => fakeYoutube({ getPlayerState: typeof st === 'function' ? st : () => st }) })
    expect(m(1).playing()).toBe(true)
    expect(m(2).playing()).toBe(false)
    expect(m(0).playing()).toBe(false)
    expect(m(() => { throw new Error('x') }).playing()).toBe(false)
  })
})

describe('rate()', () => {
  test('local reads playbackRate, 1 when missing or bad', () => {
    const m = (o) => createSongMedia({ element: () => fakeElement(o) })
    expect(m({ playbackRate: 0.5 }).rate()).toBe(0.5)
    expect(m({}).rate()).toBe(1)
    expect(m({ playbackRate: 0 }).rate()).toBe(1)
    expect(createSongMedia({ element: () => null }).rate()).toBe(1)
  })
  test('youtube reads getPlaybackRate, 1 when missing or throwing', () => {
    expect(createSongMedia({ youtube: () => fakeYoutube({ getPlaybackRate: () => 1.5 }) }).rate()).toBe(1.5)
    expect(createSongMedia({ youtube: () => fakeYoutube() }).rate()).toBe(1)
    expect(createSongMedia({ youtube: () => fakeYoutube({ getPlaybackRate: () => { throw new Error('x') } }) }).rate()).toBe(1)
  })
})
