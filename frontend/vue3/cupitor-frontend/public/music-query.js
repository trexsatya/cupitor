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

const TIME_EPS = 1e-6;

// Sweep the timeline (parseNoteTimeline output, sorted by start) for moments where every query note
// name sounds. "sounding": the moment a note starts, notes still ringing count. "beat": a one-beat
// window ending just after a note starts; a note counts if it starts or sounds anywhere in the window,
// and two of the query notes must overlap in time (a bare line is not a match).
// Consecutive matching moments are one match. Returns { count, first } or null; `first` describes the
// first match: bars, and the matched notes (indexes into the timeline plus {measure, pc, inBar} where
// inBar is the start's offset in beats from the bar line, for the sheet highlight).
export function matchNoteGroup(query, timeline) {
  if (!timeline || !timeline.length || !query.pcs || !query.pcs.length) return null;
  const mask = pcs => pcs.reduce((m, pc) => m | (1 << pc), 0);
  const rot = (m, t) => (((m << t) | (m >> (12 - t))) & 0xfff);
  const base = mask(query.pcs);
  const targets = [];
  for (let t = 0; t < (query.any_key ? 12 : 1); t++) targets.push(rot(base, t));
  const beat = query.together === 'beat';
  const starts = timeline.measureStarts || [];
  const measureAt = (time) => {
    let m = 0;
    while (m + 1 < starts.length && starts[m + 1] <= time + TIME_EPS) m++;
    return m + 1;
  };
  // Moments where the set of sounding notes can change: every start and every end. For a window the
  // set changes when the window's far edge reaches a start (w = start - 1) or its near edge passes an
  // end (w = end).
  const span = beat ? 1 : 0;
  const cands = [];
  timeline.forEach(nt => { cands.push((beat ? nt.start - 1 : nt.start) + TIME_EPS, nt.end + TIME_EPS); });
  cands.sort((x, y) => x - y);
  let live = [];        // indexes of notes that may still be active, in start order
  let next = 0;
  let count = 0;
  let first = null;
  let occ = null;                          // the current occurrence: { start, collecting }
  let prevHit = null, prevPicked = null;   // the previous matching moment: its transposition and its notes
  const overlaps = (i, j) => timeline[i].start < timeline[j].end - TIME_EPS && timeline[j].start < timeline[i].end - TIME_EPS;
  let prevW = -Infinity;
  for (const w of cands) {
    if (w - prevW < TIME_EPS / 2) continue;
    prevW = w;
    while (next < timeline.length && timeline[next].start <= w + span) live.push(next++);
    live = live.filter(i => timeline[i].end > w);
    let present = 0;
    live.forEach(i => { present |= 1 << timeline[i].pc; });
    // A window also needs two different query notes stacked: overlapping in time (held notes count).
    // "Sounding" moments hold every query note at once, so they are stacked already.
    const stacked = (tg) => {
      if (!beat) return true;
      const g = live.filter(i => (tg >> timeline[i].pc) & 1);
      return g.some((x, a) => g.some((y, b) => b > a && timeline[x].pc !== timeline[y].pc
        && Math.max(timeline[x].start, timeline[y].start) < Math.min(timeline[x].end, timeline[y].end) - TIME_EPS));
    };
    const valid = targets.filter(tg => (query.exact ? present === tg : (present & tg) === tg) && stacked(tg));
    if (!valid.length) { prevHit = null; prevPicked = null; continue; }
    const hit = valid.includes(prevHit) ? prevHit : valid[0];   // keep reading the same transposition while it fits
    // One note per query pitch class: the one that already counted at the previous matching moment while
    // it still sounds, else the earliest one sounding. Other notes of that name in view (the next chord
    // at the edge of a window, an octave) are not part of this match.
    const picked = [];
    for (let pc = 0; pc < 12; pc++) {
      if (!((hit >> pc) & 1)) continue;
      const ofPc = live.filter(i => timeline[i].pc === pc);
      picked.push((prevHit === hit && ofPc.find(i => prevPicked.has(i))) || ofPc[0]);
    }
    // A new occurrence: another transposition, a gap, or a re-strike (a pitch class now carried by a
    // note that does not overlap the one before). A re-strike less than one beat after the occurrence
    // began is the same occurrence.
    let restruck = [];
    if (prevHit === hit) restruck = picked.filter(i => !prevPicked.has(i) && ![...prevPicked].some(j => timeline[j].pc === timeline[i].pc && overlaps(i, j)));
    const at = i => Math.max(timeline[i].start, w);
    let fresh = prevHit !== hit;
    if (!fresh && restruck.length) {
      const t = Math.min(...restruck.map(i => timeline[i].start));
      if (t - occ.start >= 1 - TIME_EPS) fresh = true; else occ.collecting = false;
    }
    prevHit = hit; prevPicked = new Set(picked);
    if (fresh) {
      count++;
      occ = { start: restruck.length ? Math.min(...restruck.map(i => timeline[i].start)) : Math.min(...picked.map(at)), collecting: count === 1 };
    }
    if (count !== 1 || !occ.collecting) continue;
    if (!first) first = { start: Infinity, end: 0, measureStart: Infinity, measureEnd: 0, noteIndexes: new Set(), notes: [] };
    first.start = Math.min(first.start, ...picked.map(at));
    first.end = Math.max(first.end, ...picked.map(i => timeline[i].end));
    // The bars run from the earliest bar a matched note starts in (a note held from an earlier bar
    // counts) to the last bar the match is still going on in.
    first.measureStart = Math.min(first.measureStart, ...picked.map(i => timeline[i].measure));
    first.measureEnd = Math.max(first.measureEnd, ...picked.map(i => measureAt(at(i))));
    picked.forEach(i => {
      if (first.noteIndexes.has(i)) return;
      first.noteIndexes.add(i);
      const nt = timeline[i];
      first.notes.push({ measure: nt.measure, pc: nt.pc, inBar: nt.start - (starts[nt.measure - 1] || 0) });
    });
    if (beat) occ.collecting = false;   // a window match lists the notes of its first window only
  }
  if (first) first.noteIndexes = [...first.noteIndexes];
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
