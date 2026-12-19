import { parseChordSymbol, chordWindow, lastLineEnd, nextLineNumber, linesFromBarChords, recentChords, importChordLines, appendChordBlocks, chordLinesOf, chordSrtText, chordIndexAt, tapChord, finishTaps, moveChordStart, renameChord, deleteChord, formatChordStart, createTapEditSession, tapViewLines } from './chord-track.js'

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

const chordSrt = '1\n00:00:01,000 --> 00:00:03,000\nC\n\n2\n00:00:03,000 --> 00:00:05,000\nG\n\n3\n00:00:05,000 --> 00:00:07,000\nAm\n\n4\n00:00:07,000 --> 00:00:09,000\nF\n'
const L = chordLinesOf(chordSrt)

describe('chord track editing', () => {
  test('chordLinesOf and chordSrtText round-trip, renumbered from 1', () => {
    const out = chordSrtText(chordLinesOf('7\n00:00:03,000 --> 00:00:05,000\nG\n\n2\n00:00:01,000 --> 00:00:03,000\nC\n'))
    expect(out).toBe('1\n00:00:01,000 --> 00:00:03,000\nC\n\n2\n00:00:03,000 --> 00:00:05,000\nG\n')
    expect(chordSrtText([], '\r\n')).toBe('')
    expect(chordSrtText(chordLinesOf(out), '\r\n')).toMatch(/^1\r\n00:00:01,000 --> 00:00:03,000\r\nC\r\n\r\n2\r\n/)
  })
  test('chordIndexAt finds the chord playing now, with a hair of tolerance', () => {
    expect(chordIndexAt(L, 4.999)).toBe(2); expect(chordIndexAt(L, 3)).toBe(1)
    expect(chordIndexAt(L, 0.5)).toBe(-1); expect(chordIndexAt(L, 9.5)).toBe(-1)
  })
  test('a tap between two chords starts one there and the chord before ends there', () => {
    const r = tapChord(L, 4, 'Em')
    expect(r.lines.map(l => [l.start, l.end, l.text])).toEqual([[1, 3, 'C'], [3, 4, 'G'], [4, 5, 'Em'], [5, 7, 'Am'], [7, 9, 'F']])
    expect(r.at).toBe(2); expect(L[1].end).toBe(5)
  })
  test('a tap within 0.05 s of a start replaces that chord, timing kept', () => {
    expect(tapChord(L, 5.03, 'Dm').lines[2]).toEqual({ start: 5, end: 7, text: 'Dm' })
    expect(tapChord(L, 4.97, 'Dm').lines).toHaveLength(4)
  })
  test('before the first chord it lasts until the first chord', () =>
    expect(tapChord(L, 0.5, 'N.C.').lines[0]).toEqual({ start: 0.5, end: 1, text: 'N.C.' }))
  test('inside the last chord it keeps the old end', () =>
    expect(tapChord(L, 8, 'E').lines.slice(-2).map(l => [l.start, l.end])).toEqual([[7, 8], [8, 9]]))
  test('after the last chord it stays open until the next tap', () => {
    const a = tapChord(L, 10, 'C'), b = tapChord(a.lines, 12, 'G')
    expect(a.lines.at(-1).end).toBeNull()
    expect(b.lines.slice(-2).map(l => [l.start, l.end])).toEqual([[10, 12], [12, null]])
  })
  test('after the last chord has ended, a tap stretches that chord up to it', () => {
    const r = tapChord(L, 12, 'C').lines
    expect(r.at(-2)).toEqual({ ...L.at(-1), end: 12 })
    expect(L.at(-1).end).toBe(9)
  })
  test('Done, a tap inside the last chord, then a tap past its end leave no gap', () => {
    const first = finishTaps(tapChord([], 22.867, 'C').lines, 24.833).lines
    const later = tapChord(tapChord(first, 24.159, 'G').lines, 27.994, 'Am').lines
    expect(later.map(l => [l.start, l.end])).toEqual([[22.867, 24.159], [24.159, 27.994], [27.994, null]])
  })
  test('a tap in a gap between two chords closes the gap', () => {
    const gap = [{ start: 1, end: 2, text: 'C' }, { start: 5, end: 7, text: 'G' }]
    expect(tapChord(gap, 4, 'Am').lines.map(l => [l.start, l.end])).toEqual([[1, 4], [4, 5], [5, 7]])
  })
  test('a tap in the last 0.05 s of the last chord ends that chord there', () => {
    const r = tapChord(L, 8.97, 'E')
    expect(r.lines.slice(-2).map(l => [l.start, l.end])).toEqual([[7, 8.97], [8.97, null]])
  })
  test('a blank chord tap is refused; chord text is trimmed', () => {
    expect(tapChord(L, 4, '  ')).toEqual({ ok: false, reason: 'Type a chord first.' })
    expect(tapChord(L, 4, ' Em ').lines[2].text).toBe('Em')
    expect(createTapEditSession(L).tap(4, '')).toEqual({ ok: false, reason: 'Type a chord first.' })
  })
  test('chordSrtText refuses an open chord', () =>
    expect(() => chordSrtText(tapChord(L, 10, 'C').lines)).toThrow('Finish tapping before saving.'))
  test('finishTaps with no open chord changes nothing', () =>
    expect(finishTaps(L, 20)).toEqual({ ok: true, lines: L }))
  test('deleting an open last chord leaves the one before it open', () =>
    expect(deleteChord(tapChord(L, 10, 'C').lines, 4).lines.at(-1)).toEqual({ start: 7, end: null, text: 'F' }))
  test('Done closes the open chord where the song is; not played on past it, it lasts to the end of the song', () => {
    const open = tapChord(L, 10, 'C').lines
    expect(finishTaps(open, 11).lines.at(-1)).toEqual({ start: 10, end: 11, text: 'C' })
    for (const t of [10, 10.02, 9]) expect(finishTaps(open, t, 60).lines.at(-1)).toEqual({ start: 10, end: 60, text: 'C' })
    expect(finishTaps(open, 10).lines.at(-1)).toEqual({ start: 10, end: 12, text: 'C' })
    expect(finishTaps(open, 10, 10.01).lines.at(-1)).toEqual({ start: 10, end: 12, text: 'C' })
  })
  test('moving a start moves the end of the chord before, within its neighbours', () => {
    expect(moveChordStart(L, 1, 2.5).lines.slice(0, 2).map(l => [l.start, l.end])).toEqual([[1, 2.5], [2.5, 5]])
    expect(moveChordStart(L, 1, 1.04).reason).toBe("Can't move it onto or past the chord before.")
    expect(moveChordStart(L, 1, 4.96).reason).toBe("Can't move it onto or past the next chord.")
    expect(moveChordStart(L, 0, -0.1).reason).toBe("Can't move it before the start of the song.")
    expect(moveChordStart(L, 3, 8.96).reason).toBe("Can't move it past its end.")
  })
  test('moving a start closes a gap before it', () => {
    const gap = chordLinesOf('1\n00:00:01,000 --> 00:00:02,000\nC\n\n2\n00:00:03,000 --> 00:00:05,000\nG\n')
    expect(moveChordStart(gap, 1, 2.8).lines[0].end).toBe(2.8)
  })
  test('ten +0.05 s nudges land exactly 0.5 s later in the file', () => {
    let lines = L
    for (let k = 0; k < 10; k++) lines = moveChordStart(lines, 1, lines[1].start + 0.05).lines
    expect(lines[1].start).toBe(3.5)
    expect(chordSrtText(lines)).toContain('00:00:03,500 --> 00:00:05,000\nG')
  })
  test('rename keeps the timing; blank is refused', () => {
    expect(renameChord(L, 2, ' Am7 ').lines[2]).toEqual({ start: 5, end: 7, text: 'Am7' })
    expect(renameChord(L, 2, '  ').reason).toBe('Type a chord first.')
  })
  test('delete: the chord before lasts until the next one', () => {
    expect(deleteChord(L, 1).lines.map(l => [l.start, l.end])).toEqual([[1, 5], [5, 7], [7, 9]])
    expect(deleteChord(L, 3).lines.at(-1)).toEqual({ start: 5, end: 9, text: 'Am' })
    expect(deleteChord(L, 0).lines[0]).toEqual({ start: 3, end: 5, text: 'G' })
  })
  test('formatChordStart', () => { expect(formatChordStart(65.3)).toBe('1:05.30'); expect(formatChordStart(5)).toBe('0:05.00') })
})

describe('createTapEditSession', () => {
  test('before the first tap the target is the chord playing now; after, the last tap', () => {
    const s = createTapEditSession(L)
    expect(s.target(4)).toBe(1)
    s.tap(6, 'Dm'); expect(s.target(1)).toBe(3)
  })
  test('move acts on the last tap and counts as a change', () => {
    const s = createTapEditSession(L); s.tap(6, 'Dm')
    expect(s.move(0, 5.8)).toEqual({ ok: true })
    expect(s.lines()[3]).toEqual({ start: 5.8, end: 7, text: 'Dm' }); expect(s.lines()[2].end).toBe(5.8)
    expect([s.taps(), s.changes()]).toEqual([1, 2])
  })
  test('undo removes the last tap with its moves; nothing to undo is refused', () => {
    const s = createTapEditSession(L)
    expect(s.undo()).toEqual({ ok: false, reason: 'No taps to undo.' })
    s.move(4, 2.9); s.tap(6, 'Dm'); s.move(0, 5.8); s.undo()
    expect(s.lines().map(l => l.text)).toEqual(['C', 'G', 'Am', 'F']); expect(s.lines()[1].start).toBe(2.9)
    expect([s.taps(), s.changes()]).toEqual([0, 1])
  })
  test('move with no chord to act on is refused', () =>
    expect(createTapEditSession(L).move(0.5, 0.4)).toEqual({ ok: false, reason: 'There is no chord here.' }))
  test('finish closes the open chord and leaves the input alone', () => {
    const s = createTapEditSession(L); s.tap(10, 'C')
    expect(s.finish(11).lines.at(-1)).toEqual({ start: 10, end: 11, text: 'C' }); expect(L).toHaveLength(4)
  })
})

describe('tapViewLines', () => {
  const base = [{ start: 1, end: 4, text: 'C' }, { start: 4, end: 7, text: 'G' }]
  test('a tapped chord is pending; saved chords are not, also when a tap shortened them', () => {
    const lines = tapChord(base, 5.5, 'Am').lines
    expect(tapViewLines(base, lines, 20).map(l => [l.start, l.end, l.text, l.pending])).toEqual([
      [1, 4, 'C', false], [4, 5.5, 'G', false], [5.5, 7, 'Am', true]])
  })
  test('a moved or renamed chord is pending', () => {
    const moved = moveChordStart(base, 1, 4.2).lines
    expect(tapViewLines(base, moved).map(l => l.pending)).toEqual([false, true])
    expect(tapViewLines(base, tapChord(base, 4, 'Em').lines).map(l => l.pending)).toEqual([false, true])
  })
  test('the open chord runs to the end of the song, or 2 s when that is not known', () => {
    const open = tapChord([], 3, 'D').lines
    expect(tapViewLines([], open, 10)[0]).toEqual({ start: 3, end: 10, text: 'D', pending: true })
    expect(tapViewLines([], open, null)[0].end).toBe(5)
    expect(tapViewLines([], open, 3)[0].end).toBe(5)
  })
})
