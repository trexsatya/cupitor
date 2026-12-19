// The chord edit bar: open for the song shown, closed for another song or
// where the song can't be edited, and replaced by the tap panel in tap mode.
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
const begin = source.indexOf('let _chordEditOpenFor = null')
const end = source.indexOf('function _refreshChordEditRow')
if (begin < 0 || end < begin) throw new Error('Missing chord edit bar code')

function load() {
  const state = { here: true, link: 'a', self: true, readOnly: false, tap: null }
  const el = { toggle: {}, bar: {} }
  const wrap = target => ({
    prop(k, v) { target[k] = v; return this }, attr(k, v) { target[k] = v; return this }, trigger() { return this }
  })
  const $ = sel => wrap(sel === '#chordEditToggle' ? el.toggle : el.bar)
  $.document = null
  const on = () => {}
  $.fn = {}
  const api = new Function('$', '_songNotationHere', '_songLink', '_dsHasSelf', '_isReadOnlyLink', 'state', 'document',
    'let _tap = null\n' + 'Object.defineProperty(state, "tapOn", { set(v) { _tap = v } })\n' +
    source.slice(begin, end).replace(/^\$\(document\)\.on.*$/gm, '').replace(/^document\.addEventListener.*$/gm, '') +
    '\n return { toggle: _setChordEditOpen, render: _renderChordEditBar }')
  const fns = api($, () => state.here, () => state.link, () => state.self, () => state.readOnly, state, {})
  return { ...fns, state, el }
}

test('given an editable song, when Edit chords opens, then the bar shows and the toggle is expanded', () => {
  const t = load()
  t.toggle(true)
  expect(t.el.bar.hidden).toBe(false)
  expect(t.el.toggle['aria-expanded']).toBe('true')
  expect(t.el.toggle.hidden).toBe(false)
})
test('given the bar is open, when another song is shown, then it closes', () => {
  const t = load()
  t.toggle(true)
  t.state.link = 'b'
  t.render()
  expect(t.el.bar.hidden).toBe(true)
  expect(t.el.toggle['aria-expanded']).toBe('false')
  t.state.link = 'a'
  t.render()
  expect(t.el.bar.hidden).toBe(true)
})
test('given a read-only song or a guest, then Edit chords is not offered and cannot open', () => {
  const t = load()
  t.state.readOnly = true
  t.toggle(true)
  expect(t.el.toggle.hidden).toBe(true)
  expect(t.el.bar.hidden).toBe(true)
  t.state.readOnly = false; t.state.self = false
  t.toggle(true)
  expect(t.el.toggle.hidden).toBe(true)
})
test('given tap mode, then the bar is replaced by the tap panel and comes back after', () => {
  const t = load()
  t.toggle(true)
  t.state.tapOn = {}
  t.render()
  expect(t.el.bar.hidden).toBe(true)
  expect(t.el.toggle.disabled).toBe(true)
  t.state.tapOn = null
  t.render()
  expect(t.el.bar.hidden).toBe(false)
  expect(t.el.toggle.disabled).toBe(false)
})
