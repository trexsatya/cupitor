// Clip notation: validate MusicXML, unfold repeats into played bars, and map
// video time <-> (played bar, beat) <-> the renderer cursor's absolute beat.
import { parseRepeatStructure, expandRepeats } from '../music-repeats.js'
import { encodeMusicXml, inferChords } from '../music-encoding.js'
import { chordDisplayName } from '../music-chords.js'
import { linesFromBarChords } from './chord-track.js'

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
  return order.map((w) => ({ written: w, beats: lengths[w], startBeat: starts[w] }))
}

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

function knownPoints(timing, bars) {
  const pts = new Map([[0, timing.anchor]])
  for (const m of timing.marks || []) {
    if (m.bar >= 1 && m.bar <= bars.length) pts.set(m.bar, m.t)
  }
  return Array.from(pts.entries()).sort((a, b) => a[0] - b[0])
}

export function barStartTimes(timing, bars) {
  const n = bars.length
  if (!Number.isFinite(timing.anchor)) return []
  const times = new Array(n + 1)
  const pts = knownPoints(timing, bars)
  const spb = 60 / (timing.bpm > 0 ? timing.bpm : DEFAULT_BPM)
  const beatsBetween = (a, b) => {
    let s = 0
    for (let i = a; i < b; i++) s += bars[i].beats
    return s
  }
  for (let k = 0; k < pts.length; k++) {
    const [bar, t] = pts[k]
    times[bar] = t
    if (k + 1 < pts.length) {
      const [nb, nt] = pts[k + 1]
      const total = beatsBetween(bar, nb)
      let acc = 0
      for (let i = bar + 1; i < nb; i++) {
        acc += bars[i - 1].beats
        times[i] = total > 0 ? t + ((nt - t) * acc) / total : t
      }
    } else {
      let cur = t
      for (let i = bar + 1; i <= n; i++) {
        cur += bars[i - 1].beats * spb
        times[i] = cur
      }
    }
  }
  return times
}

// The beat clicks with from <= time < to, sorted: every beat of every played bar, accent on the first. Beats sit evenly
// between a bar's start and the next bar's start, so tapped marks move them. Empty before Bar 1 is set or outside the score.
export function beatClicks(timing, bars, from, to) {
  const times = barStartTimes(timing, bars)
  if (!times.length) return []
  const out = []
  for (let p = 0; p < bars.length; p++) {
    if (times[p + 1] <= from || times[p] >= to) continue
    const span = times[p + 1] - times[p]
    const n = Math.ceil(bars[p].beats)
    for (let k = 0; k < n; k++) {
      const time = times[p] + (k * span) / bars[p].beats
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
      const span = times[p + 1] - times[p]
      const beatInBar = span > 0 ? ((t - times[p]) / span) * bars[p].beats : 0
      return { played: p, beatInBar, cursorBeat: bars[p].startBeat + beatInBar }
    }
  }
  return null
}

export function addMark(timing, bars, t) {
  const times = barStartTimes(timing, bars)
  let best = 0
  for (let i = 1; i < bars.length; i++) {
    if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i
  }
  if (best === 0) return { ...timing, anchor: t }
  const marks = (timing.marks || []).filter((m) => m.bar !== best).concat({ bar: best, t })
  marks.sort((a, b) => a.bar - b.bar)
  return { ...timing, marks }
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
