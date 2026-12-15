// Chord track: a music video's subtitle file holds one chord symbol per line.
import { chordByAnyName } from '../music-reference-data.js'
import { parseSrtEntries, srtTimeToSeconds } from './srt-parser.js'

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

// The save gate: lines may only be added after the track as it is now.
// Numbers come from the current track, never from the caller.
export function prepareChordAppend(rawSrt, lines) {
  const floor = lastLineEnd(rawSrt)
  if (lines.some(l => l.start < floor)) {
    return { ok: false, reason: `The chord track already runs until ${mmss(floor)}. New chords must start after that.` }
  }
  const first = nextLineNumber(rawSrt)
  return { ok: true, lines: lines.map((l, i) => ({ ...l, index: first + i })) }
}
