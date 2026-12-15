/** @jest-environment jsdom */
import fs from 'fs'
import path from 'path'
import { notationFromFile, notationFromPiece, replaceNotation, openInScoreUrl } from './notation-sources.js'
import { playedBars, MAX_NOTATION_BYTES } from './clip-notation.js'

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/notation/simple-4-4.musicxml'), 'utf8')

test('notationFromFile accepts a valid score', () => {
  const r = notationFromFile('a.musicxml', xml)
  expect(r.ok).toBe(true)
  expect(r.notation.xml).toBe(xml)
  expect(r.notation.source).toEqual({ kind: 'import', name: 'a.musicxml' })
  expect(r.notation.timing.anchor).toBeNull()
  expect(r.notation.timing.marks).toEqual([])
  expect(r.notation.timing.bpm).toBeGreaterThan(0)
})

test('notationFromFile refuses an oversize or invalid file', () => {
  expect(notationFromFile('big.xml', 'x'.repeat(MAX_NOTATION_BYTES + 1)).ok).toBe(false)
  const bad = notationFromFile('bad.xml', '<score-partwise><oops')
  expect(bad.ok).toBe(false)
  expect(typeof bad.error).toBe('string')
})

describe('notationFromPiece', () => {
  const detail = { meta: {}, voices: [], format: 'musicxml', source: xml }
  test('encodes the piece id in the details URL', async () => {
    const fetchJson = jest.fn().mockResolvedValue(detail)
    await notationFromPiece({ system: 'western', pieceId: 'a b/../c?x#y', from: 1, to: 1, fetchJson })
    expect(fetchJson.mock.calls[0][0]).toMatch(/\/details\/a%20b%2F..%2Fc%3Fx%23y\.json$/)
  })
  test('cuts the chosen bars', async () => {
    const fetchJson = jest.fn().mockResolvedValue(detail)
    const r = await notationFromPiece({ system: 'western', pieceId: 'p1', title: 'Tune', from: 2, to: 3, fetchJson })
    expect(fetchJson.mock.calls[0][0]).toMatch(/\/western\/details\/p1\.json$/)
    expect(r.ok).toBe(true)
    expect(playedBars(r.notation.xml).length).toBe(2)
    expect(r.notation.source).toEqual({ kind: 'piece', system: 'western', piece: 'p1', title: 'Tune', bars: [2, 3] })
  })
  test('a failed fetch says it could not load', async () => {
    const r = await notationFromPiece({ system: 'western', pieceId: 'p1', from: 1, to: 2, fetchJson: jest.fn().mockRejectedValue(new Error('404')) })
    expect(r).toEqual({ ok: false, error: "Couldn't load that piece." })
  })
  test('a bad bar range is refused', async () => {
    const fetchJson = jest.fn().mockResolvedValue(detail)
    expect((await notationFromPiece({ system: 'western', pieceId: 'p', from: 3, to: 2, fetchJson })).ok).toBe(false)
    expect((await notationFromPiece({ system: 'western', pieceId: 'p', from: 9, to: 10, fetchJson })).ok).toBe(false)
  })
  test('a piece without a score is refused', async () => {
    const r = await notationFromPiece({ system: 'western', pieceId: 'p', from: 1, to: 1, fetchJson: async () => ({ format: 'notes' }) })
    expect(r.ok).toBe(false)
  })
})

test('replaceNotation keeps or resets timing', () => {
  const old = { xml: 'a', source: {}, timing: { anchor: 5, bpm: 100, marks: [{ bar: 2, t: 8 }] } }
  const next = { xml: 'b', source: { kind: 'import', name: 'n' }, timing: { anchor: null, bpm: 90, marks: [] } }
  const card = { id: 1, notation: old }
  const kept = replaceNotation(card, next, { keepTiming: true })
  expect(kept.notation.xml).toBe('b')
  expect(kept.notation.timing).toEqual(old.timing)
  const reset = replaceNotation(card, next, { keepTiming: false })
  expect(reset.notation.timing).toEqual(next.timing)
  expect(replaceNotation({ id: 2 }, next, { keepTiming: true }).notation.timing).toEqual(next.timing)
  expect(card.notation).toBe(old)
})

test('openInScoreUrl', () => {
  expect(openInScoreUrl({ kind: 'piece', system: 'sargam', piece: 'a b', bars: [2, 5] }))
    .toBe('music.html?system=sargam&piece=a%20b&bars=2-5')
  expect(openInScoreUrl({ kind: 'import', name: 'x' })).toBeNull()
  expect(openInScoreUrl(null)).toBeNull()
})

test('a note-text piece is refused', async () => {
  const r = await notationFromPiece({ system: 'sargam', pieceId: 'p', from: 1, to: 1, fetchJson: async () => ({ format: 'notes', source: 'S R G M' }) })
  expect(r).toEqual({ ok: false, error: 'This piece has no score to take bars from.' })
})

describe('source controls', () => {
  const { createSourceControls } = require('./notation-sources.js')
  const flush = () => new Promise((r) => setTimeout(r, 0))
  test('lists only musicxml pieces; a failed index can be retried', async () => {
    const loadIndex = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'a', title: 'A', format: 'musicxml' }, { id: 'b', title: 'B', format: 'notes' }])
    const c = createSourceControls(document, { accept: jest.fn(), loadIndex })
    c.el.querySelector('.notation-library-open').click(); await flush()
    expect(c.el.querySelector('.notation-source-msg').textContent).toBe("Couldn't load the music library.")
    c.el.querySelector('.notation-lib-retry').click(); await flush()
    const titles = Array.from(c.el.querySelectorAll('.notation-lib-result')).map((b) => b.textContent)
    expect(titles).toEqual(['A'])
    expect(loadIndex).toHaveBeenCalledTimes(2)
  })
  test('a thrown index load retries on reopen', async () => {
    const loadIndex = jest.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue([{ id: 'a', title: 'A', format: 'musicxml' }])
    const c = createSourceControls(document, { accept: jest.fn(), loadIndex })
    const open = c.el.querySelector('.notation-library-open')
    open.click(); await flush(); open.click(); open.click(); await flush()
    expect(loadIndex).toHaveBeenCalledTimes(2)
    expect(c.el.querySelectorAll('.notation-lib-result').length).toBe(1)
  })
})
