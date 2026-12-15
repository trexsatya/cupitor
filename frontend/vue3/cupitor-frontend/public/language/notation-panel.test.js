/** @jest-environment jsdom */
import fs from 'fs'
import path from 'path'
import { createNotationPanel, loadNotationLibrary } from './notation-panel.js'
import { playedBars, positionAt } from './clip-notation.js'

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/notation/simple-4-4.musicxml'), 'utf8')
const flush = () => new Promise((r) => setTimeout(r, 0))

function setup({ loadLibrary, renderer, time = { t: 0 }, card } = {}) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const r = renderer || {
    loadDetail: jest.fn().mockResolvedValue(),
    showCursorAtBeat: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(),
  }
  const makeRenderer = jest.fn(() => r)
  const onTimingChange = jest.fn()
  const panel = createNotationPanel(el, {
    getVideoTime: () => time.t, seekVideo: jest.fn(), onTimingChange,
    loadLibrary: loadLibrary || (() => Promise.resolve()), makeRenderer,
  })
  const c = card || { notation: { xml, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } } }
  return { el, r, panel, makeRenderer, onTimingChange, time, card: c }
}
const click = (el, sel) => el.querySelector(sel).click()

test('show loads the score as musicxml', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  expect(s.r.loadDetail).toHaveBeenCalledWith({ format: 'musicxml', source: xml, meta: {} })
  expect(s.r.applyResponsiveZoom).toHaveBeenCalled()
})

test('tick moves the cursor to the mapped beat and hides it before bar 1', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  s.time.t = 5; s.panel.tick()
  expect(s.r.hideCursor).toHaveBeenCalled()
  expect(s.r.showCursorAtBeat).not.toHaveBeenCalled()
  s.time.t = 11
  s.panel.tick()
  const want = positionAt(s.card.notation.timing, playedBars(xml), 11).cursorBeat
  expect(s.r.showCursorAtBeat).toHaveBeenCalledWith(want)
})

test('Bar 1 starts here sets the anchor to the video time', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  s.time.t = 42.5; click(s.el, '.notation-bar1')
  expect(s.onTimingChange).toHaveBeenCalledWith(expect.objectContaining({ anchor: 42.5, bpm: 120 }))
  expect(s.card.notation.timing.anchor).toBe(42.5)
})

test('nudges, tap bar and clear marks report timing', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  click(s.el, '.notation-nudge-fwd')
  expect(s.onTimingChange.mock.calls[0][0].anchor).toBeCloseTo(10.05)
  click(s.el, '.notation-nudge-back')
  expect(s.onTimingChange.mock.calls[1][0].anchor).toBeCloseTo(10)
  s.time.t = 18.2; s.panel.tapBar()
  const withMark = s.onTimingChange.mock.calls[2][0]
  expect(withMark.marks.length).toBe(1)
  click(s.el, '.notation-clear')
  expect(s.onTimingChange.mock.calls[3][0].marks).toEqual([])
})

test('tempo field starts from the score or 90 and saves changes', async () => {
  const s = setup({ card: { notation: { xml, source: 'import', timing: {} } } })
  s.panel.show(s.card); await flush()
  const tempo = s.el.querySelector('.notation-tempo')
  expect(Number(tempo.value)).toBeGreaterThan(0)
  tempo.value = '100'; tempo.dispatchEvent(new Event('change'))
  expect(s.onTimingChange).toHaveBeenCalledWith(expect.objectContaining({ bpm: 100 }))
})

test('a library that fails to load shows a message and Retry', async () => {
  let ok = false
  const loadLibrary = jest.fn(() => (ok ? Promise.resolve() : Promise.reject(new Error('x'))))
  const s = setup({ loadLibrary }); s.panel.show(s.card); await flush()
  expect(s.el.textContent).toContain("Couldn't load the sheet music viewer. Check your connection.")
  const retry = s.el.querySelector('.notation-retry')
  expect(retry.hidden).toBe(false)
  ok = true; retry.click(); await flush()
  expect(s.r.loadDetail).toHaveBeenCalled()
  expect(s.el.querySelector('.notation-msg').hidden).toBe(true)
})

test('a score that fails to render shows a message and does not throw', async () => {
  const renderer = {
    loadDetail: jest.fn().mockRejectedValue(new Error('bad')),
    showCursorAtBeat: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(),
  }
  const s = setup({ renderer }); s.panel.show(s.card); await flush()
  expect(s.el.textContent).toContain("This score couldn't be shown.")
  expect(() => s.panel.tick()).not.toThrow()
  expect(s.el.querySelector('.notation-controls').hidden).toBe(false)
})

test('a card without notation shows the empty state with a sources container', () => {
  const s = setup({ card: {} }); s.panel.show(s.card)
  expect(s.el.textContent).toContain('No notation yet')
  expect(s.el.querySelector('.notation-sources')).not.toBeNull()
  expect(s.el.querySelector('.notation-controls').hidden).toBe(true)
  expect(s.makeRenderer).not.toHaveBeenCalled()
})

test('showing the same score again does not build a second renderer', async () => {
  const s = setup(); s.panel.show(s.card); await flush(); s.panel.show(s.card); await flush()
  expect(s.makeRenderer).toHaveBeenCalledTimes(1)
})

test('loadNotationLibrary injects the script once and resets after a failure', async () => {
  const win = { document: document.implementation.createHTMLDocument('x') }
  const first = loadNotationLibrary(win)
  const again = loadNotationLibrary(win)
  const scripts = win.document.head.querySelectorAll('script')
  expect(scripts.length).toBe(1)
  expect(scripts[0].src).toContain('/vendor/opensheetmusicdisplay.min.js')
  scripts[0].onerror()
  await expect(first).rejects.toThrow(); await expect(again).rejects.toThrow()
  const retry = loadNotationLibrary(win)
  expect(win.document.head.querySelectorAll('script').length).toBe(2)
  win.opensheetmusicdisplay = {}
  win.document.head.querySelectorAll('script')[1].onload()
  await expect(retry).resolves.toBeUndefined()
})
