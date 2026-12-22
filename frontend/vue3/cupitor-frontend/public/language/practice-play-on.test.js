// Practice: a line's timestamp plays on to the end of the card's clip, and the
// speakover "continue" button plays on from the last take's mark.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')

function slice(from, to) {
  const begin = source.indexOf(from)
  const end = source.indexOf(to, begin + 1)
  if (begin < 0 || end < begin) throw new Error('Missing code: ' + from)
  return source.slice(begin, end)
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

describe('Practice timestamp', () => {
  function fixture() {
    const slices = [], watches = []
    const item = { id: 'vid' }
    const attempt = {
      wait: p => p, request() {}, active: () => true, preparePlayer() {}, releaseMute() {}, dispose() {},
    }
    const context = {
      window: { _practiceIdx: 0, _practiceCards: [item], _appSettings: {}, ytPlayer: { playVideo() {} } },
      _pracRec: null, _pracRecLocal: () => false, _isMusicLocalCard: () => false, _isClipCard: () => false,
      _practiceSessionTimeout: { ensure() {} },
      spotifyClips: () => [], _canSpeakSilentCard: () => false, _isMusicVideoCard: () => false,
      _newPracticeVideoRequest: () => 1,
      _practiceVideoCues: { isCurrent: () => true, beginPlayback: () => true },
      _playerLifecycle: { now: () => 0, isForeground: () => true },
      createRecordingVideoAttempt: () => attempt,
      _practiceSeekAttempt: null,
      _practiceClipRange: async () => ({ start: 10, stop: 30 }),
      padPracticeClip: ({ start, stop }, { before, after }) => ({ start: Math.max(0, start - before), stop: stop + after }),
      _practicePadding: () => ({ before: 0.5, after: 0.5 }),
      _pracRecClipEnd: stop => stop,
      playMediaSlice: async (id, start, end) => { slices.push([start, end]) },
      _practiceVideoRate: () => 1, _updatePracticeSpeedBtn() {},
      _watchPracticeClipEnd: (end, token, opts) => watches.push([end, opts.start]),
      _cpBuildToast() {}, console,
    }
    vm.createContext(context)
    vm.runInContext(slice('function _pracRecSetClip(', '// ─── Shadowing takes in Practice'), context)
    return { context, slices, watches }
  }

  test('given a clip of 10–30s, when a line at 15–18s is clicked, then it plays from 15s to the clip end', async () => {
    const h = fixture()
    await h.context.playPracticeClip(null, { from: { start: 15, stop: 18 } })
    expect(h.slices).toEqual([[14.5, 30.5]])
    expect(h.watches).toEqual([[30.5, 14.5]])
  })

  test('given speakover is open, when a line is clicked, then the takes keep the clip start as their base', async () => {
    const h = fixture()
    h.context._pracRec = { key: 'k', takes: [], token: 0, phase: 'idle' }
    h.context._pracRecKey = () => 'k'
    h.context._renderPracticeRecBar = () => {}
    await h.context.playPracticeClip(null, { from: { start: 15, stop: 18 } })
    expect(h.context._pracRec.clipStart).toBe(9.5)
    expect(h.context._pracRec.clipStop).toBe(30.5)
  })

  test('the Practice line timestamp asks to play on from its line', () => {
    const render = slice('function _practiceRenderLines(', '\n}\n')
    expect(render).toMatch(/playPracticeClip\(null, \{ from: range \}\)/)
  })
})

describe('Speakover: continue after the last take', () => {
  function fixture() {
    const calls = []
    let position = 0, tick = () => {}
    const state = {
      item: {}, key: 'k', phase: 'idle', loop: false, clipStart: 10, clipStop: 30,
      takes: [{ t1: 12, url: 'a', ms: 900 }, { t1: 20, url: 'b', ms: 1200 }],
      kept: new Set(), token: 0, timer: null, watchPos: null, awaiting: null, passedMark: null, audio: null,
    }
    const context = {
      _pracRec: state, _pracRecLocal: () => false,
      window: { _practiceActive: true, _practiceMinimized: false, _appSettings: {} },
      _practiceSessionTimeout: { ensure() {} },
      _pracRecTakeOverPlayhead: () => calls.push(['takeover']),
      _pracRecRefreshClip: async () => {},
      spotifyClips: () => [], spotifyPlayer: {}, clipPartJump: require('./music-clip.js').clipPartJump,
      seekToYoutubeTime: async t => { calls.push(['seek', t]); position = t - 0.05 },
      _pracRecNow: () => position,
      _pracRecPlayVideo: () => calls.push(['play']),
      _pracRecPauseVideo: () => calls.push(['pause']),
      _pracRecPlayTake: (st, tk) => calls.push(['take', tk.t1]),
      _practiceSpeakOverShown: () => true,
      isYoutubeAdPlaying: () => false,
      _takeDueForPass: null, _pracRecClipEnd: stop => stop,
      _TAKE_MAX_STEP: 2, _TAKE_SAME_SPOT: 0.25,
      _renderPracticeRecBar() {},
      setInterval: cb => { tick = cb; return 1 }, clearInterval() {}, Math, Number,
    }
    const rec = require('./practice-rec.js')
    context._takeDueForPass = rec.takeDueForPass
    context._pracRecLastMark = rec.lastTakeMark
    vm.createContext(context)
    vm.runInContext(slice('function _pracRecContinue()', '\nfunction ') + '\n' +
      slice('function _pracRecWatch()', '// Rewind to the take before'), context)
    return { context, state, calls, tick: () => tick(), at: t => { position = t } }
  }

  test('given takes at 12s and 20s, when Continue is pressed, then it plays on from 20s without sounding either take', async () => {
    const h = fixture()
    h.context._pracRecContinue()
    await flush()
    expect(h.calls).toContainEqual(['seek', 20])
    expect(h.calls[h.calls.length - 1]).toEqual(['play'])
    // The seek lands a hair before the mark, then playback crosses it.
    h.tick()
    h.at(20.1); h.tick()
    h.at(21); h.tick()
    expect(h.calls.filter(c => c[0] === 'take')).toEqual([])
  })

  test('given Continue was used, when the clip is rewound and played again, then the takes sound once more', async () => {
    const h = fixture()
    h.context._pracRecContinue()
    await flush()
    h.at(20.1); h.tick()
    h.at(11.9); h.tick() // rewind
    h.at(12.1); h.tick()
    expect(h.calls.filter(c => c[0] === 'take')).toEqual([['take', 12]])
  })
})

describe('lastTakeMark', () => {
  const { lastTakeMark } = require('./practice-rec.js')
  test('is the latest mark, or null without takes', () => {
    expect(lastTakeMark([{ t1: 20 }, { t1: 12 }])).toBe(20)
    expect(lastTakeMark([])).toBe(null)
    expect(lastTakeMark([{ t1: 'x' }])).toBe(null)
  })
})
