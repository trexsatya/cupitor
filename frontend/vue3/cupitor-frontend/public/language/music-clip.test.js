import { clipLabel, clipRangeOfLines, clipRangeOfTimedLines, clipRangeFromHere, formatClipTime, CLIP_LABEL_MAX } from './music-clip.js'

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

test('from here runs from the current line to N lines later', () => {
  expect(clipRangeFromHere(lines, 2.5, 1)).toEqual({ start: 2, end: 6 })
  expect(clipRangeFromHere(lines, 0.1, 3)).toEqual({ start: 0, end: 8 })
})

test('from here stops at the last line', () => {
  expect(clipRangeFromHere(lines, 6.5, 5)).toEqual({ start: 6, end: 8 })
})

test('before the first line, from here starts at the first line', () => {
  expect(clipRangeFromHere([{ ts: 10, te: 12, text: 'C' }], 3, 0)).toEqual({ start: 10, end: 12 })
})

test('after the last line there is nothing to clip', () => {
  expect(clipRangeFromHere(lines, 9, 2)).toBeNull()
  expect(clipRangeFromHere([], 1, 2)).toBeNull()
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
