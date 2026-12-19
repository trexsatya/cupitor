import fs from 'fs'
import { measureBeatCounters } from '../music-beats.js'
import path from 'path'
import {
  MAX_NOTATION_BYTES, cardFitsSync, checkMusicXml, readTempo, playedBars, barStartTimes, beatClicks, positionAt, addMark, addSyncPoint, syncAtTempo, moveSyncPoint, setBarOne, nearestPass, paceUpTo, placeText, ordinal, nearestBeat, noteOnsets, takeTap, syncAtBeat, removeSyncPoint, syncPoints, landingBeat, beatStep, countedBeats, chordsByWrittenBar, chordLinesFromScore, clipLinesToDuration, clipBarRange,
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

const score = (parts) => `<score-partwise>${parts}</score-partwise>`
const part = (...ms) => `<part id="P">${ms.map((m) => `<measure>${m}</measure>`).join('')}</part>`
const att = (d, b = 4, bt = 4) => `<attributes><divisions>${d}</divisions><time><beats>${b}</beats><beat-type>${bt}</beat-type></time></attributes>`
const note = (d, extra = '') => `<note>${extra}<pitch><step>C</step><octave>4</octave></pitch><duration>${d}</duration></note>`
const lens = (xml) => playedBars(xml).map((b) => b.beats)

describe('measure length rules', () => {
  test('backup with two voices does not add length', () => {
    expect(lens(score(part(att(1) + note(2) + note(2) + '<backup><duration>4</duration></backup>' + note(4))))).toEqual([4])
  })
  test('chord notes do not advance', () => {
    expect(lens(score(part(att(1) + note(1) + note(1, '<chord/>') + note(1))))).toEqual([2])
  })
  test('forward advances', () => {
    expect(lens(score(part(att(1) + note(1) + '<forward><duration>2</duration></forward>')))).toEqual([3])
  })
  test('grace notes have no duration', () => {
    const grace = '<note><grace/><pitch><step>D</step><octave>4</octave></pitch></note>'
    expect(lens(score(part(att(1) + grace + note(2))))).toEqual([2])
  })
  test('divisions change mid-score', () => {
    expect(lens(score(part(att(1) + note(4), att(4) + note(8))))).toEqual([4, 2])
  })
  test('empty measure falls back to the time signature', () => {
    expect(lens(score(part(att(1, 3, 4) + note(3), '', att(1, 6, 8))))).toEqual([3, 3, 3])
  })
  test('pickup and repeat together', () => {
    const rep = (d) => `<barline><repeat direction="${d}"/></barline>`
    const xml = score(part(att(1) + note(1), rep('forward') + note(4), note(4) + rep('backward'), note(4)))
    const b = playedBars(xml)
    expect(b.map((x) => x.written)).toEqual([0, 1, 2, 1, 2, 3])
    expect(b.map((x) => x.startBeat)).toEqual([0, 1, 5, 1, 5, 9])
  })
  test('longest part sets the bar length', () => {
    const xml = score(part(att(1) + note(3), note(4)) + part(att(1) + note(4), note(4)))
    expect(playedBars(xml).map((b) => [b.beats, b.startBeat])).toEqual([[4, 0], [4, 4]])
  })
  test('check and playedBars agree when the first part is empty', () => {
    const xml = score('<part id="A"/>' + part(note(4)))
    expect(checkMusicXml(xml).ok).toBe(false)
    expect(playedBars(xml)).toEqual([])
  })
})

describe('size limit counts UTF-8 bytes', () => {
  test('multibyte text over the limit is refused', () => {
    const big = '<score-partwise>' + 'é'.repeat(112703) + '</score-partwise>'
    expect(big.length).toBeLessThan(MAX_NOTATION_BYTES)
    expect(checkMusicXml(big)).toEqual({ ok: false, error: 'This score is larger than 200 KB.' })
  })
})

describe('cardFitsSync', () => {
  const card = (n) => ({ source: 'Am G', notation: { xml: 'é'.repeat(n), timing: {} } })
  test('a card well under the part size fits', () => { expect(cardFitsSync(card(100), 4096)).toBe(true) })
  test('counts UTF-8 bytes of the card as JSON, with room for its row', () => {
    // 1600 two-byte characters: under 4096 as UTF-16 length, over it as UTF-8 bytes with the row margin.
    expect(JSON.stringify(card(1600)).length + 1024).toBeLessThan(4096)
    expect(cardFitsSync(card(1600), 4096)).toBe(false)
  })
  test('JSON escaping counts too', () => {
    const quoted = { notation: { xml: '"'.repeat(1600) } }
    expect(cardFitsSync(quoted, 4096)).toBe(false)
  })
})

describe('timing', () => {
  test('missing anchor gives no position and no times', () => {
    for (const anchor of [null, undefined, NaN]) {
      const tm = { anchor, bpm: 90, marks: [] }
      expect(positionAt(tm, four, 5)).toBeNull()
      expect(barStartTimes(tm, four)).toEqual([])
    }
  })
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

describe('sync points inside a bar', () => {
  const t0 = { anchor: 10, bpm: 60, marks: [] }
  const starts = (tm) => barStartTimes(tm, four)
  test('bars carry the number the score prints', () => {
    expect(playedBars(fx('pickup.musicxml')).map((b) => b.number)).toEqual([0, 1, 2])
    expect(playedBars(fx('repeat.musicxml')).map((b) => b.number)).toEqual([1, 2, 1, 2, 3])
    expect(playedBars(score(part('<note><duration>4</duration></note>', '<note><duration>4</duration></note>'))).map((b) => b.number)).toEqual([1, 2])
  })
  test('the beat falls at the given time; even before it, at the tempo after it', () => {
    const r = addSyncPoint(t0, four, 2, 3, 22)
    expect(r.ok).toBe(true)
    expect(r.timing.marks).toEqual([{ bar: 1, beat: 2, t: 22 }])
    const p = positionAt(r.timing, four, 22)
    expect(p.played).toBe(1); expect(p.beatInBar).toBeCloseTo(2)
    ;[10, 18, 24, 28, 32].forEach((v, i) => expect(starts(r.timing)[i]).toBeCloseTo(v))
    expect(positionAt(r.timing, four, 20).beatInBar).toBeCloseTo(1)
    expect(positionAt(r.timing, four, 23).beatInBar).toBeCloseTo(3)
  })
  test('halves of a beat', () => {
    const p = positionAt(addSyncPoint(t0, four, 1, 2.5, 14).timing, four, 14)
    expect(p.played).toBe(0); expect(p.beatInBar).toBeCloseTo(1.5)
  })
  test('beat 1 is the same point as a tapped bar; bar 1 beat 1 is Bar 1', () => {
    expect(addSyncPoint(t0, four, 2, 1, 15).timing.marks).toEqual([{ bar: 1, t: 15 }])
    expect(addSyncPoint(t0, four, 1, 1, 11).timing).toEqual({ ...t0, anchor: 11 })
  })
  test('the same bar and beat again replaces the point; others stay', () => {
    let tm = addSyncPoint(t0, four, 2, 3, 22).timing
    tm = addSyncPoint(tm, four, 2, 1, 15).timing
    tm = addSyncPoint(tm, four, 2, 3, 19).timing
    expect(tm.marks).toEqual([{ bar: 1, t: 15 }, { bar: 1, beat: 2, t: 19 }])
  })
  test('refuses a point out of order, and says which one is in the way', () => {
    const tm = addSyncPoint(t0, four, 2, 3, 22).timing
    expect(addSyncPoint(tm, four, 3, 1, 21)).toEqual({ ok: false, reason: 'Bar 2 beat 3 is already set at 0:22.00. Bar 3 beat 1 must come after it.' })
    expect(addSyncPoint(tm, four, 2, 1, 22).reason).toBe('Bar 2 beat 3 is already set at 0:22.00. Bar 2 beat 1 must come before it.')
    expect(addSyncPoint(t0, four, 2, 1, 9).reason).toBe('Bar 1 starts at 0:10.00. Bar 2 beat 1 must come after it.')
  })
  test('refuses a bar or beat the score does not have, and no bar 1', () => {
    expect(addSyncPoint(t0, four, 9, 1, 20).reason).toBe('This score has no bar 9.')
    expect(addSyncPoint(t0, four, 2, 5, 20).reason).toBe('Bar 2 has beats 1 to 4.')
    expect(addSyncPoint(t0, four, 2, 0.5, 20).ok).toBe(false)
    expect(addSyncPoint(t0, four, 2, NaN, 20).ok).toBe(false)
    expect(addSyncPoint(t0, four, NaN, 1, 20).ok).toBe(false)
    expect(addSyncPoint({ ...t0, anchor: null }, four, 2, 1, 20).reason).toBe('Set bar 1 first.')
  })
  test('a repeated bar uses the time through nearest to now', () => {
    const b = playedBars(fx('repeat.musicxml')) // played 1 2 1 2 3, from 10 s
    expect(addSyncPoint(t0, b, 2, 1, 15).at).toEqual({ bar: 1, beat: 0 })
    expect(addSyncPoint(t0, b, 2, 1, 21).at).toEqual({ bar: 3, beat: 0 })
  })
  test('a bar past the end of a too fast score can still be synced', () => {
    expect(positionAt(t0, four, 30)).toBeNull()
    expect(positionAt(addSyncPoint(t0, four, 4, 1, 30).timing, four, 30).played).toBe(3)
  })
  test('beats are counted as the score prints them: eighths in 6/8, a pickup ends on the last count', () => {
    const eighths = '<note><duration>1</duration></note>'.repeat(6)
    const six = playedBars(score(part('<attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>' + eighths, eighths)))
    const tm = { anchor: 0, bpm: 60, marks: [] } // an eighth lasts 0.5 s, a bar 3 s
    expect(nearestBeat(tm, six, 2.5)).toMatchObject({ number: 1, beat: 6 })
    expect(addSyncPoint(tm, six, 2, 4, 5).timing.marks).toEqual([{ bar: 1, beat: 1.5, t: 5 }])
    expect(addSyncPoint(tm, six, 2, 7, 5).reason).toBe('Bar 2 has beats 1 to 6.')
    const pick = playedBars(fx('pickup.musicxml'))
    expect(nearestBeat(tm, pick, 0)).toMatchObject({ number: 0, beat: 4 })
    expect(nearestBeat(tm, pick, 1)).toMatchObject({ number: 1, beat: 1 })
    expect(addSyncPoint(tm, pick, 0, 4, 0.2).timing.anchor).toBe(0.2)
    expect(addSyncPoint(tm, pick, 0, null, 0.2).timing.anchor).toBe(0.2)
    expect(addSyncPoint(tm, pick, 0, 1, 0.2).reason).toBe('Bar 0 has only beat 4.')
    for (const b of [...six, ...pick]) {
      const [numerator, denominator] = b.unit === 0.5 ? [6, 8] : [4, 4]
      const printed = measureBeatCounters({ measure: 1, numerator, denominator, duration: b.beats, pickup: b.written === 0 })
      expect(b.first).toBe(printed[0].number)
    }
  })
  test('a repeated bar takes the next nearest time through when the nearest is out of order', () => {
    const b = playedBars(fx('repeat.musicxml'))
    const tm = { anchor: 0, bpm: 60, marks: [{ bar: 2, t: 20 }] }
    expect(addSyncPoint(tm, b, 2, 1, 19).at).toEqual({ bar: 1, beat: 0 })
  })
  test('a rounded triplet beat lands on its note', () => {
    const r = addSyncPoint(t0, four, 2, 2.33, 16, [4, 4 + 4 / 3, 6])
    expect(positionAt(r.timing, four, 16).cursorBeat).toBeCloseTo(4 + 4 / 3, 9)
  })
  test('Bar 1 cannot pass a later point', () => {
    const tm = addSyncPoint(t0, four, 1, 2, 12).timing
    expect(setBarOne(tm, four, 15).reason).toBe('Bar 1 beat 2 is already set at 0:12.00. Bar 1 beat 1 must come before it.')
    expect(setBarOne(tm, four, 11.5).timing).toEqual({ ...tm, anchor: 11.5 })
    expect(setBarOne({ ...t0, anchor: null }, four, 3).timing.anchor).toBe(3)
  })
  test('a mark at the end of a shorter score does not break a sync', () => {
    expect(addSyncPoint({ ...t0, marks: [{ bar: 4, t: 26 }] }, four, 4, 2, 27).reason).toBe('The end of the score is already set at 0:26.00. Bar 4 beat 2 must come before it.')
  })
  test('a pickup that starts between two counts', () => {
    const pickup = (beats, first) => [{ written: 0, number: 0, beats, startBeat: 0, unit: 1, first }, { written: 1, number: 1, beats: 4, startBeat: beats, unit: 1, first: 1 }]
    const tm = { anchor: 0, bpm: 60, marks: [] }
    for (const [beats, first, shown] of [[0.75, 4.25, 4.25], [1 / 3, 4 + 2 / 3, 4.67]]) {
      const b = pickup(beats, first)
      expect(nearestBeat(tm, b, 0)).toMatchObject({ number: 0, beat: shown })
      expect(addSyncPoint(tm, b, 0, shown, 0.1).timing).toEqual({ ...tm, anchor: 0.1 })
    }
  })
  test('a repeated bar can be told which time through, and is named with it', () => {
    const b = playedBars(fx('repeat.musicxml')) // printed 1 2 1 2 3
    const slow = { anchor: 0, bpm: 120, marks: [] } // the score runs at twice the speed heard
    expect(nearestPass(slow, b, 2, 12)).toBe(3)
    expect(addSyncPoint(slow, b, 2, 1, 12, [], 1).at).toEqual({ bar: 1, beat: 0 })
    expect(placeText(b, { bar: 1 })).toBe('Bar 2 beat 1 (1st time)')
    expect(placeText(b, { bar: 3, beat: 2 })).toBe('Bar 2 beat 3 (2nd time)')
    expect(placeText(b, { bar: 4 }, { beat: false })).toBe('Bar 3')
    const tm = { anchor: 0, bpm: 60, marks: [{ bar: 2, t: 20 }] }
    expect(addSyncPoint(tm, b, 2, 1, 25, [], 1).ok).toBe(false)
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st'])
  })
  test('paceUpTo measures the tempo played, only for the last point', () => {
    const bars = Array.from({ length: 12 }, (_, i) => ({ written: i, number: i + 1, beats: 4, startBeat: i * 4 }))
    const tm = { anchor: 1.46, bpm: 60, marks: [{ bar: 10, t: 25.22 }] }
    expect(paceUpTo(tm, bars, { bar: 10 })).toBe(101)
    expect(paceUpTo({ ...tm, marks: [{ bar: 3, t: 8 }] }, bars, { bar: 3 })).toBeNull() // under four bars is too little
    const more = { ...tm, marks: [{ bar: 4, t: 10 }, { bar: 9, t: 22 }, { bar: 10, t: 24.4 }] }
    expect(paceUpTo(more, bars, { bar: 10 })).toBe(100) // from bar 5, not from the bar just before
    expect(paceUpTo(more, bars, { bar: 9 })).toBeNull()
    expect(paceUpTo({ ...tm, marks: [] }, bars, { bar: 0 })).toBeNull()
  })
  test('a first tap that is early does not make later taps skip bars', () => {
    const bars = [{ written: 0, number: 0, beats: 1, startBeat: 0 }, ...Array.from({ length: 10 }, (_, i) => ({ written: i + 1, number: i + 1, beats: 4, startBeat: 1 + i * 4 }))]
    let tm = { anchor: 10, bpm: 120, marks: [] }
    const heard = Array.from({ length: 8 }, (_, i) => 10.5 + i * 2)
    heard[0] -= 0.2
    for (const t of heard) {
      tm = addMark(tm, bars, t)
      const bpm = paceUpTo(tm, bars, { bar: tm.marks.find((m) => m.t === t).bar })
      if (bpm) tm = { ...tm, bpm }
    }
    expect(tm.marks.map((m) => m.bar)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(tm.bpm).toBe(120)
  })
  test('moveSyncPoint moves one point and keeps the order', () => {
    const tm = addSyncPoint(t0, four, 2, 3, 22).timing
    expect(moveSyncPoint(tm, four, { bar: 1, beat: 2 }, 0.05).timing.marks).toEqual([{ bar: 1, beat: 2, t: 22.05 }])
    expect(moveSyncPoint(tm, four, { bar: 1, beat: 2 }, -12).ok).toBe(false)
    expect(moveSyncPoint(tm, four, { bar: 2, beat: 0 }, 1).ok).toBe(false)
  })
  test('clicks follow a point inside a bar', () => {
    const tm = addSyncPoint(t0, four, 1, 3, 14).timing
    expect(beatClicks(tm, four, 10, 17).map((c) => c.time)).toEqual([10, 12, 14, 15, 16])
  })
  test('Tap bar keeps points inside bars and never lands on their wrong side', () => {
    const tm = { anchor: 10, bpm: 60, marks: [{ bar: 1, beat: 3, t: 15 }] }
    // Bar 2 starts near 12.1 and bar 3 at 16: a tap at 15.2 is after the point, so it is bar 3.
    expect(addMark(tm, four, 15.2).marks).toEqual([{ bar: 1, beat: 3, t: 15 }, { bar: 2, t: 15.2 }])
    const late = { anchor: 10, bpm: 60, marks: [{ bar: 1, beat: 1, t: 15 }] }
    expect(addMark(late, four, 15.2).marks[1]).toEqual({ bar: 2, t: 15.2 })
    const last = { anchor: 10, bpm: 60, marks: [{ bar: 3, beat: 1, t: 30 }] }
    expect(addMark(last, four, 31)).toBe(last)
  })
  test('points the score cannot hold are ignored', () => {
    const bad = { ...t0, marks: [{ bar: 1, beat: 9, t: 20 }, { bar: 2, beat: 'x', t: 18 }, { bar: 40, t: 99 }] }
    expect(starts(bad)).toEqual(starts({ ...t0, marks: [{ bar: 2, t: 18 }] }))
  })
  test('nearestBeat rounds to the closest beat, over the bar line too', () => {
    expect(nearestBeat(t0, four, 10.4)).toMatchObject({ number: 1, beat: 1 })
    expect(nearestBeat(t0, four, 12.6)).toMatchObject({ number: 1, beat: 4 })
    expect(nearestBeat(t0, four, 13.6)).toMatchObject({ number: 2, beat: 1 })
    expect(nearestBeat(t0, four, 25.9)).toMatchObject({ number: 4, beat: 4 })
    expect(nearestBeat(t0, four, 9)).toBeNull()
    expect(nearestBeat(t0, four, 27)).toBeNull()
  })
})

describe('noteOnsets and landingBeat', () => {
  test('lists each note onset in absolute beats', () => {
    expect(noteOnsets(simple)).toEqual([0, 4, 8, 12])
  })
  test('lands on the greatest onset at or before the beat', () => {
    const on = noteOnsets(simple)
    expect(landingBeat(on, 0)).toBe(0)
    expect(landingBeat(on, 3.9)).toBe(0)
    expect(landingBeat(on, 4)).toBe(4)
    expect(landingBeat(on, 99)).toBe(12)
  })
  test('no onsets for bad xml', () => { expect(noteOnsets('nope')).toEqual([]) })
})

describe('countedBeats', () => {
  test('every counted beat once per written bar: quarters in 4/4, eighths in 6/8, a pickup from its first count', () => {
    expect(countedBeats(four)).toEqual([...Array(16).keys()])
    const eighths = '<note><duration>1</duration></note>'.repeat(6)
    const six = playedBars(score(part('<attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>' + eighths)))
    expect(countedBeats(six)).toEqual([0, 0.5, 1, 1.5, 2, 2.5])
    const pick = playedBars(fx('pickup.musicxml'))
    expect(countedBeats(pick).slice(0, 3)).toEqual([0, pick[1].startBeat, pick[1].startBeat + 1])
  })
  test('a repeated bar is listed once', () => {
    const rep = playedBars(fx('repeat.musicxml'))
    const all = countedBeats(rep)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('beatStep', () => {
  test('the last counted beat at or before the place, in absolute beats', () => {
    const at = (played, beatInBar) => beatStep(four, { played, beatInBar })
    expect(at(0, 0)).toBe(0)
    expect(at(0, 2.99)).toBe(2)
    expect(at(0, 3)).toBe(3)
    expect(at(1, 0.5)).toBe(4)
  })
  test('counts eighths in 6/8 and a pickup from its first count', () => {
    const eighths = '<note><duration>1</duration></note>'.repeat(6)
    const six = playedBars(score(part('<attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time></attributes>' + eighths)))
    expect(beatStep(six, { played: 0, beatInBar: 0.7 })).toBe(0.5)
    const pick = playedBars(fx('pickup.musicxml'))
    expect(beatStep(pick, { played: 0, beatInBar: 0 })).toBe(0)
    expect(beatStep(pick, { played: 1, beatInBar: 1.2 })).toBe(pick[1].startBeat + 1)
  })
})


describe('chordsByWrittenBar', () => {
  const kinds = fx('harmony-kinds.musicxml')
  test('reads root, alteration, kind and bass; first harmony per bar', () => {
    expect(chordsByWrittenBar(kinds)).toEqual(['C#m7', 'Bb7/D', 'Esus4', 'Fmaj7', 'Gdim', 'Aaug'])
  })
  const wrapM = (m) => `<score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1">${m}</part></score-partwise>`
  const hm = (r, kind = 'major', attr = '') => `<harmony><root><root-step>${r}</root-step></root><kind${attr}>${kind}</kind></harmony>`
  const m = (n, inner = '') => `<measure number="${n}">${inner}<note><rest/><duration>4</duration></note></measure>`
  test('a bar with no chord keeps the previous chord', () => {
    expect(chordsByWrittenBar(wrapM(m(1, hm('C')) + m(2) + m(3, hm('F')) + m(4)))).toEqual(['C', 'C', 'F', 'F'])
  })
  test('first chord names the bar, last chord carries on', () => {
    expect(chordsByWrittenBar(wrapM(m(1, hm('C') + hm('G')) + m(2) + m(3, hm('F') + hm('D'))))).toEqual(['C', 'G', 'F'])
  })
  test('kind text wins; new kinds; no chord', () => {
    expect(chordsByWrittenBar(wrapM(m(1, hm('C', 'major', ' text="add9"')) + m(2, hm('D', 'dominant-13th'))
      + m(3, hm('E', 'minor-11th')) + m(4, hm('F', 'major-13th')) + m(5, hm('G', 'none'))))).toEqual(['Cadd9', 'D13', 'Em11', 'Fmaj13', 'N.C.'])
    expect(chordsByWrittenBar(wrapM(m(1, hm('C', 'major', ' text=""')) + m(2, hm('A', 'minor', ' text="m"'))))).toEqual(['C', 'Am'])
  })
  test('bad xml gives nothing', () => { expect(chordsByWrittenBar('nope')).toEqual([]) })

  const bar = (n, h) => `<measure number="${n}">${n === 1 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' : ''}${h || ''}<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure>`
  const hc = '<harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>'
  const wrap = (m) => `<score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1">${m}</part></score-partwise>`

  test('pickup: harmony is indexed by position, not by the printed number', () => {
    const xml = wrap(`<measure number="0" implicit="yes"><attributes><divisions>1</divisions></attributes><note><rest/><duration>1</duration></note></measure>`
      + `<measure number="1">${hc.replace('>C<', '>A<')}<note><rest/><duration>4</duration></note></measure>`)
    expect(chordsByWrittenBar(xml)).toEqual([null, 'A'])
  })

  describe('guess for bars without harmony', () => {
    beforeAll(() => { global.$ = global.jQuery = require('jquery') })
    afterAll(() => { delete global.$; delete global.jQuery })
    const notes = (a, b, c) => [a, b, c].map((s) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration></note>`).join('')
    test('a score with no written chords is guessed per bar', () => {
      const xml = wrap(`<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${notes('C', 'E', 'G')}<note><rest/><duration>1</duration></note></measure>`
        + `<measure number="2">${notes('F', 'A', 'C')}<note><rest/><duration>1</duration></note></measure>`)
      expect(chordsByWrittenBar(xml)).toEqual(['C', 'F'])
    })
    test('bars before the first written chord are guessed, later ones carry', () => {
      const xml = wrap(`<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${notes('C', 'E', 'G')}<note><rest/><duration>1</duration></note></measure>`
        + `<measure number="2">${hc.replace('>C<', '>F<')}${notes('C', 'E', 'G')}<note><rest/><duration>1</duration></note></measure>`
        + `<measure number="3">${notes('C', 'E', 'G')}<note><rest/><duration>1</duration></note></measure>`)
      expect(chordsByWrittenBar(xml)).toEqual(['C', 'F', 'F'])
    })
    test('a failing guess leaves null', () => {
      const saved = global.$
      global.$ = undefined
      try {
        expect(chordsByWrittenBar(wrap(bar(1)))).toEqual([null])
      } finally { global.$ = saved }
    })
  })
})

describe('chordLinesFromScore', () => {
  const withHarm = (name) => `<harmony><root><root-step>${name}</root-step></root><kind>major</kind></harmony>`
  const rep = fx('repeat.musicxml').replace(/(<measure number="(\d)">)/g, (m, a, n) => a + withHarm(['C', 'F', 'G'][n - 1]))
  test('one line per played bar run with repeats unfolded', () => {
    const bars = playedBars(rep)
    expect(bars.map((b) => b.written)).toEqual([0, 1, 0, 1, 2])
    const lines = chordLinesFromScore(rep, { anchor: 10, bpm: 60, marks: [] }, bars)
    expect(lines).toEqual([
      { start: 10, end: 14, text: 'C' }, { start: 14, end: 18, text: 'F' },
      { start: 18, end: 22, text: 'C' }, { start: 22, end: 26, text: 'F' }, { start: 26, end: 30, text: 'G' },
    ])
  })
  test('equal neighbours merge', () => {
    const xml = fx('harmony-kinds.musicxml').replace(/<harmony>.*?<\/harmony>/gs, '<harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>')
    const bars = playedBars(xml)
    const lines = chordLinesFromScore(xml, { anchor: 0, bpm: 60, marks: [] }, bars)
    expect(lines).toEqual([{ start: 0, end: 24, text: 'C' }])
  })
  test('no anchor gives no lines', () => {
    const xml = fx('harmony-kinds.musicxml')
    expect(chordLinesFromScore(xml, { anchor: null, bpm: 90, marks: [] }, playedBars(xml))).toEqual([])
  })
})

describe('clipLinesToDuration', () => {
  const lines = [{ start: 0, end: 4, text: 'C' }, { start: 4, end: 8, text: 'F' }, { start: 8, end: 12, text: 'G' }]
  test('drops lines that start at or after the end and trims the last', () => {
    expect(clipLinesToDuration(lines, 6)).toEqual([{ start: 0, end: 4, text: 'C' }, { start: 4, end: 6, text: 'F' }])
    expect(clipLinesToDuration(lines, 8)).toEqual(lines.slice(0, 2))
  })
  test('without a usable duration the lines are kept as they are', () => {
    for (const d of [undefined, null, NaN, 0, -1, 'x']) expect(clipLinesToDuration(lines, d)).toBe(lines)
  })
})

describe('beatClicks', () => {
  const mk = (beats) => beats.map((b, i) => ({ written: i, beats: b, startBeat: i * 4 }))
  const bars = mk([4, 4])
  const timing = { anchor: 2, bpm: 60, marks: [] }

  test('clicks every beat, accent on the first', () => {
    const c = beatClicks(timing, bars, 2, 4)
    expect(c.map((x) => x.time)).toEqual([2, 3])
    expect(c.map((x) => x.accent)).toEqual([true, false])
  })
  test('window across a bar line', () => {
    expect(beatClicks(timing, bars, 5.5, 6.5)).toEqual([{ time: 6, accent: true }])
  })
  test('last beat of the score', () => {
    expect(beatClicks(timing, bars, 9, 20)).toEqual([{ time: 9, accent: false }])
  })
  test('nothing after the last bar or before bar 1', () => {
    expect(beatClicks(timing, bars, 10, 20)).toEqual([])
    expect(beatClicks(timing, bars, 0, 2)).toEqual([])
  })
  test('nothing without an anchor or bars', () => {
    expect(beatClicks({ anchor: null, bpm: 60, marks: [] }, bars, 0, 100)).toEqual([])
    expect(beatClicks(timing, [], 0, 100)).toEqual([])
  })
  test('a tapped mark stretches the bar', () => {
    const tm = addMark(timing, bars, 7)
    const c = beatClicks(tm, bars, 0, 20)
    const t = c.map((x) => x.time)
    ;[2, 3.25, 4.5, 5.75].forEach((v, i) => expect(t[i]).toBeCloseTo(v))
    expect(t[4]).toBeCloseTo(7)
    expect(c[4].accent).toBe(true)
  })
  test('a 3/8 bar clicks at 0 and 1 only', () => {
    const c = beatClicks({ anchor: 0, bpm: 60, marks: [] }, mk([1.5]), 0, 1.5)
    expect(c.map((x) => x.time)).toEqual([0, 1])
    expect(c.map((x) => x.accent)).toEqual([true, false])
  })
})

describe('takes', () => {
  // Ten bars of four beats; bar 1 at 10 s, 60 bpm: bar n starts at 10 + 4(n-1).
  const ten = Array.from({ length: 10 }, (_, i) => ({ written: i, number: i + 1, beats: 4, startBeat: i * 4 }))
  const t0 = { anchor: 10, bpm: 60, marks: [] }
  const tapAll = (tm, times) => {
    let take = null
    const out = []
    for (const t of times) {
      const r = takeTap(tm, ten, take, t)
      expect(r.ok).toBe(true)
      tm = r.timing; take = r.take; out.push(r)
    }
    return { tm, take, out }
  }
  test('each tap is the next bar, even when the tempo drifts far from the set one', () => {
    // Played at 40 bpm: bars are 6 s. Nearest-bar guessing would skip bars.
    const { tm } = tapAll(t0, [16, 22, 28, 34, 40])
    expect(tm.marks.map((m) => m.bar)).toEqual([1, 2, 3, 4, 5])
  })
  test('a gap of about two bars skips one bar', () => {
    const { tm } = tapAll(t0, [14, 18, 26, 30])
    expect(tm.marks.map((m) => [m.bar, m.t])).toEqual([[1, 14], [2, 18], [4, 26], [5, 30]])
  })
  test('the first tap goes to the bar after the last point when soon after it, else to the nearest bar start', () => {
    expect(tapAll(t0, [21.5]).tm.marks).toEqual([{ bar: 3, t: 21.5 }])
    expect(tapAll(t0, [19.5]).tm.marks).toEqual([{ bar: 1, t: 19.5 }])
    // Sync here on bar 6, then tap on: the take goes on from bar 7.
    expect(tapAll({ ...t0, marks: [{ bar: 5, t: 40 }] }, [45.5]).tm.marks).toEqual([{ bar: 5, t: 40 }, { bar: 6, t: 45.5 }])
  })
  test('with no bar 1 yet, the first tap sets bar 1', () => {
    const r = takeTap({ anchor: null, bpm: 60, marks: [] }, ten, null, 7)
    expect(r.timing.anchor).toBe(7)
    expect(r.at).toEqual({ bar: 0, beat: 0 })
  })
  test('tapping a stretch again replaces its points and drops later ones out of order', () => {
    // An earlier take that ran late, and a bar 5 point now out of order.
    const before = { ...t0, marks: [{ bar: 1, t: 14 }, { bar: 2, t: 18 }, { bar: 3, t: 22 }, { bar: 4, t: 17 }, { bar: 8, t: 50 }] }
    const { tm, out } = tapAll(before, [12.2, 15, 18.3])
    expect(tm.marks).toEqual([{ bar: 1, t: 12.2 }, { bar: 2, t: 15 }, { bar: 3, t: 18.3 }, { bar: 8, t: 50 }])
    expect(out.map((r) => r.removed)).toEqual([1, 1, 2])
  })
  test('a gap of more than four bars, a tap back in time or no tempo starts a new take', () => {
    const { take } = tapAll(t0, [14, 18])
    expect(takeTap(t0, ten, take, 40).take.count).toBe(1)
    expect(takeTap(t0, ten, take, 12).take.count).toBe(1)
    expect(takeTap(t0, ten, take, 22).take.count).toBe(3)
  })
  test('past the last bar the take stops', () => {
    const { tm, take } = tapAll(t0, [46, 50])
    expect(take.bar).toBe(10)
    const r = takeTap(tm, ten, take, 54)
    expect(r.ok).toBe(false)
  })
})

describe('note clicks and points', () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ written: i, number: i + 1, beats: 4, startBeat: i * 4 }))
  const t0 = { anchor: 10, bpm: 60, marks: [] }
  test('syncAtBeat puts the note at the time', () => {
    const r = syncAtBeat(t0, ten, 9, 20)
    expect(r.ok).toBe(true)
    expect(r.timing.marks).toEqual([{ bar: 2, beat: 1, t: 20 }])
    expect(syncAtBeat(t0, ten, 0, 8).timing.anchor).toBe(8)
    expect(syncAtBeat(t0, ten, 99, 8).ok).toBe(false)
  })
  test('a note in a repeated bar takes the time through nearest the time, or the chosen one', () => {
    const rep = [0, 1, 0, 1, 2].map((w, i) => ({ written: w, number: w + 1, beats: 4, startBeat: w * 4 }))
    expect(syncAtBeat(t0, rep, 5, 23).timing.marks).toEqual([{ bar: 3, beat: 1, t: 23 }])
    expect(syncAtBeat(t0, rep, 5, 23, 1).timing.marks).toEqual([{ bar: 1, beat: 1, t: 23 }])
  })
  test('out of order is refused', () => {
    const tm = { ...t0, marks: [{ bar: 5, t: 30 }] }
    expect(syncAtBeat(tm, ten, 9, 31).ok).toBe(false)
  })
  test('syncPoints lists bar 1 and every usable mark; removeSyncPoint removes one', () => {
    const tm = { ...t0, marks: [{ bar: 2, t: 18 }, { bar: 3, beat: 2, t: 24 }, { bar: 40, t: 99 }] }
    expect(syncPoints(tm, ten)).toEqual([{ bar: 0, beat: 0, t: 10 }, { bar: 2, beat: 0, t: 18 }, { bar: 3, beat: 2, t: 24 }])
    expect(removeSyncPoint(tm, { bar: 3, beat: 2 }).marks).toEqual([{ bar: 2, t: 18 }, { bar: 40, t: 99 }])
    expect(syncPoints({ anchor: null, bpm: 60, marks: [] }, ten)).toEqual([])
  })
})

describe('take review cases', () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ written: i, number: i + 1, beats: 4, startBeat: i * 4 }))
  const run = (tm, times) => { let take = null; for (const t of times) { const r = takeTap(tm, ten, take, t); tm = r.timing; take = r.take } return tm.marks.map((m) => m.bar) }
  test('soon after Bar 1 the first tap is bar 2, even when the set tempo is far too fast', () => {
    // Set to 90, played at 55: a bar is 4.36 s.
    expect(run({ anchor: 0, bpm: 90, marks: [] }, [4.36, 8.72, 13.08])).toEqual([1, 2, 3])
  })
  test('a bar played half again slower is one bar, a bar left out is skipped', () => {
    expect(run({ anchor: 0, bpm: 60, marks: [] }, [4, 8, 14.1, 18.1])).toEqual([1, 2, 3, 4])
    expect(run({ anchor: 0, bpm: 60, marks: [] }, [4, 8, 15.2, 19.2])).toEqual([1, 2, 4, 5])
  })
})


describe('syncAtTempo (Keep tempo up to here)', () => {
  const t0 = { anchor: 10, bpm: 60, marks: [] }
  test('the typed bar and beat gets the time the tempo puts it at, from Bar 1', () => {
    const r = syncAtTempo(t0, four, 3, 1)
    expect(r).toMatchObject({ ok: true, at: { bar: 2, beat: 0 }, from: { bar: 0, beat: 0, t: 10 } })
    expect(r.timing.marks).toEqual([{ bar: 2, t: 18 }])
    expect(syncAtTempo({ ...t0, bpm: 120 }, four, 2, 2.5).timing.marks).toEqual([{ bar: 1, beat: 1.5, t: 12.75 }])
  })
  test('it counts from the point before it, not from Bar 1', () => {
    const tm = { ...t0, marks: [{ bar: 1, t: 16 }] }
    const r = syncAtTempo(tm, four, 4, 1)
    expect(r.from).toEqual({ bar: 1, beat: 0, t: 16 })
    expect(r.timing.marks).toEqual([{ bar: 1, t: 16 }, { bar: 3, t: 24 }])
  })
  test('a place the tempo puts after the next point is refused', () => {
    const tm = { ...t0, marks: [{ bar: 2, t: 15 }] }
    expect(syncAtTempo(tm, four, 2, 1).timing.marks).toEqual([{ bar: 1, t: 14 }, { bar: 2, t: 15 }])
    expect(syncAtTempo(tm, four, 2, 3)).toEqual({ ok: false, reason: 'Bar 3 beat 1 is already set at 0:15.00. Bar 2 beat 3 must come before it.' })
  })
  test('a repeated bar: the time through chosen, else the first one that fits', () => {
    const b = playedBars(fx('repeat.musicxml')) // played 1 2 1 2 3
    expect(syncAtTempo(t0, b, 2, 1).at).toEqual({ bar: 1, beat: 0 })
    expect(syncAtTempo(t0, b, 2, 1, [], 3).timing.marks).toEqual([{ bar: 3, t: 22 }])
  })
  test('it needs Bar 1, a tempo, and a place after Bar 1', () => {
    expect(syncAtTempo({ ...t0, anchor: NaN }, four, 2, 1)).toEqual({ ok: false, reason: 'Set bar 1 first.' })
    expect(syncAtTempo({ ...t0, bpm: 0 }, four, 2, 1)).toEqual({ ok: false, reason: 'Set the tempo first.' })
    expect(syncAtTempo(t0, four, 1, 1)).toEqual({ ok: false, reason: 'The first bar is set with Bar 1 starts here.' })
    expect(syncAtTempo(t0, four, NaN, 1)).toEqual({ ok: false, reason: 'Type a bar number.' })
    expect(syncAtTempo(t0, four, 2, 9)).toEqual(addSyncPoint(t0, four, 2, 9, 12))
  })
})

describe('clipBarRange', () => {
  // Four whole-note bars from 10 s at 120 a minute: bars start at 10, 12, 14, 16 and end at 18.
  const timing = { anchor: 10, bpm: 120, marks: [] }
  test('is the played bars holding the start and the end, as places in the written score', () => {
    expect(clipBarRange(timing, four, 12.5, 15)).toMatchObject({ first: 1, last: 2 })
    expect(clipBarRange(timing, four, 10, 18)).toMatchObject({ first: 0, last: 3 })
  })
  test('an end on a bar line stops at the bar before', () => {
    expect(clipBarRange(timing, four, 12, 14)).toMatchObject({ first: 1, last: 1 })
  })
  test('clamps to the score and is null when the clip is outside it', () => {
    expect(clipBarRange(timing, four, 5, 13)).toMatchObject({ first: 0, last: 1 })
    expect(clipBarRange(timing, four, 17, 40)).toMatchObject({ first: 3, last: 3 })
    expect(clipBarRange(timing, four, 1, 9)).toBeNull()
    expect(clipBarRange(timing, four, 18, 25)).toBeNull()
  })
  test('is null without bar 1 or without a clip range', () => {
    expect(clipBarRange({ ...timing, anchor: null }, four, 12, 14)).toBeNull()
    expect(clipBarRange(timing, four, undefined, 14)).toBeNull()
    expect(clipBarRange(timing, four, 14, 14)).toBeNull()
    expect(clipBarRange(timing, four, 15, 14)).toBeNull()
  })
  test('gives the beats of the bars, in the renderer scale', () => {
    expect(clipBarRange(timing, four, 12.5, 15)).toMatchObject({ fromBeat: 4, toBeat: 12 })
  })
  test('a clip over a repeat shows the written bars from the first to the last it plays', () => {
    const bars = playedBars(fx('repeat.musicxml')) // written 0 1 0 1 2
    expect(bars.map((b) => b.written)).toEqual([0, 1, 0, 1, 2])
    const t = { anchor: 0, bpm: 240, marks: [] } // one bar a second
    expect(clipBarRange(t, bars, 1.5, 2.5)).toMatchObject({ first: 0, last: 1 })
    expect(clipBarRange(t, bars, 3.5, 5)).toMatchObject({ first: 1, last: 2 })
    expect(clipBarRange(t, bars, 1.5, 5)).toMatchObject({ first: 0, last: 2 })
  })
  test('a pickup bar is the first written bar', () => {
    const bars = playedBars(fx('pickup.musicxml'))
    const t = { anchor: 0, bpm: 60, marks: [] }
    const times = barStartTimes(t, bars)
    expect(clipBarRange(t, bars, times[1] + 0.1, times[2] + 0.1)).toMatchObject({ first: 1, last: 2 })
    expect(clipBarRange(t, bars, 0.2, 0.8)).toMatchObject({ first: 0, last: 0 })
  })
})
