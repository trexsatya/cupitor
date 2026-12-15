// Tap mode belongs to the main player. Opening Practice or playing a
// playlist ends it, so Space goes to the study view and not to a tap.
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
  const ctx = new Function('window', '_tapStop', '_tapMessage', 'state',
    'let _tap = state.tap;\n' +
    slice('// Space taps only while tap mode is on', "window.addEventListener('keydown'") +
    slice('// Opening a study view ends tap mode', '\n}\n') + '\n}\n' +
    '; return { _tapSpace, _endTapModeForStudy, tap: () => _tap }')
  const state = { tap: { link: 'v' } }
  const win = {}
  const fns = ctx(win, () => calls.push('stop'), m => calls.push(m), state)
  return { ...fns, win, calls }
}
const space = { key: ' ', target: { id: 'x', tagName: 'DIV' } }

test('given tap mode on the main page, then Space taps', () => {
  expect(load()._tapSpace(space)).toBe(true)
})
test('given Practice is open, then Space does not tap', () => {
  const h = load(); h.win._practiceActive = true
  expect(h._tapSpace(space)).toBe(false)
})
test('given a playlist is playing, then Space does not tap', () => {
  const h = load(); h.win._playingRecording = true
  expect(h._tapSpace(space)).toBe(false)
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
