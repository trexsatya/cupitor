// Music clips: the label a clip gets and the range it covers, worked out from
// chord lines ({ ts, te, text } in seconds, as chordLinesFrom gives them).
import { parseChordSymbol } from './chord-track.js'

export const CLIP_LABEL_MAX = 40

export function formatClipTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

// The chords that start inside the clip, joined by spaces; whole chords only,
// up to CLIP_LABEL_MAX characters. With none, the time range.
export function clipLabel(lines, start, end) {
  let label = ''
  for (const l of lines || []) {
    if (!(l.ts >= start - 0.01 && l.ts < end)) continue
    const symbol = parseChordSymbol(l.text).symbol
    if (!symbol) continue
    const next = label ? label + ' ' + symbol : symbol
    if (next.length > CLIP_LABEL_MAX) break
    label = next
  }
  return label || formatClipTime(start) + '–' + formatClipTime(end)
}

// Subtitle lines ({ index, ts, te }) picked by index: first start to last end.
export function clipRangeOfLines(subs, indexes) {
  const picked = (subs || []).filter(s => (indexes || []).map(String).includes(String(s.index)) && Number.isFinite(s.ts) && Number.isFinite(s.te))
  if (!picked.length) return null
  return { start: Math.min(...picked.map(s => s.ts)), end: Math.max(...picked.map(s => s.te)) }
}

// Caption lines ({ start, end } in seconds, as the caption panel sends them):
// first start to last end. Null when none has a usable range.
export function clipRangeOfTimedLines(lines) {
  const timed = (lines || []).filter(l => l && Number.isFinite(Number(l.start)) && Number.isFinite(Number(l.end)) && Number(l.end) > Number(l.start))
  if (!timed.length) return null
  return { start: Math.min(...timed.map(l => Number(l.start))), end: Math.max(...timed.map(l => Number(l.end))) }
}

// Picked caption lines ({ index, start, end }, index = position in the panel's
// list): each run of lines next to each other in the list is one part. The
// parts come out in time order, and parts that overlap or touch are one part.
// Null when the lines make fewer than two parts.
export function clipPartsOfTimedLines(lines) {
  const timed = (lines || [])
    .filter(l => l && Number.isInteger(l.index) && Number.isFinite(Number(l.start)) && Number.isFinite(Number(l.end)) && Number(l.end) > Number(l.start))
    .sort((a, b) => a.index - b.index)
  const runs = []
  let last = null
  for (const l of timed) {
    const start = Number(l.start), end = Number(l.end)
    const run = last && l.index === last.index + 1 ? runs[runs.length - 1] : null
    if (run) { run.start = Math.min(run.start, start); run.end = Math.max(run.end, end) }
    else runs.push({ start, end })
    last = l
  }
  const parts = []
  for (const r of runs.sort((a, b) => a.start - b.start)) {
    const prev = parts[parts.length - 1]
    if (prev && r.start <= prev.end) prev.end = Math.max(prev.end, r.end)
    else parts.push({ ...r })
  }
  return parts.length >= 2 ? parts : null
}

// Where to seek when time `t` is in a gap between two parts: the next part's
// start. Null inside a part, before the first part, at or after the last end,
// or when there are fewer than two parts.
export function clipPartJump(parts, t) {
  if (!Array.isArray(parts) || parts.length < 2 || !Number.isFinite(t)) return null
  if (t < parts[0].start || t >= parts[parts.length - 1].end) return null
  for (let i = 0; i < parts.length - 1; i++) {
    if (t >= parts[i].end && t < parts[i + 1].start) return parts[i + 1].start
  }
  return null
}

// The parts as text for a card editor: `01:12.08–01:14.19, 01:20.73–01:23.59`.
export function clipPartsText(parts) {
  const at = t => {
    const s = Math.max(0, Number(t) || 0)
    const cs = Math.round(s * 100)
    const m = Math.floor(cs / 6000), rest = cs % 6000
    return String(m).padStart(2, '0') + ':' + String(Math.floor(rest / 100)).padStart(2, '0') + '.' + String(rest % 100).padStart(2, '0')
  }
  return (parts || []).map(p => at(p.start) + '–' + at(p.end)).join(', ')
}
