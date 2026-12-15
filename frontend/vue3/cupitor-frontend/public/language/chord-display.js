// Turns a video's chord lines and a time into what the player and Practice show.
import { parseChordSymbol, chordWindow } from './chord-track.js'
import { srtTimeToSeconds } from './srt-parser.js'

const seconds = v => (typeof v === 'number' ? v : srtTimeToSeconds(v))

// Accepts window.subtitles items ({ts, te} in seconds, text in sv) and parsed
// SRT items ({ts, te} as time strings, text in text). Lines without times or
// text are dropped.
export function chordLinesFrom(items) {
  const lines = []
  for (const it of items || []) {
    const text = it && (it.sv != null ? it.sv : it.text)
    if (!it || it.ts == null || it.te == null || !String(text || '').trim()) continue
    const ts = seconds(it.ts), te = seconds(it.te)
    if (Number.isFinite(ts) && Number.isFinite(te)) lines.push({ ts, te, text })
  }
  return lines.sort((a, b) => a.ts - b.ts)
}

export function chordDisplayModel(lines, t, n = 2) {
  const w = chordWindow(lines, t, n)
  return { current: w.current && parseChordSymbol(w.current.text), next: w.next.map(l => parseChordSymbol(l.text)) }
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const chip = c => c.known
  ? `<span class="chord">${esc(c.symbol)}</span>`
  : `<span class="chord chord-unknown" title="Not a chord name the app knows">${esc(c.symbol)}</span>`

export function chordsHtml(model) {
  return { now: model.current ? chip(model.current) : '', next: model.next.map(chip).join(' ') }
}
