import fs from 'fs'
import path from 'path'
import {
  MAX_NOTATION_BYTES, cardFitsSync, checkMusicXml, readTempo, playedBars, barStartTimes, beatClicks, positionAt, addMark, noteOnsets, landingBeat, chordsByWrittenBar, chordLinesFromScore, clipLinesToDuration,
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
