import { clipLabel, clipRangeOfLines, clipRangeOfTimedLines, formatClipTime, CLIP_LABEL_MAX, clipPartsOfTimedLines, clipPartJump, trimClipParts, clipPartsText } from './music-clip.js'

const lines = [
  { ts: 0, te: 2, text: 'C\n' },
  { ts: 2, te: 4, text: 'Am7' },
  { ts: 4, te: 6, text: 'F/A' },
  { ts: 6, te: 8, text: 'G' },
]

test('times read as m:ss', () => {
  expect(formatClipTime(0)).toBe('0:00')
  expect(formatClipTime(65.9)).toBe('1:05')
})

test('the label is the chords in range, joined by spaces', () => {
  expect(clipLabel(lines, 2, 8)).toBe('Am7 F/A G')
  expect(clipLabel(lines, 0, 2)).toBe('C')
})

test('a long label keeps whole chords up to the limit', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ts: i, te: i + 1, text: 'Cmaj7' }))
  const label = clipLabel(many, 0, 30)
  expect(label.length).toBeLessThanOrEqual(CLIP_LABEL_MAX)
  expect(label).toBe('Cmaj7 Cmaj7 Cmaj7 Cmaj7 Cmaj7 Cmaj7')
})

test('without chords in range the label is the time range', () => {
  expect(clipLabel(lines, 100, 130)).toBe('1:40–2:10')
  expect(clipLabel([], 5, 9)).toBe('0:05–0:09')
})

test('a chord longer than the limit falls back to the time range', () => {
  expect(clipLabel([{ ts: 0, te: 5, text: 'X'.repeat(50) }], 0, 5)).toBe('0:00–0:05')
})

test('selected lines make one range from the first start to the last end', () => {
  const subs = [{ index: 1, ts: 1, te: 3 }, { index: 2, ts: 3, te: 5 }, { index: 3, ts: 5, te: 9 }]
  expect(clipRangeOfLines(subs, [3, 1])).toEqual({ start: 1, end: 9 })
  expect(clipRangeOfLines(subs, [2])).toEqual({ start: 3, end: 5 })
})

test('selected lines that are not in the song give no range', () => {
  expect(clipRangeOfLines([{ index: 1, ts: 1, te: 3 }], [7])).toBeNull()
  expect(clipRangeOfLines([], [1])).toBeNull()
  expect(clipRangeOfLines([{ index: 1, ts: 1, te: 3 }], [])).toBeNull()
})

test('line numbers match whether they are numbers or text', () => {
  const subs = [{ index: 1, ts: 1, te: 3 }, { index: '2', ts: 3, te: 5 }]
  expect(clipRangeOfLines(subs, ['1', 2])).toEqual({ start: 1, end: 5 })
})

test('clipRangeOfTimedLines runs from the first start to the last end and ignores unusable lines', () => {
  expect(clipRangeOfTimedLines([{ start: 5, end: 7 }, { start: 3, end: 5 }, { start: 9, end: 9 }, null, { start: 'x', end: 4 }])).toEqual({ start: 3, end: 7 })
  expect(clipRangeOfTimedLines([])).toBe(null)
  expect(clipRangeOfTimedLines(undefined)).toBe(null)
})

describe('clip parts', () => {
  const L = (index, start, end) => ({ index, start, end })

  test('lines next to each other in the list make one part; a gap in the list starts another', () => {
    expect(clipPartsOfTimedLines([L(1, 1, 3), L(2, 3, 5), L(5, 9, 11)])).toEqual([{ start: 1, end: 5 }, { start: 9, end: 11 }])
  })
  test('one run gives no parts', () => {
    expect(clipPartsOfTimedLines([L(1, 1, 3), L(2, 3, 5)])).toBeNull()
    expect(clipPartsOfTimedLines([])).toBeNull()
  })
  test('picked lines are sorted by list position and lines without a range are ignored', () => {
    expect(clipPartsOfTimedLines([L(7, 20, 22), L(1, 1, 3), L(4, 5, 5)])).toEqual([{ start: 1, end: 3 }, { start: 20, end: 22 }])
  })
  test('lines without an index give no parts', () => {
    expect(clipPartsOfTimedLines([{ start: 1, end: 2 }, { start: 5, end: 6 }])).toBeNull()
  })

  const parts = [{ start: 10, end: 12 }, { start: 20, end: 22 }, { start: 30, end: 31 }]
  test('inside a part, before the first part and at or after the last end: no jump', () => {
    expect(clipPartJump(parts, 10)).toBeNull()
    expect(clipPartJump(parts, 11.9)).toBeNull()
    expect(clipPartJump(parts, 3)).toBeNull()
    expect(clipPartJump(parts, 31)).toBeNull()
    expect(clipPartJump(parts, 99)).toBeNull()
  })
  test('exactly at a part end, or in a gap after overshoot, jumps to the next start', () => {
    expect(clipPartJump(parts, 12)).toBe(20)
    expect(clipPartJump(parts, 12.4)).toBe(20)
    expect(clipPartJump(parts, 19.99)).toBe(20)
    expect(clipPartJump(parts, 22)).toBe(30)
  })
  test('no parts: no jump', () => {
    expect(clipPartJump(null, 5)).toBeNull()
    expect(clipPartJump([{ start: 1, end: 2 }], 5)).toBeNull()
  })

  test('trimming cuts parts to the range and drops the empty ones', () => {
    expect(trimClipParts(parts, 11, 30.5)).toEqual([{ start: 11, end: 12 }, { start: 20, end: 22 }, { start: 30, end: 30.5 }])
    expect(trimClipParts(parts, 10, 22)).toEqual([{ start: 10, end: 12 }, { start: 20, end: 22 }])
  })
  test('fewer than two parts left: null', () => {
    expect(trimClipParts(parts, 13, 25)).toBeNull()
    expect(trimClipParts(parts, 0, 5)).toBeNull()
    expect(trimClipParts(null, 0, 5)).toBeNull()
  })
})

test('the parts read as mm:ss.cc ranges', () => {
  expect(clipPartsText([{ start: 72.08, end: 74.19 }, { start: 80.73, end: 83.59 }])).toBe('01:12.08–01:14.19, 01:20.73–01:23.59')
})
