// Practice: Space on a music clip card loops, pauses or resumes it like a
// YouTube clip card, instead of starting the clip again.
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

function fixture({ state = 1, music = true } = {}) {
  const calls = []
  const item = { id: 'card', manual: true }
  const player = { getPlayerState: () => state, playVideo: () => calls.push('play') }
  const context = {
    window: { _practiceCards: [item], _practiceIdx: 0, _appSettings: {}, ytPlayer: player,
      _practicePlaybackCard: null, _practicePlayPending: null, _practiceClipTimer: null },
    _practiceSessionTimeout: { ensure: () => true },
    _pracRec: null, _pracRecKey: () => 'k',
    _pracRecLoopSeek: () => calls.push('loop-seek'),
    _canSpeakSilentCard: () => false, spotifyClips: () => [],
    _isMusicVideoCard: () => music, _isMusicLocalCard: () => false, _isClipCard: () => false, _isManualItem: () => true, _cardHasVideoLink: () => true,
    _playPracticeManualVideo: () => calls.push('restart'),
    _newPracticeVideoRequest: () => { calls.push('pause'); return 7 },
    _practiceVideoCues: { beginPlayback: token => calls.push('begin:' + token) },
    playPracticeClip: () => calls.push('play-clip'),
    _renderPracticeCard: () => calls.push('render'),
    _practiceClipsInOrder: () => [],
    $: () => ({ 0: null, trigger: () => calls.push('media-link') }),
  }
  vm.createContext(context)
  vm.runInContext(slice('function _togglePracticePlayback()', "$(document).on('keydown', function (e) {"), context)
  return { context, calls, item, window: context.window }
}

describe('Space on a music clip in Practice', () => {
  test('given the clip is playing, when Space is pressed, then it pauses', () => {
    const h = fixture({ state: 1 })
    h.window._practicePlaybackCard = h.item
    h.context._togglePracticePlayback()
    expect(h.calls).toEqual(['pause'])
    expect(h.window._practicePlayPending).toBe(null)
  })

  test('given this clip is paused with its clip timer, when Space is pressed, then it resumes without restarting', () => {
    const h = fixture({ state: 2 })
    h.window._practicePlaybackCard = h.item
    h.window._practiceClipTimer = 3
    h.context._togglePracticePlayback()
    expect(h.calls).toEqual(['pause', 'begin:7', 'play'])
  })

  test('given the clip is not started, when Space is pressed, then it plays the clip', () => {
    const h = fixture({ state: 5 })
    h.context._togglePracticePlayback()
    expect(h.calls).toEqual(['play-clip'])
  })

  test('given a loop on this clip, when Space is pressed, then it goes back to the loop start', () => {
    const h = fixture({ state: 1 })
    h.context._pracRec = { loop: true, key: 'k' }
    h.context._togglePracticePlayback()
    expect(h.calls).toEqual(['loop-seek'])
  })

  test('given a loading clip, when Space is pressed, then the load is cancelled', () => {
    const h = fixture({ state: -1 })
    h.window._practicePlayPending = {}
    h.context._togglePracticePlayback()
    expect(h.calls).toEqual(['pause'])
  })

  test('given a plain manual card with a video, then the old path is kept', () => {
    const h = fixture({ state: 5, music: false })
    h.context._togglePracticePlayback()
    expect(h.calls).toEqual(['media-link'])
  })

  test('the linked media button on a music clip toggles the same way', () => {
    const button = slice("$btn.on('click', async (ev) => {", '$p.find(\'.practice-nav .practice-play\').after($btn)')
    expect(button).toMatch(/if \(_isMusicVideoCard\(it\)\) _togglePracticePlayback\(\)\s*else _playPracticeManualVideo\(it\)/)
  })
})
