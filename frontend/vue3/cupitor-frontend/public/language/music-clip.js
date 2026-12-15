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

// From the chord line playing at t (or the next one) to the line `later`
// lines after it, or the last line.
export function clipRangeFromHere(lines, t, later) {
  const list = lines || []
  let i = list.findIndex(l => l.ts <= t && t < l.te)
  if (i < 0) i = list.findIndex(l => l.ts > t)
  if (i < 0) return null
  const last = Math.min(list.length - 1, i + Math.max(0, Math.floor(Number(later) || 0)))
  return { start: list[i].ts, end: list[last].te }
}
