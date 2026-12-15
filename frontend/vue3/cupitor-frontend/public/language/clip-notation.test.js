import fs from 'fs'
import path from 'path'
import {
  MAX_NOTATION_BYTES, checkMusicXml, readTempo, playedBars, barStartTimes, positionAt, addMark,
} from './clip-notation.js'

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures/notation', n), 'utf8')
const simple = fx('simple-4-4.musicxml')
const four = playedBars(simple)

describe('checkMusicXml', () => {
  test('accepts a valid score', () => { expect(checkMusicXml(simple)).toEqual({ ok: true }) })
  test('rejects non-string and empty', () => {
    expect(checkMusicXml(null).ok).toBe(false)
    expect(checkMusicXml('  ').ok).toBe(false)
  })
  test('rejects over the limit', () => {
    const r = checkMusicXml('x'.repeat(MAX_NOTATION_BYTES + 1))
    expect(r).toEqual({ ok: false, error: 'This score is larger than 200 KB.' })
  })
  test('rejects parse errors, wrong root, no bars', () => {
    expect(checkMusicXml('<score-partwise><part>').ok).toBe(false)
    expect(checkMusicXml('<score-timewise/>').ok).toBe(false)
    expect(checkMusicXml('<score-partwise><part id="P1"/></score-partwise>').ok).toBe(false)
  })
})

describe('readTempo', () => {
  test('reads sound tempo, falls back to metronome, else null', () => {
    expect(readTempo(simple)).toBe(100)
    const metro = '<score-partwise><part><measure><direction><metronome><beat-unit>quarter</beat-unit><per-minute>72</per-minute></metronome></direction></measure></part></score-partwise>'
    expect(readTempo(metro)).toBe(72)
    const half = metro.replace('quarter', 'half')
    expect(readTempo(half)).toBeNull()
    expect(readTempo(fx('pickup.musicxml'))).toBeNull()
  })
})

describe('playedBars', () => {
  test('simple has four 4-beat bars', () => {
    expect(four.map((b) => b.beats)).toEqual([4, 4, 4, 4])
    expect(four.map((b) => b.startBeat)).toEqual([0, 4, 8, 12])
  })
  test('pickup is its real length', () => {
    const b = playedBars(fx('pickup.musicxml'))
    expect(b[0].beats).toBe(1)
    expect(b[1].startBeat).toBe(1)
  })
  test('repeats are unfolded', () => {
    const b = playedBars(fx('repeat.musicxml'))
    expect(b.map((x) => x.written)).toEqual([0, 1, 0, 1, 2])
    expect(b[2].startBeat).toBe(0)
  })
  test('meter change follows time signatures', () => {
    expect(playedBars(fx('meter-change.musicxml')).map((b) => b.beats)).toEqual([4, 3, 3])
  })
})

describe('timing', () => {
  const t0 = { anchor: 72.4, bpm: 90, marks: [] }
  test('barStartTimes with only an anchor', () => {
    const t = barStartTimes(t0, four)
    const want = [72.4, 75.067, 77.733, 80.4, 83.067]
    expect(t).toHaveLength(5)
    want.forEach((w, i) => expect(t[i]).toBeCloseTo(w, 2))
  })
  test('positionAt follows marks', () => {
    const tm = { ...t0, marks: [{ bar: 1, t: 75.1 }, { bar: 2, t: 77.9 }, { bar: 3, t: 80.5 }] }
    const p = positionAt(tm, four, 76.5)
    expect(p.played).toBe(1)
    expect(p.beatInBar).toBeCloseTo(2, 1)
    expect(p.cursorBeat).toBeCloseTo(6, 1)
    expect(positionAt(tm, four, 72.0)).toBeNull()
    expect(positionAt(tm, four, 99)).toBeNull()
  })
  test('addMark sets nearest bar and replaces', () => {
    const a = addMark(t0, four, 75.2)
    expect(a.marks).toEqual([{ bar: 1, t: 75.2 }])
    const b = addMark(a, four, 75.0)
    expect(b.marks).toEqual([{ bar: 1, t: 75.0 }])
    expect(addMark(t0, four, 72.9).anchor).toBe(72.9)
  })
})
