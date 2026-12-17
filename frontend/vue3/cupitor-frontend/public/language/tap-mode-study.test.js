// Tap mode belongs to the main player. Opening Practice or playing a
// playlist ends it. Space belongs to the song only while its player is on top.
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
const slice = (from, to) => {
  const begin = source.indexOf(from)
  const end = source.indexOf(to, begin + 1)
  if (begin < 0 || end < begin) throw new Error('Missing code: ' + from)
  return source.slice(begin, end)
}

function load() {
  const calls = []
  const ctx = new Function('window', '_tapStop', '_tapMessage', 'state', '$', '_songNotationHere',
    'let _tap = state.tap;\n' +
    slice('function _songSpace', "// A pause or a seek does not tick") +
    slice('// Opening a study view ends tap mode', '\n}\n') + '\n}\n' +
    '; return { _songSpace, _endTapModeForStudy, tap: () => _tap }')
  const state = { tap: { link: 'v' }, dialogs: 0, player: true }
  const win = {}
  const fns = ctx(win, () => calls.push('stop'), m => calls.push(m), state, () => ({ length: state.dialogs }), () => state.player)
  return { ...fns, win, calls, state }
}
const on = selector => ({ closest: list => (list.split(',').includes(selector) ? {} : null) })
const space = { key: ' ', target: on('div') }

test('given the song player is on top, then Space is for the song', () => {
  expect(load()._songSpace(space)).toBe(true)
})
test('given no song player, a dialog, Practice or a playlist on top, then Space is not for the song', () => {
  const none = load(); none.state.player = false
  expect(none._songSpace(space)).toBe(false)
  const dialog = load(); dialog.state.dialogs = 1
  expect(dialog._songSpace(space)).toBe(false)
  const practice = load(); practice.win._practiceActive = true
  expect(practice._songSpace(space)).toBe(false)
  practice.win._practiceMinimized = true
  expect(practice._songSpace(space)).toBe(true)
  const playlist = load(); playlist.win._playingRecording = true
  expect(playlist._songSpace(space)).toBe(false)
  playlist.win._recPlayMinimized = true
  expect(playlist._songSpace(space)).toBe(true)
})
test('given a text box, button or list has the focus, or a modifier is held, then Space is left alone', () => {
  const h = load()
  for (const el of ['button', 'select', 'textarea', 'input:not([type="range"])']) expect(h._songSpace({ key: ' ', target: on(el) })).toBe(false)
  expect(h._songSpace({ ...space, ctrlKey: true })).toBe(false)
  expect(h._songSpace({ ...space, isComposing: true })).toBe(false)
})
test('given tap mode, when a study view opens, then tap mode ends and says nothing was saved', () => {
  const h = load()
  h._endTapModeForStudy()
  expect(h.calls).toEqual(['stop', 'Tap mode ended. Nothing was saved.'])
})
test('Practice and playlist playback both end tap mode', () => {
  expect(slice('window._practiceActive = true', '_setOpenView(')).toMatch(/_endTapModeForStudy\(\)/)
  expect(slice('window._playingRecording = true', '_setOpenView(')).toMatch(/_endTapModeForStudy\(\)/)
})
