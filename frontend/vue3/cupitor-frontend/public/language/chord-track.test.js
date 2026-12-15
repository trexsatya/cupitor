import { parseChordSymbol, chordWindow, lastLineEnd, nextLineNumber, createTapSession, linesFromBarChords, recentChords, importChordLines, appendChordBlocks } from './chord-track.js'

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

describe('recentChords', () => {
  test('newest first, no repeats', () => expect(recentChords(['C', 'G', 'Am'], 'G')).toEqual(['G', 'C', 'Am']))
  test('keeps at most 8', () => {
    const list = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
    expect(recentChords(list, 'Dm')).toEqual(['Dm', 'A', 'B', 'C', 'D', 'E', 'F', 'G'])
  })
  test('ignores blank', () => expect(recentChords(['C'], '  ')).toEqual(['C']))
  test('trims', () => expect(recentChords([], ' Am7 ')).toEqual(['Am7']))
})

describe('importChordLines', () => {
  const file = '1\n00:00:00,000 --> 00:00:04,000\nC\n\n2\n00:00:04,000 --> 00:00:09,000\nF\n\n3\n00:00:10,000 --> 00:00:12,000\nG\n\n4\n00:00:12,000 --> 00:00:15,500\nAm\n'
  test('keeps entries at or after the last line end, renumbered', () => {
    const r = importChordLines(file, SRT)
    expect(r.skipped).toBe(2)
    expect(r.lines).toEqual([
      { index: 3, start: 10, end: 12, text: 'G' },
      { index: 4, start: 12, end: 15.5, text: 'Am' },
    ])
  })
  test('empty track starts at 1 and skips nothing', () => {
    const r = importChordLines(file, '')
    expect(r.skipped).toBe(0)
    expect(r.lines.map(l => l.index)).toEqual([1, 2, 3, 4])
  })
  test('not an srt gives no lines', () => expect(importChordLines('hello', SRT)).toEqual({ lines: [], skipped: 0 }))
})

describe('appendChordBlocks', () => {
  const lines = [{ start: 10, end: 12, text: 'G' }, { start: 12, end: 14, text: 'C' }]
  test('appends after the current text, numbered from it', () => {
    const out = appendChordBlocks(SRT, lines)
    expect(out.startsWith(SRT)).toBe(true)
    expect(out.slice(SRT.length)).toBe('\n3\n00:00:10,000 --> 00:00:12,000\nG\n\n4\n00:00:12,000 --> 00:00:14,000\nC\n')
  })
  test('a stale local copy cannot change a longer remote', () => {
    const remote = SRT + '\n3\n00:00:10,000 --> 00:00:20,000\nF\n'
    expect(() => appendChordBlocks(remote, lines)).toThrow(/0:20/)
    const later = [{ start: 20, end: 22, text: 'G' }]
    const out = appendChordBlocks(remote, later)
    expect(out.startsWith(remote)).toBe(true)
    expect(out.slice(remote.length)).toBe('\n4\n00:00:20,000 --> 00:00:22,000\nG\n')
  })
  test('numbers continue from the highest number, ignoring caller indexes', () => {
    const remote = '7\n00:00:00,000 --> 00:00:05,000\nAm\n'
    const out = appendChordBlocks(remote, [{ index: 1, start: 5, end: 6, text: 'G' }])
    expect(out).toBe(remote + '\n8\n00:00:05,000 --> 00:00:06,000\nG\n')
  })
  test('adds the separating newline when the text has none', () => {
    const remote = '1\n00:00:00,000 --> 00:00:05,000\nAm'
    expect(appendChordBlocks(remote, [{ start: 5, end: 6, text: 'G' }])).toBe(remote + '\n\n2\n00:00:05,000 --> 00:00:06,000\nG\n')
  })
  test('keeps CRLF text unchanged and uses CRLF', () => {
    const remote = '1\r\n00:00:00,000 --> 00:00:05,000\r\nAm\r\n'
    expect(appendChordBlocks(remote, [{ start: 5, end: 6, text: 'G' }])).toBe(remote + '\r\n2\r\n00:00:05,000 --> 00:00:06,000\r\nG\r\n')
  })
  test('empty remote starts at 1', () => {
    expect(appendChordBlocks('', lines)).toBe('1\n00:00:10,000 --> 00:00:12,000\nG\n\n2\n00:00:12,000 --> 00:00:14,000\nC\n')
    expect(appendChordBlocks(null, lines.slice(0, 1))).toBe('1\n00:00:10,000 --> 00:00:12,000\nG\n')
  })
  test('refuses overlapping or out-of-order lines', () => {
    expect(() => appendChordBlocks('', [{ start: 0, end: 5, text: 'C' }, { start: 4, end: 6, text: 'G' }])).toThrow(/overlap|order/i)
    expect(() => appendChordBlocks('', [{ start: 5, end: 6, text: 'C' }, { start: 0, end: 1, text: 'G' }])).toThrow(/overlap|order/i)
  })
  test.each([
    [{ start: 2, end: 2, text: 'C' }],
    [{ start: 3, end: 2, text: 'C' }],
    [{ start: NaN, end: 2, text: 'C' }],
    [{ start: 1, end: 2, text: '  ' }],
    [{ start: 1, end: 2 }],
  ])('refuses a bad line %o', line => expect(() => appendChordBlocks('', [line])).toThrow(Error))
  test('refuses no lines', () => expect(() => appendChordBlocks(SRT, [])).toThrow(/No chord/))
  test('a start a hair under the end (same millisecond) is accepted', () => {
    expect(() => appendChordBlocks(SRT, [{ start: 9.9999, end: 11, text: 'G' }])).not.toThrow()
  })
})
