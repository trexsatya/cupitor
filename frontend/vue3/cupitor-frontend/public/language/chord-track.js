// Chord track: a music video's subtitle file holds one chord symbol per line.
import { chordByAnyName } from '../music-reference-data.js'
import { parseSrtEntries, srtTimeToSeconds, srtTimeFromValue } from './srt-parser.js'

const MIN_LINE = 0.05

export function parseChordSymbol(text) {
  const original = text
  const symbol = String(text == null ? '' : text).split(/\r?\n/).map(s => s.trim()).find(Boolean) || ''
  if (/^(N\.?C\.?)$/i.test(symbol)) return { text: original, symbol, bass: null, known: true, noChord: true }
  const slash = symbol.indexOf('/')
  const main = slash >= 0 ? symbol.slice(0, slash) : symbol
  const bass = slash >= 0 ? symbol.slice(slash + 1) || null : null
  return { text: original, symbol, bass, known: !!main && !!chordByAnyName(main), noChord: false }
}

export function chordWindow(lines, t, n = 2) {
  const i = lines.findIndex(l => l.ts <= t && t < l.te)
  if (i >= 0) return { current: lines[i], next: lines.slice(i + 1, i + 1 + n) }
  return { current: null, next: lines.filter(l => l.ts > t).slice(0, n) }
}

export function lastLineEnd(rawSrt) {
  return parseSrtEntries(rawSrt || '').reduce((m, e) => Math.max(m, srtTimeToSeconds(e.end)), 0)
}

export function nextLineNumber(rawSrt) {
  const nums = String(rawSrt || '').split(/\r?\n\s*\r?\n/)
    .map(b => b.trim().split(/\r?\n/)[0].trim())
    .filter(l => /^\d+$/.test(l)).map(Number)
  return nums.length ? Math.max(...nums) + 1 : 1
}

const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function createTapSession(rawSrt) {
  const floor = lastLineEnd(rawSrt)
  const first = nextLineNumber(rawSrt)
  const done = []
  let pending = null
  let prev = null
  const close = t => {
    if (pending && t - pending.start >= MIN_LINE) done.push({ ...pending, end: t })
    pending = null
  }
  return {
    tap(t, chord) {
      if (prev === null && t < floor) return { ok: false, reason: `The chord track already runs until ${mmss(floor)}. Tap after that.` }
      if (prev !== null && !(t > prev + MIN_LINE)) return { ok: false, reason: 'Too soon after the last tap.' }
      close(t)
      pending = { start: t, text: chord }
      prev = t
      return { ok: true }
    },
    finish(t) {
      close(t)
      return done.map((l, i) => ({ index: first + i, start: l.start, end: l.end, text: l.text }))
    },
  }
}

// ---- Editing model: lines are {start, end, text} in seconds; end null = open
// chord of a tap session. Every function returns new arrays of new objects.
const ms3 = s => Math.round(s * 1000) / 1000
const copyLines = lines => lines.map(l => ({ ...l }))

export function chordLinesOf(rawSrt) {
  return parseSrtEntries(rawSrt || '')
    .map(e => ({ start: srtTimeToSeconds(e.start), end: srtTimeToSeconds(e.end), text: e.text }))
    .sort((a, b) => a.start - b.start)
}

export function chordSrtText(lines, eol = '\n') {
  if (!lines.length) return ''
  if (lines.some(l => l.end == null)) throw new Error('Finish tapping before saving.')
  const block = (l, i) => {
    const end = l.end
    const text = String(l.text).split(/\r?\n/).join(eol)
    return [i + 1, `${srtTimeFromValue(ms3(l.start))} --> ${srtTimeFromValue(ms3(end))}`, text].join(eol)
  }
  return lines.map(block).join(eol + eol) + eol
}

export function chordIndexAt(lines, t) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    if (l.start <= t + 0.01 && (l.end == null || t < l.end)) return i
  }
  return -1
}

export function tapChord(lines, t, chordText) {
  const chord = String(chordText == null ? '' : chordText).trim()
  if (!chord) return { ok: false, reason: 'Type a chord first.' }
  const out = copyLines(lines)
  const near = out.findIndex(l => Math.abs(t - l.start) < MIN_LINE)
  if (near >= 0) { out[near].text = chord; return { ok: true, lines: out, at: near } }
  const i = out.filter(l => l.start < t).length
  const prev = out[i - 1], next = out[i]
  const line = { start: t, end: null, text: chord }
  if (next) {
    line.end = next.start
    if (prev && (prev.end == null || prev.end > t)) prev.end = t
  } else if (prev && prev.end != null && t < prev.end - MIN_LINE) {
    line.end = prev.end
    prev.end = t
  } else if (prev && (prev.end == null || prev.end > t)) {
    prev.end = t
  }
  out.splice(i, 0, line)
  return { ok: true, lines: out, at: i }
}

export function finishTaps(lines, t) {
  const out = copyLines(lines)
  const open = out.findIndex(l => l.end == null)
  if (open < 0) return { ok: true, lines: out }
  const line = out[open]
  if (t < line.start) return { ok: false, reason: 'Play past the last tapped chord, then press Done.' }
  if (t - line.start < MIN_LINE) out.splice(open, 1)
  else line.end = t
  return { ok: true, lines: out }
}

export function moveChordStart(lines, i, start) {
  const out = copyLines(lines)
  const line = out[i], prev = out[i - 1], next = out[i + 1]
  const s = ms3(start)
  if (s < ms3((prev ? prev.start : 0) + (prev ? MIN_LINE : 0))) {
    return { ok: false, reason: prev ? "Can't move it onto or past the chord before." : "Can't move it before the start of the song." }
  }
  if (next && s > ms3(next.start - MIN_LINE)) return { ok: false, reason: "Can't move it onto or past the next chord." }
  if (!next && line.end != null && s > ms3(line.end - MIN_LINE)) return { ok: false, reason: "Can't move it past its end." }
  line.start = s
  if (prev) prev.end = s
  return { ok: true, lines: out }
}

export function renameChord(lines, i, text) {
  const t = String(text == null ? '' : text).trim()
  if (!t) return { ok: false, reason: 'Type a chord first.' }
  const out = copyLines(lines)
  out[i].text = t
  return { ok: true, lines: out }
}

export function deleteChord(lines, i) {
  const out = copyLines(lines)
  const [gone] = out.splice(i, 1)
  const prev = out[i - 1], next = out[i]
  if (prev) prev.end = next ? next.start : gone.end
  return { ok: true, lines: out }
}

export function formatChordStart(seconds) {
  const cs = Math.round(seconds * 100)
  const m = Math.floor(cs / 6000)
  const rest = cs - m * 6000
  return `${m}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`
}

export function createTapEditSession(lines) {
  let working = copyLines(lines)
  let at = null, taps = 0, changes = 0
  const history = []
  // Which chord the position setter acts on: the last tap, else the chord playing now.
  const target = t => (at != null ? at : chordIndexAt(working, t))
  return {
    tap(t, chord) {
      history.push({ lines: working, at, taps, changes })
      const r = tapChord(working, t, chord)
      if (!r.ok) { history.pop(); return r }
      working = r.lines; at = r.at; taps += 1; changes += 1
      return { ok: true }
    },
    undo() {
      const h = history.pop()
      if (!h) return { ok: false, reason: 'No taps to undo.' }
      ;({ lines: working, at, taps, changes } = h)
      return { ok: true }
    },
    target,
    move(t, start) {
      const i = target(t)
      if (i < 0) return { ok: false, reason: 'There is no chord here.' }
      const r = moveChordStart(working, i, start)
      if (!r.ok) return r
      working = r.lines; changes += 1
      return { ok: true }
    },
    lines: () => copyLines(working),
    taps: () => taps,
    changes: () => changes,
    finish: t => finishTaps(working, t),
  }
}

export function linesFromBarChords(barTimes, chords) {
  const out = []
  let last = null
  chords.forEach((c, i) => {
    if (c == null) { last = null; return }
    if (last && last.text === c && last.end === barTimes[i]) last.end = barTimes[i + 1]
    else out.push(last = { start: barTimes[i], end: barTimes[i + 1], text: c })
  })
  return out
}

// The chords used last, newest first, for the quick buttons.
export function recentChords(list, chord, max = 8) {
  const c = String(chord == null ? '' : chord).trim()
  if (!c) return list.slice(0, max)
  return [c, ...list.filter(x => x !== c)].slice(0, max)
}

// An imported .srt: keep entries starting at or after the end of the existing
// track, number them after the last existing line, and count what was skipped.
export function importChordLines(importedSrt, rawSrt) {
  const floor = lastLineEnd(rawSrt)
  const entries = parseSrtEntries(importedSrt || '')
  const kept = entries.filter(e => srtTimeToSeconds(e.start) >= floor)
  const first = nextLineNumber(rawSrt)
  return {
    lines: kept.map((e, i) => ({ index: first + i, start: srtTimeToSeconds(e.start), end: srtTimeToSeconds(e.end), text: e.text })),
    skipped: entries.length - kept.length,
  }
}

// The save gate, run on the chord file as it is on GitHub at commit time.
// Lines {start, end, text} (seconds) are added after the last existing line,
// numbered after the highest existing number. The existing text is kept
// exactly as it is; only a separating line break may be added. Throws with a
// plain reason when the lines cannot be added.
const ms = s => Math.round(s * 1000) / 1000
export function appendChordBlocks(currentSrt, lines) {
  const current = currentSrt == null ? '' : String(currentSrt)
  if (!Array.isArray(lines) || !lines.length) throw new Error('No chord lines to save.')
  const eol = current.includes('\r\n') ? '\r\n' : '\n'
  const clean = lines.map(l => {
    const start = ms(Number(l && l.start)), end = ms(Number(l && l.end))
    const text = String((l && l.text) == null ? '' : l.text).split(/\r?\n/).map(s => s.trim()).filter(Boolean).join(eol)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || !text) throw new Error('A chord line has no time or no chord.')
    if (!(end > start)) throw new Error(`The chord at ${mmss(start)} ends before it starts.`)
    return { start, end, text }
  })
  clean.forEach((l, i) => {
    if (i && l.start < clean[i - 1].end) throw new Error(`The chord at ${mmss(l.start)} overlaps the one before it or is out of order.`)
  })
  const floor = lastLineEnd(current)
  if (clean[0].start < floor) {
    throw new Error(`The chord track already runs until ${mmss(floor)}. New chords must start after that.`)
  }
  const first = nextLineNumber(current)
  const blocks = clean.map((l, i) => [first + i, `${srtTimeFromValue(l.start)} --> ${srtTimeFromValue(l.end)}`, l.text].join(eol))
  const added = blocks.join(eol + eol) + eol
  if (!current.trim()) return added
  const sep = /\r?\n[ \t]*\r?\n\s*$/.test(current) ? '' : /\r?\n\s*$/.test(current) ? eol : eol + eol
  return current + sep + added
}
