// public/music-query.js
// Pure client-side search engine over the M1 Tier-1 index (search.* fields).
// No DOM, no fetch — all inputs are plain data.
import { pitchClass, unpackContour, parseNoteTimeline } from './music-encoding.js';
import { allChords, normaliseChordName } from './music-reference-data.js';

// ---------- query parse / validate ----------

// Note names in the Notes query may be typed in lower case ("c#", "bb").
const notePc = (n) => pitchClass(n.charAt(0).toUpperCase() + n.slice(1));

export function validateQuery(q) {
  if (!q || typeof q !== 'object') return { ok: false, error: 'query must be an object' };
  if (q.type === 'chord') {
    if (!Array.isArray(q.chords) || q.chords.length === 0) return { ok: false, error: 'chord query needs a non-empty chords array' };
    if (!q.chords.every(c => c && typeof c.chord === 'string' && c.chord.length)) return { ok: false, error: 'each chord needs a "chord" string' };
    return { ok: true };
  }
  if (q.type === 'melody') {
    if (!Array.isArray(q.notes) || q.notes.length === 0) return { ok: false, error: 'melody query needs a non-empty notes array' };
    if (!q.notes.every(n => typeof n === 'string' && n.length)) return { ok: false, error: 'each note must be a string' };
    if (!q.notes.every(n => n === '.' || pitchClass(n) !== undefined)) return { ok: false, error: 'unrecognised note token' };
    return { ok: true };
  }
  if (q.type === 'notes') {
    if (!Array.isArray(q.notes) || !q.notes.every(n => typeof n === 'string' && n.length)) return { ok: false, error: 'notes query needs a notes array of note names' };
    if (!q.notes.every(n => notePc(n) !== undefined)) return { ok: false, error: 'unrecognised note token' };
    if (new Set(q.notes.map(notePc)).size < 2) return { ok: false, error: 'Pick two or more notes' };
    return { ok: true };
  }
  return { ok: false, error: `unknown query type: ${q.type}` };
}

export function parseQuery(input) {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  const v = validateQuery(raw);
  if (!v.ok) throw new Error(v.error);
  if (raw.type === 'chord') {
    return {
      type: 'chord',
      chords: raw.chords.map(c => ({ chord: c.chord, extensions_allowed: Array.isArray(c.extensions_allowed) ? c.extensions_allowed : [] })),
      strict_extensions: raw.strict_extensions === true,
      max_gap: Number.isFinite(raw.max_gap) ? raw.max_gap : 0,
      transpose_invariant: raw.transpose_invariant === true,
      max_results: (Number.isFinite(raw.max_results) && raw.max_results > 0) ? Math.floor(raw.max_results) : undefined
    };
  }
  if (raw.type === 'notes') {
    return {
      type: 'notes',
      notes: raw.notes.slice(),
      pcs: [...new Set(raw.notes.map(notePc))].sort((a, b) => a - b),
      together: raw.together === 'beat' ? 'beat' : 'sounding',
      exact: raw.exact === true,
      any_key: raw.any_key === true,
      max_results: (Number.isFinite(raw.max_results) && raw.max_results > 0) ? Math.floor(raw.max_results) : undefined
    };
  }
  return {
    type: 'melody',
    notes: raw.notes.slice(),
    search_by_interval: raw.search_by_interval === true,
    pitch_tolerance: Number.isFinite(raw.pitch_tolerance) ? raw.pitch_tolerance : 0,
    // Reserved: passing-note / repetition tolerance is not yet consumed by the matchers
    // (both use contiguous windows). Kept in the parsed shape for forward compatibility;
    // see the spec deferrals. Phase 6 UI should not expose these until implemented.
    allow_passing: raw.allow_passing !== false,
    allow_repetition: raw.allow_repetition !== false,
    max_results: (Number.isFinite(raw.max_results) && raw.max_results > 0) ? Math.floor(raw.max_results) : undefined
  };
}

// ---------- chord decomposition ----------

// Base triad quality per chordPattern key (see music-reference-data.js chordPatterns).
const QUALITY_BY_CPK = {
  'maj': 'maj', 'min': 'min', 'aug': 'aug', 'dim': 'dim', 'dim7': 'dim',
  'sus4': 'maj', '7Sus4': 'maj',
  'min+9': 'min', 'maj+9': 'maj',
  '6': 'maj', 'min6': 'min', '6+9': 'maj', 'min6+9': 'min',
  '7': 'maj', 'maj7': 'maj', 'min7': 'min', 'minMaj7': 'min',
  '9': 'maj', 'maj9': 'maj', 'min9': 'min'
};

// Extension tokens beyond the base triad, per chordPattern key. Canonical tokens only.
const EXT_BY_CPK = {
  'maj': [], 'min': [], 'aug': [], 'dim': [],
  'dim7': ['7'], 'sus4': ['sus4'], '7Sus4': ['7', 'sus4'],
  'min+9': ['add9'], 'maj+9': ['add9'],
  '6': ['6'], 'min6': ['6'], '6+9': ['6', 'add9'], 'min6+9': ['6', 'add9'],
  '7': ['7'], 'maj7': ['maj7'], 'min7': ['7'], 'minMaj7': ['maj7'],
  '9': ['7', '9'], 'maj9': ['maj7', '9'], 'min9': ['7', '9']
};

const EXT_ALIASES = {
  '+9': 'add9', 'add9': 'add9', '9add': 'add9',
  'M7': 'maj7', 'maj7': 'maj7',
  'dom7': '7', '7': '7', 'b7': '7',
  '6': '6', 'sus4': 'sus4', 'sus': 'sus4', '9': '9'
};

export function normExtToken(token) {
  const t = String(token).trim();
  return EXT_ALIASES[t] || t;
}

// Note: a few verbose pattern keys normalise to the same symbol — e.g. both '9' and
// 'maj9' become "<root>9" via normaliseChordName. First-write-wins keeps the dominant
// reading ({'7','9'}); 'maj9' is not separately retrievable. This is fine because M1's
// chord inference normalises identically, so query and index symbols stay consistent.

// Build a lookup: normalised symbol -> {rootPc, quality, ext:Set}. Done once.
const CHORD_TABLE = (() => {
  const table = new Map();
  Object.keys(allChords).forEach(key => {
    const root = allChords[key].root;
    const cpk = key.slice(root.length);
    const quality = QUALITY_BY_CPK[cpk];
    if (!quality) return;
    const rootPc = pitchClass(root);
    if (rootPc === undefined) return;
    const sym = normaliseChordName(key);
    if (!table.has(sym)) table.set(sym, { rootPc, quality, ext: new Set(EXT_BY_CPK[cpk] || []) });
  });
  return table;
})();

export function decomposeChord(symbol) {
  const sym = String(symbol).trim();
  if (CHORD_TABLE.has(sym)) {
    const e = CHORD_TABLE.get(sym);
    return { rootPc: e.rootPc, quality: e.quality, ext: new Set(e.ext) };
  }
  // Fallback: root + simple quality marker; extensions best-effort empty.
  const m = /^([A-G][#b]?)(.*)$/.exec(sym);
  if (!m) return null;
  const rootPc = pitchClass(m[1]);
  if (rootPc === undefined) return null;
  const suffix = m[2];
  // Query input may arrive in verbose spelling (e.g. "Cdim", "Caug") as well as the
  // canonical "Co"/"C+"; handle both. (Real index symbols are always CHORD_TABLE keys,
  // so this fallback is effectively a query-side safety net.)
  let quality = 'maj';
  if (suffix.startsWith('o') || suffix.startsWith('dim')) quality = 'dim';
  else if (suffix.startsWith('+') || suffix.startsWith('aug')) quality = 'aug';
  else if (suffix.startsWith('m') && !suffix.startsWith('maj') && !suffix.startsWith('M')) quality = 'min';
  return { rootPc, quality, ext: new Set() };
}

// ---------- chord matching ----------

const mod12 = n => ((n % 12) + 12) % 12;

// Does query chord q match piece chord p, given anchor (null for the first match)?
function chordMatchesAt(q, p, query, anchor) {
  if (!q || !p) return false;
  if (q.quality !== p.quality) return false;
  if (query.transpose_invariant) {
    if (anchor) {
      const want = mod12(q.rootPc - anchor.qRoot);
      const got = mod12(p.rootPc - anchor.pRoot);
      if (want !== got) return false;
    }
  } else if (q.rootPc !== p.rootPc) {
    return false;
  }
  if (query.strict_extensions) {
    const allowed = q.allowed; // Set of canonical tokens
    for (const e of p.ext) if (!allowed.has(e)) return false;
  }
  return true;
}

// Recursive constrained sub-sequence search. Returns array of matched indices, or null.
function matchSeq(qDec, pieceDec, query, qi, prevIdx, anchor) {
  if (qi === qDec.length) return [];
  const from = prevIdx + 1;
  const to = (qi === 0) ? pieceDec.length - 1 : Math.min(pieceDec.length - 1, prevIdx + 1 + (query.max_gap || 0));
  for (let j = from; j <= to; j++) {
    const p = pieceDec[j];
    if (chordMatchesAt(qDec[qi], p, query, qi === 0 ? null : anchor)) {
      const nextAnchor = anchor || { qRoot: qDec[qi].rootPc, pRoot: p.rootPc };
      const tail = matchSeq(qDec, pieceDec, query, qi + 1, j, nextAnchor);
      if (tail) return [j, ...tail];
    }
  }
  return null;
}

// Note: M1's index collapses consecutive identical chords in `search.chords`, so an
// adjacent-duplicate query like [C, C] never matches contiguously (max_gap=0) against
// real index data — it only matches when a different chord sits between (max_gap>=1).
export function matchChordQuery(query, pieceChordsStr) {
  const pieceSyms = (pieceChordsStr || '').split(/\s+/).filter(Boolean);
  if (pieceSyms.length === 0) return null;
  const pieceDec = pieceSyms.map(decomposeChord);
  const qDec = query.chords.map(c => {
    const d = decomposeChord(c.chord);
    return d && { ...d, allowed: new Set((c.extensions_allowed || []).map(normExtToken)) };
  });
  if (qDec.some(d => !d)) return null;
  const indices = matchSeq(qDec, pieceDec, query, 0, -1, null);
  if (!indices) return null;
  return {
    start: indices[0],
    end: indices[indices.length - 1],
    indices,
    symbols: indices.map(i => pieceSyms[i])
  };
}


// ---------- melody: pitch-class matching ----------

// Index compact spelling ("Cs"=1 ...) -> pitch class number.
const COMPACT_PC = { C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };

export function parseMelodyTokens(notes) {
  return notes.map(n => (n === '.' ? null : pitchClass(n)));
}

function pitchClassesToNumbers(pcStr) {
  return (pcStr || '').split(/\s+/).filter(Boolean).map(t => COMPACT_PC[t]);
}

export function matchMelodyPitchClasses(notes, pitchClassesStr) {
  const q = parseMelodyTokens(notes);
  const seq = pitchClassesToNumbers(pitchClassesStr);
  const len = q.length;
  for (let start = 0; start + len <= seq.length; start++) {
    let ok = true;
    for (let i = 0; i < len; i++) {
      if (q[i] === null) continue;                                                // wildcard
      if (q[i] === undefined || seq[start + i] !== q[i]) { ok = false; break; }   // unknown token never matches
    }
    if (ok) return { start, end: start + len - 1 };
  }
  return null;
}


// ---------- melody: interval (transposition-invariant) matching ----------

// Build query intervals with a "free" flag. notes -> [{value, free}], or null if any
// token is unrecognised. "." (null pitch) makes any interval touching it free; an
// unrecognised token (undefined pitch) invalidates the whole query so it never matches.
// A wildcard frees BOTH adjacent intervals, so e.g. ['C','.','E'] constrains nothing in
// interval mode — use pitch-class mode for anchored wildcards.
// KNOWN LIMITATION: query intervals are pitch-class deltas (0-11), so an octave-crossing
// leap in the contour (e.g. +16) won't match a small query interval like +4. Fine for M2.
function queryIntervals(notes) {
  const pcs = notes.map(n => (n === '.' ? null : pitchClass(n)));
  if (pcs.some(p => p === undefined)) return null;   // unrecognised token -> no match
  const out = [];
  for (let i = 1; i < pcs.length; i++) {
    const a = pcs[i - 1], b = pcs[i];
    if (a === null || b === null) out.push({ value: 0, free: true });
    else out.push({ value: b - a, free: false });   // pitch-class delta is fine for contour shape
  }
  return out;
}

const within = (a, b, tol) => Math.abs(a - b) <= tol;

export function matchMelodyIntervals(notes, contour, opts = {}) {
  if (notes.length < 2) return null;       // need at least one interval; single notes use pc mode
  const tol = opts.pitch_tolerance || 0;
  const q = queryIntervals(notes);
  if (q === null) return null;              // unrecognised token
  const k = q.length;                       // intervals to match
  for (let start = 0; start + k <= contour.length; start++) {
    let ok = true;
    for (let i = 0; i < k; i++) {
      if (q[i].free) continue;
      if (!within(contour[start + i], q[i].value, tol)) { ok = false; break; }
    }
    if (ok) return { start, end: start + k };  // note window spans k+1 notes: [start, start+k]
  }
  return null;
}


// ---------- notes: any group of note names, on the piece-wide timeline ----------

const TICKS_PER_BEAT = 48;   // the timeline's own resolution: every time here is a whole number of ticks

// Find where a group of note names sounds. All times are whole ticks (no tolerances), and only note
// ONSETS (the distinct start ticks) are looked at: a match can only begin, or be struck again, there.
//
// "sounding": at an onset t every query name is in S(t), the notes with start <= t < end.
//   The occurrence goes on at t when the previous onset matched with the same transposition, the group
//   never broke in between (B(t), the notes with start < t and end >= t, still covers it) and nothing was
//   struck again (a query name whose every note in S(t) starts at t). Otherwise a match at t is a new one.
// "beat": at t the window is the notes with start < t+beat and end > t; it matches when it covers every
//   query name and two notes of different query names overlap in time. A match at t is a new occurrence
//   when there is none yet, the previous onset did not match, the transposition changed, or a query name
//   is struck again (an earlier note of that name in the occurrence has ended) at least one beat after
//   the occurrence began.
// Returns { count, first } or null. `first` describes the first occurrence: its bars and its notes (one
// per query name, the earliest to start; indexes into the timeline plus {measure, pc, inBar}, where inBar
// is the start's offset in beats from the bar line, for the sheet highlight).
export function matchNoteGroup(query, timeline) {
  if (!timeline || !timeline.length || !query.pcs || !query.pcs.length) return null;
  const W = TICKS_PER_BEAT;
  const mask = pcs => pcs.reduce((m, pc) => m | (1 << pc), 0);
  const rot = (m, t) => (((m << t) | (m >> (12 - t))) & 0xfff);
  const base = mask(query.pcs);
  const targets = [];
  for (let t = 0; t < (query.any_key ? 12 : 1); t++) targets.push(rot(base, t));
  const beat = query.together === 'beat';
  const st = timeline.map(n => Math.round(n.start * W));
  const en = timeline.map(n => Math.round(n.end * W));
  const barTicks = (timeline.measureStarts || []).map(b => Math.round(b * W));
  const barAt = (tick) => {
    let m = 0;
    while (m + 1 < barTicks.length && barTicks[m + 1] <= tick) m++;
    return m + 1;
  };
  const maskOf = (idx) => idx.reduce((m, i) => m | (1 << timeline[i].pc), 0);
  const covers = (tg, m) => (query.exact ? m === tg : (m & tg) === tg);
  const onsets = [...new Set(st)].sort((x, y) => x - y);
  // A sweep: notes join `active` as the onsets advance (the timeline is in start order) and leave it once
  // they ended before the look-back. Sounding looks back 1 tick (to see notes ending exactly at the
  // onset), a window looks back W-1: its first position that contains the onset.
  const lookback = beat ? W - 1 : 1;
  let active = [], next = 0;

  let count = 0, first = null, firstOpen = false;
  let prevMatched = false, prevChosen = null;
  let occStart = 0, occMinEnd = null;   // occMinEnd[pc]: earliest end of an occurrence note of that name
  for (const t of onsets) {
    // The notes in view at this onset, and the transpositions they satisfy.
    active = active.filter(i => en[i] > t - lookback);
    const ringing = beat ? null : active;                       // started before t, still sounding at t or ending at t
    const joined = [];
    while (next < timeline.length && st[next] <= t) joined.push(next++);
    active = active.concat(joined);
    const view = beat ? active : active.filter(i => en[i] > t);
    const present = maskOf(view);
    const overlapped = (tg) => {
      const g = view.filter(i => (tg >> timeline[i].pc) & 1);
      return g.some((x, a) => g.some((y, b) => b > a && timeline[x].pc !== timeline[y].pc && Math.max(st[x], st[y]) < Math.min(en[x], en[y])));
    };
    const valid = targets.filter(tg => covers(tg, present) && (!beat || overlapped(tg)));
    if (!valid.length) { prevMatched = false; prevChosen = null; firstOpen = false; continue; }
    const chosen = (prevMatched && valid.includes(prevChosen)) ? prevChosen : valid[0];
    const mine = view.filter(i => (chosen >> timeline[i].pc) & 1);
    const struck = mine.filter(i => st[i] === t);
    let fresh;
    if (!prevMatched || chosen !== prevChosen) fresh = true;
    else if (beat) {
      // struck again: a name starts now and an earlier note of that name in this occurrence has ended
      const again = struck.some(i => occMinEnd[timeline[i].pc] <= t);
      fresh = again && t - occStart >= W;
    } else {
      const strikeAgain = [...Array(12).keys()].filter(pc => (chosen >> pc) & 1)
        .some(pc => view.filter(i => timeline[i].pc === pc).every(i => st[i] === t));
      fresh = !covers(chosen, maskOf(ringing)) || strikeAgain;
    }
    if (fresh) { count++; occStart = t; occMinEnd = Array(12).fill(Infinity); firstOpen = count === 1; }
    mine.forEach(i => { if (en[i] < occMinEnd[timeline[i].pc]) occMinEnd[timeline[i].pc] = en[i]; });
    prevMatched = true; prevChosen = chosen;
    if (!firstOpen) continue;
    if (!first) {
      const picked = [];
      for (let pc = 0; pc < 12; pc++) {
        if (!((chosen >> pc) & 1)) continue;
        const ofPc = view.filter(i => timeline[i].pc === pc);
        picked.push(ofPc.reduce((best, i) => (st[i] < st[best] ? i : best), ofPc[0]));
      }
      first = {
        start: t / W, end: Math.max(...picked.map(i => en[i])) / W,
        measureStart: Math.min(...picked.map(i => timeline[i].measure)),
        measureEnd: beat ? Math.max(...picked.map(i => timeline[i].measure)) : barAt(t),
        noteIndexes: picked,
        notes: picked.map(i => ({ measure: timeline[i].measure, pc: timeline[i].pc, inBar: timeline[i].start - (barTicks[timeline[i].measure - 1] || 0) / W })),
      };
    } else if (!beat) {
      first.measureEnd = barAt(t);   // the first match still goes on at this onset
    }
  }
  return count ? { count, first } : null;
}

// ---------- top-level engine ----------

function runMelody(query, search) {
  const useInterval = query.search_by_interval && query.notes.length >= 2;
  if (useInterval) {
    const contour = unpackContour(search.contour);
    const m = matchMelodyIntervals(query.notes, contour, { pitch_tolerance: query.pitch_tolerance });
    return m && { kind: 'note', range: [m.start, m.end], score: 1.0 };
  }
  const m = matchMelodyPitchClasses(query.notes, search.pitchClasses);
  return m && { kind: 'note', range: [m.start, m.end], score: 1.0 };
}

function runChord(query, search) {
  const m = matchChordQuery(query, search.chords);
  if (!m) return null;
  const span = m.end - m.start + 1;
  const score = query.chords.length / span;
  // `indices` are the exact collapsed-chord positions each matched symbol sits at (may be
  // non-contiguous when max_gap > 0). The UI maps indices[i] → its measure span so a matched
  // chord chip can highlight exactly its own notes.
  return { kind: 'chord', range: [m.start, m.end], indices: m.indices, symbols: m.symbols, score };
}

// Entries with no `search.noteTimeline` (indexed before the field existed) are skipped; the number
// skipped is returned as `results.skipped` so the page can say so and point at Rebuild. Note-text
// pieces have no rhythm, so no notes stack: they are left out without being counted.
function runNotes(query, timeline) {
  const m = matchNoteGroup(query, timeline);
  if (!m) return null;
  const f = m.first;
  return { kind: 'notes', count: m.count, measureStart: f.measureStart, measureEnd: f.measureEnd,
    noteIndexes: f.noteIndexes, notes: f.notes, qpb: timeline.qpb || 1, offset: timeline.offset || 0,
    score: m.count };   // more matches rank first, so max results keeps the richest pieces
}

export function runQuery(input, entries) {
  const query = parseQuery(input);
  const results = [];
  let skipped = 0;
  for (const e of entries) {
    const search = e.search || {};
    if (query.type === 'notes') {
      if (e.format === 'note-text') continue;
      const timeline = parseNoteTimeline(search.noteTimeline);
      if (!timeline) { skipped++; continue; }
      const m = runNotes(query, timeline);
      if (m) results.push({ pieceId: e.id, system: e.system, type: 'notes', score: m.score, match: m });
      continue;
    }
    const m = query.type === 'chord' ? runChord(query, search) : runMelody(query, search);
    if (m) results.push({ pieceId: e.id, system: e.system, type: query.type, score: m.score, match: m });
  }
  results.sort((a, b) => (b.score - a.score) || a.pieceId.localeCompare(b.pieceId));
  const out = query.max_results ? results.slice(0, query.max_results) : results;
  Object.defineProperty(out, 'skipped', { value: skipped });   // non-enumerable: the list stays a plain array
  return out;
}
