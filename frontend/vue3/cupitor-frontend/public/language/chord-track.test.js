import { parseChordSymbol, chordWindow, lastLineEnd, nextLineNumber, createTapSession, linesFromBarChords } from './chord-track.js'

const SRT = '1\n00:00:00,000 --> 00:00:05,000\nAm\n\n2\n00:00:05,000 --> 00:00:10,000\nG\n'

describe('parseChordSymbol', () => {
  test('known chord', () => expect(parseChordSymbol('Am7')).toMatchObject({ symbol: 'Am7', known: true, noChord: false }))
  test('slash chord', () => expect(parseChordSymbol('A/C#')).toMatchObject({ symbol: 'A/C#', bass: 'C#', known: true }))
  test.each(['N.C.', 'nc', 'NC'])('no chord %s', s => expect(parseChordSymbol(s)).toMatchObject({ noChord: true, known: true }))
  test.each(['Cadd9', 'Dsus2', 'Bbm7b5'])('unknown %s kept unchanged', s => expect(parseChordSymbol(s)).toMatchObject({ known: false, text: s }))
  test('empty', () => expect(parseChordSymbol('')).toMatchObject({ known: false }))
  test('uses first non-empty line, text unchanged', () => {
    const r = parseChordSymbol('\n  G7 \nlyrics')
    expect(r.symbol).toBe('G7')
    expect(r.text).toBe('\n  G7 \nlyrics')
  })
  test('never throws', () => expect(() => parseChordSymbol(undefined)).not.toThrow())
})

describe('chordWindow', () => {
  const lines = [{ ts: 0, te: 2, text: 'C' }, { ts: 2, te: 4, text: 'G' }, { ts: 4, te: 6, text: 'F' }]
  test('current and next', () => {
    const w = chordWindow(lines, 2.5)
    expect(w.current).toBe(lines[1])
    expect(w.next).toEqual([lines[2]])
  })
  test('gap gives null current', () => expect(chordWindow(lines, 7)).toEqual({ current: null, next: [] }))
})

describe('srt helpers', () => {
  test('lastLineEnd and nextLineNumber', () => {
    expect(lastLineEnd(SRT)).toBe(10)
    expect(nextLineNumber(SRT)).toBe(3)
  })
  test('empty', () => {
    expect(lastLineEnd('')).toBe(0)
    expect(nextLineNumber('')).toBe(1)
  })
})

describe('createTapSession', () => {
  test('refuses a tap before the last line end', () => {
    const r = createTapSession(SRT).tap(9, 'G')
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/0:10/)
  })
  test('builds lines and leaves the input alone', () => {
    const copy = SRT
    const s = createTapSession(SRT)
    expect(s.tap(10, 'G')).toEqual({ ok: true })
    expect(s.tap(12, 'C')).toEqual({ ok: true })
    expect(s.finish(15)).toEqual([{ index: 3, start: 10, end: 12, text: 'G' }, { index: 4, start: 12, end: 15, text: 'C' }])
    expect(SRT).toBe(copy)
  })
  test('refuses a too-quick second tap', () => {
    const s = createTapSession('')
    s.tap(1, 'C')
    expect(s.tap(1.03, 'G').ok).toBe(false)
  })
  test('drops a too-short last line', () => {
    const s = createTapSession('')
    s.tap(1, 'C')
    expect(s.finish(1.02)).toEqual([])
  })
})

describe('linesFromBarChords', () => {
  test('merges equal chords', () => expect(linesFromBarChords([0, 2, 4, 6], ['C', 'C', 'G'])).toEqual([{ start: 0, end: 4, text: 'C' }, { start: 4, end: 6, text: 'G' }]))
  test('skips null chords and does not merge across them', () =>
    expect(linesFromBarChords([0, 2, 4, 6], ['C', null, 'C'])).toEqual([{ start: 0, end: 2, text: 'C' }, { start: 4, end: 6, text: 'C' }]))
})
