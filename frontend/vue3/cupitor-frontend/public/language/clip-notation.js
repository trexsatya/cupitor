// Clip notation: validate MusicXML, unfold repeats into played bars, and map
// video time <-> (played bar, beat) <-> the renderer cursor's absolute beat.
import { parseRepeatStructure, expandRepeats } from '../music-repeats.js'
import { encodeMusicXml, inferChords } from '../music-encoding.js'
import { chordDisplayName } from '../music-chords.js'
import { linesFromBarChords, formatChordStart } from './chord-track.js'

export const MAX_NOTATION_BYTES = 200 * 1024
export const DEFAULT_BPM = 90

function parse(xml) {
  let doc
  try { doc = new DOMParser().parseFromString(xml, 'application/xml') } catch (_) { return null }
  if (!doc || doc.getElementsByTagName('parsererror').length) return null
  return doc
}

function firstPart(doc) {
  const root = doc.documentElement
  if (!root) return null
  return Array.from(root.children).find((c) => c.tagName === 'part') || null
}

function measuresOf(part) {
  return part ? Array.from(part.children).filter((c) => c.tagName === 'measure') : []
}

function byteLength(s) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length
  let n = 0
  for (const ch of s) {
    const c = ch.codePointAt(0)
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4
  }
  return n
}

// Sync stores each card as one JSON row of a recordings part and refuses a
// row over the part size. The margin leaves room for the row's playlist keys.
const SYNC_ROW_MARGIN = 1024
export function cardFitsSync(card, maxBytes) {
  return byteLength(JSON.stringify(card)) + SYNC_ROW_MARGIN <= maxBytes
}

export function checkMusicXml(xml) {
  if (typeof xml !== 'string' || !xml.trim()) return { ok: false, error: 'Choose a MusicXML score.' }
  if (byteLength(xml) > MAX_NOTATION_BYTES) return { ok: false, error: 'This score is larger than 200 KB.' }
  const doc = parse(xml)
  if (!doc) return { ok: false, error: 'This file is not valid MusicXML.' }
  if (doc.documentElement.tagName !== 'score-partwise') {
    return { ok: false, error: 'Only score-partwise MusicXML is supported.' }
  }
  // Same part playedBars reads: the first one.
  if (!measuresOf(firstPart(doc)).length) return { ok: false, error: 'This score has no bars.' }
  return { ok: true }
}

export function readTempo(xml) {
  const doc = typeof xml === 'string' ? parse(xml) : null
  if (!doc) return null
  const sound = doc.querySelector('sound[tempo]')
  if (sound) {
    const v = parseFloat(sound.getAttribute('tempo'))
    if (v > 0) return v
  }
  for (const m of Array.from(doc.getElementsByTagName('metronome'))) {
    const unit = m.getElementsByTagName('beat-unit')[0]
    const pm = m.getElementsByTagName('per-minute')[0]
    if (!unit || !pm || unit.textContent.trim() !== 'quarter') continue
    if (m.getElementsByTagName('beat-unit-dot').length) continue
    const v = parseFloat(pm.textContent)
    if (v > 0) return v
  }
  return null
}

const num = (el, tag) => {
  const c = el && Array.from(el.children).find((x) => x.tagName === tag)
  const v = c ? parseFloat(c.textContent) : NaN
  return Number.isFinite(v) ? v : 0
}

// Measure lengths in quarter beats, in document order.
function partLengths(measures) {
  let divisions = 1
  let beats = 4
  let beatType = 4
  return measures.map((m) => {
    let pos = 0
    let max = 0
    for (const el of Array.from(m.children)) {
      if (el.tagName === 'attributes') {
        const d = num(el, 'divisions')
        if (d > 0) divisions = d
        const t = Array.from(el.children).find((x) => x.tagName === 'time')
        if (t && num(t, 'beats') > 0 && num(t, 'beat-type') > 0) {
          beats = num(t, 'beats'); beatType = num(t, 'beat-type')
        }
      } else if (el.tagName === 'note') {
        const isChord = Array.from(el.children).some((x) => x.tagName === 'chord')
        if (!isChord) pos += num(el, 'duration') / divisions
      } else if (el.tagName === 'backup') {
        pos -= num(el, 'duration') / divisions
      } else if (el.tagName === 'forward') {
        pos += num(el, 'duration') / divisions
      }
      if (pos > max) max = pos
    }
    return max > 0 ? max : (beats * 4) / beatType
  })
}

// Per measure index, the longest length across all parts (as the renderer does).
function measureLengths(doc) {
  const parts = Array.from(doc.documentElement.children).filter((c) => c.tagName === 'part')
  const out = []
  for (const part of parts) {
    partLengths(measuresOf(part)).forEach((len, i) => { out[i] = Math.max(out[i] || 0, len) })
  }
  return out
}

export function playedBars(xml) {
  const doc = typeof xml === 'string' ? parse(xml) : null
  if (!doc) return []
  const measures = measuresOf(firstPart(doc))
  if (!measures.length) return []
  const lengths = measureLengths(doc)
  const starts = []
  let acc = 0
  for (const len of lengths) { starts.push(acc); acc += len }
  const order = expandRepeats(parseRepeatStructure(doc))
  // The number the sheet music viewer prints: the file's own, else the bar's place.
  const numbers = measures.map((m, i) => { const n = parseInt(m.getAttribute('number'), 10); return Number.isInteger(n) ? n : i + 1 })
  const counts = printedCounts(measures, lengths)
  return order.map((w) => ({ written: w, number: numbers[w], beats: lengths[w], startBeat: starts[w], ...counts[w] }))
}

// How the score numbers the beats it prints (see measureBeatCounters): `unit` is
// one count in quarter beats (an eighth in 6/8), `first` the count the bar
// starts on. A short opening bar ends on the last count: a one-beat pickup in 4/4 is 4.
function printedCounts(measures, lengths) {
  let beats = 4
  let beatType = 4
  return measures.map((m, i) => {
    const times = Array.from(m.children).filter((x) => x.tagName === 'attributes').map((a) => Array.from(a.children).find((x) => x.tagName === 'time')).filter(Boolean)
    for (const t of times) if (num(t, 'beats') > 0 && num(t, 'beat-type') > 0) { beats = num(t, 'beats'); beatType = num(t, 'beat-type') }
    const unit = 4 / beatType
    return { unit, first: i === 0 ? 1 + Math.max(0, beats * unit - lengths[i]) / unit : 1 }
  })
}
// The count printed `beat` quarter beats into a bar, and back.
const countAt = (b, beat) => (b.first || 1) + beat / (b.unit || 1)
const beatAtCount = (b, count) => (count - (b.first || 1)) * (b.unit || 1)

// Every note and rest onset (each a place the cursor can stop) in the score, in absolute quarter beats (the renderer's
// cursor scale), sorted and without repeats. Written order, all parts.
export function noteOnsets(xml) {
  const doc = typeof xml === 'string' ? parse(xml) : null
  if (!doc) return []
  const lengths = measureLengths(doc)
  const starts = []
  let acc = 0
  for (const len of lengths) { starts.push(acc); acc += len }
  const set = new Set()
  for (const part of Array.from(doc.documentElement.children).filter((c) => c.tagName === 'part')) {
    let divisions = 1
    measuresOf(part).forEach((m, i) => {
      let pos = 0
      let last = 0
      for (const el of Array.from(m.children)) {
        if (el.tagName === 'attributes') {
          const d = num(el, 'divisions')
          if (d > 0) divisions = d
        } else if (el.tagName === 'note') {
          const isChord = Array.from(el.children).some((x) => x.tagName === 'chord')
          if (!isChord) { last = pos; pos += num(el, 'duration') / divisions }
          set.add((starts[i] || 0) + last)
        } else if (el.tagName === 'backup') {
          pos -= num(el, 'duration') / divisions
        } else if (el.tagName === 'forward') {
          pos += num(el, 'duration') / divisions
        }
      }
    })
  }
  return Array.from(set).sort((a, b) => a - b)
}

// The last counted beat (a count the score prints, see countAt) at or before `pos` (from positionAt), in the
// renderer's absolute quarter beats.
export function beatStep(bars, pos) {
  const b = bars[pos.played]
  const count = Math.floor(countAt(b, pos.beatInBar) + 1e-6)
  return b.startBeat + Math.max(0, beatAtCount(b, count))
}

// Every counted beat of the score (see beatStep), once per written bar, in absolute quarter beats, sorted.
export function countedBeats(bars) {
  const out = new Set()
  for (const b of bars) {
    for (let k = Math.ceil((b.first || 1) - 1e-6); ; k++) {
      const beat = beatAtCount(b, k)
      if (beat >= b.beats - 1e-6) break
      out.add(b.startBeat + Math.max(0, beat))
    }
  }
  return [...out].sort((a, b) => a - b)
}

// The onset the cursor lands on for a beat: the greatest onset at or before it.
export function landingBeat(onsets, beat) {
  let lo = 0
  let hi = onsets.length - 1
  let best = onsets.length ? onsets[0] : beat
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (onsets[mid] <= beat + 1e-9) { best = onsets[mid]; lo = mid + 1 } else hi = mid - 1
  }
  return best
}

// A mark says when a place in the score is heard: `bar` is the played bar
// (0 = first), `beat` how many beats into it (left out at the bar's start).
const beatOf = (m) => (Number.isFinite(m.beat) && m.beat > 0 ? m.beat : 0)
const samePlace = (a, b) => a.bar === b.bar && Math.abs(beatOf(a) - beatOf(b)) < 1e-6

// Beats from the start of the piece to each played bar, and to its end.
function playedStarts(bars) {
  const out = [0]
  for (const b of bars) out.push(out[out.length - 1] + b.beats)
  return out
}

// The usable points, Bar 1 included, in score order: { bar, beat, pos, t }.
function knownPoints(timing, bars, starts = playedStarts(bars)) {
  const pts = new Map([[0, { bar: 0, beat: 0, pos: 0, t: timing.anchor }]])
  for (const m of timing.marks || []) {
    const beat = beatOf(m)
    if (!(m.bar >= (beat ? 0 : 1) && m.bar <= bars.length)) continue
    if (beat && !(m.bar < bars.length && beat < bars[m.bar].beats)) continue
    const pos = starts[m.bar] + beat
    pts.set(pos, { bar: m.bar, beat, pos, t: m.t })
  }
  return Array.from(pts.values()).sort((a, b) => a.pos - b.pos)
}

// Time of a place `pos` beats into the piece: even between points, at the
// tempo after the last one.
function timeOfBeat(timing, pts, pos) {
  let k = pts.length - 1
  while (k > 0 && pts[k].pos > pos) k--
  const a = pts[k], b = pts[k + 1]
  if (pos === a.pos) return a.t
  if (b) return a.t + ((b.t - a.t) * (pos - a.pos)) / (b.pos - a.pos)
  return a.t + ((pos - a.pos) * 60) / (timing.bpm > 0 ? timing.bpm : DEFAULT_BPM)
}

export function barStartTimes(timing, bars) {
  if (!Number.isFinite(timing.anchor)) return []
  const starts = playedStarts(bars)
  const pts = knownPoints(timing, bars, starts)
  return starts.map((pos) => timeOfBeat(timing, pts, pos))
}

// The written bars a clip plays: from the played bar holding `start` to the one holding `end` (an end on a bar line
// belongs to the bar before). A clip over a repeat gives the written bars from the first to the last it plays.
// { first, last } are their places in the written score (0 = first bar); { fromBeat, toBeat } the stretch in the
// renderer's absolute quarter beats. Null without bar 1, without a clip range or when the clip is outside the score.
export function clipBarRange(timing, bars, start, end) {
  if (!timing || !bars.length || !Number.isFinite(start) || !Number.isFinite(end) || !(start < end)) return null
  const times = barStartTimes(timing, bars)
  if (!times.length || end <= times[0] || start >= times[bars.length]) return null
  let from = 0
  while (from < bars.length - 1 && start >= times[from + 1]) from++
  let to = bars.length - 1
  while (to > 0 && times[to] >= end) to--
  if (to < from) return null
  const played = bars.slice(from, to + 1)
  const first = Math.min(...played.map((b) => b.written)), last = Math.max(...played.map((b) => b.written))
  const at = (w) => bars.find((b) => b.written === w)
  return { first, last, fromBeat: at(first).startBeat, toBeat: at(last).startBeat + at(last).beats }
}

// The beat clicks with from <= time < to, sorted: every beat of every played bar, accent on the first. Beats sit evenly
// between the points set by hand (Bar 1, tapped bars, synced beats). Empty before Bar 1 is set or outside the score.
export function beatClicks(timing, bars, from, to) {
  const times = barStartTimes(timing, bars)
  if (!times.length) return []
  const starts = playedStarts(bars)
  const pts = knownPoints(timing, bars, starts)
  const out = []
  for (let p = 0; p < bars.length; p++) {
    if (times[p + 1] <= from || times[p] >= to) continue
    const n = Math.ceil(bars[p].beats)
    for (let k = 0; k < n; k++) {
      const time = timeOfBeat(timing, pts, starts[p] + k)
      if (time >= times[p + 1]) break
      if (time >= from && time < to) out.push({ time, accent: k === 0 })
    }
  }
  return out
}

export function positionAt(timing, bars, t) {
  if (!bars.length || !Number.isFinite(timing.anchor) || !(t >= timing.anchor)) return null
  const times = barStartTimes(timing, bars)
  if (t >= times[bars.length]) return null
  for (let p = 0; p < bars.length; p++) {
    if (t < times[p + 1]) {
      // The stretch of this bar that holds `t`: the points inside it split it.
      let a = { beat: 0, t: times[p] }, b = { beat: bars[p].beats, t: times[p + 1] }
      for (const q of knownPoints(timing, bars)) {
        if (q.bar !== p || !q.beat) continue
        if (q.t <= t) a = q
        else { b = q; break }
      }
      const span = b.t - a.t
      const beatInBar = span > 0 ? a.beat + ((t - a.t) / span) * (b.beat - a.beat) : a.beat
      return { played: p, beatInBar, cursorBeat: bars[p].startBeat + beatInBar }
    }
  }
  return null
}

// The printed beat nearest to `t`: { number, beat, bar }, `bar` the played bar.
export function nearestBeat(timing, bars, t) {
  const pos = positionAt(timing, bars, t)
  if (!pos) return null
  const at = (bar, beat) => ({ number: bars[bar].number, beat, bar })
  const p = pos.played, bar = bars[p]
  const count = countAt(bar, pos.beatInBar), start = countAt(bar, 0)
  const beat = Math.round(count)
  // A pickup can start between two counts.
  if (beat < start || count - start < Math.abs(beat - count)) return at(p, Number(fmtBeat(start)))
  if (beatAtCount(bar, beat) < bar.beats - 1e-6) return at(p, beat)
  return bars[p + 1] ? at(p + 1, Math.ceil(countAt(bars[p + 1], 0))) : at(p, lastCount(bar))
}
const lastCount = (b) => Math.ceil(countAt(b, b.beats) - 1e-6) - 1

function withMark(timing, at, t) {
  if (at.bar === 0 && !beatOf(at)) return { ...timing, anchor: t }
  const mark = beatOf(at) ? { bar: at.bar, beat: at.beat, t } : { bar: at.bar, t }
  const marks = (timing.marks || []).filter((m) => !samePlace(m, mark)).concat(mark)
  marks.sort((a, b) => a.bar - b.bar || beatOf(a) - beatOf(b))
  return { ...timing, marks }
}

// Every point, Bar 1 first, in score order: { bar, beat, t }. Empty before Bar 1 is set.
export function syncPoints(timing, bars) {
  if (!Number.isFinite(timing.anchor)) return []
  return knownPoints(timing, bars).map(({ bar, beat, t }) => ({ bar, beat, t }))
}

// Takes away the point at `at`. Bar 1 stays.
export function removeSyncPoint(timing, at) {
  return { ...timing, marks: (timing.marks || []).filter((m) => !samePlace(m, at)) }
}

// A take: Tap bar while the song plays. The first tap goes to the bar after the
// last point when it comes soon after it, else to the bar start nearest `t`; each
// next tap is the next bar.
// From the third tap on, a gap of at least 1.75 bars at the pace of the last
// tapped bar skips bars (a bar played slower stays one bar). A gap of more than TAKE_GAP_BARS bars, a tap back
// in time or a take past the score's end starts a new take. Each tap replaces
// the points since the take's last tap and drops points now out of order.
// `take` is { bar, t, spb, count } (spb: seconds per beat of the last bar).
const TAKE_GAP_BARS = 4
export function takeTap(timing, bars, take, t) {
  if (!bars.length || !Number.isFinite(t)) return { ok: false, reason: 'There is no score to tap.' }
  const starts = playedStarts(bars)
  const tempoSpb = 60 / (timing.bpm > 0 ? timing.bpm : DEFAULT_BPM)
  let bar = -1, from = null, spb = null, count = 1
  if (take && t > take.t && Number.isFinite(timing.anchor)) {
    if (take.bar >= bars.length) return { ok: false, reason: 'The score has no more bars. Tap again to start a new take.', take: null }
    const gap = t - take.t
    const pace = take.spb || tempoSpb
    if (gap <= bars[take.bar].beats * pace * (TAKE_GAP_BARS + 0.5)) {
      let k = 1
      if (take.spb) {
        // One more bar for each further bar the gap reaches three quarters into.
        let cum = bars[take.bar].beats * take.spb
        for (let i = take.bar + 1; i < bars.length && cum + 0.75 * bars[i].beats * take.spb <= gap; i++) {
          cum += bars[i].beats * take.spb; k++
        }
      }
      bar = take.bar + k; from = starts[take.bar]; count = take.count + 1
      spb = gap / (starts[bar] - starts[take.bar])
    }
  }
  if (bar < 0) {
    if (!Number.isFinite(timing.anchor)) bar = 0
    else {
      // Soon after the last point the next bar follows it: the set tempo may be far
      // from the song's, so it cannot say which bar start is nearest there.
      const pts = knownPoints(timing, bars, starts)
      const last = pts[pts.length - 1]
      const next = starts.findIndex((p) => p > last.pos + 1e-6)
      if (t > last.t && next > 0 && next < bars.length && t - last.t <= (starts[next] - last.pos + 1.5 * bars[next].beats) * tempoSpb) bar = next
      else {
        const times = barStartTimes(timing, bars)
        bar = 0
        for (let i = 1; i < bars.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[bar] - t)) bar = i
      }
    }
  }
  const pos = starts[bar]
  if (bar > 0 && Number.isFinite(timing.anchor) && !(t > timing.anchor)) {
    return { ok: false, reason: `Bar ${bars[0].number} starts at ${formatChordStart(timing.anchor)}. ${placeText(bars, { bar })} must come after it.` }
  }
  const marks = [], gone = []
  for (const m of timing.marks || []) {
    const p = starts[m.bar] + beatOf(m)
    const replaced = p === pos || (from !== null && p > from && p < pos) || (p > pos && m.t <= t) || (p < pos && m.t >= t)
    ;(replaced && Number.isFinite(p) ? gone : marks).push(m)
  }
  const kept = bar === 0 ? { ...timing, anchor: t, marks } : { ...timing, marks: marks.concat({ bar, t }).sort((a, b) => a.bar - b.bar || beatOf(a) - beatOf(b)) }
  return { ok: true, timing: kept, at: { bar, beat: 0 }, removed: gone.length, take: { bar, t, spb, count } }
}

// A clicked note: the note `beat` beats into the written score is heard at `t`.
// A repeated bar uses the played bar `pass`, or the time through nearest to `t`
// that keeps the points in order.
export function syncAtBeat(timing, bars, beat, t, pass = null) {
  const passes = bars.map((b, i) => i).filter((i) => beat >= bars[i].startBeat - 1e-6 && beat < bars[i].startBeat + bars[i].beats - 1e-6)
  const fits = pass !== null && passes.includes(pass) ? [pass] : passes
  if (!fits.length) return { ok: false, reason: 'This note is not in a played bar.' }
  if (!Number.isFinite(timing.anchor)) {
    return fits[0] === 0 && beat - bars[0].startBeat < 1e-6 ? setBarOne(timing, bars, t) : { ok: false, reason: 'Set bar 1 first.' }
  }
  const starts = playedStarts(bars)
  const pts = knownPoints(timing, bars, starts)
  const into = (i) => Math.max(0, beat - bars[i].startBeat)
  const off = (i) => Math.abs(timeOfBeat(timing, pts, starts[i] + into(i)) - t)
  const tries = fits.slice().sort((a, b) => off(a) - off(b)).map((bar) => placeAt(timing, bars, { bar, beat: into(bar) }, t))
  return tries.find((x) => x.ok) || tries[0]
}

// Tap bar: the bar start nearest to `t`, on the right side of every synced beat
// inside a bar. With no such bar start the timing comes back as it was.
export function addMark(timing, bars, t) {
  const times = barStartTimes(timing, bars)
  const starts = playedStarts(bars)
  const inside = times.length ? knownPoints(timing, bars, starts).filter((q) => q.beat) : []
  let best = -1
  for (let i = 0; i < bars.length; i++) {
    if (inside.some((q) => (q.pos < starts[i]) !== (q.t < t))) continue
    if (best < 0 || Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i
  }
  return best < 0 ? timing : withMark(timing, { bar: best }, t)
}

const fmtBeat = (b) => String(Math.round(b * 100) / 100)
// The played bars that carry a printed number: more than one for a repeated bar.
export const passesOf = (bars, number) => bars.map((b, i) => i).filter((i) => bars[i].number === number)
export const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')
// "Bar 12 beat 3 (2nd time)". Without `beat`, the start of a bar is only "Bar 12".
export function placeText(bars, at, { beat = true } = {}) {
  const b = bars[at.bar]
  if (!b) return 'The end of the score'
  const passes = passesOf(bars, b.number)
  return `Bar ${b.number}` + (beat || beatOf(at) ? ` beat ${fmtBeat(countAt(b, beatOf(at)))}` : '') +
    (passes.length > 1 ? ` (${ordinal(passes.indexOf(at.bar) + 1)} time)` : '')
}

// Puts one place at time `t`, unless another point would then be out of order.
function placeAt(timing, bars, at, t) {
  const starts = playedStarts(bars)
  const pos = starts[at.bar] + beatOf(at)
  for (const q of knownPoints(timing, bars, starts)) {
    if (samePlace(q, at)) continue
    const after = q.pos < pos
    if (after ? t > q.t : t < q.t) continue
    const there = q.pos === 0 ? `Bar ${bars[0].number} starts at` : `${placeText(bars, q)} is already set at`
    return { ok: false, reason: `${there} ${formatChordStart(q.t)}. ${placeText(bars, at)} must come ${after ? 'after' : 'before'} it.` }
  }
  return { ok: true, timing: withMark(timing, at, t), at }
}

// How far off a typed beat may be and still mean a note: 2.33 is the triplet at 2 1/3.
const TYPED_SLACK = 0.01

// Sync here: printed bar `number`, printed beat `beat` (2.5 = halfway through beat
// 2; null = the bar's start) is heard at `t`. A repeated bar uses the time
// through nearest to `t` that keeps the points in order, or the played bar `pass`. `onsets` (see noteOnsets)
// pulls a rounded beat onto its note.
export function addSyncPoint(timing, bars, number, beat, t, onsets = [], pass = null) {
  const typed = typedPlaces(timing, bars, number, beat, onsets, pass)
  if (!typed.ok) return typed
  const starts = playedStarts(bars)
  const pts = knownPoints(timing, bars, starts)
  const off = (at) => Math.abs(timeOfBeat(timing, pts, starts[at.bar] + at.beat) - t)
  const tries = typed.places.sort((a, b) => off(a) - off(b)).map((at) => placeAt(timing, bars, at, t))
  return tries.find((x) => x.ok) || tries[0]
}

// The places { bar, beat } a typed printed bar and beat can mean: one per time
// through, or only the played bar `pass`. A beat near a note goes onto it.
function typedPlaces(timing, bars, number, beat, onsets, pass) {
  if (!Number.isFinite(timing.anchor)) return { ok: false, reason: 'Set bar 1 first.' }
  if (!Number.isFinite(number)) return { ok: false, reason: 'Type a bar number.' }
  const passes = passesOf(bars, number).filter((i, k, all) => !all.includes(pass) || i === pass)
  if (!passes.length) return { ok: false, reason: `This score has no bar ${number}.` }
  const into = (i) => {
    const b = beat == null ? 0 : beatAtCount(bars[i], beat)
    const note = [0, ...onsets.map((o) => o - bars[i].startBeat)].find((o) => Math.abs(o - b) < TYPED_SLACK)
    return note === undefined ? b : Math.max(0, note)
  }
  const fits = passes.filter((i) => into(i) >= 0 && into(i) < bars[i].beats - 1e-6)
  if (!fits.length) {
    const b = bars[passes[0]]
    const from = fmtBeat(countAt(b, 0)), to = fmtBeat(Math.max(countAt(b, 0), lastCount(b)))
    return { ok: false, reason: from === to ? `Bar ${number} has only beat ${from}.` : `Bar ${number} has beats ${from} to ${to}.` }
  }
  return { ok: true, places: fits.map((bar) => ({ bar, beat: into(bar) })) }
}

// Keep tempo up to here: the typed printed bar and beat gets the time the tempo
// puts it at, counted from the point before it. For a stretch played at a known
// tempo before a hold or a tempo change. A repeated bar uses the played bar
// `pass`, else the first time through that keeps the points in order.
// `from` is the point it was counted from.
export function syncAtTempo(timing, bars, number, beat, onsets = [], pass = null) {
  const typed = typedPlaces(timing, bars, number, beat, onsets, pass)
  if (!typed.ok) return typed
  if (!(timing.bpm > 0)) return { ok: false, reason: 'Set the tempo first.' }
  const starts = playedStarts(bars)
  const pts = knownPoints(timing, bars, starts)
  const tries = typed.places.map((at) => {
    const pos = starts[at.bar] + at.beat
    if (pos === 0) return { ok: false, reason: 'The first bar is set with Bar 1 starts here.' }
    const from = pts.filter((q) => q.pos < pos).pop()
    const t = Math.round((from.t + ((pos - from.pos) * 60) / timing.bpm) * 1000) / 1000
    const r = placeAt(timing, bars, at, t)
    return r.ok ? { ...r, from: { bar: from.bar, beat: from.beat, t: from.t } } : r
  })
  return tries.find((x) => x.ok) || tries[0]
}

// The played bar Sync here would use for a typed bar and beat, or null.
export function nearestPass(timing, bars, number, t) {
  if (!Number.isFinite(timing.anchor) || !Number.isFinite(t)) return null
  const times = barStartTimes(timing, bars)
  return passesOf(bars, number).reduce((best, i) => (best === null || Math.abs(times[i] - t) < Math.abs(times[best] - t) ? i : best), null)
}

// The tempo played up to the point at `at`, when it is the last one: measured
// from the nearest point at least PACE_BARS back. Otherwise null: over less than
// that, a tap a little early or late would change the tempo a lot. After the last
// point the score goes on at the tempo, so this keeps it in step.
const PACE_BARS = 4
export function paceUpTo(timing, bars, at) {
  if (!Number.isFinite(timing.anchor)) return null
  const starts = playedStarts(bars)
  const pts = knownPoints(timing, bars, starts)
  const last = pts[pts.length - 1]
  const from = pts.filter((q) => q.pos <= starts[last.bar - PACE_BARS] + last.beat).pop()
  if (!from || !samePlace(last, at)) return null
  const bpm = Math.round(((last.pos - from.pos) * 600) / (last.t - from.t)) / 10
  return Number.isFinite(bpm) && bpm > 0 ? bpm : null
}

// The time set for a place, or null when no point is set there.
export function syncPointTime(timing, bars, at) {
  if (!Number.isFinite(timing.anchor)) return null
  const q = knownPoints(timing, bars).find((x) => samePlace(x, at))
  return q ? q.t : null
}

// Bar 1 starts here, or a nudge of it: refused past a later point.
export function setBarOne(timing, bars, t) {
  return bars.length ? placeAt(timing, bars, { bar: 0, beat: 0 }, t) : { ok: true, timing: { ...timing, anchor: t }, at: { bar: 0, beat: 0 } }
}

// Moves the point at `at` by `d` seconds.
export function moveSyncPoint(timing, bars, at, d) {
  const q = knownPoints(timing, bars).find((x) => samePlace(x, at))
  if (!q) return { ok: false, reason: 'There is no sync point here.' }
  return placeAt(timing, bars, at, Math.max(0, Math.round((q.t + d) * 1000) / 1000))
}

const KIND_SUFFIX = {
  major: '', minor: 'm', dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7',
  diminished: 'dim', augmented: 'aug', 'suspended-fourth': 'sus4', 'suspended-second': 'sus2',
  'major-sixth': '6', 'minor-sixth': 'm6', 'half-diminished': 'm7b5', 'diminished-seventh': 'dim7',
  'augmented-seventh': 'aug7', 'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9',
  'minor-major': 'm(maj7)', power: '5', 'dominant-13th': '13', 'major-11th': 'maj11', 'minor-11th': 'm11',
  'major-13th': 'maj13', 'minor-13th': 'm13',
}

const child = (el, tag) => (el ? Array.from(el.children).find((x) => x.tagName === tag) : null)

function pitchName(step, alter) {
  const a = Math.round(parseFloat(alter))
  return step + (a > 0 ? '#'.repeat(a) : a < 0 ? 'b'.repeat(-a) : '')
}

// A <harmony> as a chord name, or null when it has no root.
function harmonyName(h) {
  const root = child(h, 'root')
  const step = root && child(root, 'root-step')
  if (!step || !step.textContent.trim()) return null
  const kindEl = child(h, 'kind')
  const kind = kindEl ? kindEl.textContent.trim() : 'major'
  if (kind === 'none') return 'N.C.'
  const alter = child(root, 'root-alter')
  let name = pitchName(step.textContent.trim(), alter ? alter.textContent : 0)
  const text = kindEl && kindEl.getAttribute('text')
  name += text ? text : (Object.prototype.hasOwnProperty.call(KIND_SUFFIX, kind) ? KIND_SUFFIX[kind] : '')
  const bass = child(h, 'bass')
  const bs = bass && child(bass, 'bass-step')
  if (bs && bs.textContent.trim()) {
    const ba = child(bass, 'bass-alter')
    name += '/' + pitchName(bs.textContent.trim(), ba ? ba.textContent : 0)
  }
  return name
}

// First and last written chord of a measure ({} when it has none).
function measureHarmony(measure) {
  const names = Array.from(measure.children).filter((c) => c.tagName === 'harmony').map(harmonyName).filter((n) => n != null)
  return names.length ? { first: names[0], last: names[names.length - 1] } : {}
}

// The music app's guess for bars with no <harmony>: first part only and no
// written harmony, so its bar numbers are the same as the written bars.
function guessedChords(doc, count) {
  const out = new Array(count).fill(null)
  try {
    const copy = doc.cloneNode(true)
    const root = copy.documentElement
    Array.from(root.children).filter((c) => c.tagName === 'part').slice(1).forEach((p) => p.remove())
    Array.from(copy.getElementsByTagName('harmony')).forEach((h) => h.remove())
    const encoded = inferChords(encodeMusicXml(new XMLSerializer().serializeToString(copy)))
    for (const v of encoded.voices || []) {
      (v.chordSymbol || []).forEach((c, i) => {
        const m = (v.measureIndex[i] || 0) - 1
        if (c && m >= 0 && m < count && out[m] == null) out[m] = chordDisplayName(c)
      })
    }
  } catch (_) { /* no guess */ }
  return out
}

// Chord names per written bar (index = written measure of the first part).
// A bar's chord is its first written chord; a bar with none keeps the last
// chord of the bar before it. Bars before the first written chord, or every
// bar of a score with no written chords, get the music app's guess (or null).
export function chordsByWrittenBar(xml) {
  const doc = typeof xml === 'string' ? parse(xml) : null
  if (!doc) return []
  const measures = measuresOf(firstPart(doc))
  const hs = measures.map(measureHarmony)
  const firstAt = hs.findIndex((h) => h.first != null)
  const guess = firstAt === -1 || firstAt > 0 ? guessedChords(doc, measures.length) : []
  let carry = null
  return hs.map((h, i) => {
    if (h.first != null) { carry = h.last; return h.first }
    if (firstAt === -1 || i < firstAt) return guess[i]
    return carry
  })
}

// Chord lines cut off at the end of the video: lines that start at or after
// `duration` go, and the last kept line ends at it. Without a usable duration
// the lines are returned as they are.
export function clipLinesToDuration(lines, duration) {
  const end = Number(duration)
  if (!Number.isFinite(end) || !(end > 0)) return lines
  return lines.filter((l) => l.start < end).map((l) => (l.end > end ? { ...l, end } : l))
}

export function chordLinesFromScore(xml, timing, bars) {
  const times = barStartTimes(timing, bars)
  if (!times.length) return []
  const byBar = chordsByWrittenBar(xml)
  return linesFromBarChords(times, bars.map((b) => byBar[b.written]))
}
