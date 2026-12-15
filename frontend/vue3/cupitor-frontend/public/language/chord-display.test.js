import { chordLinesFrom, chordDisplayModel, chordsHtml } from './chord-display.js'

const subs = [
  { ts: 0, te: 2, sv: 'C' },
  { ts: 2, te: 4, sv: 'Am7\n' },
  { ts: 4, te: 6, sv: 'Zzz' },
  { ts: 6, te: 8, sv: 'N.C.' },
]

test('lines from stored subtitles use numeric times and the sv text', () => {
  expect(chordLinesFrom(subs)).toEqual([
    { ts: 0, te: 2, text: 'C' }, { ts: 2, te: 4, text: 'Am7\n' },
    { ts: 4, te: 6, text: 'Zzz' }, { ts: 6, te: 8, text: 'N.C.' }])
})

test('lines from parsed SRT convert time strings and use the text field', () => {
  const lines = chordLinesFrom([{ ts: '00:00:01,500', te: '00:00:03,000', text: 'G\n' }, { text: '' }])
  expect(lines).toEqual([{ ts: 1.5, te: 3, text: 'G\n' }])
})

test('the model gives the current chord and the next two', () => {
  const m = chordDisplayModel(chordLinesFrom(subs), 2.5)
  expect(m.current).toMatchObject({ symbol: 'Am7', known: true })
  expect(m.next.map(c => c.symbol)).toEqual(['Zzz', 'N.C.'])
  expect(m.next[0].known).toBe(false)
})

test('before the first line there is no current chord', () => {
  const m = chordDisplayModel(chordLinesFrom([{ ts: 3, te: 5, sv: 'C' }]), 1)
  expect(m.current).toBeNull()
  expect(m.next.map(c => c.symbol)).toEqual(['C'])
})

test('html marks unknown symbols and escapes text', () => {
  const m = chordDisplayModel(chordLinesFrom([{ ts: 0, te: 2, sv: '<b>' }, { ts: 2, te: 3, sv: 'C' }]), 1)
  const { now, next } = chordsHtml(m)
  expect(now).toContain('chord-unknown')
  expect(now).toContain('Not a chord name the app knows')
  expect(now).not.toContain('<b>')
  expect(next).not.toContain('chord-unknown')
  expect(next).toContain('>C<')
})

test('empty model renders empty strings', () => {
  expect(chordsHtml({ current: null, next: [] })).toEqual({ now: '', next: '' })
})
