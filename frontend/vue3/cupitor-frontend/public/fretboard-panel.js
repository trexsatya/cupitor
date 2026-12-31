// public/fretboard-panel.js
// Controller for the fretboard visualizer panel. Pure helpers (buildTrail, cycleIndex) are exported
// for unit testing; init() wires the DOM and is exercised manually in the browser.
import { voicingsForNotes, findPaths, findCombinations, movementSparkline, noteAt } from './fretboard-core.js';
import { stackChord, chordDisplayName } from './music-chords.js';
import { fifthsOfKey, keyLabelOf } from './music-key.js';
import { renderFretboard, FINGERING_COLORS } from './fretboard-render.js';
import { equalNotes } from './music-reference-data.js';
import { fingeringNotesFromXml, tuningFromXml, octaveChangeFromXml, tabStringsFromXml, tabStringsOnNotes, noteCountOfXml } from './fingering-notes.js';
import { fingeringOptions, fitTuningToNotes, suggestPhraseLocks, planFingering } from './fingering-plan.js';
import { addFingeringMarks, unisonTwins } from './fingering-xml.js';

const TICKS_PER_QUARTER = 48;
const MAX_DRAWN_FRETS = 19;
const STANDARD_MIDI = [64, 59, 55, 50, 45, 40];   // open-string MIDI numbers, string 1 first
const GRACE_TICKS = 12;   // sounding length given to a grace note when stepping
const ALL_FINGERINGS_KEY = 'cupitor:music:fbAllFingerings';
const OTHER_FRETS_KEY = 'cupitor:music:fbOtherFrets';
const SWIPE_MIN = 40;   // px a finger must travel sideways on the neck to step
const THREE_NOTES_KEY = 'cupitor:music:fbThreeNoteShapes';
const ROOT_FRET_KEY = 'cupitor:music:fbChipRootFret';
const PHONE_QUERY = '(max-width: 699.98px)';   // the page's phone layout

const FRET_WINDOW_SIZE = 5;    // the fewest frets a phone's neck shows
const FRET_WINDOW_STEPS = 3;   // the trail steps that size it: the current one and the two before, still fading

// PURE: the frets a narrow neck shows, { from, to }, given the window it showed (`prev`, or null) and the
// lowest and highest fretted positions to draw (both null when there is none). `size` frets wide, or as
// wide as the notes need. It starts at the nut while the notes fit in frets 1..size; else it is moved from
// `prev` only as far as it takes to hold them, within frets 1..maxFret.
export function nextFretWindow(prev, neededMin, neededMax, size = FRET_WINDOW_SIZE, maxFret = 12) {
  if (neededMin == null) return prev || { from: 1, to: size };
  if (neededMax <= size) return { from: 1, to: size };
  const width = Math.max(size, neededMax - neededMin + 1);
  const near = Math.min(neededMin, Math.max(neededMax - width + 1, prev ? prev.from : neededMin));
  const from = Math.max(1, Math.min(near, Math.max(maxFret, neededMax) - width + 1));
  return { from, to: from + width - 1 };
}

function storedAllFingerings() {
  try { return localStorage.getItem(ALL_FINGERINGS_KEY) === '1'; } catch (_) { return false; }
}

// A stored on/off choice (the "Other frets" chips, their three-note parts): true, false, or null when none is stored.
function storedChoice(key) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? null : v === '1';
  } catch (_) { return null; }
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];   // natural minor
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// PURE: `voicing` with every note moved `shift` frets along its string. The shape stays as it is.
export function shiftVoicing(voicing, shift) {
  return shift ? voicing.map((p) => ({ string: p.string, fret: p.fret + shift })) : voicing;
}

// PURE: the finger for each place of a shape held as it is, as the fingering planner would play it: a Map
// 'string:fret' -> finger (0 for an open string, 1-4), or '?' for a note the hand cannot reach together
// with the others. `tuning` is the six open-string MIDI numbers, string 1 first.
export function fingersForShape(voicing, tuning = null) {
  const open = tuning && tuning.length === 6 ? tuning : STANDARD_MIDI;
  const places = [...new Map((voicing || []).map((p) => [`${p.string}:${p.fret}`, p])).values()];
  // one chord of notes that sound together, each held to its string
  const notes = places.map((p) => ({ midi: open[p.string - 1] + p.fret, onset: 0, end: TICKS_PER_QUARTER, heldUntil: TICKS_PER_QUARTER,
    measure: 1, measureIndex: 0, beatInMeasure: 0, grace: false, tieContinue: false, printedString: p.string, place: `${p.string}:${p.fret}` }))
    .sort((a, b) => a.midi - b.midi).map((n, noteIdx) => ({ ...n, noteIdx }));
  const fretted = places.map((p) => p.fret).filter((f) => f > 0);
  const plan = notes.length ? planFingering(notes, { tuning: open, anchor: fretted.length ? Math.min(...fretted) : 1 }) : { assign: {} };
  return new Map(notes.map((n) => {
    const a = plan.assign[n.noteIdx];
    return [n.place, a && `${a.string}:${a.fret}` === n.place ? a.finger : '?'];
  }));
}

// PURE: what `voicing` sounds: the chord, when its notes spell one, else the notes, lowest first. Notes are
// spelled with flats in a key that has flats (`key` is { tonicPc, mode } or null), else with sharps.
// `tuning` is the six open-string MIDI numbers, string 1 first.
export function shapeSound(voicing, { key = null, tuning = null } = {}) {
  const open = tuning && tuning.length === 6 ? tuning : STANDARD_MIDI;
  const names = key && fifthsOfKey(key.tonicPc, key.mode) < 0 ? FLAT_NAMES : SHARP_NAMES;
  const notes = (voicing || []).map((p) => open[p.string - 1] + p.fret).map((m) => ({ name: names[m % 12], midi: m }));
  const chord = stackChord(notes);
  // a chord only when it takes in every note of the shape
  if (chord && chord.notes.length === notes.length) return chordDisplayName(chord.name);
  return [...new Set([...notes].sort((a, b) => a.midi - b.midi).map((n) => n.name))].join(' ');
}

const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// The pitch class of a note name with any sharps and flats ("F##", "Bb").
const pcOfName = (name) => ((LETTER_PC[name[0]] + [...name.slice(1)].reduce((n, a) => n + (a === '#' ? 1 : a === 'b' ? -1 : 0), 0)) % 12 + 12) % 12;

// PURE: the shapes to move for a step's shape `voicing`: itself ('all') and, with `threeNotes`, two
// three-note parts when it is a chord of four different notes (root, third, fifth and a fourth chord note,
// as in 1-3-5-7): 'triad', without the fourth chord note (1-3-5), and 'no5', without the fifth (1-3-7).
// A note the shape doubles goes with its twin. Returns [{ part, voicing }]. `tuning` is the six
// open-string MIDI numbers, string 1 first.
export function shapeParts(voicing, { tuning = null, threeNotes = false } = {}) {
  const parts = [{ part: 'all', voicing }];
  if (!threeNotes || !voicing || !voicing.length) return parts;
  const open = tuning && tuning.length === 6 ? tuning : STANDARD_MIDI;
  const pcAt = (p) => (open[p.string - 1] + p.fret) % 12;
  if (new Set(voicing.map(pcAt)).size !== 4) return parts;
  const notes = voicing.map((p) => ({ name: SHARP_NAMES[pcAt(p)], midi: open[p.string - 1] + p.fret }));
  const chord = stackChord(notes);
  if (!chord || chord.notes.length !== notes.length || chord.chordTones.length !== 4) return parts;
  const tones = chord.chordTones.map(pcOfName);   // root, third, fifth, fourth chord note
  const without = (pc) => voicing.filter((p) => pcAt(p) !== pc);
  parts.push({ part: 'triad', voicing: without(tones[3]) }, { part: 'no5', voicing: without(tones[2]) });
  return parts;
}

// What a part of the shape `home` sounds `shift` frets from its own place. A 'no5' part is named after the
// whole chord there, as it is that chord without its fifth.
function partSound(home, partVoicing, part, shift, opts) {
  if (part === 'no5') return `${shapeSound(shiftVoicing(home, shift), opts)} no 5`;
  return shapeSound(shiftVoicing(partVoicing, shift), opts);
}

// PURE: the fret a chip names for the notes `part` of the shape `whole`, both where the chip puts them.
// With `fromRoot` and a shape that is a chord (the whole shape, or else the part): the fret of its root,
// the lowest one when the root is there twice. In every other case the first pressed fret (0 when every
// string is open). `tuning` is the six open-string MIDI numbers, string 1 first.
export function chipFret(whole, part, { tuning = null, fromRoot = true } = {}) {
  const open = tuning && tuning.length === 6 ? tuning : STANDARD_MIDI;
  const midi = (p) => open[p.string - 1] + p.fret;
  const pressed = part.filter((p) => p.fret > 0).map((p) => p.fret);
  const firstPressed = pressed.length ? Math.min(...pressed) : 0;
  if (!fromRoot) return firstPressed;
  for (const shape of [whole, part]) {
    const notes = shape.map((p) => ({ name: SHARP_NAMES[midi(p) % 12], midi: midi(p) }));
    const chord = stackChord(notes);
    if (!chord || chord.notes.length !== notes.length) continue;
    const roots = part.filter((p) => midi(p) % 12 === pcOfName(chord.chordTones[0])).sort((a, b) => midi(a) - midi(b));
    if (roots.length) return roots[0].fret;
  }
  return firstPressed;
}

// PURE: what the neck shows for a step's shape `home` that an "Also at" chip moved: `moved` is
// { shift, part } (see movedShapeChips), or nothing for a shape at home. Returns { voicing, sound }.
export function shownShape(home, moved, { key = null, tuning = null } = {}) {
  if (!home || !moved) return { voicing: home, sound: home ? shapeSound(home, { key, tuning }) : '' };
  const found = shapeParts(home, { tuning, threeNotes: true }).find((p) => p.part === moved.part) || { part: 'all', voicing: home };
  return { voicing: shiftVoicing(found.voicing, moved.shift), sound: partSound(home, found.voicing, found.part, moved.shift, { key, tuning }) };
}

// PURE: the other frets a shape can be moved to, as it is, and still sound notes of the key. `voicing` is
// the shape where the step has it; `shift` is how many frets it is shown away from there (0 = at home) and
// `part` which part of it is shown ('all', or a three-note part, see shapeParts).
// Every note moves the same number of frets, an open string too. A place is listed when the whole shape
// stays on frets 0..maxFret and every note is in `key` ({ tonicPc, mode }: the major scale, or the natural
// minor), and the hand can hold it there (fingersForShape has a finger for every note). With `threeNotes`,
// the three-note parts of a four-note chord are listed the same way, also at the shape's own place. The whole shape at its own place is always listed, in the key or not.
// The list is the same wherever the shape is shown, so a chip never changes its place: the entry for what
// is shown now has `current` set. A shape with nowhere else to go has no list.
// Returns [{ shift, part, label, title, current }]: the shape's own place first, then the others, lowest
// on the neck first, and the parts without a fifth after all of those. The label is a fret (chipFret: the
// root's with `fromRoot`, else the first pressed one) and what sounds there (shapeSound; "… no 5" for a part without the fifth), as "5 · F". `tuning` is the six open-string
// MIDI numbers, string 1 first. Nothing without a shape or a key.
export function movedShapeChips(voicing, { key = null, tuning = null, maxFret = 12, shift = 0, part = 'all', threeNotes = false, fromRoot = true } = {}) {
  if (!voicing || !voicing.length || !key) return [];
  const open = tuning && tuning.length === 6 ? tuning : STANDARD_MIDI;
  const scale = new Set((key.mode === 'minor' ? MINOR_SCALE : MAJOR_SCALE).map((d) => (key.tonicPc + d) % 12));
  const frets = (n) => `${Math.abs(n)} ${Math.abs(n) === 1 ? 'fret' : 'frets'}`;
  const chips = [];
  shapeParts(voicing, { tuning: open, threeNotes }).forEach((piece, order) => {
    const v = piece.voicing;
    const lo = Math.min(...v.map((p) => p.fret)), hi = Math.max(...v.map((p) => p.fret));
    for (let k = 0 - lo; hi + k <= maxFret; k++) {
      const home = k === 0 && piece.part === 'all';
      if (!home && !v.every((p) => scale.has((open[p.string - 1] + p.fret + k) % 12))) continue;
      // a place the hand cannot hold is not offered: the planner must have a finger for every note there
      if (!home && [...fingersForShape(shiftVoicing(v, k), open).values()].includes('?')) continue;
      const sounds = partSound(voicing, v, piece.part, k, { key, tuning: open });
      let title;
      if (home) title = `The step's own place: ${sounds}`;
      else if (piece.part === 'all') title = `The same shape ${frets(k)} ${k > 0 ? 'up from' : 'down from'} its own place: ${sounds}`;
      else {
        const what = piece.part === 'triad' ? 'Root, third and fifth of the shape' : 'The shape without its fifth';
        title = `${what}, ${k ? `${frets(k)} ${k > 0 ? 'up from' : 'down from'}` : 'at'} its own place: ${sounds}`;
      }
      const at = chipFret(shiftVoicing(voicing, k), shiftVoicing(v, k), { tuning: open, fromRoot });
      chips.push({ shift: k, part: piece.part, label: `${at} · ${sounds}`, title,
        current: k === shift && piece.part === part, lo: lo + k, order });
    }
  });
  if (chips.length < 2) return [];   // only its own place
  // the step's own place leads, as the one the others are read against; then by fret; the parts without a fifth last
  const rank = (c) => (c.part === 'all' && c.shift === 0 ? 0 : c.part === 'no5' ? 2 : 1);
  return chips.sort((a, b) => (rank(a) - rank(b)) || (a.lo - b.lo) || (a.order - b.order)).map(({ lo, order, ...chip }) => chip);
}

// The most frets the neck needs for `plan`: 12, or up to its highest note (at most MAX_DRAWN_FRETS).
function fretsOfPlan(plan) {
  return Math.min(MAX_DRAWN_FRETS, Math.max(12, ...Object.values(plan.assign).map((a) => a.fret)));
}

// The text of a fingering option in the Fingering list; a plan that lifts notes early also says how many.
function optionText(o) {
  const lifted = o.lift ? ` (${o.releases.length})` : '';
  return o.kept ? o.label : `${o.label}${lifted} · effort ${Math.round(o.cost)}`;
}

// PURE: the notes `plan` lifts early (plan.releases), as the sheet finds their finger marks: the bar's
// place (0 = first), the pitch and the note's place in its bar (quarters). `title` says where the note
// stops: the bar and beat of the notes that start there.
export function liftedMarks(notes, plan) {
  const releases = (plan && plan.releases) || [];
  if (!releases.length) return [];
  const byIdx = new Map((notes || []).map((n) => [n.noteIdx, n]));
  return releases.map((r) => {
    const n = byIdx.get(r.noteIdx);
    if (!n) return null;
    const next = (notes || []).find((x) => x.onset === r.at && !x.grace) || (notes || []).find((x) => x.onset === r.at);
    const title = next ? `Lifted early: stops at bar ${next.measure}, beat ${+(next.beatInMeasure + 1).toFixed(2)}` : 'Lifted early';
    return { measureIndex: n.measureIndex, midi: n.midi, beatInBar: n.beatInMeasure, title };
  }).filter(Boolean);
}

// PURE: one step per onset group of the planned notes. A tied-to note and a note without a place in
// `plan.assign` make no step. `measures` is the bar number highlightStepMeasures shades by: the
// renderer's own number for the bar (measureNumberAt(measureIndex)); bar index + 1 without one.
export function fingeringSteps(notes, plan, measureNumberAt) {
  const assign = (plan && plan.assign) || {};
  const groups = new Map();   // onset -> FNote[]
  (notes || []).forEach((n) => {
    if (!assign[n.noteIdx] || n.tieContinue) return;
    if (!groups.has(n.onset)) groups.set(n.onset, []);
    groups.get(n.onset).push(n);
  });
  return [...groups.keys()].sort((a, b) => a - b).map((onset) => {
    const ns = groups.get(onset);
    const first = ns[0];
    const beat = +(first.beatInMeasure + 1).toFixed(2);
    const fingers = new Map();
    const voicing = ns.map((n) => {
      const a = assign[n.noteIdx];
      fingers.set(`${a.string}:${a.fret}`, a.finger);
      return { string: a.string, fret: a.fret };
    });
    const own = measureNumberAt ? measureNumberAt(first.measureIndex) : null;
    const m = Number.isFinite(own) ? own : first.measureIndex + 1;
    return {
      name: `m${first.measure} · beat ${beat}`,
      measures: [m, m],
      measureIndex: first.measureIndex,   // the bar's place (0 = first), for keeping only the drawn bars
      notes: [], seq: [],
      events: ns.map((n) => ({ midi: n.midi, beat: n.onset / TICKS_PER_QUARTER,
        durBeats: (n.end > n.onset ? n.end - n.onset : GRACE_TICKS) / TICKS_PER_QUARTER })),   // a grace note has no length of its own
      voicing, fingers,
    };
  });
}


// "string:fret" keys of positions in `voicing` whose note also appears in `prevNotes` (the previous
// step's notes, [{name, octave}]) — the common notes to highlight when stepping. Enharmonic-aware.
// When `matchOctave` is true a note must match name AND octave to count as common; otherwise the
// match is by pitch class.
export function commonPositions(voicing, prevNotes, matchOctave, tuning) {
  const keys = new Set();
  if (!voicing || !prevNotes || !prevNotes.length) return keys;
  voicing.forEach((p) => {
    const nm = noteAt(p.string, p.fret, tuning);
    if (!nm) return;
    const hit = prevNotes.some((x) =>
      equalNotes(x.name, nm.name) && (!matchOctave || String(x.octave) === String(nm.octave)));
    if (hit) keys.add(`${p.string}:${p.fret}`);
  });
  return keys;
}

// Modulo stepper; tolerates count 0.
export function cycleIndex(idx, count, dir) {
  if (!count) return 0;
  return ((idx + dir) % count + count) % count;
}

// Build the trail [{voicing, age}] for steps 0..stepIdx of `path`. A per-step override
// (Map stepIdx→voicingIdx) swaps that step's voicing from `stepVoicings`. age = stepIdx - i.
export function buildTrail(path, stepVoicings, stepIdx, overrides) {
  const trail = [];
  for (let i = 0; i <= stepIdx; i++) {
    let voicing = path.voicings[i];
    if (overrides && overrides.has(i)) {
      const vs = stepVoicings[i] || [];
      const oi = overrides.get(i);
      if (vs[oi]) voicing = vs[oi];
    }
    trail.push({ voicing, age: stepIdx - i });
  }
  return trail;
}

// Per-string movement arrows for a step where several notes land on one string. `seq` is the step's
// ordered note sequence (with repeats) [{name, octave}]; each is mapped to its position in `voicing`,
// then per string the ordered frets are classified: 'up' (frets rise), 'down' (fall), or 'bi'
// (reverses, e.g. n1→n2→n1). Strings with <2 sounded notes, or no fret change, yield no arrow.
export function stringArrows(voicing, seq, matchOctave, tuning) {
  if (!voicing || !seq || seq.length < 2) return [];
  const posFor = (note) => voicing.find((p) => {
    const nm = noteAt(p.string, p.fret, tuning);
    return nm && equalNotes(note.name, nm.name) && (!matchOctave || String(note.octave) === String(nm.octave));
  });
  const perString = new Map();   // string → ordered frets
  seq.forEach((note) => {
    const p = posFor(note);
    if (!p) return;
    if (!perString.has(p.string)) perString.set(p.string, []);
    perString.get(p.string).push(p.fret);
  });
  const arrows = [];
  perString.forEach((frets, string) => {
    if (frets.length < 2) return;
    let up = false, down = false;
    for (let i = 1; i < frets.length; i++) {
      if (frets[i] > frets[i - 1]) up = true;
      else if (frets[i] < frets[i - 1]) down = true;
    }
    if (!up && !down) return;   // repeated same fret → no movement
    arrows.push({ string, minFret: Math.min(...frets), maxFret: Math.max(...frets), dir: (up && down) ? 'bi' : (up ? 'up' : 'down') });
  });
  return arrows;
}

// MIDI number for a standard-tuning note {name, octave}. The tuning table spells notes with sharps
// only, so a sharp semitone map is sufficient; C4 = 60 (octave "4"). null when unresolvable. Local
// so the pure helper below has no DOM/module coupling.
const SEMITONE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
function midiOfNote(name, octave) {
  const s = SEMITONE[name];
  if (s == null) return null;
  const o = parseInt(octave, 10);
  if (Number.isNaN(o)) return null;
  return (o + 1) * 12 + s;
}

// PURE: "string:fret" keys of a voicing's positions whose sounding note's MIDI is in `highlightMidis`
// (a Set of MIDI numbers — a variation's ADDED notes). A voicing position carries only { string, fret }
// (see voicingsForNotes), so pitch identity is recovered via noteAt(string,fret) → {name,octave} and
// converted to MIDI. Matching by MIDI is register-exact and enharmonic-proof (the sheet's added-note
// marks carry MIDI too). Empty set for a missing voicing or empty highlight set.
export function extraKeysForVoicing(voicing, highlightMidis, tuning) {
  const keys = new Set();
  if (!voicing || !highlightMidis || !highlightMidis.size) return keys;
  voicing.forEach((p) => {
    const nm = noteAt(p.string, p.fret, tuning);
    if (!nm) return;
    const midi = midiOfNote(nm.name, nm.octave);
    if (midi != null && highlightMidis.has(midi)) keys.add(`${p.string}:${p.fret}`);
  });
  return keys;
}

// Wire the panel. `renderer` is a createMusicRenderer instance; `dom` holds the panel elements;
// `hooks.playSequence(events)` sounds a step's notes as they read on the sheet (injected by the
// page so the fretboard reuses the main player/instrument); `events` is [{midi, beat, durBeats}].
export function init(renderer, dom, hooks = {}) {
  const state = {
    source: 'fingering',        // 'guessed' | 'window' | 'matched' | 'phrases' | 'fingering'
    started: false,             // the fretboard has been used: opened, a source picked, or steps handed in. Until then Fingering, the source it starts on, plans nothing and marks nothing
    includeSuppressed: false,
    // true → place notes at their written register; false → pitch-class (idiomatic shapes).
    // Initialised from the checkbox so the HTML default is the source of truth.
    matchOctave: !!(dom && dom.octaveChk && dom.octaveChk.checked),
    requirePlayable: !!(dom && dom.playableChk && dom.playableChk.checked),  // enforce fretted span ≤ 3
    autoPlay: !!(dom && dom.autoPlayChk && dom.autoPlayChk.checked),         // sound each step on Prev/Next
    showNoteName: !!(dom && dom.noteNameChk && dom.noteNameChk.checked),     // dots show note names vs fret #
    showAllFingerings: storedAllFingerings(),   // the neck shows every fingering option at once
    // chips list the other frets the step's shape can be moved to within the key; the stored choice, else the checkbox's own
    showOtherFrets: storedChoice(OTHER_FRETS_KEY) ?? !!(dom && dom.otherFretsChk && dom.otherFretsChk.checked),
    // the chips also offer the three-note parts of a four-note chord; the stored choice, else the checkbox's own
    threeNoteShapes: storedChoice(THREE_NOTES_KEY) ?? !!(dom && dom.threeNotesChk && dom.threeNotesChk.checked),
    // "Also at fret" chips name the fret of the chord's root (on), or the first pressed fret (off)
    chipRootFret: storedChoice(ROOT_FRET_KEY) ?? !(dom && dom.rootFretChk && !dom.rootFretChk.checked),
    steps: [],                  // [{ measure?, name, noteNames }]
    stepVoicings: [],           // voicingsForNotes per step
    paths: [],                  // findPaths output (region-coherent "ways to play")
    selectedPathIdx: 0,
    combos: [],                 // findCombinations output (cross-region mixes of the paths' voicings)
    selectedComboIdx: 0,
    activeSource: 'path',       // 'path' (Ways to play) | 'combo' (Combinations) — which select drives the diagram
    stepIdx: 0,
    overrides: new Map(),       // stepIdx → voicingIdx
    moved: new Map(),           // stepIdx → { shift, part }: the step's shape as an "Also at" chip shows it (frets along the neck, which part)
    highlightMidis: new Set(),  // MIDI numbers of ADDED notes to ring (segment-embellishment variation)
    playing: false,
    timer: null,
    speedMs: 900,
    locks: {},                  // noteIdx -> finger, set by the page (setLocks)
    kept: null,                 // noteIdx -> { string, fret, finger } of the fingering saved with the piece
    keptSource: null,           // the source XML the kept fingering belongs to
    phraseLocks: [],            // [{ fromNoteIdx, toNoteIdx, string? | position? }] of the source on the sheet
    selection: null,            // the chord-window range the page last gave setSelection
    suggestRange: null,         // { from, to, text } the suggestions are for
    suggestions: [],            // suggestPhraseLocks output for the selection, with its { fromNoteIdx, toNoteIdx, label }
    suggestTimer: null,
    lockChanged: false,         // setLocks ran since the last plan
    keptMsg: '',                // shown next to the options (a kept fingering that was ignored)
    fretWindow: null,           // { from, to } a phone draws, for the steps of windowVersion
    windowVersion: null,
    fingering: null,            // { notes, options, optIdx, plan, numFrets } while source is 'fingering'
    stepsAreFingering: false,   // the current steps come from the fingering plan (dots show finger numbers)
    decorated: false,           // the sheet currently shows fingering marks (as far as the panel knows)
    replanning: false,          // a replanFingering/setLocks capture: keep the option and the step
    replanPending: false,       // a replan was asked for during a reload; run it when the reload ends
    notesCache: null,           // { xml, notes, tuning, twins, planned } — parsed FNote[] of the last source XML; planned = the options for the locks in plannedKey
    decoratorFn: null,          // the decorator this panel last gave the sheet
    decoratorAssign: null,      // the assign it writes
    decoratorString: true,      // whether it writes string numbers
    defaultsHasTab: undefined,  // whether the piece the String numbers / Follow the tab switches were last set for has a TAB staff
    defaultsXml: null,          // the sheet XML they were set for
    applying: false,            // a decorator reload is in flight (replanFingering ignores re-entry)
    stepRenderer: renderer,     // sheet whose cursor follows stepping — main renderer, or a variation's (set per capture)
  };

  function setMsg(text) { if (dom.msg) dom.msg.textContent = text || ''; }

  function stopPlay() {
    state.playing = false;
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    if (dom.playBtn) dom.playBtn.textContent = '▶ Play';
  }

  function capture() {
    // Fingering ignores the capture toggles; a plain capture keeps the option and re-applies the marks.
    if (state.source === 'fingering' && !state.replanning) { replanFingering(); return; }
    stopPlay();
    state.directSteps = false;
    state.stepsVersion = (state.stepsVersion || 0) + 1;
    state.drawnKey = drawnKey();   // the bars these steps are cut for; syncDrawnBars compares against it
    const opts = { includeSuppressed: state.includeSuppressed };
    let steps = [];
    state.stepsAreFingering = false;
    if (state.source === 'fingering') {
      steps = drawnOnly(planFingeringSteps(state.replanning));
    } else if (state.source === 'guessed') {
      steps = renderer.getGuessedChordSequence(opts) || [];
    } else if (state.source === 'matched') {
      steps = (renderer.getPatternMatchSequence && renderer.getPatternMatchSequence(opts)) || [];
    } else if (state.source === 'phrases') {
      steps = (renderer.getPhrasesSequence && renderer.getPhrasesSequence(opts)) || [];
    } else {
      const ws = renderer.getWindowNoteSet(opts);
      if (ws && ws.notes.length) steps = [{ name: 'window', notes: ws.notes, seq: ws.seq, measures: ws.measureRange }];
    }
    if (!steps.length) {
      if (renderer.clearStepHighlight) renderer.clearStepHighlight();
      if (renderer.hideCursor) renderer.hideCursor();   // nothing to track on the main sheet
      if (state.source === 'fingering' && state.fingering) { showNoDrawnFingering(); return; }   // a plan, but no note of it in the drawn bars
      setMsg(state.source === 'fingering' ? 'No notes to finger — open a piece with guitar-range notes first.'
        : state.source === 'matched' ? 'No motifs — run Find pattern (Motifs panel) first.'
        : state.source === 'phrases' ? 'No phrases with notes on the sheet — create one in the Phrases panel first.'
        : 'No chords to capture — guess chords or select a window first.');
      return;
    }
    setMsg('');
    state.highlightMidis = new Set();   // a normal capture never rings extra notes
    state.stepRenderer = renderer;      // main-sheet sources → the cursor follows the main preview
    state.steps = steps;
    if (state.source === 'fingering') {
      // A replan keeps the step, but only on the same sheet: a new piece (or transpose) starts at step 1.
      const sameNotes = state.replanning && state.stepNotes === state.fingering.notes;
      installFingeringSteps(steps, sameNotes ? state.stepIdx : 0);
      render();
      return;
    }
    // Match-octave on → place notes at their exact written register AND allow two notes on the same
    // string (show every sheet note where it sounds). Off → drop the octave so each note resolves to
    // any register, one per string (idiomatic playable shapes). `requirePlayable` gates the span filter.
    const opts2 = { requirePlayable: state.requirePlayable, requireDistinctStrings: !state.matchOctave };
    state.stepVoicings = steps.map((s) =>
      state.matchOctave ? voicingsForNotes(s.notes, opts2) : voicingsForNotes(s.notes.map((n) => ({ name: n.name })), opts2));
    state.paths = findPaths(state.stepVoicings);
    state.selectedPathIdx = 0;
    state.combos = findCombinations(state.paths, { cap: 100 });
    state.selectedComboIdx = 0;
    state.activeSource = 'path';
    state.stepIdx = 0;
    state.overrides = new Map(); state.moved = new Map();
    populatePaths();
    populateCombos();
    render();
  }

  // Capture steps supplied DIRECTLY (bypassing the renderer's chord/window/pattern sources), for the
  // segment-embellishment variation view: the caller passes a variation's steps and the MIDI numbers
  // of its ADDED notes, which get ringed on the fretboard. Mirrors capture()'s voicing/path logic.
  function captureSteps(steps, { highlightMidis, cursorRenderer } = {}) {
    state.started = true;
    stopPlay();
    state.stepsVersion = (state.stepsVersion || 0) + 1;
    state.directSteps = true;   // not cut from the main sheet's drawn bars, so changing them leaves these alone
    state.stepsAreFingering = false;
    state.stepRenderer = cursorRenderer || renderer;   // e.g. the variation sheet's renderer, so its cursor follows
    state.steps = steps || [];
    const opts2 = { requirePlayable: state.requirePlayable, requireDistinctStrings: !state.matchOctave };
    state.stepVoicings = state.steps.map((s) =>
      state.matchOctave ? voicingsForNotes(s.notes, opts2) : voicingsForNotes(s.notes.map((n) => ({ name: n.name })), opts2));
    state.paths = findPaths(state.stepVoicings);
    state.selectedPathIdx = 0;
    state.combos = findCombinations(state.paths, { cap: 100 });
    state.selectedComboIdx = 0;
    state.activeSource = 'path';
    state.stepIdx = 0;
    state.overrides = new Map(); state.moved = new Map();
    state.highlightMidis = new Set(highlightMidis || []);
    populatePaths();
    populateCombos();
    render();
  }

  // Jumps to the step the label numbers `n`, from 1; a number there is no step for does nothing.
  function goToStep(n) {
    if (!Number.isInteger(n) || n < 1 || n > state.steps.length) return;
    stopPlay();
    step(n - 1 - state.stepIdx);
  }

  // Rewind the stepping back to the first step and drop any per-chord shape overrides. Keeps the
  // captured sequence and the selected path.
  function reset() {
    stopPlay();
    state.stepIdx = 0;
    state.overrides = new Map(); state.moved = new Map();
    render();
  }

  function populatePaths() {
    if (!dom.pathSelect) return;
    dom.pathSelect.innerHTML = '';
    state.paths.forEach((p, i) => {
      const opt = document.createElement('option');
      opt.value = '' + i;
      opt.textContent = `Path ${i + 1} — ${p.label}  ${movementSparkline(p.moves)}`;
      dom.pathSelect.appendChild(opt);
    });
    dom.pathSelect.value = '0';
  }

  // Fill the "Combinations" select with the cross-region mixes (empty/disabled when there are none —
  // e.g. a single region, or a one-chord capture, has nothing to mix).
  function populateCombos() {
    if (!dom.comboSelect) return;
    dom.comboSelect.innerHTML = '';
    state.combos.forEach((c, i) => {
      const opt = document.createElement('option');
      opt.value = '' + i;
      opt.textContent = `Combo ${i + 1} — ${c.label}  ${movementSparkline(c.moves)}`;
      dom.comboSelect.appendChild(opt);
    });
    dom.comboSelect.value = '0';
    dom.comboSelect.disabled = !state.combos.length;
  }

  // The voicing assignment currently driving the diagram — the selected "Ways to play" path or the
  // selected "Combinations" mix, per activeSource. Both carry a `voicings` array, so callers are uniform.
  function currentPath() {
    if (state.activeSource === 'combo') return state.combos[state.selectedComboIdx] || { voicings: [] };
    return state.paths[state.selectedPathIdx] || { voicings: [] };
  }

  // Every option of the list at the onset of `step`, for renderFretboard. Each option's steps are cut
  // once per plan. An option with no note at that onset has no dots.
  function fingeringVariants(step) {
    const f = state.fingering;
    const onset = (s) => Math.min(...s.events.map((e) => e.beat));
    if (!f.stepsByOnset) {
      f.stepsByOnset = f.options.map((o) => new Map(fingeringSteps(f.notes, o, measureNumberAt).map((s) => [onset(s), s])));
    }
    return f.options.map((o, i) => {
      const s = step && f.stepsByOnset[i].get(onset(step));
      return { color: FINGERING_COLORS[Math.min(i, FINGERING_COLORS.length - 1)], label: optionText(o), selected: i === f.optIdx,
        voicing: s ? s.voicing : [], fingers: s ? s.fingers : null };
    });
  }

  // The window of frets a phone draws, in and out of fullscreen; null draws the whole neck. It holds every
  // fretted position of the last FRET_WINDOW_STEPS trail steps and of the `variants`, and starts afresh
  // with each new set of steps. Older trail dots show only where they fall inside it.
  function fretWindowFor(trail, variants, numFrets) {
    if (!(window.matchMedia && window.matchMedia(PHONE_QUERY).matches)) return null;
    if (![...(variants || trail)].some((e) => e.voicing && e.voicing.length)) return null;
    const positions = [...trail.filter((e) => e.age < FRET_WINDOW_STEPS), ...(variants || [])].flatMap((e) => e.voicing || []);
    const frets = positions.map((p) => p.fret).filter((f) => f > 0);
    const prev = state.windowVersion === state.stepsVersion ? state.fretWindow : null;
    state.windowVersion = state.stepsVersion;
    state.fretWindow = nextFretWindow(prev, frets.length ? Math.min(...frets) : null, frets.length ? Math.max(...frets) : null, FRET_WINDOW_SIZE, numFrets);
    return { ...state.fretWindow, box: FRET_WINDOW_SIZE };
  }

  function render() {
    if (state.stepsAreFingering && !state.steps.length) return;   // showNoDrawnFingering drew the empty neck
    const path = currentPath();
    // Each step's shape where the step has it; then moved along the neck where an "Also at" chip put it.
    const homeTrail = buildTrail(path, state.stepVoicings, state.stepIdx, state.overrides);
    const tuning = state.stepsAreFingering && state.fingering ? state.fingering.tuning : null;   // only a fingering plan can have a non-standard tuning
    const trail = homeTrail.map((e, i) => (e.voicing && state.moved.has(i) ? { ...e, voicing: shownShape(e.voicing, state.moved.get(i), { tuning }).voicing } : e));
    const homeVoicing = (homeTrail[homeTrail.length - 1] || {}).voicing;
    // Highlight notes held in common with the previous step (current voicing is the age-0 entry).
    // Respect match-octave: when on, "common" means same pitch AND octave; when off, pitch class.
    const prev = state.steps[state.stepIdx - 1];
    const prevNotes = prev ? (prev.notes || []) : [];
    const curVoicing = (trail[trail.length - 1] || {}).voicing;
    const highlight = commonPositions(curVoicing, prevNotes, state.matchOctave, tuning);
    // Movement arrows for strings that carry several notes (only meaningful in match-octave mode,
    // where two notes can share a string). Sheet order comes from the step's `seq`.
    const arrows = stringArrows(curVoicing, (state.steps[state.stepIdx] || {}).seq, state.matchOctave, tuning);
    // Ring the current voicing's ADDED notes (only for a captureSteps() with highlightMidis; empty
    // for normal captures, so the base fretboard behavior is unchanged).
    const extra = (state.highlightMidis && state.highlightMidis.size)
      ? extraKeysForVoicing(curVoicing, state.highlightMidis, tuning) : new Set();
    const curStep = state.steps[state.stepIdx];
    let fingers = null, numFrets;
    if (state.stepsAreFingering && state.fingering) {
      fingers = new Map();   // finger numbers of every step in the trail, the latest step winning
      // A shape moved along the neck is fingered where it is shown (an open string now needs a finger); "?"
      // marks a note the hand cannot reach there. A part of the shape at its own place keeps the plan's fingers.
      for (let i = 0; i <= state.stepIdx && i < state.steps.length; i++) {
        const moved = state.moved.has(i) && state.moved.get(i).shift && trail[i].voicing;
        (moved ? movedFingers(i, moved) : state.steps[i].fingers || new Map()).forEach((f, k) => fingers.set(k, f));
      }
      numFrets = state.fingering.numFrets;
    }
    let label = curStep && curStep.name && curStep.name !== 'window' ? curStep.name : '';
    // Fullscreen hides the sheet, so a fingering step (named by bar and beat) also names its chord.
    if (label && state.stepsAreFingering && dom.panel && document.fullscreenElement === dom.panel) {
      const chord = chordNameOf(curStep);
      if (chord) label = `${chord} — ${label}`;
    }
    // A moved shape no longer sounds the step's notes: the title also says what it sounds where it is.
    const key = state.showOtherFrets || state.moved.has(state.stepIdx) ? sheetKey() : null;
    if (state.moved.has(state.stepIdx) && homeVoicing) label = `${label ? label + ' → ' : ''}${shownShape(homeVoicing, state.moved.get(state.stepIdx), { key, tuning }).sound}`;
    // Every option at once, unless the step's shape is shown moved (an "Also at" chip).
    const variants = state.showAllFingerings && state.stepsAreFingering && state.fingering && !state.moved.has(state.stepIdx) ? fingeringVariants(curStep) : null;
    if (variants) numFrets = Math.max(...state.fingering.options.map(fretsOfPlan));   // one neck for all, whichever is selected
    renderFretboard(dom.svg, { trail, highlight, arrows, extra, labelMode: state.showNoteName ? 'note' : 'fret',
      label, fingers, numFrets, tuning, variants, fretWindow: fretWindowFor(trail, variants, numFrets) });
    // Shade the sheet segment (measure band behind the notes) for the current step, tracking stepping.
    if (renderer.highlightStepMeasures) renderer.highlightStepMeasures((state.steps[state.stepIdx] || {}).measures || null);
    // Move the sheet cursor to the current step so the score follows the fretboard. `stepRenderer` is
    // whichever sheet these steps came from (main preview, or a variation). The step's earliest event
    // beat is its absolute onset; a step without events just leaves the cursor put.
    if (state.stepRenderer && state.stepRenderer.showCursorAtBeat && curStep && curStep.events && curStep.events.length) {
      state.stepRenderer.showCursorAtBeat(Math.min(...curStep.events.map((e) => e.beat)));
      // Keep it in the part of the window that shows — only when the step changed, so a redraw (a
      // resize, a sheet reload, a toggle) never pulls the page away from where you are reading.
      const shownKey = state.stepsVersion + ':' + state.stepIdx;
      if (hooks.followStepCursor && shownKey !== state.followedKey && dom.panel && dom.panel.open) { state.followedKey = shownKey; hooks.followStepCursor(state.stepRenderer); }
    }
    const step = state.steps[state.stepIdx];
    if (dom.stepLabel) dom.stepLabel.textContent =
      state.steps.length ? `${state.stepIdx + 1} / ${state.steps.length} — ${step ? step.name : ''}` : '—';
    const vs = state.stepVoicings[state.stepIdx] || [];
    const cur = state.overrides.has(state.stepIdx) ? state.overrides.get(state.stepIdx) : 0;
    if (dom.shapeLabel) dom.shapeLabel.textContent = vs.length ? `${cur + 1} / ${vs.length}` : '0 / 0';
    renderOtherFrets(homeVoicing, { key, tuning, maxFret: state.stepsAreFingering && state.fingering ? state.fingering.numFrets : 12 });
    // Strict octave can leave a chord with no reachable shape — say so, and point at the toggle.
    if (dom.msg) setMsg(vs.length ? '' :
      `No playable shape for ${step ? step.name : 'this chord'} at its written octave — uncheck "match octave" for more shapes.`);
  }

  // The fingers of fingering step `i` where its shape is shown moved (`voicing`), worked out once per place.
  function movedFingers(i, voicing) {
    const s = state.steps[i], at = state.moved.get(i), where = at.part + ':' + at.shift;
    if (!s.movedFingers || s.movedFingers.where !== where) s.movedFingers = { where, fingers: fingersForShape(voicing, state.fingering.tuning) };
    return s.movedFingers.fingers;
  }

  // The key of the sheet the steps come from ({ tonicPc, mode }), or null when it has none to give.
  function sheetKey() {
    const sheet = state.stepRenderer && state.stepRenderer.guessBestKey ? state.stepRenderer : renderer;
    return (sheet.guessBestKey && sheet.guessBestKey()) || null;
  }

  // The chips of the current step (movedShapeChips, without the mark for what is shown). They are worked
  // out once for a step, as each place is put to the fingering planner; a redraw of the same step reuses them.
  function stepChips(home, { key, tuning, maxFret }) {
    const made = JSON.stringify([state.stepsVersion, state.stepIdx, home, key && [key.tonicPc, key.mode], tuning, maxFret, state.threeNoteShapes, state.chipRootFret]);
    if (!state.stepChips || state.stepChips.made !== made) {
      state.stepChips = { made, list: movedShapeChips(home, { key, tuning, maxFret, threeNotes: state.threeNoteShapes, fromRoot: state.chipRootFret }) };
    }
    return state.stepChips.list;
  }

  // The "Also at fret" row: one chip for the step's shape at its own place and for each other fret it can be
  // moved to, as it is, and still sound notes of the sheet's key (movedShapeChips), and with the "3-note
  // shapes" switch for the three-note parts of a four-note chord too. A click shows the shape there, on the
  // neck only. The chips stay where they are: the one for what the neck shows is pressed. While the same
  // chips are shown the row is not built again, so it keeps its sideways scroll and the chip its focus.
  // No row while the switch is off or there are no steps. A step with nowhere else to go shows nothing, but
  // the row keeps its line (class fb-none), so the neck and the step buttons stay where they are from step
  // to step.
  function renderOtherFrets(home, { key, tuning, maxFret }) {
    const row = dom.otherFrets;
    if (!row) return;
    const on = state.showOtherFrets && state.steps.length > 0;
    const shown = state.moved.get(state.stepIdx) || { shift: 0, part: 'all' };
    const chips = on ? stepChips(home, { key, tuning, maxFret }).map((c) => ({ ...c, current: c.shift === shown.shift && c.part === shown.part })) : [];
    // the key the chips keep to is named, so a chip that looks wrong can be traced to the piece's key
    const lead = key ? `Also at fret (${keyLabelOf(key.tonicPc, key.mode)})` : 'Also at fret';
    const built = JSON.stringify([state.stepsVersion, state.stepIdx, lead, chips.map((c) => [c.shift, c.part, c.label])]);
    row.hidden = !on;
    row.classList.toggle('fb-none', on && !chips.length);
    if (on && !chips.length) row.setAttribute('aria-hidden', 'true'); else row.removeAttribute('aria-hidden');
    if (on && chips.length && state.chipsBuilt === built) {
      chips.forEach((c, i) => row.querySelectorAll('button')[i].setAttribute('aria-pressed', String(c.current)));
      return;
    }
    state.chipsBuilt = on && chips.length ? built : null;
    row.textContent = '';
    if (!on) return;
    const leadEl = document.createElement('span');
    leadEl.textContent = lead;
    row.appendChild(leadEl);
    if (!chips.length) {   // a chip nobody sees or reaches, as tall as a real one
      const blank = document.createElement('button');
      blank.type = 'button'; blank.className = 'fb-chip alt'; blank.disabled = true; blank.tabIndex = -1;
      blank.textContent = '–';
      row.appendChild(blank);
      return;
    }
    chips.forEach((c) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'fb-chip alt';
      chip.dataset.shift = '' + c.shift;
      chip.dataset.part = c.part;
      chip.textContent = c.label;
      chip.title = c.title;
      chip.setAttribute('aria-pressed', String(c.current));
      chip.addEventListener('click', () => {
        if (c.shift || c.part !== 'all') state.moved.set(state.stepIdx, { shift: c.shift, part: c.part }); else state.moved.delete(state.stepIdx);
        render();
      });
      row.appendChild(chip);
    });
  }

  // The chord the sheet names where this step sounds: the last chord of the step's bar that starts at or
  // before the step, or the bar's first chord when the step comes before it. '' when the bar has none.
  // The sheet's chord names are read once per set of steps.
  function chordNameOf(step) {
    if (state.chordLabelsFor !== state.steps) {
      state.chordLabels = renderer.getChordLabels ? renderer.getChordLabels() || [] : [];
      state.chordLabelsFor = state.steps;
    }
    const bar = (step.measures || [])[0];
    const inBar = state.chordLabels.filter((c) => c.measure === bar);
    if (!inBar.length) return '';
    const beat = step.events && step.events.length ? Math.min(...step.events.map((e) => e.beat)) : 0;
    let pick = inBar[0];
    inBar.forEach((c) => { if (c.beat != null && c.beat <= beat + 1e-6) pick = c; });
    return pick.name || '';
  }

  function step(dir) {
    if (!state.steps.length) return;
    const n = state.steps.length;
    const prevIdx = state.stepIdx;
    state.stepIdx = Math.max(0, Math.min(n - 1, state.stepIdx + dir));
    render();
    // Auto-play: sound the new step as it reads on the sheet (only when the index actually moved).
    if (state.autoPlay && state.stepIdx !== prevIdx) playStep();
  }

  function play() {
    if (state.playing) { stopPlay(); return; }
    if (!state.steps.length) return;
    state.playing = true;
    if (dom.playBtn) dom.playBtn.textContent = '⏸ Pause';
    state.timer = setInterval(() => {
      if (state.stepIdx >= state.steps.length - 1) { stopPlay(); return; }
      state.stepIdx += 1;
      render();
    }, state.speedMs);
  }

  // Sound the current step as it reads on the sheet (the notes behind the highlighted segment), via
  // the injected playSequence hook. Independent of the visual step transport.
  function playStep() {
    if (!hooks.playSequence) return;
    const events = (state.steps[state.stepIdx] || {}).events || [];
    if (events.length) hooks.playSequence(events);
  }

  function cycleShape(dir) {
    const vs = state.stepVoicings[state.stepIdx] || [];
    if (!vs.length) return;
    const cur = state.overrides.has(state.stepIdx) ? state.overrides.get(state.stepIdx) : 0;
    state.overrides.set(state.stepIdx, cycleIndex(cur, vs.length, dir));
    state.moved.delete(state.stepIdx);   // another shape starts at its own place
    render();
  }

  // Toggle native fullscreen on the panel element.
  function toggleFullscreen() {
    const el = dom.panel;
    if (!el || !el.requestFullscreen) return;
    if (document.fullscreenElement === el) {
      if (document.exitFullscreen) document.exitFullscreen();
    } else {
      if (el.open === false) el.open = true;   // a collapsed <details> would be blank fullscreen
      el.requestFullscreen();
    }
  }

  // The source list shows the current source.
  function reflectSource() {
    if (dom.source) dom.source.value = state.source;
    const fing = state.source === 'fingering';
    if (dom.panel && dom.panel.dataset) dom.panel.dataset.source = state.source;   // the page's CSS shows the fingering-only controls by it
    if (dom.fingerRow) dom.fingerRow.hidden = !fing;
    renderLockUI();
    [dom.pathSelect, dom.comboSelect].forEach((sel) => { if (sel && sel.parentElement) sel.parentElement.hidden = fing; });
    // A fingering has one voicing per step, so there is no shape to cycle; every other source cycles shapes.
    const shapes = dom.shapePrev && dom.shapePrev.parentElement;
    if (shapes) shapes.hidden = fing;
  }

  // ---- Fingering ----
  function fingeringStatus() {
    const plan = state.fingering && state.fingering.plan;
    if (!plan) return '';
    const un = plan.unplaced.length, dl = plan.droppedLocks.length, dp = (plan.droppedPrinted || []).length;
    const parts = [];
    if (state.keptMsg) parts.push(state.keptMsg);
    if (un) parts.push(un === 1 ? '1 note has no fingering' : `${un} notes have no fingering`);
    if (dl) parts.push(dl === 1 ? '1 lock dropped' : `${dl} locks dropped`);
    const pm = (plan.phraseMisfits || []).length;
    if (pm) parts.push(pm === 1 ? "1 note doesn't fit a phrase lock" : `${pm} notes don't fit a phrase lock`);
    if (dp) parts.push(dp === 1 ? '1 printed finger ignored' : `${dp} printed fingers ignored`);
    const kept = state.fingering && state.fingering.plan && state.fingering.plan.kept;
    const ti = followTabNow() && !kept ? state.notesCache.tab.ignored : 0;
    if (ti) parts.push(ti === 1 ? "1 tab note doesn't match its pitch and was ignored" : `${ti} tab notes don't match their pitch and were ignored`);
    return parts.join(' · ');
  }

  function populateFingerOpts() {
    const f = state.fingering;
    if (!dom.fingerOpts) return;
    dom.fingerOpts.innerHTML = '';
    f.options.forEach((o, i) => {
      const opt = document.createElement('option');
      opt.value = '' + i;
      opt.textContent = optionText(o);
      dom.fingerOpts.appendChild(opt);
    });
    dom.fingerOpts.value = '' + f.optIdx;
  }

  function selectFingerOption(idx) {
    const f = state.fingering;
    f.optIdx = idx;
    f.plan = f.options[idx];
    f.numFrets = fretsOfPlan(f.plan);
    if (dom.fingerMsg) dom.fingerMsg.textContent = fingeringStatus();
  }

  // The plan fixes one voicing per step: expose them as the single "path" the diagram draws.
  // The fingering plans the whole piece; the fretboard steps only the bars the sheet draws, so the
  // step and the sheet cursor always agree.
  function drawnOnly(steps) {
    const d = renderer.drawnBarIndexes && renderer.drawnBarIndexes();
    return d ? steps.filter((s) => s.measureIndex >= d.first && s.measureIndex <= d.last) : steps;
  }

  const drawnKey = () => { const d = renderer.drawnBarIndexes && renderer.drawnBarIndexes(); return d ? d.first + '-' + d.last : ''; };

  // A plan with no note in the drawn bars: an empty fretboard that says so.
  function showNoDrawnFingering() {
    stopPlay();
    installFingeringSteps([], 0);
    if (renderer.clearStepHighlight) renderer.clearStepHighlight();
    if (renderer.hideCursor) renderer.hideCursor();
    renderFretboard(dom.svg, { tuning: state.fingering ? state.fingering.tuning : null });   // an empty neck (render() needs a step)
    if (dom.stepLabel) dom.stepLabel.textContent = '—';
    if (dom.shapeLabel) dom.shapeLabel.textContent = '0 / 0';
    renderOtherFrets(null, {});
    setMsg('No fingered notes in the shown bars.');
  }

  // Cut the current plan's steps to the drawn bars and show them, staying on the same note when it is
  // still drawn. Every path that installs fingering steps after planning comes through here.
  function showDrawnFingering() {
    const f = state.fingering;
    const onset = (s) => (s && s.events && s.events.length ? Math.min(...s.events.map((e) => e.beat)) : null);
    const at = state.stepNotes === f.notes ? onset(state.steps[state.stepIdx]) : null;   // same sheet: stay on the note
    const steps = drawnOnly(fingeringSteps(f.notes, f.plan, measureNumberAt));
    state.stepRenderer = renderer;
    state.drawnKey = drawnKey();
    if (!steps.length) { showNoDrawnFingering(); return; }
    setMsg('');
    const keep = at == null ? -1 : steps.findIndex((s) => onset(s) === at);
    installFingeringSteps(steps, keep < 0 ? 0 : keep);
    render();
  }

  // After every draw of the main sheet (the page passes it the renderer's after-render callback): when
  // it now draws other bars than the steps were cut for, cut them again. Fingering keeps its plan; the
  // other sources read the drawn notes, so they capture again. Steps handed in directly (a variation's)
  // belong to another sheet and stay. A closed panel catches up when it opens.
  function syncDrawnBars() {
    if (state.directSteps || !dom.panel || !dom.panel.open) return;
    const key = drawnKey();
    if (key === state.drawnKey) return;
    if (state.source === 'fingering') {
      if (state.fingering && state.fingering.plan) showDrawnFingering();
      return;
    }
    if (state.steps.length) capture();
    else state.drawnKey = key;
  }

  function installFingeringSteps(steps, stepIdx) {
    state.stepsVersion = (state.stepsVersion || 0) + 1;
    state.directSteps = false;   // cut from the main sheet's plan
    state.stepNotes = state.fingering ? state.fingering.notes : null;   // the sheet these steps belong to
    state.steps = steps;
    state.stepsAreFingering = true;
    state.stepVoicings = steps.map((s) => [s.voicing]);
    state.paths = [{ label: 'fingering', voicings: steps.map((s) => s.voicing), moves: [] }];
    state.selectedPathIdx = 0;
    state.combos = [];
    state.selectedComboIdx = 0;
    state.activeSource = 'path';
    state.stepIdx = Math.max(0, Math.min(stepIdx, steps.length - 1));
    state.overrides = new Map(); state.moved = new Map();
  }

  // Plan from the sheet's saved source with the current locks. Returns the steps (empty when there is
  // nothing to plan). keepIdx: keep the selected option when it still exists.
  const measureNumberAt = (i) => (renderer.measureNumberAt ? renderer.measureNumberAt(i) : null);

  // The parsed notes of `xml`, its fitted tuning and what its TAB staff says (memoized per source).
  function cacheFor(xml) {
    const saved = state.keptSource && state.keptSource !== xml ? state.keptSource : null;
    if (!state.notesCache || state.notesCache.xml !== xml || state.notesCache.saved !== saved) {
      const parsed = fingeringNotesFromXml(xml);
      const tuning = fitTuningToNotes(tuningFromXml(xml), parsed, octaveChangeFromXml(xml));   // the guitar is fitted to the written octave
      let tab = tabStringsFromXml(xml, tuning);
      // The sheet is the saved piece transposed (same notes, other pitches): the saved score's TAB strings still apply.
      if (saved && noteCountOfXml(saved) === noteCountOfXml(xml)) {
        const savedNotes = fingeringNotesFromXml(saved);
        const savedTuning = fitTuningToNotes(tuningFromXml(saved), savedNotes, octaveChangeFromXml(saved));
        const st = tabStringsFromXml(saved, savedTuning);
        if (st.hasTab && tab.hasTab) tab = tabStringsOnNotes(st, parsed, tuning);
      }
      state.notesCache = { xml, saved, notes: parsed, twins: unisonTwins(parsed), planned: null, plannedKey: null, tuning, tab };
    }
    return state.notesCache;
  }

  // The switches start for the piece: a score with its own TAB staff follows it and shows no string numbers
  // (the tab has them); one without shows string numbers.
  function setTabDefaults(xml) {
    const hasTab = cacheFor(xml).tab.hasTab;
    state.defaultsHasTab = hasTab; state.defaultsXml = xml;
    if (dom.fingerString) dom.fingerString.checked = !hasTab;
    if (dom.fingerTab) dom.fingerTab.checked = hasTab;
    if (dom.fingerTabLabel) dom.fingerTabLabel.hidden = !hasTab;
  }

  // A first piece, or one whose kind of score (with / without a TAB staff) differs: set the switches for it.
  function syncTabDefaults(xml) { if (xml && cacheFor(xml).tab.hasTab !== state.defaultsHasTab) setTabDefaults(xml); }

  const followTabNow = () => !!(state.notesCache && state.notesCache.tab.hasTab && dom.fingerTab && dom.fingerTab.checked);

  // The notes of `xml` and the plan options for the current locks (memoized per source, locks and tab setting).
  function planOptionsFor(xml) {
    const c = cacheFor(xml);
    const follow = followTabNow();
    const key = JSON.stringify([state.locks, state.phraseLocks, follow]);
    if (!c.planned || c.plannedKey !== key) {
      // following the tab: its strings are the printed strings the planner must use (a string the score prints itself wins)
      const planNotes = follow ? c.notes.map((n) => (n.printedString == null && c.tab.strings[n.noteIdx] ? { ...n, printedString: c.tab.strings[n.noteIdx] } : n)) : c.notes;
      c.twins = unisonTwins(planNotes);   // marks skip the merged twins (not a unison split by the tab's strings)
      c.planned = c.notes.length ? fingeringOptions(planNotes, { locks: state.locks, tuning: c.tuning, phraseLocks: state.phraseLocks }) : [];
      c.plannedKey = key;
    }
    const options = c.planned.slice();
    // A kept fingering is the first option, offered only while the sheet is the source it was kept for.
    if (options.length && state.kept && xml === state.keptSource) options.unshift({ label: 'Kept', kept: true, assign: state.kept, cost: 0, unplaced: [], droppedLocks: [], droppedPrinted: [], phraseMisfits: [], releases: state.keptReleases || [] });
    return { notes: c.notes, options };
  }

  // Which option shows: the selected one stays when it still exists.
  function pickOption(options, keepIdx) {
    const prev = state.fingering;
    let optIdx = 0;
    if (keepIdx && prev) {
      const label = prev.options[prev.optIdx] && prev.options[prev.optIdx].label;
      const same = options.findIndex((o) => o.label === label);
      // A lock change plans again: Kept stays as saved, so when it was selected the cheapest new plan is shown.
      // So it is when the selected plan is no longer offered (the plan that lifts notes early comes and goes).
      if (same < 0 || (state.lockChanged && label === 'Kept')) optIdx = options.findIndex((o) => !o.kept);
      else optIdx = same;
      if (optIdx < 0) optIdx = 0;
    }
    return optIdx;
  }

  function planFingeringSteps(keepIdx) {
    const xml = renderer.getSourceXml && renderer.getSourceXml();
    syncTabDefaults(xml);
    const { notes, options } = planOptionsFor(xml);
    if (!options.length) {
      state.fingering = null;
      if (dom.fingerOpts) dom.fingerOpts.innerHTML = '';
      if (dom.fingerMsg) dom.fingerMsg.textContent = '';
      if (hooks.onFingeringChange) hooks.onFingeringChange(null);
      scheduleSuggestions();
      return [];
    }
    const optIdx = pickOption(options, keepIdx);
    state.lockChanged = false;
    state.fingering = { notes, options, optIdx, plan: null, numFrets: 12, tuning: state.notesCache.tuning };
    selectFingerOption(optIdx);
    populateFingerOpts();
    if (hooks.onFingeringChange) hooks.onFingeringChange({ plan: state.fingering.plan, notes });
    renderLockUI();
    scheduleSuggestions();
    return fingeringSteps(notes, state.fingering.plan, measureNumberAt);
  }

  const showStringNow = () => !dom.fingerString || dom.fingerString.checked;

  // The decorator that writes `plan`'s marks into the sheet's XML. The twin set comes from the notes
  // already parsed for the plan, so the writer does not read the score again.
  function makeDecorator(plan, showString) {
    const skip = state.notesCache ? state.notesCache.twins : null;
    const tuning = state.notesCache ? state.notesCache.tuning : undefined;
    const fn = (xml) => addFingeringMarks(xml, plan.assign, { showString, skip, tuning });
    state.decoratorFn = fn; state.decoratorAssign = plan.assign; state.decoratorString = showString;
    return fn;
  }

  // The marks are on the sheet with this very plan and string setting: nothing to reload.
  function marksCurrent(plan, showString) {
    return !!(renderer.getSheetDecorator && state.decoratorFn && renderer.getSheetDecorator() === state.decoratorFn
      && state.decoratorAssign === plan.assign && state.decoratorString === showString);
  }

  // The chord names share the space above the notes with the marks: hidden while marks are on the sheet, and
  // back as the page's own Show chords setting says once they are off.
  function syncChords(marksOn) { if (renderer.setChordsSuppressed) renderer.setChordsSuppressed(marksOn); }

  // Put the marks on the sheet (or take them off) to match the "On sheet" switch.
  function applyDecorator() {
    if (!renderer.setSheetDecorator) return;
    const on = state.source === 'fingering' && state.fingering && dom.fingerSheet && dom.fingerSheet.checked;
    syncChords(!!on);
    // the notes the shown plan lifts early are marked on their finger numbers (none without marks on the sheet)
    if (renderer.setLiftedNotes) renderer.setLiftedNotes(on ? liftedMarks(state.fingering.notes, state.fingering.plan) : []);
    if (!on && !state.decorated) return;   // nothing to clear → avoid a pointless reload
    const plan = on ? state.fingering.plan : null;
    const showString = showStringNow();
    if (on && marksCurrent(plan, showString)) { state.decorated = true; return; }   // the load that just ran already wrote them
    state.decorated = !!on;
    state.applying = true;
    const done = () => {
      state.applying = false;
      if (state.replanPending) { state.replanPending = false; replanFingering(); }
      else if (state.steps.length && dom.panel && dom.panel.open) render();   // the reload dropped the step band and cursor
    };
    Promise.resolve(renderer.setSheetDecorator(on ? makeDecorator(plan, showString) : null))
      .then(done, done);
  }

  // For the page, just before it loads `xml` into the sheet (transpose, combine, reset): the locks that
  // belong to that source, and the decorator that writes its marks, so the load draws them at once.
  // null when the sheet should carry no marks. The replan that follows the load then finds them in place.
  function decoratorFor(xml, locks, phraseLocks) {
    state.locks = locks || {};
    state.phraseLocks = (phraseLocks || []).map((l) => ({ ...l }));
    state.lockChanged = false;
    const on = state.source === 'fingering' && dom.fingerSheet && dom.fingerSheet.checked && renderer.getSheetDecorator;
    syncTabDefaults(xml);
    if (!on || !xml) { syncChords(false); return null; }
    const { options } = planOptionsFor(xml);
    if (!options.length) { syncChords(false); return null; }
    syncChords(true);
    const plan = options[pickOption(options, true)];
    return makeDecorator(plan, showStringNow());   // state.decorated turns true once the load shows the marks
  }

  // Re-read the saved source and re-plan with the current locks (the page calls this after every sheet
  // load). Keeps the selected option and the step when possible; re-applies the sheet marks, since a
  // fresh load drops them. Ignored while a decorator reload that this panel started is in flight.
  function replanFingering() {
    if (state.source !== 'fingering') return;
    // The fretboard starts on Fingering. Until it is used, and with no marks asked for on the sheet, a
    // piece that loads plans nothing: the plan is made when the fretboard opens.
    if (!state.started && !(dom.fingerSheet && dom.fingerSheet.checked)) return;
    if (state.applying) { state.replanPending = true; return; }   // run once, with the latest locks, after the reload
    state.replanning = true;
    try { capture(); } finally { state.replanning = false; }
    if (dom.fingerSheet && dom.fingerSheet.checked) { state.decorated = false; applyDecorator(); }
    else state.decorated = false;
  }

  function setLocks(locks) {
    state.locks = locks || {};
    state.lockChanged = true;
    replanFingering();
  }

  // The fingering saved with the piece: `kept` is { noteIdx: { string, fret, finger } } plus the locked
  // fingers { noteIdx: finger } (both null for none). It becomes the first option and the locks load.
  // `msg` is shown in the panel (the page passes one when it ignored a saved fingering). `releases` are the
  // notes the kept fingering lifts early ([{ noteIdx, at }], as a plan has them).
  function setKept(kept, locks, msg, savedSource, phraseLocks, releases) {
    state.phraseLocks = (phraseLocks || []).map((l) => ({ ...l }));
    state.kept = kept || null;
    state.keptReleases = kept ? (releases || []).map((r) => ({ ...r })) : [];
    state.keptSource = savedSource == null ? null : savedSource;
    state.keptMsg = msg || '';
    state.locks = locks || {};
    state.fingering = null;   // a different piece or saved plan: start from the first option again
    const xml = renderer.getSourceXml && renderer.getSourceXml();
    if (state.source !== 'fingering' || !state.started) state.defaultsHasTab = undefined;   // the switches are set when Fingering is first used
    else if (xml && xml !== state.defaultsXml) setTabDefaults(xml);       // another piece: the switches start over
    replanFingering();
    if (dom.fingerMsg && !state.fingering) dom.fingerMsg.textContent = state.keptMsg;
  }

  function getFingering() {
    const f = state.fingering;
    return f && f.plan ? { plan: f.plan, notes: f.notes, phraseLocks: state.phraseLocks.map((l) => ({ ...l })) } : null;
  }

  // ---- Phrase locks ----
  // The FNotes the page's window range covers: the bars (sequential numbers) and, when the window starts
  // or ends inside a bar, the notes between its first and last onset (quarter beats from the start).
  function notesInRange(notes, sel) {
    let ns = notes.filter((n) => n.measureIndex + 1 >= sel.fromMeasure && n.measureIndex + 1 <= sel.toMeasure);
    if (sel.fromBeat != null && sel.toBeat != null) {
      const eps = 0.01;
      const inside = ns.filter((n) => n.onset / TICKS_PER_QUARTER >= sel.fromBeat - eps && n.onset / TICKS_PER_QUARTER <= sel.toBeat + eps);
      if (inside.length) ns = inside;
    }
    return ns;
  }
  const measureText = (notes, from, to) => {
    const at = (i) => { const n = notes.find((x) => x.noteIdx === i); return n ? n.measure : '?'; };
    const a = at(from), b = at(to);
    return a === b ? `m${a}` : `m${a}–m${b}`;
  };
  const lockText = (notes, l) => `${measureText(notes, l.fromNoteIdx, l.toNoteIdx)} · ${l.string != null ? `string ${l.string}` : `position ${l.position}`}`;

  function selectionRange() {
    const f = state.fingering;
    if (!f || !state.selection) return null;
    const ns = notesInRange(f.notes, state.selection);
    if (!ns.length) return null;
    const from = Math.min(...ns.map((n) => n.noteIdx)), to = Math.max(...ns.map((n) => n.noteIdx));
    return { from, to, text: measureText(f.notes, from, to) };
  }

  function refreshSuggestions() {
    clearTimeout(state.suggestTimer); state.suggestTimer = null;
    state.suggestions = []; state.suggestRange = null;
    const f = state.fingering, r = selectionRange();
    if (f && r && state.source === 'fingering' && f.plan) {
      state.suggestions = suggestPhraseLocks(f.notes, { locks: state.locks, phraseLocks: state.phraseLocks, tuning: f.tuning,
        fromNoteIdx: r.from, toNoteIdx: r.to, assign: f.plan.assign }).map((x) => ({ ...x, fromNoteIdx: r.from, toNoteIdx: r.to }));
      state.suggestRange = r;
    }
    renderLockUI();
  }
  function scheduleSuggestions() {
    clearTimeout(state.suggestTimer);
    state.suggestTimer = setTimeout(refreshSuggestions, 150);
  }

  function renderLockUI() {
    const fing = state.source === 'fingering' && !!state.fingering;
    if (dom.lockRow) {
      const show = fing && state.suggestions.length > 0 && !!state.suggestRange;
      dom.lockRow.hidden = !show;
      if (dom.lockLabel) dom.lockLabel.textContent = show ? `Lock selection (${state.suggestRange.text}):` : '';
      if (dom.lockList) {
        dom.lockList.innerHTML = '';
        // The suggestion that matches the phrase lock active on this selection is pressed, else "As planned now".
        const act = show ? [...state.phraseLocks].reverse().find((l) => l.fromNoteIdx === state.suggestions[0].fromNoteIdx && l.toNoteIdx === state.suggestions[0].toNoteIdx) : null;
        let on = act ? state.suggestions.findIndex((sg) => (sg.string != null && sg.string === act.string) || (sg.position != null && sg.position === act.position)) : -1;
        if (on < 0) on = act ? -1 : 0;   // a lock is active: "As planned now" is never the pressed one
        if (show) state.suggestions.forEach((sg, i) => {
          if (sg.noLock) return;   // the ✕ beside the active lock removes it
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'fb-lock-opt fb-chip alt';
          b.setAttribute('aria-pressed', String(i === on));
          b.textContent = (i === on ? '✓ ' : '') + sg.label;
          b.addEventListener('click', () => applySuggestion(i));
          dom.lockList.appendChild(b);
          if (i === on && act) dom.lockList.appendChild(lockRemoveButton(act));
        });
      }
    }
    if (dom.lockChips) {
      dom.lockChips.innerHTML = '';
      const chips = fing ? state.phraseLocks : [];
      dom.lockChips.hidden = !chips.length;
      chips.forEach((l) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'fb-chip alt fb-lock-chip';
        b.textContent = `${lockText(state.fingering.notes, l)} ✕`;
        b.title = 'Remove this phrase lock';
        b.addEventListener('click', () => removeLock(l));
        dom.lockChips.appendChild(b);
      });
    }
    renderLockBrackets(fing);
  }

  function lockRemoveButton(lock) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'fb-lock-x';
    b.textContent = '✕'; b.title = 'Remove this phrase lock'; b.setAttribute('aria-label', 'Remove this phrase lock');
    b.addEventListener('click', () => removeLock(lock));
    return b;
  }
  function removeLock(lock) {
    const at = state.phraseLocks.indexOf(lock);
    if (at < 0) return;
    state.phraseLocks.splice(at, 1);
    phraseLocksChanged();
  }

  // The sheet marks each lock with a bracket over its bars; the bracket removes the lock when clicked.
  function renderLockBrackets(fing) {
    if (!renderer.setLockBrackets) return;
    const notes = fing ? state.fingering.notes : [];
    const barOf = (idx) => { const n = notes.find((x) => x.noteIdx === idx); return n ? { printed: n.measure, own: measureNumberAt(n.measureIndex) ?? n.measureIndex + 1 } : null; };
    renderer.setLockBrackets((fing ? state.phraseLocks : []).map((l) => {
      const a = barOf(l.fromNoteIdx), b = barOf(l.toNoteIdx);
      return a && b ? { from: a.own, to: b.own, title: `Remove the phrase lock ${lockText(notes, l)}`, onClick: () => removeLock(l) } : null;
    }).filter(Boolean));
  }

  function phraseLocksChanged() {
    state.lockChanged = true;
    replanFingering();
  }

  function applySuggestion(i) {
    const sg = state.suggestions[i];
    if (!sg || (sg.string == null && sg.position == null)) { renderLockUI(); return; }   // "As planned now" adds no lock
    const lock = { fromNoteIdx: sg.fromNoteIdx, toNoteIdx: sg.toNoteIdx };
    if (sg.string != null) lock.string = sg.string; else lock.position = sg.position;
    // a lock that lies wholly inside the new one is replaced by it; a newer lock wins over any older one
    state.phraseLocks = state.phraseLocks.filter((l) => !(l.fromNoteIdx >= lock.fromNoteIdx && l.toNoteIdx <= lock.toNoteIdx)).concat([lock]);
    phraseLocksChanged();
  }

  // For the page: the range of the chord window ({ fromMeasure, toMeasure, fromBeat?, toBeat? }, sequential
  // bar numbers) or null when there is none. The suggestions follow it.
  function setSelection(range) {
    state.selection = range || null;
    if (!range) { clearTimeout(state.suggestTimer); state.suggestions = []; state.suggestRange = null; renderLockUI(); return; }
    scheduleSuggestions();
  }

  // Wiring. Selecting a source captures immediately (there's no separate Capture button); clicking
  // the already-selected chip re-captures, so it doubles as a manual refresh.
  // Fingering marks the sheet itself (capture → replanFingering); the other sources only clear them.
  // The first use of the fretboard. Fingering puts its marks on the sheet at once; the user can untick.
  function start() {
    if (state.started) return;
    state.started = true;
    if (state.source === 'fingering' && dom.fingerSheet) dom.fingerSheet.checked = true;
  }

  function selectSource(name) {
    if (name === 'fingering' && state.source !== 'fingering') { state.fingering = null; if (dom.fingerSheet) dom.fingerSheet.checked = true; }   // the marks are on the sheet at once; the user can untick
    state.source = name; start();
    reflectSource(); capture();
    if (name !== 'fingering') applyDecorator();
  }
  if (dom.source) dom.source.addEventListener('change', () => selectSource(dom.source.value));
  // Show another option of the Fingering list, on the fretboard and on the sheet. The step stays.
  function chooseFingerOption(idx) {
    if (!state.fingering) return;
    selectFingerOption(idx);
    showDrawnFingering();
    if (hooks.onFingeringChange) hooks.onFingeringChange({ plan: state.fingering.plan, notes: state.fingering.notes });
    if (dom.fingerSheet && dom.fingerSheet.checked) { state.decorated = false; applyDecorator(); }
  }
  if (dom.fingerOpts) dom.fingerOpts.addEventListener('change', (e) => chooseFingerOption(parseInt(e.target.value, 10) || 0));
  if (dom.fingerSheet) dom.fingerSheet.addEventListener('change', () => applyDecorator());
  if (dom.fingerAll) {
    dom.fingerAll.checked = state.showAllFingerings;
    dom.fingerAll.addEventListener('change', (e) => {
      state.showAllFingerings = e.target.checked;
      try { localStorage.setItem(ALL_FINGERINGS_KEY, e.target.checked ? '1' : '0'); } catch (_) { /* not stored: it lasts for this visit */ }
      if (state.steps.length) render();
    });
  }
  if (dom.otherFretsChk) {
    dom.otherFretsChk.checked = state.showOtherFrets;
    dom.otherFretsChk.addEventListener('change', (e) => {
      state.showOtherFrets = e.target.checked;
      try { localStorage.setItem(OTHER_FRETS_KEY, e.target.checked ? '1' : '0'); } catch (_) { /* not stored: it lasts for this visit */ }
      if (state.steps.length) render();
    });
  }
  if (dom.threeNotesChk) {
    dom.threeNotesChk.checked = state.threeNoteShapes;
    dom.threeNotesChk.addEventListener('change', (e) => {
      state.threeNoteShapes = e.target.checked;
      try { localStorage.setItem(THREE_NOTES_KEY, e.target.checked ? '1' : '0'); } catch (_) { /* not stored: it lasts for this visit */ }
      // off: a step that shows a three-note part goes back to its whole shape at its own place
      if (!e.target.checked) state.moved.forEach((at, i) => { if (at.part !== 'all') state.moved.delete(i); });
      if (state.steps.length) render();
    });
  }
  if (dom.rootFretChk) {
    dom.rootFretChk.checked = state.chipRootFret;
    dom.rootFretChk.addEventListener('change', (e) => {
      state.chipRootFret = e.target.checked;
      try { localStorage.setItem(ROOT_FRET_KEY, e.target.checked ? '1' : '0'); } catch (_) { /* not stored: it lasts for this visit */ }
      if (state.steps.length) render();
    });
  }
  if (dom.fingerTab) dom.fingerTab.addEventListener('change', () => { state.lockChanged = true; replanFingering(); });
  if (dom.fingerString) dom.fingerString.addEventListener('change', () => {
    if (dom.fingerSheet && dom.fingerSheet.checked) { state.decorated = false; applyDecorator(); }
  });
  if (dom.fingerKeep) dom.fingerKeep.addEventListener('click', () => {
    const f = getFingering();
    if (f && hooks.onKeepFingering) hooks.onKeepFingering(f);
  });
  // A capture parameter changed — re-run the capture in place if the user has already captured once,
  // so toggling reflects immediately.
  function maybeRecapture() { if (state.steps.length && state.source !== 'fingering') capture(); }
  if (dom.suppressChk) dom.suppressChk.addEventListener('change', (e) => { state.includeSuppressed = e.target.checked; maybeRecapture(); });
  if (dom.octaveChk) dom.octaveChk.addEventListener('change', (e) => { state.matchOctave = e.target.checked; maybeRecapture(); });
  if (dom.playableChk) dom.playableChk.addEventListener('change', (e) => { state.requirePlayable = e.target.checked; maybeRecapture(); });
  if (dom.autoPlayChk) dom.autoPlayChk.addEventListener('change', (e) => { state.autoPlay = e.target.checked; });
  // Note-name vs fret-number labels: just a re-draw, no re-capture.
  if (dom.noteNameChk) dom.noteNameChk.addEventListener('change', (e) => { state.showNoteName = e.target.checked; if (state.steps.length) render(); });
  if (dom.resetBtn) dom.resetBtn.addEventListener('click', reset);
  if (dom.fullscreenBtn) {
    dom.fullscreenBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
      dom.fullscreenBtn.textContent = document.fullscreenElement === dom.panel ? 'Exit fullscreen' : '⛶ Fullscreen';
    });
  }
  // Fullscreen changes the title (it names the chord) and the frets a phone draws, so the neck is drawn
  // again on the way in and out.
  document.addEventListener('fullscreenchange', () => {
    state.chordLabelsFor = null;   // the sheet may have changed since the last time
    // A closed panel shows no band or cursor on the sheet, so only a fingering's title is drawn again there.
    if (state.steps.length && (state.stepsAreFingering || (dom.panel && dom.panel.open))) render();
  });
  // While the panel is fullscreen, Left and Right step like the Prev and Next buttons, and with the
  // Fingering source the keys 1-4 pick that option of the Fingering list. A control that uses these
  // keys itself (a list, a slider, a text box) keeps them. The Fingering list has no use for digits
  // (no label starts with one), so 1-4 also work while it has the focus.
  document.addEventListener('keydown', (e) => {
    if (!dom.panel || document.fullscreenElement !== dom.panel) return;
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const option = /^[1-4]$/.test(e.key) ? e.key - 1 : -1;
    if ((!dir && option < 0) || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const t = e.target;
    const tag = t && t.tagName;
    if (option >= 0 && t === dom.fingerOpts) e.preventDefault();   // no type-ahead in the list
    else if (tag === 'SELECT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return;
    if (tag === 'INPUT' && !['checkbox', 'button'].includes(t.type)) return;
    if (dir) {
      e.preventDefault();
      stopPlay();
      step(dir);
      return;
    }
    const f = state.source === 'fingering' && state.fingering;
    if (!f || option >= f.options.length || option === f.optIdx) return;
    e.preventDefault();
    if (dom.fingerOpts) dom.fingerOpts.value = '' + option;
    chooseFingerOption(option);
  });
  if (dom.pathSelect) dom.pathSelect.addEventListener('change', (e) => {
    state.activeSource = 'path'; state.selectedPathIdx = parseInt(e.target.value, 10) || 0; state.overrides = new Map(); state.moved = new Map(); render();
  });
  if (dom.comboSelect) dom.comboSelect.addEventListener('change', (e) => {
    state.activeSource = 'combo'; state.selectedComboIdx = parseInt(e.target.value, 10) || 0; state.overrides = new Map(); state.moved = new Map(); render();
  });
  // Back to the first step. The shapes chosen per step stay; Reset clears those too.
  // A finger swiped sideways across the neck steps: to the left for the next step, to the right for the
  // one before. A swipe is at least SWIPE_MIN px wide and clearly more sideways than up or down; a tap
  // stays a tap, and a swipe does not also click the dot under it.
  if (dom.svg) {
    let from = null, swiped = false;
    dom.svg.addEventListener('pointerdown', (e) => {
      swiped = false;
      from = e.pointerType === 'mouse' || e.isPrimary === false ? null : { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    dom.svg.addEventListener('pointercancel', () => { from = null; });
    dom.svg.addEventListener('pointerup', (e) => {
      const start = from;
      from = null;
      if (!start || start.id !== e.pointerId) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < 2 * Math.abs(dy)) return;
      swiped = true;
      stopPlay();
      step(dx < 0 ? 1 : -1);
    });
    dom.svg.addEventListener('click', (e) => {
      if (!swiped) return;
      swiped = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
  }
  if (dom.firstBtn) dom.firstBtn.addEventListener('click', () => { stopPlay(); step(-state.steps.length); });
  if (dom.prevBtn) dom.prevBtn.addEventListener('click', () => { stopPlay(); step(-1); });
  if (dom.nextBtn) dom.nextBtn.addEventListener('click', () => { stopPlay(); step(+1); });
  if (dom.playStepBtn) dom.playStepBtn.addEventListener('click', playStep);
  // Enter, or leaving the box, jumps to the number typed; the box is then empty for the next one.
  if (dom.stepInput) dom.stepInput.addEventListener('change', () => {
    goToStep(Number(dom.stepInput.value));
    dom.stepInput.value = '';
    dom.stepInput.blur();
  });
  if (dom.playBtn) dom.playBtn.addEventListener('click', play);
  if (dom.speed) dom.speed.addEventListener('input', (e) => { state.speedMs = 1600 - parseInt(e.target.value, 10); });
  if (dom.shapePrev) dom.shapePrev.addEventListener('click', () => cycleShape(-1));
  if (dom.shapeNext) dom.shapeNext.addEventListener('click', () => cycleShape(+1));
  if (dom.panel) dom.panel.addEventListener('toggle', () => {
    if (!dom.panel.open) {
      stopPlay();
      if (renderer.clearStepHighlight) renderer.clearStepHighlight();
      if (state.stepRenderer && state.stepRenderer.hideCursor) state.stepRenderer.hideCursor();   // stop tracking the sheet cursor
    }
    else if (state.steps.length || state.fingering) {   // re-opened: catch up with the drawn bars, then re-apply the band + cursor
      const before = state.stepsVersion;
      syncDrawnBars();
      if (state.stepsVersion === before && state.steps.length) render();
    }
    else { start(); capture(); }             // first open (nothing captured yet) → capture current source
  });

  reflectSource();

  // Mobile late-settle guard (same rationale as the sheet renderer): a URL-bar collapse, rotation,
  // or font load can repaint the SVG and strand the fretboard's text/dots. Re-draw on settle when a
  // capture is showing. Debounced; a no-op before the first capture.
  if (typeof window !== 'undefined' && window.addEventListener) {
    let _ft = null;
    const settle = () => { clearTimeout(_ft); _ft = setTimeout(() => { if (state.steps.length) render(); }, 160); };
    const vv = window.visualViewport;
    if (vv && vv.addEventListener) vv.addEventListener('resize', settle); else window.addEventListener('resize', settle);
    window.addEventListener('orientationchange', settle);
  }

  // Switch the capture source ('guessed'|'window'|'matched'|'phrases') from outside (e.g. the page
  // auto-selects 'matched' when tag filtering engages, 'phrases' when the Phrases panel opens).
  // Reflects the chip state and, when the panel is open, captures immediately (matching the click
  // behavior). When collapsed it only points the source — the first open then captures it.
  function setSource(name) {
    if (!name || name === state.source) return;
    if (name === 'fingering') { state.fingering = null; if (dom.fingerSheet) dom.fingerSheet.checked = true; }   // a closed panel would otherwise keep an old plan
    state.source = name;
    reflectSource();
    if (dom.panel && dom.panel.open) capture();
    applyDecorator();
  }

  // Page-driven: enable/disable "Keep this fingering" (e.g. only while the sheet shows the saved source).
  function setKeepEnabled(on) { if (dom.fingerKeep) dom.fingerKeep.disabled = !on; }

  // The marks are on the sheet and a click on one may lock its note.
  function marksShown() { return state.source === 'fingering' && !!(dom.fingerSheet && dom.fingerSheet.checked); }
  function getSource() { return state.source; }

  return { isPlaying: () => state.playing, goToStep, capture, captureSteps, syncDrawnBars, reset, setSource, setLocks, setKept, getFingering, replanFingering, setKeepEnabled, decoratorFor, setSelection, refreshSuggestions, marksShown, getSource, _state: state }; // _state exposed for debugging only
}
