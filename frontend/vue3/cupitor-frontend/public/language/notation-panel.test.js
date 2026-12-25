/** @jest-environment jsdom */
import fs from 'fs'
import path from 'path'
import { createNotationPanel, loadNotationLibrary, loadToneLibrary } from './notation-panel.js'
import { downbeatAlignment } from '../music-metronome.js'
import { playedBars, positionAt, noteOnsets, landingBeat, beatStep } from './clip-notation.js'

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/notation/simple-4-4.musicxml'), 'utf8')
const flush = () => new Promise((r) => setTimeout(r, 0))

function setup({ loadLibrary, renderer, time = { t: 0 }, card } = {}) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const r = renderer || {
    loadDetail: jest.fn().mockResolvedValue(),
    showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(),
  }
  const makeRenderer = jest.fn(() => r)
  const onTimingChange = jest.fn()
  const panel = createNotationPanel(el, {
    getVideoTime: () => time.t, seekVideo: jest.fn(), onTimingChange, isVideoPlaying: () => !!time.playing,
    loadLibrary: loadLibrary || (() => Promise.resolve()), makeRenderer, loadTone: () => Promise.resolve(),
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
  expect(s.r.showCursorBetween).not.toHaveBeenCalled()
  s.time.t = 11
  s.panel.tick()
  // Bar 1 holds one whole note: at 0:11 (120 bpm) the cursor is on beat 3, past the note.
  const pos = positionAt(s.card.notation.timing, playedBars(xml), 11)
  expect(landingBeat(noteOnsets(xml), pos.cursorBeat)).toBe(0)
  expect(beatStep(playedBars(xml), pos)).toBe(2)
  expect(s.r.showCursorBetween).toHaveBeenCalledWith(2)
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
  click(s.el, '.notation-sync-toggle')
  s.time.t = 18.2; s.panel.tapBar()
  const withMark = s.onTimingChange.mock.calls[2][0]
  expect(withMark.marks.length).toBe(1)
  click(s.el, '.notation-clear')
  expect(s.onTimingChange.mock.calls[3][0].marks).toEqual([])
})

describe('Sync here', () => {
  // Bar 1 at 10 s, 120 beats a minute: bar 2 at 12 s, bar 3 at 14 s.
  const q = (s, c) => s.el.querySelector(c)
  const type = (input, v) => { input.value = v; input.dispatchEvent(new Event('input')) }
  const key = (input, k) => input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  const last = (s) => s.onTimingChange.mock.calls.at(-1)[0]
  async function open(opts) { const s = setup(opts); s.panel.show(s.card); await flush(); click(s.el, '.notation-sync-toggle'); return { ...s, bar: q(s, '.notation-sync-bar'), beat: q(s, '.notation-sync-beat'), note: q(s, '.notation-sync-note') } }

  test('the boxes follow the song and are empty outside the score', async () => {
    const s = await open()
    s.time.t = 13; s.panel.tick()
    expect([s.bar.value, s.beat.value]).toEqual(['2', '3'])
    s.time.t = 5; s.panel.tick()
    expect([s.bar.value, s.beat.value]).toEqual(['', ''])
  })
  test('typed values stay while the song plays, Sync here uses them, then the boxes follow again', async () => {
    const s = await open()
    s.time.t = 11; s.panel.tick()
    type(s.bar, '2'); type(s.beat, '3'); s.time.t = 14; s.panel.tick()
    expect([s.bar.value, s.beat.value]).toEqual(['2', '3'])
    click(s.el, '.notation-sync-here')
    expect(last(s).marks).toEqual([{ bar: 1, beat: 2, t: 14 }])
    expect(s.card.notation.timing.marks).toHaveLength(1)
    expect(s.note.hidden).toBe(false); expect(s.note.textContent).toBe('Bar 2 beat 3 is now at 0:14.00.')
    s.time.t = 14.5; s.panel.tick()
    expect([s.bar.value, s.beat.value]).toEqual(['2', '4'])
  })
  test('Enter syncs and leaves the box; Escape drops what was typed', async () => {
    const s = await open()
    s.time.t = 13; s.panel.tick()
    s.bar.focus(); type(s.bar, '3'); key(s.bar, 'Escape')
    expect(s.bar.value).toBe('2'); expect(document.activeElement).not.toBe(s.bar)
    expect(s.onTimingChange).not.toHaveBeenCalled()
    s.bar.focus(); type(s.bar, '3'); type(s.beat, '1'); key(s.beat, 'Enter')
    expect(last(s).marks).toEqual([{ bar: 2, t: 13 }])
  })
  test('Keep tempo up to here puts the typed bar and beat where the tempo puts it, also with the song not playing', async () => {
    const s = await open(), btn = q(s, '.notation-keep-tempo')
    expect(btn.textContent).toBe('Keep tempo up to here')
    s.time.t = NaN; type(s.bar, '4'); click(s.el, '.notation-keep-tempo')
    expect(last(s)).toMatchObject({ anchor: 10, bpm: 120, marks: [{ bar: 3, t: 16 }] })
    expect(s.note.textContent).toBe('Bar 4 is now at 0:16.00. Counted at tempo 120 from Bar 1.')
    expect(q(s, '.notation-point').textContent).toBe('Bar 4 at 0:16.00')
    expect(s.bar.value).toBe('4')
    // Bar 1 is not set this way; refusals say why.
    type(s.bar, '1'); click(s.el, '.notation-keep-tempo')
    expect(s.note.textContent).toBe('The first bar is set with Bar 1 starts here.')
    expect(s.note.classList.contains('notation-refused')).toBe(true)
  })
  test('the nudge buttons move the point set last, and the readout names it', async () => {
    const s = await open(), point = q(s, '.notation-point')
    expect(point.textContent).toBe('Bar 1 at 0:10.00')
    s.time.t = 14; type(s.bar, '2'); type(s.beat, '3'); click(s.el, '.notation-sync-here')
    click(s.el, '.notation-nudge-fwd')
    expect(last(s)).toMatchObject({ anchor: 10, marks: [{ bar: 1, beat: 2, t: 14.05 }] })
    expect(s.note.textContent).toBe('Bar 2 beat 3 moved to 0:14.05.')
    expect(point.textContent).toBe('Bar 2 beat 3 at 0:14.05')
    s.time.t = 16; click(s.el, '.notation-tap'); click(s.el, '.notation-nudge-back')
    expect(last(s).marks[1]).toEqual({ bar: 2, t: 15.95 })
    expect(point.textContent).toBe('Bar 3 at 0:15.95')
    click(s.el, '.notation-clear'); click(s.el, '.notation-nudge-fwd')
    expect(last(s)).toMatchObject({ anchor: 10.05, marks: [] })
    expect(point.textContent).toBe('Bar 1 at 0:10.05')
  })
  test('every timing control says what it did, and the cursor moves while the song is paused', async () => {
    const s = await open()
    s.time.t = 9; s.panel.tick(); s.r.showCursorBetween.mockClear()
    click(s.el, '.notation-bar1')
    expect(s.note.textContent).toBe('Bar 1 is now at 0:09.00.')
    expect(s.r.showCursorBetween).toHaveBeenCalledWith(0)
    click(s.el, '.notation-nudge-back'); expect(s.note.textContent).toBe('Bar 1 moved to 0:08.95.')
    s.time.t = 11; click(s.el, '.notation-tap'); expect(s.note.textContent).toBe('Bar 2 is now at 0:11.00. Tap 1. Backspace undoes it.')
    click(s.el, '.notation-clear'); expect(s.note.textContent).toBe('Removed 1 mark. Bar 1 and the tempo stay.')
    click(s.el, '.notation-clear'); expect(s.note.textContent).toBe('There are no marks to clear.')
    const tempo = q(s, '.notation-tempo')
    tempo.value = '100'; tempo.dispatchEvent(new Event('change')); expect(s.note.textContent).toBe('The tempo is now 100.')
    tempo.value = '5'; tempo.dispatchEvent(new Event('change')); expect(s.note.textContent).toBe('The tempo can be 20 to 300.')
    expect(s.note.classList.contains('notation-refused')).toBe(true)
    s.time.t = NaN; click(s.el, '.notation-bar1'); expect(s.note.textContent).toBe('Play the song first.')
  })
  test('before Bar 1 is set the nudge buttons are off and the readout says so', async () => {
    const s = await open({ card: { notation: { xml, source: 'import', timing: {} } } })
    expect(q(s, '.notation-point').textContent).toBe('Bar 1 not set')
    expect(q(s, '.notation-nudge-fwd').disabled).toBe(true)
    s.time.t = 3; click(s.el, '.notation-bar1')
    expect(q(s, '.notation-nudge-fwd').disabled).toBe(false)
  })
  test('a refused point says why and changes nothing', async () => {
    const s = await open()
    s.time.t = 9; type(s.bar, '2'); click(s.el, '.notation-sync-here')
    expect(s.note.textContent).toBe('Bar 1 starts at 0:10.00. Bar 2 beat 1 must come after it.')
    type(s.bar, ''); click(s.el, '.notation-sync-here')
    expect(s.note.textContent).toBe('Type a bar number.')
    expect(s.onTimingChange).not.toHaveBeenCalled()
    const none = await open({ card: { notation: { xml, source: 'import', timing: {} } } })
    type(none.bar, '2'); click(none.el, '.notation-sync-here')
    expect(none.note.textContent).toBe('Set bar 1 first.')
  })
  test('a point that Discard changes took away gives the nudge buttons back to Bar 1', async () => {
    const s = await open()
    s.time.t = 14; type(s.bar, '2'); type(s.beat, '3'); click(s.el, '.notation-sync-here')
    s.card.notation = { xml, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } }
    s.panel.show(s.card)
    expect(s.note.hidden).toBe(true)
    click(s.el, '.notation-nudge-fwd')
    expect(last(s)).toMatchObject({ anchor: 10.05, marks: [] })
  })
  test('Bar 1 past a synced point is refused with the way out', async () => {
    const s = await open()
    s.time.t = 14; type(s.bar, '2'); type(s.beat, '3'); click(s.el, '.notation-sync-here')
    s.time.t = 20; click(s.el, '.notation-bar1')
    expect(s.note.textContent).toBe('Bar 2 beat 3 is already set at 0:14.00. Bar 1 beat 1 must come before it. Clear marks removes the points.')
    expect(s.onTimingChange).toHaveBeenCalledTimes(1)
  })
  test('the last point sets the tempo the score goes on at; an earlier one does not', async () => {
    const long = xml.replace(/<measure number="4">[^]*?<\/measure>/, (m) => m + m.replace('"4"', '"5"') + m.replace('"4"', '"6"'))
    const s = await open({ card: { notation: { xml: long, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } } } }), tempo = q(s, '.notation-tempo')
    s.time.t = 26; type(s.bar, '5'); type(s.beat, '1'); click(s.el, '.notation-sync-here')
    expect(last(s)).toEqual({ anchor: 10, bpm: 60, marks: [{ bar: 4, t: 26 }] }); expect(tempo.value).toBe('60')
    expect(s.note.textContent).toBe('Bar 5 is now at 0:26.00. Tempo set to 60.')
    s.time.t = 12; type(s.bar, '2'); type(s.beat, '1'); click(s.el, '.notation-sync-here')
    expect(last(s).bpm).toBe(60); expect(s.note.textContent).toBe('Bar 2 is now at 0:12.00.')
  })
  test('a repeated bar offers which time through, nearest first; a picked one is used', async () => {
    const rep = fs.readFileSync(path.join(__dirname, 'fixtures/notation/repeat.musicxml'), 'utf8') // printed 1 2 1 2 3
    const s = await open({ card: { notation: { xml: rep, source: 'import', timing: { anchor: 0, bpm: 120, marks: [] } } } })
    const pass = q(s, '.notation-sync-pass')
    s.time.t = 8.2; s.panel.tick(); expect([s.bar.value, pass.hidden]).toEqual(['3', true])
    s.time.t = 6.1; s.panel.tick()
    expect([pass.hidden, pass.selectedOptions[0].textContent]).toEqual([false, '2nd time'])
    type(s.beat, '1'); pass.value = '1'; pass.dispatchEvent(new Event('change'))
    s.time.t = 6.2; s.panel.tick(); expect(pass.value).toBe('1')
    click(s.el, '.notation-sync-here')
    expect(last(s).marks).toEqual([{ bar: 1, t: 6.2 }])
    expect(s.note.textContent).toMatch(/^Bar 2 \(1st time\) is now at 0:06.20\./)
    expect(q(s, '.notation-point').textContent).toBe('Bar 2 (1st time) at 0:06.20')
  })
  test('a song that stops a hair before a note shows that note', async () => {
    const s = await open()
    s.time.t = 11.999; s.panel.tick()
    expect(s.r.showCursorBetween).toHaveBeenLastCalledWith(4)
  })
  test('another card starts clean', async () => {
    const s = await open()
    s.time.t = 14; type(s.bar, '2'); type(s.beat, '3'); click(s.el, '.notation-sync-here'); type(s.bar, '4')
    s.panel.show({ notation: { xml, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } } }); await flush()
    expect(s.note.hidden).toBe(true); expect(s.bar.value).toBe('')
    click(s.el, '.notation-nudge-fwd')
    expect(last(s).anchor).toBeCloseTo(10.05)
  })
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
    showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(),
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
  const renderer = { loadDetail: jest.fn(() => gate), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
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

test('tick walks the cursor on every beat, even with no note there, and only when it moves', async () => {
  const s = setup(); s.panel.show(s.card); await flush()
  s.time.t = 10.1; s.panel.tick()
  s.time.t = 10.4; s.panel.tick()
  expect(s.r.showCursorBetween).toHaveBeenCalledTimes(1)
  expect(s.r.showCursorBetween).toHaveBeenLastCalledWith(0)
  s.time.t = 10.6; s.panel.tick()
  expect(s.r.showCursorBetween).toHaveBeenCalledTimes(2)
  expect(s.r.showCursorBetween).toHaveBeenLastCalledWith(1)
  s.time.t = 12.1; s.panel.tick()
  expect(s.r.showCursorBetween).toHaveBeenCalledTimes(3)
  expect(s.r.showCursorBetween).toHaveBeenLastCalledWith(4)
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
  const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
  const onTimingChange = jest.fn()
  const panel = createNotationPanel(el, {
    getVideoTime: () => { throw new Error('player not ready') }, onTimingChange,
    loadLibrary: () => Promise.resolve(), makeRenderer: () => r,
  })
  panel.show(cardOf(xml)); await flush()
  el.querySelector('.notation-sync-toggle').click()
  expect(() => {
    el.querySelector('.notation-bar1').click()
    el.querySelector('.notation-tap').click()
    panel.tapBar(); panel.tick()
  }).not.toThrow()
  el.querySelector('.notation-nudge-fwd').click()
  expect(onTimingChange).toHaveBeenCalledTimes(1)
  expect(onTimingChange.mock.calls[0][0].anchor).toBeCloseTo(10.05)
})

// jsdom has no layout, so each score host reports a fake width: 0 while the
// host, the panel or an outer box (`s.outerHidden`) is hidden, else `s.w`.
// A fake ResizeObserver lets a test fire the "score box changed size" callback.
function widthSetup({ gates = [], RO = 'fake' } = {}) {
  const s = { w: 0, outerHidden: false, renderers: [], observers: [] }
  const el = document.createElement('div')
  class FakeRO {
    constructor(cb) { this.cb = cb; this.disconnect = jest.fn(); s.observers.push(this) }
    observe(t) { this.target = t }
  }
  s.fire = () => s.observers.forEach((o) => o.cb([]))
  s.panel = createNotationPanel(el, {
    getVideoTime: () => 0, onTimingChange: jest.fn(), loadLibrary: () => Promise.resolve(),
    makeRenderer: (host) => {
      Object.defineProperty(host, 'clientWidth', { get: () => (host.hidden || el.hidden || s.outerHidden ? 0 : s.w) })
      const i = s.renderers.length
      const r = { loadDetail: jest.fn(() => gates[i] || Promise.resolve()), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
      s.renderers.push(r)
      return r
    },
    ResizeObserver: RO === 'fake' ? FakeRO : RO,
  })
  s.el = el
  return s
}
const gate = () => { let release; const p = new Promise((r) => { release = r }); return { p, release } }
const zooms = (r) => r.applyResponsiveZoom.mock.calls.length

test('the panel watches the score box with a ResizeObserver and stops on destroy', () => {
  const s = widthSetup()
  expect(s.observers.length).toBe(1)
  expect(s.observers[0].target).toBe(s.el.querySelector('.notation-score'))
  s.panel.destroy()
  expect(s.observers[0].disconnect).toHaveBeenCalled()
})

test('hide() during a load, then show again after it finished, lays the score out once', async () => {
  const g = gate()
  const s = widthSetup({ gates: [g.p] }); s.w = 500
  const c = cardOf(xml)
  s.panel.show(c); await flush()
  s.panel.hide(); g.release(); await flush()
  const [r] = s.renderers
  expect(zooms(r)).toBe(1)
  expect(r.applyResponsiveZoom).toHaveBeenLastCalledWith(600)
  s.panel.show(c); await flush()
  expect(zooms(r)).toBe(2)
  expect(r.applyResponsiveZoom).toHaveBeenLastCalledWith(500)
  s.panel.show(c); await flush()
  expect(zooms(r)).toBe(2)
})

test('a cached score shown again at the same width is not laid out again; a new width is', async () => {
  const s = widthSetup(); s.w = 400
  const a = cardOf(xml)
  s.panel.show(a); await flush()
  s.panel.show(cardOf(other)); await flush()
  const [ra] = s.renderers
  expect(zooms(ra)).toBe(1)
  s.panel.show(a); await flush()
  expect(zooms(ra)).toBe(1)
  s.w = 600
  s.panel.show(cardOf(other)); await flush(); s.panel.show(a); await flush()
  expect(zooms(ra)).toBe(2)
  expect(ra.applyResponsiveZoom).toHaveBeenLastCalledWith(600)
})

test('a score that finishes loading while a sibling is shown is laid out once when it is shown', async () => {
  const g = gate()
  const s = widthSetup({ gates: [undefined, g.p] }); s.w = 500
  const b = cardOf(other), a = cardOf(xml)
  s.panel.show(b); await flush()
  s.panel.show(a); await flush()
  s.panel.show(b); await flush()
  g.release(); await flush()
  const [rb, ra] = s.renderers
  expect(zooms(ra)).toBe(1)
  expect(ra.applyResponsiveZoom).toHaveBeenLastCalledWith(600)
  expect(zooms(rb)).toBe(1)
  s.panel.show(a); await flush()
  expect(zooms(ra)).toBe(2)
  expect(ra.applyResponsiveZoom).toHaveBeenLastCalledWith(500)
  s.fire()
  expect(zooms(ra)).toBe(2)
  expect(zooms(rb)).toBe(1)
})

test('a panel un-hidden without show() is laid out once when its box gets a width', async () => {
  const s = widthSetup(); s.outerHidden = true; s.w = 450
  s.panel.show(cardOf(xml)); await flush()
  const [r] = s.renderers
  expect(zooms(r)).toBe(1)
  s.fire()
  expect(zooms(r)).toBe(1)
  s.outerHidden = false; s.fire()
  expect(zooms(r)).toBe(2)
  expect(r.applyResponsiveZoom).toHaveBeenLastCalledWith(450)
  s.fire()
  expect(zooms(r)).toBe(2)
})

test('a resize lays the visible score out again; the same width does not', async () => {
  const s = widthSetup(); s.w = 400
  s.panel.show(cardOf(xml)); await flush()
  const [r] = s.renderers
  s.fire()
  expect(zooms(r)).toBe(1)
  s.w = 700; s.fire()
  expect(zooms(r)).toBe(2)
  expect(r.applyResponsiveZoom).toHaveBeenLastCalledWith(700)
  s.fire()
  expect(zooms(r)).toBe(2)
})

test('a layout that throws is retried on the next trigger', async () => {
  const s = widthSetup(); s.w = 400
  s.panel.show(cardOf(xml)); await flush()
  const [r] = s.renderers
  r.applyResponsiveZoom.mockImplementationOnce(() => { throw new Error('boom') })
  s.w = 500; s.fire()
  expect(zooms(r)).toBe(2)
  s.fire()
  expect(zooms(r)).toBe(3)
  s.fire()
  expect(zooms(r)).toBe(3)
})

test('without ResizeObserver the panel still works and destroy does not throw', async () => {
  const s = widthSetup({ RO: undefined }); s.w = 400
  s.panel.show(cardOf(xml)); await flush()
  expect(zooms(s.renderers[0])).toBe(1)
  expect(() => s.panel.destroy()).not.toThrow()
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

describe('accepting a new score', () => {
  const notation = (x) => ({ xml: x, source: { kind: 'import', name: 'n.xml' }, timing: { anchor: null, bpm: 90, marks: [] } })

  test('renders first, keeps timing when the learner chooses, then saves', async () => {
    const onNotationChange = jest.fn()
    const el = document.createElement('div'); document.body.appendChild(el)
    const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
    const confirm = jest.fn(() => true)
    const panel = createNotationPanel(el, { getVideoTime: () => 0, seekVideo: jest.fn(), onNotationChange, confirm, loadLibrary: () => Promise.resolve(), makeRenderer: () => r })
    const card = { notation: { xml, source: {}, timing: { anchor: 3, bpm: 100, marks: [] } } }
    panel.show(card); await flush()
    const n2 = notation(xml + '<!-- b -->')
    // drive the same path the buttons use
    el.querySelector('.notation-import').click()
    const input = el.querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { value: [{ name: 'n.xml', size: 10, text: async () => n2.xml }], configurable: true })
    input.dispatchEvent(new Event('change')); await flush(); await flush()
    expect(confirm).toHaveBeenCalledWith('Keep the current bar 1 and bar marks?')
    expect(card.notation.xml).toBe(n2.xml)
    expect(card.notation.timing.anchor).toBe(3)
    expect(onNotationChange).toHaveBeenCalledWith(card.notation)
  })

  test('a score that fails to render is not saved', async () => {
    const onNotationChange = jest.fn()
    const el = document.createElement('div'); document.body.appendChild(el)
    let calls = 0
    const r = { loadDetail: jest.fn(() => (++calls > 1 ? Promise.reject(new Error('bad')) : Promise.resolve())), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(), showCursorBetween: jest.fn() }
    const panel = createNotationPanel(el, { getVideoTime: () => 0, seekVideo: jest.fn(), onNotationChange, confirm: () => true, loadLibrary: () => Promise.resolve(), makeRenderer: () => r })
    const card = { notation: { xml, source: {}, timing: { anchor: 3, bpm: 100, marks: [] } } }
    panel.show(card); await flush()
    el.querySelector('.notation-import').click()
    const input = el.querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { value: [{ name: 'n.xml', size: 10, text: async () => xml + '<!-- c -->' }], configurable: true })
    input.dispatchEvent(new Event('change')); await flush(); await flush()
    expect(card.notation.xml).toBe(xml)
    expect(onNotationChange).not.toHaveBeenCalled()
    expect(el.querySelector('.notation-source-msg').textContent).toBe("This score couldn't be shown.")
  })
})

describe('a score too big to sync', () => {
  test('is refused at accept time with a plain message and the card is unchanged', async () => {
    const onNotationChange = jest.fn()
    const el = document.createElement('div'); document.body.appendChild(el)
    const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
    const panel = createNotationPanel(el, { getVideoTime: () => 0, seekVideo: jest.fn(), onNotationChange, confirm: () => true,
      loadLibrary: () => Promise.resolve(), makeRenderer: () => r, syncLimitBytes: xml.length + 200 })
    const card = { notes: 'x', notation: { xml, source: {}, timing: { anchor: 3, bpm: 100, marks: [] } } }
    panel.show(card); await flush()
    el.querySelector('.notation-import').click()
    const input = el.querySelector('input[type=file]')
    const bigger = xml + '<!--' + 'é'.repeat(400) + '-->'
    Object.defineProperty(input, 'files', { value: [{ name: 'n.xml', size: 10, text: async () => bigger }], configurable: true })
    input.dispatchEvent(new Event('change')); await flush(); await flush()
    expect(card.notation.xml).toBe(xml)
    expect(onNotationChange).not.toHaveBeenCalled()
    expect(el.querySelector('.notation-source-msg').textContent).toBe('This score makes the card too big to sync. Use a smaller score or fewer bars.')
  })
})

describe('play notation on its own', () => {
  function playSetup(extra = {}) {
    const el = document.createElement('div'); document.body.appendChild(el)
    const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(), osmd: { cursor: {} } }
    const time = { t: 11 }
    const fake = { setSchedule: jest.fn(), play: jest.fn().mockResolvedValue(), stop: jest.fn() }
    const opts = {}
    const makePlayer = jest.fn((o) => { Object.assign(opts, o); return fake })
    const release = jest.fn()
    const deps = {
      getVideoTime: () => time.t, seekVideo: jest.fn(), onTimingChange: jest.fn(),
      loadLibrary: () => Promise.resolve(), makeRenderer: () => r,
      pauseVideo: jest.fn(), muteVideo: jest.fn(() => release), loadTone: jest.fn().mockResolvedValue(),
      makePlayer, buildSchedule: jest.fn(() => [{ midi: 60, time: 0, duration: 1 }]), ...extra,
    }
    const panel = createNotationPanel(el, deps)
    const card = { notation: { xml, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } } }
    return { el, r, time, fake, opts, deps, panel, card, release }
  }

  test('Play pauses the video, sets the schedule at the timing tempo and plays', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    expect(s.deps.pauseVideo).toHaveBeenCalled()
    expect(s.deps.buildSchedule).toHaveBeenCalledWith(xml, { tempo: 120 })
    expect(s.fake.setSchedule).toHaveBeenCalled()
    expect(s.fake.play).toHaveBeenCalled()
    expect(s.opts.getCursor()).toBe(s.r.osmd.cursor)
    expect(s.el.querySelector('.notation-play').getAttribute('aria-label')).toBe('Stop')
    expect(s.el.querySelector('.notation-play').textContent).toBe('⏹')
  })

  test('while playing, the cursor also steps on every counted beat between notes', async () => {
    const s = playSetup(); s.r.stepCursorBetween = jest.fn(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    expect(s.opts.beatsBetween(0, 4)).toEqual([1, 2, 3])
    expect(s.opts.beatsBetween(3, 9)).toEqual([4, 5, 6, 7, 8])
    expect(s.opts.beatsBetween(2, 9, true)).toEqual([3]) // before a jump: only the rest of the bar
    expect(s.opts.secondsPerBeat()).toBe(0.5) // the schedule's tempo, 120
    s.opts.onBeat(2)
    expect(s.r.stepCursorBetween).toHaveBeenCalledWith(2)
  })

  test('tick leaves the cursor alone while playing; Stop stops and tick resumes', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    s.panel.tick()
    expect(s.r.showCursorBetween).not.toHaveBeenCalled()
    click(s.el, '.notation-play')
    expect(s.fake.stop).toHaveBeenCalled()
    expect(s.r.showCursorBetween).toHaveBeenCalled()
    expect(s.el.querySelector('.notation-play').getAttribute('aria-label')).toBe('Play notation')
    expect(s.el.querySelector('.notation-play').textContent).toBe('▶')
  })

  test('the natural end gives control back to tick', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    s.opts.onEnd()
    expect(s.r.showCursorBetween).toHaveBeenCalled()
    expect(s.fake.stop).not.toHaveBeenCalled()
  })

  test('Mute video mutes while playing and restores after', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    s.el.querySelector('.notation-mute').checked = true
    click(s.el, '.notation-play'); await flush()
    expect(s.deps.muteVideo).toHaveBeenCalledTimes(1)
    click(s.el, '.notation-play')
    expect(s.release).toHaveBeenCalled()
  })

  test('a failing sound player load shows a message and the panel stays usable', async () => {
    const s = playSetup({ loadTone: jest.fn().mockRejectedValue(new Error('x')) })
    s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    expect(s.el.querySelector('.notation-msg-text').textContent).toBe("Couldn't load the sound player.")
    expect(s.fake.play).not.toHaveBeenCalled()
    s.time.t = 11; s.panel.tick()
    expect(s.r.showCursorBetween).toHaveBeenCalled()
  })

  test('the player scrolls the score with the notes', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    expect(typeof s.opts.onCursorMove).toBe('function')
    expect(() => s.opts.onCursorMove()).not.toThrow()
  })

  test('Tone is loaded when a score is shown', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    expect(s.deps.loadTone).toHaveBeenCalled()
  })

  test('a stale finish does not stop a newer playback', async () => {
    let resolveFirst
    const s = playSetup()
    s.fake.play = jest.fn().mockImplementationOnce(() => new Promise((r) => { resolveFirst = r })).mockResolvedValue()
    s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    click(s.el, '.notation-play')   // Stop
    expect(s.fake.stop).toHaveBeenCalledTimes(1)
    click(s.el, '.notation-play'); await flush()   // Play again
    resolveFirst(); await flush()
    expect(s.fake.stop).toHaveBeenCalledTimes(1)
    expect(s.el.querySelector('.notation-play').getAttribute('aria-label')).toBe('Stop')
  })

  test('showing a different card stops playback', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    s.panel.show({ notation: { xml, source: 'import', timing: { anchor: 10, bpm: 120, marks: [] } } })
    expect(s.fake.stop).toHaveBeenCalled()
  })

  test('re-showing clears the sound player message', async () => {
    const s = playSetup({ loadTone: jest.fn().mockRejectedValue(new Error('x')) })
    s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    s.panel.show(s.card)
    expect(s.el.querySelector('.notation-msg').hidden).toBe(true)
  })

  test('a context that is not running undoes playback with a tap-again message', async () => {
    const s = playSetup({ audioRunning: () => false, audioCheckMs: 0 })
    s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush(); await flush()
    expect(s.fake.stop).toHaveBeenCalled()
    expect(s.el.querySelector('.notation-msg-text').textContent).toBe('Tap ▶ (Play notation) again to start the sound.')
    expect(s.el.querySelector('.notation-play').getAttribute('aria-label')).toBe('Play notation')
  })

  test('a play() that never returns is undone after the check delay', async () => {
    jest.useFakeTimers()
    try {
      const s = playSetup({ audioRunning: () => false, audioCheckMs: 1500 })
      s.fake.play = jest.fn(() => new Promise(() => {}))
      s.panel.show(s.card); await Promise.resolve(); await Promise.resolve()
      s.el.querySelector('.notation-mute').checked = true
      for (let i = 0; i < 20; i++) await Promise.resolve()
      s.el.querySelector('.notation-play').click()
      for (let i = 0; i < 20; i++) await Promise.resolve()
      expect(s.el.querySelector('.notation-play').getAttribute('aria-label')).toBe('Stop')
      jest.advanceTimersByTime(1600)
      expect(s.fake.stop).toHaveBeenCalled()
      expect(s.el.querySelector('.notation-play').getAttribute('aria-label')).toBe('Play notation')
      expect(s.el.querySelector('.notation-msg-text').textContent).toBe('Tap ▶ (Play notation) again to start the sound.')
      expect(s.release).toHaveBeenCalled()
    } finally { jest.useRealTimers() }
  })

  test('a shallow copy of the same card keeps playing; a different card stops it', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    s.panel.show({ ...s.card, extra: 1 })
    expect(s.fake.stop).not.toHaveBeenCalled()
  })

  test('hiding the panel stops playback', async () => {
    const s = playSetup(); s.panel.show(s.card); await flush()
    click(s.el, '.notation-play'); await flush()
    s.panel.hide()
    expect(s.fake.stop).toHaveBeenCalled()
  })
})

test('loadToneLibrary resolves when Tone exists and rejects when the script fails', async () => {
  await expect(loadToneLibrary({ Tone: {} })).resolves.toBeUndefined()
  jest.resetModules()
  const { loadToneLibrary: fresh } = require('./notation-panel.js')
  const win = { document: { createElement: () => ({}), head: { appendChild: (sc) => sc.onerror() } } }
  await expect(fresh(win)).rejects.toThrow()
})

describe('Fill chords from score', () => {
  const withHarm = xml.replace(/<measure number="(\d)">/g, (m, n) => `${m}<harmony><root><root-step>${'CFGA'[n - 1]}</root-step></root><kind>major</kind></harmony>`)
  function fillSetup({ floor = 0, anchor = 10, save = jest.fn().mockResolvedValue(true), getChordFloor, getVideoDuration } = {}) {
    const s = setup({ card: { notation: { xml: withHarm, source: 'import', timing: { anchor, bpm: 60, marks: [] } } } })
    s.save = save
    s.floor = { v: floor }
    s.el.remove()
    const el = document.createElement('div'); document.body.appendChild(el)
    s.el = el
    s.panel = createNotationPanel(el, {
      getVideoTime: () => 0, seekVideo: jest.fn(), onTimingChange: jest.fn(), loadLibrary: () => Promise.resolve(),
      makeRenderer: () => s.r, loadTone: () => Promise.resolve(),
      getChordFloor: getChordFloor || (async () => s.floor.v), saveChordLines: save, getVideoDuration,
    })
    return s
  }
  const btn = (s) => s.el.querySelector('.notation-fill')

  test('hidden when the host gives no chord deps', async () => {
    const s = setup(); s.panel.show(s.card); await flush()
    expect(btn(s).hidden).toBe(true)
  })
  test('disabled with a reason until bar 1 is set', async () => {
    const s = fillSetup({ anchor: null }); s.panel.show(s.card); await flush()
    expect(btn(s).disabled).toBe(true)
    expect(btn(s).title).toBe('Set bar 1 first.')
  })
  test('disabled when the clip starts before the last chord, enabled at the end of it', async () => {
    const s = fillSetup({ floor: 10.5 }); s.panel.show(s.card); await flush()
    expect(btn(s).disabled).toBe(true)
    expect(btn(s).title).toBe('This clip starts before the last chord. Chords are only added after it.')
    s.floor.v = 10; s.panel.show(s.card); await flush()
    expect(btn(s).disabled).toBe(false)
  })
  test('disabled when the chord track cannot be read', async () => {
    const s = fillSetup({ getChordFloor: async () => { throw new Error('x') } }); s.panel.show(s.card); await flush()
    expect(btn(s).disabled).toBe(true)
    expect(btn(s).title).toBe("Couldn't read the chord track.")
  })
  test('setting bar 1 enables it', async () => {
    const s = fillSetup({ anchor: null }); s.panel.show(s.card); await flush()
    s.time.t = 4; click(s.el, '.notation-bar1'); await flush()
    expect(btn(s).disabled).toBe(false)
  })
  test('click lists the proposed lines; Cancel closes; Save sends them', async () => {
    const s = fillSetup({ anchor: 65 }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    const rows = Array.from(s.el.querySelectorAll('.notation-fill-list li')).map((li) => li.textContent)
    expect(rows).toEqual(['1:05 C', '1:09 F', '1:13 G', '1:17 A'])
    click(s.el, '.notation-fill-cancel')
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(true)
    expect(s.save).not.toHaveBeenCalled()
    btn(s).click(); await flush()
    click(s.el, '.notation-fill-save'); await flush()
    expect(s.save).toHaveBeenCalledWith(s.card, [
      { start: 65, end: 69, text: 'C' }, { start: 69, end: 73, text: 'F' }, { start: 73, end: 77, text: 'G' }, { start: 77, end: 81, text: 'A' },
    ])
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(true)
    expect(s.el.querySelector('.notation-fill-note').textContent).toBe('Added 4 chords. Press Save changes in the song player to save them.')
  })
  test('lines at or after the end of the video are dropped and the last one ends there', async () => {
    const s = fillSetup({ anchor: 65, getVideoDuration: () => 75 }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    expect(Array.from(s.el.querySelectorAll('.notation-fill-list li')).map((li) => li.textContent)).toEqual(['1:05 C', '1:09 F', '1:13 G'])
    click(s.el, '.notation-fill-save'); await flush()
    expect(s.save.mock.calls[0][1]).toEqual([{ start: 65, end: 69, text: 'C' }, { start: 69, end: 73, text: 'F' }, { start: 73, end: 75, text: 'G' }])
  })
  test('an unknown video length keeps every line', async () => {
    const s = fillSetup({ anchor: 65, getVideoDuration: () => NaN }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    expect(s.el.querySelectorAll('.notation-fill-list li')).toHaveLength(4)
  })
  test('Save is disabled while saving and a failure shows the plain message', async () => {
    let fail
    const save = jest.fn(() => new Promise((_, rej) => { fail = rej }))
    const s = fillSetup({ save }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    const saveBtn = s.el.querySelector('.notation-fill-save')
    saveBtn.click()
    expect(saveBtn.disabled).toBe(true)
    saveBtn.click()
    expect(save).toHaveBeenCalledTimes(1)
    fail(new Error('The chord track already runs until 0:05.')); await flush()
    expect(s.el.querySelector('.notation-fill-error').textContent).toBe("Couldn't save the chords. The chord track already runs until 0:05.")
    expect(saveBtn.disabled).toBe(false)
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(false)
  })
  test('a save that returns false shows a message and keeps the list', async () => {
    const s = fillSetup({ save: jest.fn().mockResolvedValue(false) }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    click(s.el, '.notation-fill-save'); await flush()
    expect(s.el.querySelector('.notation-fill-error').textContent).toBe("Couldn't save the chords. Try again.")
  })
  test('the list closes when the timing changes', async () => {
    const s = fillSetup(); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(false)
    s.time.t = 3; click(s.el, '.notation-bar1'); await flush()
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(true)
  })
  test('cancel during a save keeps the box open so a failure is seen', async () => {
    let fail
    const save = jest.fn(() => new Promise((_, rej) => { fail = rej }))
    const s = fillSetup({ save }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    click(s.el, '.notation-fill-save')
    click(s.el, '.notation-fill-cancel')
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(false)
    fail(new Error('Nope.')); await flush()
    expect(s.el.querySelector('.notation-fill-error').textContent).toBe("Couldn't save the chords. Nope.")
  })
  test('a failure after the list closed shows in the note', async () => {
    let fail
    const save = jest.fn(() => new Promise((_, rej) => { fail = rej }))
    const s = fillSetup({ save }); s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    click(s.el, '.notation-fill-save')
    s.time.t = 3; click(s.el, '.notation-bar1'); await flush()
    fail(new Error('Nope.')); await flush()
    expect(s.el.querySelector('.notation-fill-note').textContent).toBe("Couldn't save the chords. Nope.")
  })
  test('a score without chords says so', async () => {
    const s = fillSetup(); s.card.notation.xml = xml; s.panel.show(s.card); await flush()
    btn(s).click(); await flush()
    expect(s.el.querySelector('.notation-fill-box').hidden).toBe(true)
    expect(s.el.querySelector('.notation-fill-note').textContent).toBe('No chords found in this score.')
  })
})

describe('Note names', () => {
  const KEY = 'cupitor:notationNoteNames'
  const fakeRenderer = () => ({
    loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(), setNoteNames: jest.fn(),
  })
  beforeEach(() => localStorage.removeItem(KEY))
  const names = (s) => s.el.querySelector('.notation-names')

  test('off by default; the checkbox is the first item of the score menu and toggling calls setNoteNames and is remembered', async () => {
    const s = setup({ renderer: fakeRenderer() }); s.panel.show(s.card); await flush()
    expect(names(s).checked).toBe(false)
    expect(s.r.setNoteNames).not.toHaveBeenCalled()
    expect(s.el.querySelector('.notation-menu-list').firstElementChild.classList.contains('notation-names-label')).toBe(true)
    names(s).click()
    expect(s.r.setNoteNames).toHaveBeenLastCalledWith(true)
    expect(localStorage.getItem(KEY)).toBe('1')
    names(s).click()
    expect(s.r.setNoteNames).toHaveBeenLastCalledWith(false)
    expect(localStorage.getItem(KEY)).toBe('0')
  })
  test('a stored choice is applied when the panel is created and its renderer is ready', async () => {
    localStorage.setItem(KEY, '1')
    const s = setup({ renderer: fakeRenderer() }); s.panel.show(s.card); await flush()
    expect(names(s).checked).toBe(true)
    expect(s.r.setNoteNames).toHaveBeenCalledWith(true)
  })
  test('a cached renderer follows the choice when its score is shown again', async () => {
    const a = fakeRenderer(), b = fakeRenderer()
    const rs = [a, b]
    const el = document.createElement('div'); document.body.appendChild(el)
    const panel = createNotationPanel(el, { getVideoTime: () => 0, seekVideo: jest.fn(), onTimingChange: jest.fn(), loadLibrary: () => Promise.resolve(), makeRenderer: () => rs.shift(), loadTone: () => Promise.resolve() })
    const cardA = { notation: { xml, source: 'a', timing: { anchor: 1, bpm: 60, marks: [] } } }
    const cardB = { notation: { xml: xml + '<!-- b -->', source: 'b', timing: { anchor: 1, bpm: 60, marks: [] } } }
    panel.show(cardA); await flush()
    el.querySelector('.notation-names').click()
    expect(a.setNoteNames).toHaveBeenLastCalledWith(true)
    panel.show(cardB); await flush()
    expect(b.setNoteNames).toHaveBeenLastCalledWith(true)
    el.querySelector('.notation-names').click()
    expect(b.setNoteNames).toHaveBeenLastCalledWith(false)
    expect(a.setNoteNames).toHaveBeenCalledTimes(1)
    panel.show(cardA); await flush()
    expect(a.setNoteNames).toHaveBeenLastCalledWith(false)
  })
  test('another panel changing the stored choice is picked up when this one is shown', async () => {
    const s = setup({ renderer: fakeRenderer() }); s.panel.show(s.card); await flush()
    localStorage.setItem(KEY, '1')
    s.panel.show(s.card); await flush()
    expect(names(s).checked).toBe(true)
    expect(s.r.setNoteNames).toHaveBeenLastCalledWith(true)
  })
  test('each renderer sizes its labels per staff line (8 to 11.5 screen px) and is re-checked when shown', async () => {
    const r = { ...fakeRenderer(), setNoteNameOptions: jest.fn(), refreshNoteNames: jest.fn() }
    const s = setup({ renderer: r }); s.panel.show(s.card); await flush()
    expect(r.setNoteNameOptions).toHaveBeenCalledWith({ fit: { maxPx: 11.5, minPx: 8 }, onFit: expect.any(Function) })
    expect(r.setNoteNameOptions.mock.invocationCallOrder[0]).toBeLessThan(r.loadDetail.mock.invocationCallOrder[0])
    names(s).click()
    expect(r.refreshNoteNames).not.toHaveBeenCalled()
    s.panel.show(s.card); await flush()
    expect(r.refreshNoteNames).toHaveBeenCalledTimes(1)
  })
  test('every toggle, and every change in the room the renderer keeps above the score, asks the page to re-check the divider', async () => {
    const r = { ...fakeRenderer(), setNoteNameOptions: jest.fn() }
    const s = setup({ renderer: r }); s.panel.show(s.card); await flush()
    const seen = jest.fn(); document.addEventListener('notation-names-fit', seen)
    try {
      names(s).click(); names(s).click(); names(s).click()
      expect(seen).toHaveBeenCalledTimes(3)
      r.setNoteNameOptions.mock.calls[0][0].onFit({ room: 14 })
      expect(seen).toHaveBeenCalledTimes(4)
    } finally { document.removeEventListener('notation-names-fit', seen) }
  })
  test('a renderer without setNoteNames is left alone', async () => {
    const s = setup(); s.panel.show(s.card); await flush()
    expect(() => names(s).click()).not.toThrow()
  })
})

describe('metronome', () => {
  function metroSetup({ anchor = 2, video = { t: 0, on: true }, rate = { v: 1 }, loadTone = jest.fn().mockResolvedValue(), defaultClock = false } = {}) {
    const el = document.createElement('div'); document.body.appendChild(el)
    const vis = { on: true }
    el.getClientRects = () => (vis.on ? [{}] : [])
    const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(), osmd: { cursor: {} }, anacrusisBeats: () => 4 }
    const clicks = []
    const metro = {
      setTempo: jest.fn(), setBeatsPerMeasure: jest.fn(), setVolume: jest.fn(), restart: jest.fn(), start: jest.fn(), stop: jest.fn(),
      scheduleClick: (t, a) => clicks.push([t, a]), isRunning: () => false,
    }
    const timers = []
    const clearTimer = jest.fn()
    const resumeAudio = jest.fn()
    const fake = { setSchedule: jest.fn(), play: jest.fn().mockResolvedValue(), stop: jest.fn() }
    const panel = createNotationPanel(el, {
      getVideoTime: () => video.t, seekVideo: jest.fn(), onTimingChange: jest.fn(),
      loadLibrary: () => Promise.resolve(), makeRenderer: () => r, loadTone,
      isVideoPlaying: () => video.on, getPlaybackRate: () => rate.v, resumeAudio,
      makeMetronome: () => metro, ...(defaultClock ? {} : { now: () => 100 }),
      setTimer: (fn) => { timers.push(fn); return timers.length }, clearTimer,
      makePlayer: () => fake, buildSchedule: () => [{ midi: 60, time: 0, duration: 1, beat: 0 }],
      pauseVideo: jest.fn(),
    })
    const card = { notation: { xml, source: 'import', timing: { anchor, bpm: 60, marks: [] } } }
    const run = () => timers.forEach((f) => f())
    return { el, panel, card, clicks, metro, video, run, timers, fake, resumeAudio, clearTimer, vis }
  }
  const tickOn = async (s) => {
    s.panel.show(s.card); await flush()
    const box = s.el.querySelector('.notation-metro'); box.checked = true; box.dispatchEvent(new Event('change')); await flush()
  }
  const near = (got, want) => { expect(got.length).toBe(want.length); got.forEach((g, i) => { expect(g[0]).toBeCloseTo(want[i][0], 5); expect(g[1]).toBe(want[i][1]) }) }

  test('song clicks follow the bars', async () => {
    const s = metroSetup(); await tickOn(s)
    s.video.t = 1.95; s.run()
    near(s.clicks, [[100.05, true]])
  })
  test('no clicks while the song is paused', async () => {
    const s = metroSetup(); await tickOn(s)
    s.video.on = false; s.video.t = 3; s.run()
    expect(s.clicks).toEqual([])
  })
  test('song clicks restart after a seek', async () => {
    const s = metroSetup(); await tickOn(s)
    s.video.t = 2.0; s.run()
    const before = s.clicks.length
    s.video.t = 6.95; s.run()
    near(s.clicks.slice(before), [[100.05, false]])
  })
  test('bar 1 not set', async () => {
    const s = metroSetup({ anchor: null }); await tickOn(s)
    s.video.t = 3; s.run(); s.run()
    expect(s.clicks).toEqual([])
    expect(s.el.querySelector('.notation-msg-text').textContent).toBe('Set bar 1 first.')
  })
  test('metronome turns off for a new card', async () => {
    const s = metroSetup(); await tickOn(s)
    const other = { notation: { xml, source: 'import', timing: { anchor: 2, bpm: 60, marks: [] } } }
    s.panel.show(other); await flush()
    expect(s.el.querySelector('.notation-metro').checked).toBe(false)
    expect(s.metro.stop).toHaveBeenCalled()
  })
  test('play notation stops its metronome', async () => {
    const s = metroSetup(); await tickOn(s)
    click(s.el, '.notation-play'); await flush()
    const a = downbeatAlignment(0, 4, 4)
    expect(s.metro.restart).toHaveBeenCalledTimes(1)
    expect(s.metro.restart).toHaveBeenCalledWith(a.phase, a.beatOffset)
    expect(s.metro.setTempo).toHaveBeenCalledWith(60)
    click(s.el, '.notation-play')
    expect(s.metro.stop).toHaveBeenCalled()
  })
  test('volume slider saves and applies', async () => {
    const s = metroSetup(); await tickOn(s)
    const v = s.el.querySelector('.notation-metro-vol')
    v.value = '30'; v.dispatchEvent(new Event('input'))
    expect(localStorage.getItem('musicMetronomeVolume')).toBe('30')
    expect(s.metro.setVolume).toHaveBeenCalledWith(30)
  })
  test('clicks are spaced by the playback speed', async () => {
    const s = metroSetup({ rate: { v: 0.5 } }); await tickOn(s)
    s.video.t = 1.95; s.run()
    near(s.clicks, [[100.1, true]])
  })
  test('ticking the box resumes the audio', async () => {
    const s = metroSetup(); await tickOn(s)
    expect(s.resumeAudio).toHaveBeenCalled()
  })
  test('a click already in the past is dropped', async () => {
    const s = metroSetup(); await tickOn(s)
    s.video.t = 1.0; s.run()
    s.video.t = 1.6; s.run()
    s.video.t = 2.1; s.run()
    expect(s.clicks.filter(([t]) => t < 100)).toEqual([])
    expect(s.clicks.length).toBe(0)
  })
  test('song clicks use the audio clock without the Tone look-ahead', async () => {
    window.Tone = { now: () => 10.1, immediate: () => 10 }
    try {
      const s = metroSetup({ defaultClock: true }); await tickOn(s)
      s.video.t = 1.95; s.run()
      near(s.clicks, [[10.05, true]])
    } finally { delete window.Tone }
  })
  test('a panel that is not on screen schedules no clicks', async () => {
    const s = metroSetup(); await tickOn(s)
    s.vis.on = false
    s.video.t = 1.95; s.run()
    expect(s.clicks).toEqual([])
    s.vis.on = true
    s.video.t = 1.96; s.run()
    near(s.clicks, [[100.04, true]])
  })
  test('the Set bar 1 message is gone after pause, Bar 1 set, play', async () => {
    const s = metroSetup({ anchor: null }); await tickOn(s)
    const msg = () => s.el.querySelector('.notation-msg-text').textContent
    s.video.t = 3; s.run()
    expect(msg()).toBe('Set bar 1 first.')
    s.video.on = false; s.run()
    s.panel.tick(); click(s.el, '.notation-bar1')
    s.video.on = true; s.video.t = 3.5; s.run()
    expect(msg()).not.toBe('Set bar 1 first.')
  })
  test('the Set bar 1 message is gone after pause then unticking', async () => {
    const s = metroSetup({ anchor: null }); await tickOn(s)
    s.video.t = 3; s.run()
    s.video.on = false; s.run()
    const box = s.el.querySelector('.notation-metro'); box.checked = false; box.dispatchEvent(new Event('change'))
    expect(s.el.querySelector('.notation-msg').hidden).toBe(true)
  })
  test('destroy disposes the metronome', async () => {
    const s = metroSetup(); await tickOn(s)
    s.metro.dispose = jest.fn()
    s.panel.destroy()
    expect(s.metro.dispose).toHaveBeenCalledTimes(1)
  })
  test('unticking stops the timer and the steady metronome', async () => {
    const s = metroSetup(); await tickOn(s)
    const box = s.el.querySelector('.notation-metro'); box.checked = false; box.dispatchEvent(new Event('change'))
    expect(s.clearTimer).toHaveBeenCalled()
    expect(s.metro.stop).toHaveBeenCalled()
  })
  test('hide stops the timer and the steady metronome', async () => {
    const s = metroSetup(); await tickOn(s)
    s.panel.hide()
    expect(s.clearTimer).toHaveBeenCalled()
    expect(s.metro.stop).toHaveBeenCalled()
  })
  test('tick, untick, tick during a slow load makes one metronome', async () => {
    let release
    const loadTone = jest.fn(() => new Promise((r) => { release = r }))
    const s = metroSetup({ loadTone }); s.panel.show(s.card); await flush()
    const box = s.el.querySelector('.notation-metro')
    for (const on of [true, false, true]) { box.checked = on; box.dispatchEvent(new Event('change')) }
    release(); await flush()
    expect(s.timers.length).toBe(1)
  })
  test('hiding during a slow load starts no timer', async () => {
    let release
    const loadTone = jest.fn(() => new Promise((r) => { release = r }))
    const s = metroSetup({ loadTone }); s.panel.show(s.card); await flush()
    const box = s.el.querySelector('.notation-metro'); box.checked = true; box.dispatchEvent(new Event('change'))
    s.panel.hide(); release(); await flush()
    expect(s.timers.length).toBe(0)
  })
  test('the Set bar 1 message goes when the metronome is unticked', async () => {
    const s = metroSetup({ anchor: null }); await tickOn(s)
    s.video.t = 3; s.run()
    expect(s.el.querySelector('.notation-msg-text').textContent).toBe('Set bar 1 first.')
    const box = s.el.querySelector('.notation-metro'); box.checked = false; box.dispatchEvent(new Event('change'))
    expect(s.el.querySelector('.notation-msg').hidden).toBe(true)
  })
})

function scoreWidth(s, w) {
  const score = s.el.querySelector('.notation-score')
  Object.defineProperty(score, 'clientWidth', { configurable: true, get: () => w.v })
}
test('the panel is marked narrow below 640 px of score and keeps the mark while hidden', async () => {
  const s = widthSetup(); s.w = 500
  const w = { v: 500 }; scoreWidth(s, w)
  s.panel.show(cardOf(xml)); await flush()
  expect(s.el.classList.contains('notation-narrow')).toBe(true)
  w.v = 900; s.fire()
  expect(s.el.classList.contains('notation-narrow')).toBe(false)
  w.v = 500; s.fire()
  expect(s.el.classList.contains('notation-narrow')).toBe(true)
  w.v = 0; s.fire()
  expect(s.el.classList.contains('notation-narrow')).toBe(true)
})

describe('score menu and default row', () => {
  const q = (s, c) => s.el.querySelector(c)
  async function open(opts) { const s = setup(opts); s.panel.show(s.card); await flush(); return s }
  test('the default row holds Play, Metronome, Mute video and the menu, as icons with their names', async () => {
    const s = await open()
    expect([...q(s, '.notation-row').children].map((c) => c.className.split(' ')[0])).toEqual(['notation-play', 'notation-metro-label', 'notation-metro-vol-label', 'notation-mute-label', 'notation-menu'])
    expect(q(s, '.notation-play').textContent).toBe('▶')
    expect(q(s, '.notation-play').getAttribute('aria-label')).toBe('Play notation')
    expect(q(s, '.notation-metro').getAttribute('aria-label')).toBe('Metronome')
    expect(q(s, '.notation-mute').getAttribute('aria-label')).toBe('Mute video')
    expect(q(s, '.notation-metro-label').textContent.trim()).toBe('')
    expect(q(s, '.notation-metro-label svg')).not.toBeNull()
    for (const c of ['.notation-metro-label', '.notation-mute-label']) expect(q(s, c).title).toBeTruthy()
  })
  test('click volume shows only while the metronome is on', async () => {
    const s = await open()
    const vol = q(s, '.notation-metro-vol-label'), box = q(s, '.notation-metro')
    expect(vol.hidden).toBe(true)
    box.checked = true; box.dispatchEvent(new Event('change'))
    expect(vol.hidden).toBe(false)
    box.checked = false; box.dispatchEvent(new Event('change'))
    expect(vol.hidden).toBe(true)
  })
  test('the score menu holds Note names, Clip bars only, Zoom, Sync score, Change, Fill chords, Open in score and Remove', async () => {
    const s = await open()
    expect([...q(s, '.notation-menu-list').children].map((c) => c.className)).toEqual(['notation-names-label', 'notation-clip-bars-label', 'notation-zoom', 'notation-sync-toggle', 'notation-change', 'notation-fill', 'notation-open-score', 'notation-remove'])
    expect(q(s, '.notation-menu-btn').getAttribute('aria-label')).toBe('Score menu')
    expect(q(s, '.notation-menu-btn').textContent).toBe('⋯')
  })
  test('the score menu closes on outside click, Escape and after an item', async () => {
    const s = await open()
    const menu = q(s, '.notation-menu'), box = q(s, '.notation-change-box')
    menu.open = true; document.body.click()
    expect(menu.open).toBe(false)
    menu.open = true; menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(menu.open).toBe(false)
    menu.open = true; click(s.el, '.notation-change')
    expect(menu.open).toBe(false)
    const was = q(s, '.notation-names').checked; menu.open = true; q(s, '.notation-names').click()
    expect(menu.open).toBe(false)
    expect(q(s, '.notation-names').checked).toBe(!was)
    expect(box.hidden).toBe(false)
  })
  test('closing the menu from one of its items puts focus on the menu button; hiding the panel closes the menu', async () => {
    const s = await open()
    const menu = q(s, '.notation-menu')
    menu.open = true; q(s, '.notation-names').focus(); q(s, '.notation-names').click()
    expect(menu.open).toBe(false)
    expect(document.activeElement).toBe(q(s, '.notation-menu-btn'))
    // Chosen with the mouse: focus is left to the page, so its keys work.
    menu.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    menu.open = true; q(s, '.notation-names').focus(); q(s, '.notation-names').click()
    expect(menu.open).toBe(false)
    expect(menu.contains(document.activeElement)).toBe(false)
    menu.open = true; s.panel.hide()
    expect(menu.open).toBe(false)
  })
  test('Escape in the menu closes it and does not reach the page', async () => {
    const s = await open()
    const seen = jest.fn(); document.addEventListener('keydown', seen)
    const menu = q(s, '.notation-menu'); menu.open = true
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    document.removeEventListener('keydown', seen)
    expect(menu.open).toBe(false); expect(seen).not.toHaveBeenCalled()
  })
  test('the readouts start at player at — and the toggle controls the sync bar; Done focuses the menu button', async () => {
    const s = await open()
    expect([...s.el.querySelectorAll('.notation-now')].map((n) => n.textContent)).toEqual(['player at —', 'player at —'])
    const t = q(s, '.notation-sync-toggle')
    expect(t.getAttribute('aria-controls')).toBe(q(s, '.notation-syncbar').id)
    expect(q(s, '.notation-syncbar').id).toBeTruthy()
    t.click(); click(s.el, '.notation-sync-done')
    expect(document.activeElement).toBe(q(s, '.notation-menu-btn'))
  })
  test("a panel that can't edit has no Sync score, Change, Fill or Remove in the menu; Note names stays", async () => {
    const el = document.createElement('div'); document.body.appendChild(el)
    const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
    createNotationPanel(el, { getVideoTime: () => 0, canEdit: () => false, getChordFloor: () => 0, saveChordLines: () => true, loadLibrary: () => Promise.resolve(), loadTone: () => Promise.resolve(), makeRenderer: () => r }).show(cardOf(xml))
    await flush()
    for (const c of ['.notation-sync-toggle', '.notation-change', '.notation-fill', '.notation-remove']) expect(el.querySelector(c).hidden).toBe(true)
    expect(el.querySelector('.notation-menu').hidden).toBe(false)
    expect(el.querySelector('.notation-names-label').hidden).toBe(false)
  })
})

test('Remove notation asks, then takes the score off the card and offers the sources again', async () => {
  const el = document.createElement('div'); document.body.appendChild(el)
  const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
  const onNotationChange = jest.fn(), confirm = jest.fn(() => false)
  const panel = createNotationPanel(el, { getVideoTime: () => 0, onNotationChange, confirm, loadLibrary: () => Promise.resolve(), loadTone: () => Promise.resolve(), makeRenderer: () => r })
  const card = cardOf(xml)
  panel.show(card); await flush()
  click(el, '.notation-remove')
  expect(confirm).toHaveBeenCalledWith('Remove this notation? Its bar 1, bar marks and tempo are removed too.')
  expect(card.notation.xml).toBe(xml); expect(onNotationChange).not.toHaveBeenCalled()
  confirm.mockReturnValue(true)
  click(el, '.notation-remove')
  expect('notation' in card).toBe(false)
  expect(onNotationChange).toHaveBeenCalledWith(null)
  expect(el.querySelector('.notation-empty').hidden).toBe(false)
  expect(el.querySelector('.notation-controls').hidden).toBe(true)
  expect(panel.isVisible()).toBe(false)
})

test('a score that cannot be edited has no Remove notation', async () => {
  const el = document.createElement('div'); document.body.appendChild(el)
  const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
  const panel = createNotationPanel(el, { getVideoTime: () => 0, canEdit: () => false, loadLibrary: () => Promise.resolve(), loadTone: () => Promise.resolve(), makeRenderer: () => r })
  panel.show(cardOf(xml)); await flush()
  expect(el.querySelector('.notation-remove').hidden).toBe(true)
})

describe('sync bar', () => {
  const q = (s, c) => s.el.querySelector(c)
  const last = (s) => s.onTimingChange.mock.calls.at(-1)[0]
  async function open(opts) { const s = setup(opts); s.panel.show(s.card); await flush(); return s }
  test('Sync score opens the sync bar with Start, Mark bars and Fix; Done closes it', async () => {
    const s = await open()
    const bar = q(s, '.notation-syncbar'), toggle = q(s, '.notation-sync-toggle')
    expect(bar.hidden).toBe(true)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.click()
    expect(bar.hidden).toBe(false)
    expect([...bar.querySelectorAll('.notation-step-label')].map((n) => n.textContent)).toEqual(['Start', 'Mark bars', 'Fix'])
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(s.panel.isSyncOpen()).toBe(true)
    click(s.el, '.notation-sync-done')
    expect(bar.hidden).toBe(true)
    expect(s.panel.isSyncOpen()).toBe(false)
  })
  test('the toggle says not synced until Bar 1 is set', async () => {
    const s = await open({ card: { notation: { xml, source: 'import', timing: { anchor: NaN, bpm: 120, marks: [] } } } })
    const toggle = q(s, '.notation-sync-toggle')
    expect(toggle.textContent).toBe('Sync score: not synced')
    expect(q(s, '.notation-menu-btn').getAttribute('aria-label')).toBe('Score menu, score not synced')
    expect(toggle.classList.contains('notation-unsynced')).toBe(true)
    toggle.click(); s.time.t = 9; click(s.el, '.notation-bar1')
    expect(toggle.textContent).toBe('Sync score')
    expect(q(s, '.notation-menu-btn').getAttribute('aria-label')).toBe('Score menu')
    expect(toggle.classList.contains('notation-unsynced')).toBe(false)
  })
  test('the player readouts show the time the here buttons use', async () => {
    const s = await open()
    click(s.el, '.notation-sync-toggle')
    s.time.t = 32.44; s.panel.tick()
    const nows = [...s.el.querySelectorAll('.notation-now')]
    expect(nows.map((n) => n.textContent)).toEqual(['player at 0:32.44', 'player at 0:32.44'])
    s.time.t = NaN; s.panel.tick()
    expect(nows.map((n) => n.textContent)).toEqual(['player at —', 'player at —'])
  })
  test('the readouts sit with Bar 1 starts here and with Sync here', async () => {
    const s = await open()
    const [a, b] = s.el.querySelectorAll('.notation-now')
    expect(a.previousElementSibling.className).toBe('notation-bar1')
    expect(b.previousElementSibling.className).toBe('notation-sync-here')
  })
  test('a new card closes the sync bar', async () => {
    const s = await open(); s.time.playing = true
    click(s.el, '.notation-sync-toggle')
    s.time.t = 11; click(s.el, '.notation-tap')
    expect(q(s, '.notation-sync-note').hidden).toBe(false)
    s.panel.show(cardOf(other)); await flush()
    expect(q(s, '.notation-syncbar').hidden).toBe(true)
    expect(s.panel.isSyncOpen()).toBe(false)
    expect(q(s, '.notation-sync-note').hidden).toBe(true)
    expect(q(s, '.notation-undo-tap').disabled).toBe(true)
  })
  test('opening and closing the sync bar tells the page once each, and hide closes it', async () => {
    const s = await open()
    const seen = []; document.addEventListener('notation-sync-toggle', (e) => seen.push(e.detail.open))
    click(s.el, '.notation-sync-toggle'); click(s.el, '.notation-sync-toggle'); click(s.el, '.notation-sync-toggle')
    s.panel.hide()
    expect(seen).toEqual([true, false, true, false])
    expect(s.el.querySelectorAll('.notation-steps > .notation-step').length).toBe(3)
  })
  test('the same card shown again keeps the sync bar open', async () => {
    const s = await open()
    click(s.el, '.notation-sync-toggle')
    s.panel.show(s.card); await flush()
    expect(s.panel.isSyncOpen()).toBe(true)
  })
  test('keys only tap while the sync bar is open', async () => {
    const s = await open(); s.time.playing = true; s.time.t = 12
    expect(s.panel.tapBar()).toBe(false)
    expect(s.onTimingChange).not.toHaveBeenCalled()
    click(s.el, '.notation-sync-toggle')
    expect(s.panel.tapBar()).toBe(true)
    expect(s.onTimingChange).toHaveBeenCalledTimes(1)
    click(s.el, '.notation-sync-done')
    expect(s.panel.undoTap()).toBe(false)
    expect(s.onTimingChange).toHaveBeenCalledTimes(1)
  })
  test('clicking a marker opens the sync bar with that point chosen', async () => {
    const r = {
      loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(),
      measureRects: () => [0, 1, 2, 3].map((i) => ({ index: i, left: i * 100, right: i * 100 + 90, top: 0 })),
    }
    const s = await open({ renderer: r, card: { notation: { xml, source: 'import', timing: { anchor: 10, bpm: 120, marks: [{ bar: 1, t: 12.5 }] } } } })
    await new Promise((res) => setTimeout(res, 30))
    const marks = s.el.querySelectorAll('.notation-mark')
    expect(marks.length).toBe(2)
    expect(s.panel.isSyncOpen()).toBe(false)
    q(s, '.notation-menu').open = true
    marks[1].click()
    expect(q(s, '.notation-menu').open).toBe(false)
    expect(s.panel.isSyncOpen()).toBe(true)
    expect(q(s, '.notation-point').textContent).toBe('Bar 2 at 0:12.50')
  })
  test('Sync on note click works only while the sync bar is open', async () => {
    const s = await open()
    const { onNoteClick } = s.makeRenderer.mock.calls[0][1]
    click(s.el, '.notation-sync-toggle')
    q(s, '.notation-note-sync').checked = true
    click(s.el, '.notation-sync-done')
    s.time.t = 13
    expect(onNoteClick({ measure: 1, beats: 5 })).toBe(false)
    expect(s.onTimingChange).not.toHaveBeenCalled()
    click(s.el, '.notation-sync-toggle')
    expect(onNoteClick({ measure: 1, beats: 5 })).toBe(true)
    expect(s.onTimingChange).toHaveBeenCalledTimes(1)
  })
  test('read-only panel shows no sync controls', async () => {
    const el = document.createElement('div'); document.body.appendChild(el)
    const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn() }
    const panel = createNotationPanel(el, { getVideoTime: () => 0, canEdit: () => false, loadLibrary: () => Promise.resolve(), loadTone: () => Promise.resolve(), makeRenderer: () => r })
    panel.show({ notation: { xml, source: 'import', timing: { anchor: NaN, bpm: 120, marks: [] } } }); await flush()
    const toggle = el.querySelector('.notation-sync-toggle')
    expect(toggle.hidden).toBe(true)
    expect(el.querySelector('.notation-syncbar').hidden).toBe(true)
    toggle.click()
    expect(panel.isSyncOpen()).toBe(false)
    expect(el.querySelector('.notation-syncbar').hidden).toBe(true)
  })
})

describe('takes, note clicks and points', () => {
  // simple-4-4: four bars of four beats. Bar 1 at 10 s, 120 bpm: bars every 2 s.
  const q = (s, c) => s.el.querySelector(c)
  const last = (s) => s.onTimingChange.mock.calls.at(-1)[0]
  async function open(opts) { const s = setup(opts); s.panel.show(s.card); await flush(); click(s.el, '.notation-sync-toggle'); return { ...s, note: q(s, '.notation-sync-note') } }
  const tapAt = (s, t) => { s.time.t = t; return s.panel.tapBar() }

  test('while the song plays each tap is the next bar, and Backspace takes taps back', async () => {
    const s = await open(); s.time.playing = true
    // Played at half the set tempo: guessing the nearest bar would skip bars.
    tapAt(s, 12); tapAt(s, 16); tapAt(s, 20)
    expect(last(s).marks).toEqual([{ bar: 1, t: 12 }, { bar: 2, t: 16 }, { bar: 3, t: 20 }])
    expect(s.note.textContent).toBe('Bar 4 is now at 0:20.00. Tap 3. Backspace undoes it.')
    expect(s.panel.undoTap()).toBe(true)
    expect(last(s).marks).toEqual([{ bar: 1, t: 12 }, { bar: 2, t: 16 }])
    expect(s.note.textContent).toBe('Took back the last tap. Bar 3 at 0:16.00 is the last one.')
    tapAt(s, 20.2)
    expect(last(s).marks.at(-1)).toEqual({ bar: 3, t: 20.2 })
    s.panel.undoTap(); s.panel.undoTap(); s.panel.undoTap()
    expect(last(s).marks).toEqual([])
    expect(s.panel.undoTap()).toBe(false)
  })
  test('a pause ends the take; the next tap goes to the nearest bar', async () => {
    const s = await open(); s.time.playing = true
    tapAt(s, 12); tapAt(s, 16)
    s.time.playing = false
    // A take would make this bar 4's end (two bars of 4 s); a new take takes the nearest bar start, bar 4 at 18 s.
    tapAt(s, 23.9)
    expect(last(s).marks).toEqual([{ bar: 1, t: 12 }, { bar: 2, t: 16 }, { bar: 3, t: 23.9 }])
    expect(s.note.textContent).toContain('Tap 1.')
  })
  test('Sync here on a bar, then tapping goes on from the next bar; a typed bar does not move a take', async () => {
    const s = await open(); s.time.playing = true
    const bar = q(s, '.notation-sync-bar'), beat = q(s, '.notation-sync-beat')
    bar.value = '3'; bar.dispatchEvent(new Event('input')); beat.value = ''; beat.dispatchEvent(new Event('input'))
    s.time.t = 15; click(s.el, '.notation-sync-here')
    bar.value = '1'; bar.dispatchEvent(new Event('input'))
    tapAt(s, 18); tapAt(s, 21)
    expect(last(s).marks).toEqual([{ bar: 2, t: 15 }, { bar: 3, t: 18 }, { bar: 4, t: 21 }])
  })
  test('Undo tap takes a tap back like Backspace, and is off with nothing to take back', async () => {
    const s = await open(); s.time.playing = true
    const undo = q(s, '.notation-undo-tap')
    expect(undo.disabled).toBe(true)
    tapAt(s, 12); tapAt(s, 16)
    expect(undo.disabled).toBe(false)
    undo.click(); undo.click()
    expect(last(s).marks).toEqual([])
    expect(undo.disabled).toBe(true)
  })
  test('timing shown from elsewhere (a discard, another score) ends the take', async () => {
    const s = await open(); s.time.playing = true
    tapAt(s, 12); tapAt(s, 16)
    s.card.notation.timing = { anchor: 10, bpm: 120, marks: [] }
    s.panel.show(s.card); await flush()
    expect(s.panel.undoTap()).toBe(false)
    expect(q(s, '.notation-undo-tap').disabled).toBe(true)
    // The panel's own change shown again keeps the take.
    tapAt(s, 12); s.panel.show(s.card); await flush()
    expect(s.panel.undoTap()).toBe(true)
  })
  test('Sync on note click puts the clicked note at the song time, only when on', async () => {
    const s = await open()
    const { onNoteClick } = s.makeRenderer.mock.calls[0][1]
    s.time.t = 13
    expect(onNoteClick({ measure: 1, beats: 5 })).toBe(false)
    expect(s.onTimingChange).not.toHaveBeenCalled()
    const box = q(s, '.notation-note-sync'); box.checked = true
    expect(onNoteClick({ measure: 1, beats: 5 })).toBe(true)
    expect(last(s).marks).toEqual([{ bar: 1, beat: 1, t: 13 }])
    expect(s.note.textContent).toBe('Bar 2 beat 2 is now at 0:13.00.')
  })
  test('Remove point removes the chosen point only', async () => {
    const s = await open()
    const remove = q(s, '.notation-remove-point')
    expect(remove.disabled).toBe(true)
    tapAt(s, 12.1); tapAt(s, 14.2)
    expect(remove.disabled).toBe(false)
    click(s.el, '.notation-remove-point')
    expect(last(s).marks).toEqual([{ bar: 1, t: 12.1 }])
    expect(s.note.textContent).toBe('Removed Bar 3.')
    expect(remove.disabled).toBe(true)
  })
})

describe('Clip bars only', () => {
  const KEY = 'cupitor:notationClipBars'
  // Four whole-note bars from 10 s at 120 a minute: bars start at 10, 12, 14, 16. The clip plays 12.5 to 15 s: bars 2 and 3.
  const fakeRenderer = () => ({
    loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(),
    showBars: jest.fn(), showFull: jest.fn(),
    measureRects: () => [0, 1, 2, 3].map((i) => ({ index: i, left: i * 100, right: i * 100 + 90, top: 0 })),
  })
  const clipCard = (over = {}, timing = { anchor: 10, bpm: 120, marks: [] }) => ({ startTimestamp: 12.5, endTimestamp: 15, notation: { xml, source: 'import', timing }, ...over })
  const make = async ({ clipBars = true, renderer = fakeRenderer(), card = clipCard(), extra = {} } = {}) => {
    const el = document.createElement('div'); document.body.appendChild(el)
    const time = { t: 0 }
    const panel = createNotationPanel(el, { getVideoTime: () => time.t, seekVideo: jest.fn(), onTimingChange: jest.fn(), loadLibrary: () => Promise.resolve(), loadTone: () => Promise.resolve(), makeRenderer: () => renderer, clipBars, ...extra })
    panel.show(card); await flush(); await new Promise((r) => setTimeout(r, 30))
    return { el, r: renderer, panel, card, time }
  }
  beforeEach(() => localStorage.removeItem(KEY))
  const box = (s) => s.el.querySelector('.notation-clip-bars')
  const label = (s) => s.el.querySelector('.notation-clip-bars-label')

  test('on by default, next to Note names, and shows only the clip bars', async () => {
    const s = await make()
    expect(label(s).hidden).toBe(false)
    expect(label(s).textContent.trim()).toBe('Clip bars only')
    expect(box(s).checked).toBe(true)
    expect(s.el.querySelector('.notation-names-label').nextElementSibling).toBe(label(s))
    expect(s.r.showBars).toHaveBeenCalledTimes(1)
    expect(s.r.showBars).toHaveBeenCalledWith(1, 2)
  })
  test('while the sync bar is open the whole score shows; Done shows the clip bars again', async () => {
    const s = await make()
    s.el.querySelector('.notation-sync-toggle').click()
    expect(s.r.showFull).toHaveBeenCalledTimes(1)
    expect(box(s).disabled).toBe(true)
    // A new point changes nothing on screen while syncing.
    s.time.t = 12.2; s.el.querySelector('.notation-tap').click()
    expect(s.r.showBars).toHaveBeenCalledTimes(1)
    s.el.querySelector('.notation-sync-done').click()
    expect(box(s).disabled).toBe(false)
    expect(s.r.showBars).toHaveBeenCalledTimes(2)
  })
  test('unticking shows the whole score and is remembered; ticking again shows the bars', async () => {
    const s = await make()
    box(s).click()
    expect(s.r.showFull).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(KEY)).toBe('0')
    box(s).click()
    expect(s.r.showBars).toHaveBeenLastCalledWith(1, 2)
    expect(localStorage.getItem(KEY)).toBe('1')
    const t = await make()
    expect(box(t).checked).toBe(true)
    localStorage.setItem(KEY, '0')
    const u = await make()
    expect(box(u).checked).toBe(false)
    expect(u.r.showBars).not.toHaveBeenCalled()
  })
  test('a panel without the option (the song view) never offers it', async () => {
    const s = await make({ clipBars: false })
    expect(label(s).hidden).toBe(true)
    expect(s.r.showBars).not.toHaveBeenCalled()
  })
  test('hidden, and the whole score shown, when the score is not synced or the card has no clip time', async () => {
    const a = await make({ card: clipCard({}, { anchor: null, bpm: 120, marks: [] }) })
    expect(label(a).hidden).toBe(true)
    expect(a.r.showBars).not.toHaveBeenCalled()
    const b = await make({ card: clipCard({ endTimestamp: undefined }) })
    expect(label(b).hidden).toBe(true)
    expect(b.r.showBars).not.toHaveBeenCalled()
  })
  test('the cursor is hidden while the song is on a bar that is not shown', async () => {
    const s = await make()
    s.time.t = 11; s.panel.tick()
    expect(s.r.showCursorBetween).not.toHaveBeenCalled()
    expect(s.r.hideCursor).toHaveBeenCalled()
    s.time.t = 13; s.panel.tick()
    expect(s.r.showCursorBetween).toHaveBeenCalled()
  })
  test('markers over bars that are not shown are not drawn', async () => {
    const card = clipCard({}, { anchor: 10, bpm: 120, marks: [{ bar: 1, t: 12.5 }, { bar: 3, t: 16.5 }] })
    const s = await make({ card })
    expect(Array.from(s.el.querySelectorAll('.notation-mark'), (m) => m.title)).toEqual([expect.stringContaining('Bar 2')])
    box(s).click(); await new Promise((r) => setTimeout(r, 30))
    expect(s.el.querySelectorAll('.notation-mark').length).toBe(3)
  })
  test('a reused renderer is given the range of the card now shown', async () => {
    const s = await make()
    s.panel.show(clipCard({ startTimestamp: 10, endTimestamp: 11 })); await flush()
    expect(s.r.showBars).toHaveBeenLastCalledWith(0, 0)
    s.panel.show(clipCard({ startTimestamp: undefined })); await flush()
    expect(s.r.showFull).toHaveBeenCalledTimes(1)
    expect(label(s).hidden).toBe(true)
    s.panel.show(clipCard()); await flush()
    expect(s.r.showBars).toHaveBeenLastCalledWith(1, 2)
  })
  test('a range that has not changed does not redraw', async () => {
    const s = await make()
    s.panel.show(clipCard()); await flush()
    expect(s.r.showBars).toHaveBeenCalledTimes(1)
  })
  test('after Done the shown range follows where bar 1 moved', async () => {
    const s = await make()
    s.panel.show(s.card); await flush()
    s.el.querySelector('.notation-sync-toggle').click()
    s.time.t = 8; s.el.querySelector('.notation-bar1').click() // bar 1 at 8 s: the clip is bars 3 and 4 (12.5 to 15 s is 9 to 14 s into the score)
    s.el.querySelector('.notation-sync-done').click()
    expect(s.r.showBars).toHaveBeenLastCalledWith(2, 3)
  })
  test('Play notation plays only the shown bars', async () => {
    const buildSchedule = jest.fn(() => [{ midi: 60, time: 0, duration: 1, beat: 4 }])
    const fake = { setSchedule: jest.fn(), play: jest.fn().mockResolvedValue(), stop: jest.fn() }
    const s = await make({ extra: { buildSchedule, makePlayer: () => fake, pauseVideo: jest.fn(), now: () => 0 } })
    s.el.querySelector('.notation-play').click(); await flush()
    const opts = buildSchedule.mock.calls.at(-1)[1]
    expect(opts.fromBeat).toBe(4)
    expect(opts.toBeat).toBeGreaterThan(11.99); expect(opts.toBeat).toBeLessThan(12)
    s.el.querySelector('.notation-play').click()
    box(s).click()
    s.el.querySelector('.notation-play').click(); await flush()
    expect(buildSchedule.mock.calls.at(-1)[1].fromBeat).toBeUndefined()
  })
  test('opening or closing the sync bar stops Play notation, as the bars drawn change', async () => {
    const fake = { setSchedule: jest.fn(), play: jest.fn().mockResolvedValue(), stop: jest.fn() }
    const s = await make({ extra: { buildSchedule: () => [{ midi: 60, time: 0, duration: 1, beat: 4 }], makePlayer: () => fake, pauseVideo: jest.fn(), now: () => 0 } })
    const play = s.el.querySelector('.notation-play')
    play.click(); await flush()
    expect(play.getAttribute('aria-label')).toBe('Stop')
    s.el.querySelector('.notation-sync-toggle').click()
    expect(play.getAttribute('aria-label')).toBe('Play notation')
    play.click(); await flush()
    expect(play.getAttribute('aria-label')).toBe('Stop')
    s.el.querySelector('.notation-sync-done').click()
    expect(play.getAttribute('aria-label')).toBe('Play notation')
  })
  test('hiding the panel or switching cards while syncing draws the score once, for what is shown next', async () => {
    const s = await make()
    s.el.querySelector('.notation-sync-toggle').click()
    expect(s.r.showFull).toHaveBeenCalledTimes(1)
    s.panel.hide()
    expect(s.r.showBars).toHaveBeenCalledTimes(1)
    s.panel.show(s.card); await flush()
    expect(s.r.showBars).toHaveBeenCalledTimes(2)
    s.el.querySelector('.notation-sync-toggle').click()
    s.panel.show(clipCard({ startTimestamp: 10, endTimestamp: 11 })); await flush()
    expect(s.r.showBars.mock.calls.slice(2)).toEqual([[0, 0]])
  })
})

describe('score zoom', () => {
  const KEY = 'cupitor:music:sheetZoom'
  beforeEach(() => localStorage.removeItem(KEY))
  // Two scores in one panel, each with a host of width `w` while it is shown.
  function zoomSetup() {
    const s = { w: 600, renderers: [] }
    const el = document.createElement('div'); document.body.appendChild(el)
    s.panel = createNotationPanel(el, {
      getVideoTime: () => 0, onTimingChange: jest.fn(), loadLibrary: () => Promise.resolve(), loadTone: () => Promise.resolve(),
      makeRenderer: (host) => {
        Object.defineProperty(host, 'clientWidth', { get: () => (host.hidden || el.hidden ? 0 : s.w) })
        const r = { loadDetail: jest.fn().mockResolvedValue(), showCursorBetween: jest.fn(), hideCursor: jest.fn(), applyResponsiveZoom: jest.fn(), setUserZoom: jest.fn() }
        s.renderers.push(r)
        return r
      },
    })
    s.el = el
    return s
  }
  const cardOfXml = (x) => ({ notation: { xml: x, source: 'import', timing: { anchor: 1, bpm: 60, marks: [] } } })
  const q = (s, sel) => s.el.querySelector(sel)

  test('the score menu has smaller, level and larger buttons after the view choices; they step the shown score and the level is saved', async () => {
    const s = zoomSetup(); s.panel.show(cardOfXml(xml)); await flush()
    const [r] = s.renderers
    expect(q(s, '.notation-menu-list').children[2].classList.contains('notation-zoom')).toBe(true)
    expect(q(s, '.notation-zoom-reset').textContent).toBe('100%')
    q(s, '.notation-zoom-in').click()
    expect(r.setUserZoom).toHaveBeenLastCalledWith(1.1, { redraw: true })
    expect(q(s, '.notation-zoom-reset').textContent).toBe('110%')
    expect(localStorage.getItem(KEY)).toBe('1.1')
    q(s, '.notation-zoom-out').click(); q(s, '.notation-zoom-out').click()
    expect(r.setUserZoom).toHaveBeenLastCalledWith(0.9, { redraw: true })
    q(s, '.notation-zoom-reset').click()
    expect(r.setUserZoom).toHaveBeenLastCalledWith(1, { redraw: true })
    expect(localStorage.getItem(KEY)).toBe('1')
  })

  test('the score menu stays open while the zoom buttons are pressed', async () => {
    const s = zoomSetup(); s.panel.show(cardOfXml(xml)); await flush()
    q(s, '.notation-menu-btn').click()
    expect(q(s, '.notation-menu').open).toBe(true)
    q(s, '.notation-zoom-in').click(); q(s, '.notation-zoom-reset').click()
    expect(q(s, '.notation-menu').open).toBe(true)
    q(s, '.notation-names').click()
    expect(q(s, '.notation-menu').open).toBe(false)
  })

  test('the buttons stop at 50% and 200%', async () => {
    localStorage.setItem(KEY, '2')
    const s = zoomSetup(); s.panel.show(cardOfXml(xml)); await flush()
    expect(q(s, '.notation-zoom-in').disabled).toBe(true)
    expect(q(s, '.notation-zoom-out').disabled).toBe(false)
    localStorage.setItem(KEY, '0.5')
    s.panel.show(cardOfXml(xml)); await flush()
    expect(q(s, '.notation-zoom-out').disabled).toBe(true)
    expect(q(s, '.notation-zoom-reset').textContent).toBe('50%')
  })

  test('a saved level is given to a new score before it is laid out', async () => {
    localStorage.setItem(KEY, '1.5')
    const s = zoomSetup(); s.panel.show(cardOfXml(xml)); await flush()
    const [r] = s.renderers
    expect(r.setUserZoom).toHaveBeenCalledWith(1.5)
    expect(r.setUserZoom.mock.invocationCallOrder[0]).toBeLessThan(r.applyResponsiveZoom.mock.invocationCallOrder[0])
  })

  test('a score that is not shown keeps the level and is laid out again when it is shown', async () => {
    const s = zoomSetup()
    const a = cardOfXml(xml), b = cardOfXml(xml + '<!-- b -->')
    s.panel.show(a); await flush(); s.panel.show(b); await flush()
    const [ra, rb] = s.renderers
    const before = ra.applyResponsiveZoom.mock.calls.length
    q(s, '.notation-zoom-in').click()
    expect(rb.setUserZoom).toHaveBeenLastCalledWith(1.1, { redraw: true })
    expect(ra.setUserZoom).toHaveBeenLastCalledWith(1.1, { redraw: false })
    s.panel.show(a); await flush()
    expect(ra.applyResponsiveZoom.mock.calls.length).toBe(before + 1)
  })

  test('a level saved elsewhere is picked up when the panel is shown', async () => {
    const s = zoomSetup(); const c = cardOfXml(xml); s.panel.show(c); await flush()
    localStorage.setItem(KEY, '1.25')
    s.panel.show(c); await flush()
    expect(s.renderers[0].setUserZoom).toHaveBeenLastCalledWith(1.25, { redraw: true })
    expect(q(s, '.notation-zoom-reset').textContent).toBe('125%')
  })

  test('Ctrl + wheel over the score zooms it and is kept from the page; a plain wheel scrolls', async () => {
    const s = zoomSetup(); s.panel.show(cardOfXml(xml)); await flush()
    const wheel = (init) => { const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }); q(s, '.notation-score').dispatchEvent(e); return e }
    expect(wheel({ deltaY: -100 }).defaultPrevented).toBe(false)
    expect(q(s, '.notation-zoom-reset').textContent).toBe('100%')
    expect(wheel({ deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(q(s, '.notation-zoom-reset').textContent).toBe('110%')
  })

  test('a renderer without zoom is left alone', async () => {
    const s = setup(); s.panel.show(s.card); await flush()
    expect(() => s.el.querySelector('.notation-zoom-in').click()).not.toThrow()
  })
})
