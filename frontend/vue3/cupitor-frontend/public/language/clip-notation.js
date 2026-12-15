// Clip notation: validate MusicXML, unfold repeats into played bars, and map
// video time <-> (played bar, beat) <-> the renderer cursor's absolute beat.
import { parseRepeatStructure, expandRepeats } from '../music-repeats.js'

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
