/** @jest-environment jsdom */
import fs from 'fs'
import path from 'path'
import { createNotationPanel, loadNotationLibrary } from './notation-panel.js'
import { playedBars, positionAt, noteOnsets, landingBeat } from './clip-notation.js'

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
  const want = landingBeat(noteOnsets(xml), positionAt(s.card.notation.timing, playedBars(xml), 11).cursorBeat)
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

const other = fs.readFileSync(path.join(__dirname, 'fixtures/notation/pickup.musicxml'), 'utf8')
const cardOf = (x) => ({ notation: { xml: x, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } } })

test('A, B, A, B builds one renderer per score and reuses them', async () => {
  const s = setup()
  for (const x of [xml, other, xml, other]) { s.panel.show(cardOf(x)); await flush() }
  expect(s.makeRenderer).toHaveBeenCalledTimes(2)
  const hosts = s.el.querySelectorAll('.notation-score-inner')
  expect(hosts.length).toBe(2)
  expect(Array.from(hosts).filter((h) => !h.hidden).length).toBe(1)
})

test('a second show during a load does not start another render', async () => {
  let release
  const gate = new Promise((r) => { release = r })
  const renderer = { loadDetail: jest.fn(() => gate), showCursorAtBeat: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
  const s = setup({ renderer })
  s.panel.show(cardOf(xml)); await flush()
  s.panel.show(cardOf(xml)); await flush()
  expect(s.makeRenderer).toHaveBeenCalledTimes(1)
  expect(renderer.loadDetail).toHaveBeenCalledTimes(1)
  release(); await flush()
})

test('only the last 3 scores keep a renderer; an evicted one has its container removed', async () => {
  const s = setup()
  const xs = [xml, other, xml + '<!--a-->', xml + '<!--b-->']
  for (const x of xs) { s.panel.show(cardOf(x)); await flush() }
  expect(s.el.querySelectorAll('.notation-score-inner').length).toBe(3)
})

test('tick walks the cursor only when the landing note changes', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  s.time.t = 10.1; s.panel.tick()
  s.time.t = 10.4; s.panel.tick()
  s.time.t = 10.9; s.panel.tick()
  expect(s.r.showCursorAtBeat).toHaveBeenCalledTimes(1)
  s.time.t = 12.1; s.panel.tick()
  expect(s.r.showCursorAtBeat).toHaveBeenCalledTimes(2)
  expect(s.r.showCursorAtBeat).toHaveBeenLastCalledWith(4)
})

test('tempo outside 20-300 is refused and the field is restored', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  const tempo = s.el.querySelector('.notation-tempo')
  for (const bad of ['10', '301', 'abc']) {
    tempo.value = bad; tempo.dispatchEvent(new Event('change'))
    expect(tempo.value).toBe('120')
  }
  expect(s.onTimingChange).not.toHaveBeenCalled()
  tempo.value = '300'; tempo.dispatchEvent(new Event('change'))
  expect(s.onTimingChange).toHaveBeenCalledWith(expect.objectContaining({ bpm: 300 }))
})

test('controls and tick do nothing, without throwing, when video time is unavailable', async () => {
  const el = document.createElement('div')
  const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorAtBeat: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
  const onTimingChange = jest.fn()
  const panel = createNotationPanel(el, {
    getVideoTime: () => { throw new Error('player not ready') }, onTimingChange,
    loadLibrary: () => Promise.resolve(), makeRenderer: () => r,
  })
  panel.show(cardOf(xml)); await flush()
  expect(() => {
    el.querySelector('.notation-bar1').click()
    el.querySelector('.notation-tap').click()
    panel.tapBar(); panel.tick()
  }).not.toThrow()
  el.querySelector('.notation-nudge-fwd').click()
  expect(onTimingChange).toHaveBeenCalledTimes(1)
  expect(onTimingChange.mock.calls[0][0].anchor).toBeCloseTo(10.05)
})

function widthSetup(gate) {
  const r = { loadDetail: jest.fn(() => gate || Promise.resolve()), showCursorAtBeat: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
  const el = document.createElement('div')
  const panel = createNotationPanel(el, {
    getVideoTime: () => 0, onTimingChange: jest.fn(), loadLibrary: () => Promise.resolve(), makeRenderer: () => r,
  })
  const w = { v: 0 }
  Object.defineProperty(el.querySelector('.notation-score'), 'clientWidth', { get: () => w.v })
  return { r, el, panel, w }
}

test('hide() during a load, then show again after it finished, lays the score out once', async () => {
  let release
  const s = widthSetup(new Promise((r) => { release = r }))
  const c = cardOf(xml)
  s.panel.show(c); await flush()
  s.panel.hide(); release(); await flush()
  expect(s.r.applyResponsiveZoom).toHaveBeenCalledTimes(1)
  s.w.v = 500
  s.panel.show(c); await flush()
  expect(s.r.applyResponsiveZoom).toHaveBeenCalledTimes(2)
  expect(s.r.applyResponsiveZoom).toHaveBeenLastCalledWith(500)
  s.panel.show(c); await flush()
  expect(s.r.applyResponsiveZoom).toHaveBeenCalledTimes(2)
})

test('a cached score shown again at the same width is not laid out again; a new width is', async () => {
  const s = widthSetup(); s.w.v = 400
  const a = cardOf(xml)
  s.panel.show(a); await flush()
  expect(s.r.applyResponsiveZoom).toHaveBeenCalledTimes(1)
  s.panel.show(cardOf(other)); await flush()
  const afterB = s.r.applyResponsiveZoom.mock.calls.length
  s.panel.show(a); await flush()
  expect(s.r.applyResponsiveZoom).toHaveBeenCalledTimes(afterB)
  s.w.v = 600
  s.panel.show(cardOf(other)); await flush(); s.panel.show(a); await flush()
  expect(s.r.applyResponsiveZoom).toHaveBeenLastCalledWith(600)
})

test('a score tempo outside 20-300 falls back to 90', async () => {
  const fast = xml.replace('<measure number="1">', '<measure number="1"><direction><sound tempo="999"/></direction>')
  const c = { notation: { xml: fast, source: 'import', timing: {} } }
  const s = setup({ card: c }); s.panel.show(c); await flush()
  expect(s.el.querySelector('.notation-tempo').value).toBe('90')
})

test('a stored bpm outside 20-300 falls back to the score tempo or 90', async () => {
  for (const bad of [5, 999, NaN, 'x']) {
    const c = { notation: { xml, source: 'import', timing: { anchor: 1, bpm: bad, marks: [] } } }
    const s = setup({ card: c }); s.panel.show(c); await flush()
    s.el.querySelector('.notation-bar1').click()
    const bpm = s.onTimingChange.mock.calls[0][0].bpm
    expect(bpm).toBeGreaterThanOrEqual(20); expect(bpm).toBeLessThanOrEqual(300)
  }
})
