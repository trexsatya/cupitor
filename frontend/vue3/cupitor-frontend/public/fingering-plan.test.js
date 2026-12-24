import { planFingering, fingeringOptions, fitTuningToNotes, suggestPhraseLocks, melodyOf } from './fingering-plan.js';

const SPEED_LIMIT_MS = process.env.CI ? 3000 : 1000;
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midiOf(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  return 12 * (Number(m[3]) + 1) + SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
function fnote(i, name, over = {}) {
  return { noteIdx: i, midi: midiOf(name), onset: i * 48, end: (i + 1) * 48, measure: '1', beatInMeasure: 0,
    grace: false, tieContinue: false, printedFinger: null, printedString: null, ...over };
}
const notesOf = names => names.map((n, i) => fnote(i, n));
// Checks every onset group of a plan against the hand rules.
function checkHand(plan, notes) {
  const releasedAt = {};
  (plan.releases || []).forEach(r => { releasedAt[r.noteIdx] = r.at; });
  const placed = notes.filter(n => plan.assign[n.noteIdx] && !n.tieContinue);
  const onsets = [...new Set(placed.map(n => n.onset))];
  for (const t of onsets) {
    const fresh = placed.filter(n => n.onset === t);
    const held = placed.filter(n => n.onset < t && (n.heldUntil ?? n.end) > t && !(n.noteIdx in releasedAt && releasedAt[n.noteIdx] <= t));
    const set = fresh.concat(held).map(n => plan.assign[n.noteIdx]);
    const strings = set.map(a => a.string);
    expect(new Set(strings).size).toBe(strings.length);                 // one note per string
    const fr = set.filter(a => a.fret > 0);
    for (const a of fr) for (const b of fr) {
      if (a === b) continue;
      if (a.finger === b.finger) { expect(a.finger).toBe(1); expect(a.fret).toBe(b.fret); continue; }   // one fret per finger
      if (a.finger < b.finger) {
        expect(a.fret).toBeLessThanOrEqual(b.fret);                     // order
        if (a.fret === b.fret) expect(b.string).toBeLessThan(a.string);
        expect(b.fret - a.fret).toBeLessThanOrEqual(b.finger - a.finger + 1);   // reach
      }
    }
    const bar = fr.filter(a => a.finger === 1);
    if (bar.length > 1) {
      const lo = Math.min(...bar.map(a => a.string)), hi = Math.max(...bar.map(a => a.string));
      set.filter(a => a.fret === 0).forEach(a => expect(a.string <= lo || a.string >= hi).toBe(true));
    }
  }
}
const OPEN = { 6: 40, 5: 45, 4: 50, 3: 55, 2: 59, 1: 64 };

const scale = ['C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4'];

test('C major scale, open position = classic first position', () => {
  const [open] = fingeringOptions(notesOf(scale));
  expect(open.label).toBe('Open position');
  expect(scale.map((_, i) => open.assign[i])).toEqual([
    { string: 5, fret: 3, finger: 3 }, { string: 4, fret: 0, finger: 0 }, { string: 4, fret: 2, finger: 2 },
    { string: 4, fret: 3, finger: 3 }, { string: 3, fret: 0, finger: 0 }, { string: 3, fret: 2, finger: 2 },
    { string: 2, fret: 0, finger: 0 }, { string: 2, fret: 1, finger: 1 }]);
});

test('every option of the scale obeys the hand rules', () => {
  const notes = notesOf(scale);
  fingeringOptions(notes).forEach(o => checkHand(o, notes));
});

test('options are in different neck areas and distinct', () => {
  const opts = fingeringOptions(notesOf(scale));
  expect(opts.length).toBe(3);
  expect(new Set(opts.map(o => o.label)).size).toBe(opts.length);
  expect(opts.map(o => o.label).sort()).toEqual(['Middle of the neck', 'Open position', 'Up the neck']);
  expect(new Set(opts.map(o => JSON.stringify(o.assign))).size).toBe(opts.length);
  for (let i = 1; i < opts.length; i++) expect(opts[i].cost).toBeGreaterThanOrEqual(opts[i - 1].cost);
});

test('a held bass note keeps its finger: no other note uses that finger while it sounds', () => {
  const notes = [fnote(0, 'C3', { end: 4 * 48, heldUntil: 4 * 48 }),
    ...['E4', 'F4', 'G4', 'F4'].map((n, i) => fnote(i + 1, n, { onset: i * 48 }))];
  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);
  notes.forEach((n, i) => { n.idx = i; });
  const bassIdx = 0;
  for (const anchor of [1, 5, 9]) {
    const p = planFingering(notes, { anchor });
    const bass = p.assign[bassIdx];
    expect(bass).toBeTruthy();
    for (let i = 1; i < 5; i++) {
      const m = p.assign[i];
      expect(m).toBeTruthy();
      expect(m.string).not.toBe(bass.string);
      if (bass.finger > 0 && m.finger === bass.finger) {
        // only a barre (finger 1, same fret) may share a finger
        expect(bass.finger).toBe(1);
        expect(m.fret).toBe(bass.fret);
      }
    }
  }
});

test('locked finger is honoured', () => {
  const p = planFingering(notesOf(scale), { anchor: 1, locks: { 1: 1 } });
  expect(p.assign[1]).toEqual({ string: 5, fret: 5, finger: 1 });
  expect(p.droppedLocks).toEqual([]);
});

test('a lock that cannot be honoured is dropped and listed', () => {
  const p = planFingering(notesOf(['E2', 'A2']), { anchor: 1, locks: { 0: 3 } });
  expect(p.droppedLocks).toEqual([0]);
  expect(p.assign[0]).toEqual({ string: 6, fret: 0, finger: 0 });
});

test('printed string fixes the string', () => {
  const notes = [fnote(0, 'E4', { printedString: 2 })];
  const p = planFingering(notes, { anchor: 1 });
  expect(p.assign[0].string).toBe(2);
  expect(p.assign[0].fret).toBe(5);
});

test('printed finger counts as a lock; explicit lock overrides it', () => {
  const notes = [fnote(0, 'D3', { printedFinger: 1 })];
  expect(planFingering(notes, { anchor: 1 }).assign[0].finger).toBe(1);
  expect(planFingering(notes, { anchor: 1, locks: { 0: 2 } }).assign[0].finger).toBe(2);
});

test('note above B5 or below E2 is unplaced', () => {
  const p = planFingering(notesOf(['D2', 'C3', 'C6']), { anchor: 1 });
  expect(p.unplaced).toEqual([0, 2]);
  expect(p.assign[1]).toBeTruthy();
  expect(p.assign[0]).toBeUndefined();
});

test('7-note cluster keeps highest and lowest, inner notes unplaced', () => {
  const names = ['C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3'];
  const notes = names.map((n, i) => fnote(i, n, { onset: 0, end: 48 }));
  const p = planFingering(notes, { anchor: 1 });
  expect(p.assign[0]).toBeTruthy();
  expect(p.assign[6]).toBeTruthy();
  expect(p.unplaced.length).toBeGreaterThanOrEqual(1);
  p.unplaced.forEach(i => { expect(i).toBeGreaterThan(0); expect(i).toBeLessThan(6); });
  expect(Object.keys(p.assign).length + p.unplaced.length).toBe(7);
  const strings = Object.values(p.assign).map(a => a.string);
  expect(new Set(strings).size).toBe(strings.length);
  const fretted = Object.values(p.assign).filter(a => a.fret > 0);
  fretted.forEach(a => {
    const same = fretted.filter(b => b.finger === a.finger);
    if (same.length > 1) { expect(a.finger).toBe(1); same.forEach(b => expect(b.fret).toBe(a.fret)); }
  });
});

test('tieContinue note gets the same string/fret/finger as its start', () => {
  const notes = [fnote(0, 'G3', { end: 96, heldUntil: 192 }), fnote(1, 'A3', { onset: 48, end: 96 }),
    fnote(2, 'G3', { onset: 96, end: 192, tieContinue: true, heldUntil: 192 })];
  notes.sort((a, b) => a.onset - b.onset);
  const p = planFingering(notes, { anchor: 1 });
  expect(p.assign[2]).toEqual(p.assign[0]);
  expect(p.assign[2]).toBeTruthy();
});

test('every assignment sounds the right pitch', () => {
  const notes = notesOf(['E3', 'G#3', 'B3', 'E4', 'F#4', 'A2']);
  const p = planFingering(notes, { anchor: 5 });
  notes.forEach((n, i) => expect(OPEN[p.assign[i].string] + p.assign[i].fret).toBe(n.midi));
});

test('1600 single notes, all three options, under 1000 ms (3000 on CI)', () => {
  const pat = ['E3', 'G3', 'A3', 'C4', 'D4', 'B3', 'G3', 'F3', 'A3', 'E4', 'C4', 'D3'];
  const notes = Array.from({ length: 1600 }, (_, i) => fnote(i, pat[i % pat.length]));
  const t = Date.now();
  const opts = fingeringOptions(notes);
  const ms = Date.now() - t;
  expect(ms).toBeLessThan(SPEED_LIMIT_MS);
  expect(Object.keys(opts[0].assign).length).toBe(1600);
});

const chord = names => names.map((n, i) => fnote(i, n, { onset: 0, end: 192 }));
const shape = (p, n) => Array.from({ length: n }, (_, i) => p.assign[i]);

describe('chords: any finger, ordered, barre only with finger 1', () => {
  test('A minor open', () => {
    const p = planFingering(chord(['A2', 'E3', 'A3', 'C4']), { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    checkHand(p, chord(['A2', 'E3', 'A3', 'C4']));
    expect(shape(p, 4)).toEqual([{ string: 5, fret: 0, finger: 0 }, { string: 4, fret: 2, finger: 2 },
      { string: 3, fret: 2, finger: 3 }, { string: 2, fret: 1, finger: 1 }]);
  });
  test('E major open', () => {
    const p = planFingering(chord(['E2', 'B2', 'E3', 'G#3', 'B3', 'E4']), { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    checkHand(p, chord(['E2', 'B2', 'E3', 'G#3', 'B3', 'E4']));
    expect(shape(p, 6)).toEqual([{ string: 6, fret: 0, finger: 0 }, { string: 5, fret: 2, finger: 2 },
      { string: 4, fret: 2, finger: 3 }, { string: 3, fret: 1, finger: 1 },
      { string: 2, fret: 0, finger: 0 }, { string: 1, fret: 0, finger: 0 }]);
  });
  test('D major', () => {
    const p = planFingering(chord(['D3', 'A3', 'D4', 'F#4']), { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    expect(p.assign[1]).toEqual({ string: 3, fret: 2, finger: 1 });
    expect(p.assign[2]).toEqual({ string: 2, fret: 3, finger: 3 });
    expect(p.assign[3]).toEqual({ string: 1, fret: 2, finger: 2 });
  });
  test('F barre at fret 1', () => {
    const p = planFingering(chord(['F2', 'C3', 'F3', 'A3', 'C4', 'F4']), { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    checkHand(p, chord(['F2', 'C3', 'F3', 'A3', 'C4', 'F4']));
    expect(shape(p, 6)).toEqual([{ string: 6, fret: 1, finger: 1 }, { string: 5, fret: 3, finger: 3 },
      { string: 4, fret: 3, finger: 4 }, { string: 3, fret: 2, finger: 2 },
      { string: 2, fret: 1, finger: 1 }, { string: 1, fret: 1, finger: 1 }]);
  });
});

test('a held bass under a high melody lets go early so every melody note is placed', () => {
  const notes = [fnote(0, 'G2', { onset: 0, end: 192, heldUntil: 192 }),
    ...['G4', 'B4', 'D5', 'G5'].map((n, i) => fnote(i + 1, n, { onset: i * 48 }))];
  for (const o of fingeringOptions(notes)) {
    expect(o.unplaced).toEqual([]);
    [1, 2, 3, 4].forEach(i => expect(o.assign[i]).toBeTruthy());
    checkHand(o, notes);
  }
});

test('only the locks that cannot be kept are dropped', () => {
  const notes = chord(['C3', 'E3', 'G3']);
  const p = planFingering(notes, { anchor: 1, locks: { 0: 3, 1: 4, 2: 4 } });
  expect(p.droppedLocks).not.toContain(0);
  expect(p.droppedLocks.length).toBeGreaterThanOrEqual(1);   // E3:4 and G3:4 cannot both sit with C3:3
  expect(p.droppedLocks.length).toBeLessThan(3);
  expect(p.assign[0].finger).toBe(3);
  [1, 2].filter(i => !p.droppedLocks.includes(i)).forEach(i => expect(p.assign[i].finger).toBe(4));
});

test('G major as a barre at fret 3 never has an open string inside the barre', () => {
  const notes = chord(['G2', 'D3', 'G3', 'B3', 'D4', 'G4']);
  const opts = fingeringOptions(notes);
  expect(opts.length).toBeGreaterThan(0);
  opts.forEach(o => { expect(o.unplaced).toEqual([]); checkHand(o, notes); });
  // force the barre: lock every note to finger 1 or the barre is the only way
  const p = planFingering(notes, { anchor: 3, locks: { 0: 1, 5: 1 } });
  checkHand(p, notes);
});

test('reach: finger 1 at fret 3 and finger 3 at fret 7 is never produced', () => {
  const pat = ['G2', 'B2', 'D3', 'G3', 'D4', 'B4', 'G4', 'E4', 'C4'];
  const notes = Array.from({ length: 4 }, (_, k) => pat.slice(k, k + 4).map((n, i) => fnote(k * 4 + i, n, { onset: k * 48, end: (k + 1) * 48 }))).flat();
  fingeringOptions(notes).forEach(o => checkHand(o, notes));
});

test('1600 notes in 3-4 note chords, all three options, under 1000 ms (3000 on CI)', () => {
  const shapes = [['E3', 'B3', 'E4'], ['A2', 'E3', 'A3', 'C4'], ['D3', 'A3', 'D4', 'F#4'], ['G2', 'D3', 'G3', 'B3'],
    ['C3', 'G3', 'C4', 'E4'], ['F2', 'C3', 'F3', 'A3']];
  const notes = [];
  for (let g = 0; notes.length < 1600; g++) {
    shapes[g % shapes.length].forEach(n => { if (notes.length < 1600) notes.push(fnote(notes.length, n, { onset: g * 48, end: (g + 1) * 48 })); });
  }
  const t = Date.now();
  const opts = fingeringOptions(notes);
  expect(Date.now() - t).toBeLessThan(SPEED_LIMIT_MS);
  expect(opts.length).toBeGreaterThan(0);
});

test('search quality: options match a wide search on seeded random chord progressions', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const shapes = [['E2', 'B2', 'E3', 'G#3', 'B3', 'E4'], ['A2', 'E3', 'A3', 'C#4', 'E4'], ['C3', 'E3', 'G3', 'C4', 'E4'],
    ['D3', 'A3', 'D4', 'F#4'], ['A2', 'E3', 'A3', 'C4', 'E4'], ['G2', 'B2', 'D3', 'G3', 'B3', 'G4'],
    ['F2', 'C3', 'F3', 'A3', 'C4', 'F4'], ['B2', 'F#3', 'B3', 'D#4', 'F#4'], ['E3', 'G3', 'B3', 'E4']];
  const ANCH = { 'Open position': 1, 'Middle of the neck': 5, 'Up the neck': 9 };
  for (let k = 0; k < 20; k++) {
    const notes = [];
    for (let g = 0; g < 6; g++) {
      shapes[Math.floor(rnd() * shapes.length)].forEach(n => notes.push(fnote(notes.length, n, { onset: g * 48, end: (g + 1) * 48 })));
    }
    fingeringOptions(notes).forEach(o => {
      const wide = planFingering(notes, { anchor: ANCH[o.label], cap: 100000 });
      expect(Math.abs(o.cost - wide.cost)).toBeLessThan(0.01);
    });
  }
});

test('a release is reported with the note and the tick', () => {
  const notes = [fnote(0, 'G2', { onset: 0, end: 192, heldUntil: 192 }),
    ...['G4', 'B4', 'D5', 'G5'].map((n, i) => fnote(i + 1, n, { onset: i * 48 }))];
  const p = planFingering(notes, { anchor: 1 });
  expect(p.releases.length).toBeGreaterThan(0);
  p.releases.forEach(r => {
    expect(p.assign[r.noteIdx]).toBeTruthy();
    expect([0, 48, 96, 144]).toContain(r.at);
  });
  checkHand(p, notes);
});

describe('tuning, unisons and staying in position', () => {
  const DROP_D = [64, 59, 55, 50, 45, 38];
  test('drop D: D2 is the open low string, and labels follow the tuning', () => {
    const notes = [fnote(0, 'D2')];
    expect(planFingering(notes, { anchor: 1 }).unplaced).toEqual([0]);
    const p = planFingering(notes, { anchor: 1, tuning: DROP_D });
    expect(p.assign[0]).toEqual({ string: 6, fret: 0, finger: 0 });
    const q = planFingering([fnote(0, 'E2')], { anchor: 1, tuning: DROP_D });
    expect(q.assign[0]).toEqual({ string: 6, fret: 2, finger: 2 });
    expect(fingeringOptions(notes, { tuning: DROP_D })[0].assign[0].string).toBe(6);
  });
  test('a unison in two voices gets one position and nothing is unplaced', () => {
    const notes = [fnote(0, 'E3', { onset: 0, end: 96 }), fnote(1, 'E3', { onset: 0, end: 48 }), fnote(2, 'G3', { onset: 48, end: 96 })];
    const p = planFingering(notes, { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    expect(p.assign[0]).toBeTruthy();
    expect(p.assign[1]).toEqual(p.assign[0]);
  });
  test('a unison whose voices print different strings is played on two strings with two fingers', () => {
    const notes = [fnote(0, 'E4', { onset: 0, end: 96, printedString: 2 }), fnote(1, 'E4', { onset: 0, end: 96, printedString: 1 }), fnote(2, 'A3', { onset: 96, end: 144 })];
    const p = planFingering(notes, { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    expect(p.assign[0].string).toBe(2);
    expect(p.assign[1].string).toBe(1);
    expect(p.assign[0].finger).not.toBe(p.assign[1].finger);
    checkHand(p, notes);
    // the same printed string, or none on one voice: still one position
    const same = planFingering([fnote(0, 'F#4', { printedString: 2 }), fnote(1, 'F#4', { printedString: 2 })], { anchor: 1 });
    expect(same.assign[1]).toEqual(same.assign[0]);
    const one = planFingering([fnote(0, 'F#4', { printedString: 2 }), fnote(1, 'F#4')], { anchor: 1 });
    expect(one.assign[1]).toEqual(one.assign[0]);
  });
  test('a lock on either unison twin applies to both', () => {
    const notes = [fnote(0, 'E3', { onset: 0, end: 48 }), fnote(1, 'E3', { onset: 0, end: 48 })];
    const p = planFingering(notes, { anchor: 1, locks: { 1: 2 } });
    expect(p.assign[0].finger).toBe(2);
    expect(p.assign[1]).toEqual(p.assign[0]);
    expect(p.droppedLocks).toEqual([]);
  });
  test('an open bass under a high hand stays open', () => {
    // E4 on s2 f5 (printed) holds the hand at position 5; the A2 bass is not pulled off its open string
    const notes = ['A2', 'E4', 'E4', 'A2', 'E4', 'E4'].map((nm, i) => fnote(i, nm, { printedString: nm === 'E4' ? 2 : null }));
    const [o] = fingeringOptions(notes);
    notes.forEach((n, i) => {
      if (n.midi === 45) expect(o.assign[i]).toEqual({ string: 5, fret: 0, finger: 0 });
      else expect(o.assign[i]).toMatchObject({ string: 2, fret: 5 });
    });
  });
});

describe('fitTuningToNotes', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  const up = (tuning, k) => tuning.map(m => m + k);
  test('a normal piece keeps the tuning', () => {
    expect(fitTuningToNotes(STD, notesOf(['E3', 'G3', 'A3', 'C4']))).toEqual(STD);
    expect(fitTuningToNotes(null, notesOf(['E3']))).toEqual(STD);
  });
  test('notes written an octave up shift the tuning +12 and sit near the nut', () => {
    const notes = notesOf(['E5', 'G5', 'A5', 'C6', 'A5', 'G5', 'E5', 'C6', 'G5', 'E5']);   // C6 is above fret 19 on a standard guitar
    const fitted = fitTuningToNotes(STD, notes);
    expect(fitted).toEqual(up(STD, 12));
    const p = planFingering(notes, { anchor: 1, tuning: fitted });
    const frets = Object.values(p.assign).map(a => a.fret);
    expect(p.unplaced).toEqual([]);
    expect(frets.reduce((a, b) => a + b, 0) / frets.length).toBeLessThan(5);
  });
  test('a tuning stated an octave above the notes shifts -12 (Pharaon style)', () => {
    const notes = notesOf(['E2', 'F#2', 'G2', 'A2']);
    const E3 = up(STD, 12);
    expect(fitTuningToNotes(E3, notes)).toEqual(STD);
  });
  test('no notes keep the tuning', () => {
    expect(fitTuningToNotes(STD, [])).toEqual(STD);
  });
});

describe('impossible chords and dropped fingers', () => {
  test('an impossible chord drops as few inner notes as it can (Asturias bar 136)', () => {
    const notes = chord(['E2', 'E3', 'G3', 'B3', 'E4', 'G4', 'B4', 'E5']);
    const p = planFingering(notes, { anchor: 1 });
    expect(notes.length - p.unplaced.length).toBeGreaterThanOrEqual(6);
    expect(p.assign[0]).toBeTruthy();   // the lowest and the highest note stay
    expect(p.assign[7]).toBeTruthy();
    checkHand(p, notes);
  });
  test('an unusable printed finger is reported apart from a user lock', () => {
    const printed = [fnote(0, 'E2', { printedFinger: 2 })];   // open string only: finger 2 on fret 0 is impossible
    const p = planFingering(printed, { anchor: 1 });
    expect(p.droppedLocks).toEqual([]);
    expect(p.droppedPrinted).toEqual([0]);
    const q = planFingering([fnote(0, 'E2')], { anchor: 1, locks: { 0: 2 } });
    expect(q.droppedLocks).toEqual([0]);
    expect(q.droppedPrinted).toEqual([]);
  });
});

describe('fitTuningToNotes octave tie-break', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  test('a tie goes to the shift the part implies with octave-change -1', () => {
    const notes = notesOf(['E4', 'G4', 'A4', 'B4']);   // playable at shift 0, +12 and (almost) -12: no difference in misses
    expect(fitTuningToNotes(STD, notes)).toEqual(STD);
    expect(fitTuningToNotes(STD, notes, -1)).toEqual(STD.map(m => m + 12));
  });
  test('the notes still win over the implied shift', () => {
    expect(fitTuningToNotes(STD, notesOf(['E2', 'A2', 'E3']), -1)).toEqual(STD);
  });
});

describe('phrase locks', () => {
  // A over a chord: the low A rings under a repeated E4 on every beat.
  const tremolo = () => {
    const out = [];
    for (let i = 0; i < 4; i++) {
      out.push(fnote(out.length, 'A2', { onset: i * 48, end: (i + 1) * 48 }));
      out.push(fnote(out.length, 'E4', { onset: i * 48, end: (i + 1) * 48 }));
    }
    return out;
  };
  test('a string-2 lock puts the repeated melody note at s2 f5, the bass stays open', () => {
    const notes = tremolo();
    const free = planFingering(notes, { anchor: 1 });
    expect(free.assign[1]).toMatchObject({ string: 1, fret: 0 });
    const p = planFingering(notes, { anchor: 1, phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 7, string: 2 }] });
    for (let i = 0; i < 4; i++) {
      expect(p.assign[i * 2 + 1]).toMatchObject({ string: 2, fret: 5 });
      expect(p.assign[i * 2]).toMatchObject({ string: 5, fret: 0 });
    }
    expect(p.phraseMisfits).toEqual([]);
    expect(free.phraseMisfits).toEqual([]);
    checkHand(p, notes);
  });
  test('a position-7 lock keeps the fretted notes at frets 6-11 with finger 1 at 7', () => {
    const notes = notesOf(['D4', 'F4', 'G4', 'A4']);
    const p = planFingering(notes, { anchor: 1, phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 3, position: 7 }] });
    notes.forEach(n => { const a = p.assign[n.noteIdx]; if (a.fret > 0) { expect(a.fret).toBeGreaterThanOrEqual(6); expect(a.fret).toBeLessThanOrEqual(11); } });
    expect(p.assign[0]).toMatchObject({ fret: 7, finger: 1 });
    expect(p.phraseMisfits).toEqual([]);
    checkHand(p, notes);
  });
  test('a note that cannot obey the lock is a misfit and is planned normally', () => {
    const notes = notesOf(['E4', 'E4', 'E4']);
    const p = planFingering(notes, { anchor: 1, phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 2, string: 6 }] });
    expect(p.phraseMisfits).toEqual([0, 1, 2]);
    expect(p.assign[1]).toMatchObject({ string: 1, fret: 0 });
  });
  test('a bass note between the melody notes is left free and is not a misfit', () => {
    const notes = notesOf(['E4', 'E4', 'E4', 'G3', 'E4', 'E4']);
    const p = planFingering(notes, { anchor: 1, phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 5, string: 2 }] });
    expect(p.phraseMisfits).toEqual([]);
    expect(p.assign[3]).toMatchObject({ string: 3, fret: 0 });
    expect(p.assign[4]).toMatchObject({ string: 2, fret: 5 });
  });
  test('a finger lock wins over a phrase lock and is not a misfit', () => {
    const notes = notesOf(['E4', 'E4', 'E4']);
    const p = planFingering(notes, { anchor: 1, locks: { 1: 0 }, phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 2, string: 2 }] });
    expect(p.assign[1]).toMatchObject({ string: 1, fret: 0, finger: 0 });
    expect(p.assign[0]).toMatchObject({ string: 2, fret: 5 });
    expect(p.phraseMisfits).toEqual([]);
  });
  test('no phrase locks: the plan is the same and reports no misfits', () => {
    const notes = notesOf(scale);
    const p = planFingering(notes, { anchor: 1 });
    expect(p.phraseMisfits).toEqual([]);
    expect(p.assign).toEqual(planFingering(notes, { anchor: 1, phraseLocks: [] }).assign);
  });
  test('a newer lock over the same notes wins', () => {
    const notes = tremolo();
    const p = planFingering(notes, { anchor: 1, phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 7, string: 2 }, { fromNoteIdx: 0, toNoteIdx: 7, string: 1 }] });
    expect(p.assign[1]).toMatchObject({ string: 1, fret: 0 });
  });
});

describe('suggestPhraseLocks', () => {
  const bars = () => {
    const names = ['E4', 'G4', 'B4', 'G4', 'E4', 'G4', 'B4', 'G4', 'C5', 'B4', 'A4', 'G4', 'E4', 'D4', 'E4', 'G4'];
    return notesOf(names);
  };
  test('As planned now is first, entries are distinct, at most 5', () => {
    const notes = bars();
    const s = suggestPhraseLocks(notes, { fromNoteIdx: 4, toNoteIdx: 11 });
    expect(s.length).toBeGreaterThan(1);
    expect(s.length).toBeLessThanOrEqual(5);
    expect(s[0].label).toMatch(/^As planned now \(.*\) · effort \d+/);
    expect(s[0].string).toBeUndefined();
    s.slice(1).forEach(x => {
      expect(x.label).toMatch(/^(String [1-6] · around fret \d+|Position \d+) · effort \d+ · (all notes fit|\d+ notes don't fit)$/);
      expect(typeof x.effort).toBe('number');
    });
    expect(new Set(s.map(x => x.label)).size).toBe(s.length);
    const strs = s.filter(x => x.string != null), poss = s.filter(x => x.position != null);
    expect(strs.length).toBeLessThanOrEqual(2);
    expect(poss.length).toBeLessThanOrEqual(2);
    expect(s.map(x => x.string != null ? 1 : x.position != null ? 2 : 0)).toEqual([...s.map(x => x.string != null ? 1 : x.position != null ? 2 : 0)].sort());
    for (const grp of [strs, poss]) for (let i = 1; i < grp.length; i++) expect(grp[i].effort).toBeGreaterThanOrEqual(grp[i - 1].effort);
  });
  test('two bars take under 300 ms', () => {
    const notes = bars();
    const t0 = Date.now();
    suggestPhraseLocks(notes, { fromNoteIdx: 4, toNoteIdx: 11 });
    expect(Date.now() - t0).toBeLessThan(300);
  });
  test('choices that sound the same are listed once, and String 2 is offered for E4 G4 repeated', () => {
    const notes = notesOf(Array.from({ length: 12 }, (_, i) => (i % 2 ? 'G4' : 'E4')));
    const s = suggestPhraseLocks(notes, { fromNoteIdx: 0, toNoteIdx: 3 });
    expect(s.some(x => x.string === 2)).toBe(true);
    const keys = s.map(x => JSON.stringify(x.places));
    expect(new Set(keys).size).toBe(keys.length);
  });
  test('efforts compare: a lock that gives the current plan has the effort of As planned now', () => {
    const notes = notesOf(Array.from({ length: 12 }, (_, i) => (i % 2 ? 'G4' : 'E4')));
    const free = suggestPhraseLocks(notes, { fromNoteIdx: 4, toNoteIdx: 7 });
    const s2 = free.find(x => x.string === 2);
    const locked = planFingering(notes, { phraseLocks: [{ fromNoteIdx: 4, toNoteIdx: 7, string: 2 }] });
    const again = suggestPhraseLocks(notes, { fromNoteIdx: 4, toNoteIdx: 7, assign: locked.assign });
    expect(again[0].effort).toBe(s2.effort);
    expect(again.filter(x => x.active)).toEqual([]);
  });
  test('the lock active on the selection is listed and marked active', () => {
    const notes = notesOf(Array.from({ length: 12 }, (_, i) => (i % 2 ? 'G4' : 'E4')));
    const pl = [{ fromNoteIdx: 4, toNoteIdx: 7, string: 2 }];
    const locked = planFingering(notes, { phraseLocks: pl });
    const s = suggestPhraseLocks(notes, { fromNoteIdx: 4, toNoteIdx: 7, phraseLocks: pl, assign: locked.assign });
    expect(s.filter(x => x.active).map(x => x.string)).toEqual([2]);
    expect(s[0].label).toMatch(/^No lock \(/);
    expect(s[0].noLock).toBe(true);
    expect(s.filter(x => /^As planned now/.test(x.label))).toEqual([]);
  });
});

describe('melody of a selection', () => {
  test('two voices: only the melody voice is locked to the string, the bass voice stays free', () => {
    const notes = [];
    for (let i = 0; i < 4; i++) {
      notes.push(fnote(notes.length, 'G3', { onset: i * 96, end: i * 96 + 96, voice: '2' }));
      notes.push(fnote(notes.length, 'E4', { onset: i * 96, end: i * 96 + 48, voice: '1' }));
      notes.push(fnote(notes.length, 'E4', { onset: i * 96 + 48, end: i * 96 + 96, voice: '1' }));
    }
    expect([...melodyOf(notes, 0, 11)].sort((a, b) => a - b)).toEqual([1, 2, 4, 5, 7, 8, 10, 11]);
    const p = planFingering(notes, { phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 11, string: 2 }] });
    expect(p.phraseMisfits).toEqual([]);
    notes.filter(n => n.voice === '1').forEach(n => expect(p.assign[n.noteIdx]).toMatchObject({ string: 2, fret: 5 }));
    notes.filter(n => n.voice === '2').forEach(n => expect(p.assign[n.noteIdx]).toMatchObject({ string: 3, fret: 0 }));
  });
  test('sixths in voice 1: a string-2 lock holds the upper notes only, no misfits', () => {
    const notes = [];
    for (let i = 0; i < 4; i++) {
      notes.push(fnote(notes.length, 'G4', { onset: i * 48, end: i * 48 + 48, voice: '1' }));   // upper note
      notes.push(fnote(notes.length, 'E4', { onset: i * 48, end: i * 48 + 48, voice: '1' }));   // lower note of the sixth... a third below
      notes.push(fnote(notes.length, 'C3', { onset: i * 48, end: i * 48 + 48, voice: '2' }));
    }
    expect([...melodyOf(notes, 0, 11)].sort((a, b) => a - b)).toEqual([0, 3, 6, 9]);
    const p = planFingering(notes, { phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 11, string: 2 }] });
    expect(p.phraseMisfits).toEqual([]);
    [0, 3, 6, 9].forEach(i => expect(p.assign[i].string).toBe(2));
    [1, 4, 7, 10].forEach(i => expect(p.assign[i].string).not.toBe(2));
  });
  test('a note of another voice that sounds above the melody voice counts as melody', () => {
    const notes = [fnote(0, 'E4', { voice: '1', onset: 0, end: 96 }), fnote(1, 'B4', { voice: '2', onset: 48, end: 96 }), fnote(2, 'C3', { voice: '2', onset: 0, end: 48 }), fnote(3, 'C3', { voice: '2', onset: 96, end: 144 }), fnote(4, 'E4', { voice: '1', onset: 96, end: 144 })];
    expect([...melodyOf(notes, 0, 4)].sort()).toEqual([0, 1, 4]);
  });
  test('one voice: a stepwise dip below the median stays melody, a bass leap does not', () => {
    const notes = notesOf(['E5', 'F5', 'G5', 'F5', 'E5', 'D5', 'A4', 'G4', 'C5', 'E5']);
    expect([...melodyOf(notes, 0, 9)].length).toBe(10);
    const p = planFingering(notes, { phraseLocks: [{ fromNoteIdx: 0, toNoteIdx: 9, string: 2 }] });
    [6, 7].forEach(i => { expect(p.assign[i].string === 2 || p.phraseMisfits.includes(i)).toBe(true); });
    expect(p.assign[6]).toMatchObject({ string: 2, fret: 10 });
    const trem = notesOf(['G3', 'E4', 'E4', 'E4', 'G3', 'E4']);
    expect([...melodyOf(trem, 0, 5)].sort()).toEqual([1, 2, 3, 5]);
  });
});

describe('stretch is measured on the neck, small barres are cheap', () => {
  const fingersOf = (p, n) => shape(p, n).map(a => a.finger);
  // no finger sits two or more frets above the finger next to it
  const noWideNeighbours = (as) => {
    const fr = as.filter(a => a.fret > 0);
    for (const a of fr) for (const b of fr) if (b.finger - a.finger === 1) expect(b.fret - a.fret).toBeLessThan(2);
  };
  test('Sor op. 6 no. 10, bar 55 last beat (C3 G3 A#3 E4): the ring is not stretched a whole tone above the middle finger', () => {
    const notes = chord(['C3', 'G3', 'A#3', 'E4']);
    const p = planFingering(notes, { anchor: 1 });
    expect(p.unplaced).toEqual([]);
    checkHand(p, notes);
    expect(shape(p, 4)).toEqual([{ string: 5, fret: 3, finger: 1 }, { string: 4, fret: 5, finger: 4 },
      { string: 3, fret: 3, finger: 2 }, { string: 1, fret: 0, finger: 0 }]);
  });
  test('the whole of bar 55: no chord has neighbouring fingers two frets apart', () => {
    const beats = [[0, ['C3', 'E3', 'A#3', 'G4']], [48, ['C3']], [72, ['F3', 'A3', 'F4']], [96, ['C3', 'G3', 'A#3', 'E4']]];
    let i = 0;
    const notes = beats.flatMap(([onset, names], b) => names.map(n => fnote(i++, n, { onset, end: b + 1 < beats.length ? beats[b + 1][0] : 144 })));
    for (const o of fingeringOptions(notes)) {
      expect(o.unplaced).toEqual([]);
      checkHand(o, notes);
      beats.forEach(([onset]) => noWideNeighbours(notes.filter(n => n.onset === onset).map(n => o.assign[n.noteIdx])));
    }
  });
  test('the small barre for that chord (1-3-1-4) costs less than ring above middle (1-3-2-0)', () => {
    const on = (strings, fingers) => planFingering(chord(['C3', 'G3', 'A#3', 'E4']).map((n, k) => ({ ...n, printedString: strings[k] })),
      { anchor: 1, locks: Object.fromEntries(fingers.map((f, k) => [k, f])) });
    const barre = on([5, 4, 3, 2], [1, 3, 1, 4]);
    const wide = on([5, 4, 3, 1], [1, 3, 2, 0]);
    expect(barre.droppedLocks).toEqual([]);
    expect(wide.droppedLocks).toEqual([]);
    expect(barre.cost).toBeLessThan(wide.cost);
  });
  // middle and ring a whole tone apart on strings 3 and 4
  const wholeTone = (low, high) => planFingering([fnote(0, low, { onset: 0, end: 192, printedString: 4 }), fnote(1, high, { onset: 0, end: 192, printedString: 3 })],
    { anchor: 1, locks: { 0: 3, 1: 2 } });
  test('two neighbouring fingers two frets apart cost more near the nut than at fret 12', () => {
    const low = wholeTone('G3', 'A#3');    // frets 5 and 3
    const high = wholeTone('E4', 'G4');    // frets 14 and 12
    expect(fingersOf(low, 2)).toEqual([3, 2]);
    expect(fingersOf(high, 2)).toEqual([3, 2]);
    expect(low.assign[0].fret - low.assign[1].fret).toBe(2);
    expect(high.assign[0].fret - high.assign[1].fret).toBe(2);
    expect(low.cost).toBeGreaterThan(high.cost + 1.5);
  });
  test('one finger per fret costs no stretch anywhere', () => {
    const at = (names) => planFingering(names.map((n, i) => fnote(i, n, { onset: 0, end: 192, printedString: 4 - i })), { anchor: 1, locks: { 0: 1, 1: 2, 2: 3 } });
    const nut = at(['D#3', 'A3', 'D4']);     // frets 1, 2, 3 on strings 4, 3, 2
    const mid = at(['A3', 'D#4', 'G#4']);    // frets 7, 8, 9
    expect(nut.cost).toBeCloseTo(mid.cost, 5);
  });
  test('a two-note index barre costs 1 on top of pressing its two notes', () => {
    const barre = planFingering(chord(['C3', 'A#3']).map((n, i) => ({ ...n, printedString: [5, 3][i] })), { anchor: 1, locks: { 0: 1, 1: 1 } });
    expect(shape(barre, 2)).toEqual([{ string: 5, fret: 3, finger: 1 }, { string: 3, fret: 3, finger: 1 }]);
    expect(barre.cost).toBeCloseTo(0.3 + 0.3 + 1, 5);
  });
  // strings and fingers are fixed, so the cost is the cost of exactly this shape
  const fixed = (specs) => planFingering(specs.map(([name, string, , onset = 0, end = 192], i) => fnote(i, name, { onset, end, heldUntil: end, printedString: string })),
    { anchor: 3, locks: Object.fromEntries(specs.map(([, , finger], i) => [i, finger])) });
  test('a shape finished while its first notes are held costs the same as the shape pressed at once', () => {
    // index on string 5 fret 3, ring on string 4 fret 5, middle on string 3 fret 3: the middle-ring stretch
    const atOnce = fixed([['C3', 5, 1], ['G3', 4, 3], ['A#3', 3, 2]]);
    const oneByOne = fixed([['C3', 5, 1, 0, 192], ['G3', 4, 3, 0, 192], ['A#3', 3, 2, 96, 192]]);
    expect(oneByOne.droppedLocks).toEqual([]);
    expect(oneByOne.releases || []).toEqual([]);
    expect(oneByOne.cost).toBeCloseTo(atOnce.cost, 5);
    // a note on another string while the stretched shape is held adds only its own cost
    const plusOpen = fixed([['C3', 5, 1, 0, 192], ['G3', 4, 3, 0, 192], ['A#3', 3, 2, 0, 192], ['E4', 1, 0, 96, 192]]);
    expect(plusOpen.cost).toBeCloseTo(atOnce.cost, 5);
  });
  test('a third note added to a held barre costs the same as the barre pressed at once', () => {
    // index across strings 5, 3 and 2 at fret 3
    const atOnce = fixed([['C3', 5, 1], ['A#3', 3, 1], ['D4', 2, 1]]);
    const oneByOne = fixed([['C3', 5, 1, 0, 192], ['A#3', 3, 1, 0, 192], ['D4', 2, 1, 96, 192]]);
    expect(oneByOne.droppedLocks).toEqual([]);
    expect(oneByOne.releases || []).toEqual([]);
    expect(atOnce.cost).toBeCloseTo(0.9 + 1 + 0.75, 5);
    expect(oneByOne.cost).toBeCloseTo(atOnce.cost, 5);
  });
  test('the same barre chord played again and again costs the same each time: the index has not jumped', () => {
    const names = ['F3', 'A3', 'C4', 'F4'];   // xx3211
    const times = (k) => planFingering(Array.from({ length: k }, (_, r) => names.map((n, i) => fnote(r * 4 + i, n, { onset: r * 48, end: (r + 1) * 48, printedString: 4 - i }))).flat(),
      { anchor: 1, locks: Object.fromEntries(Array.from({ length: k }, (_, r) => [3, 2, 1, 1].map((f, i) => [r * 4 + i, f])).flat()) });
    const once = times(1), twice = times(2), thrice = times(3);
    expect(thrice.droppedLocks).toEqual([]);
    expect(thrice.cost - twice.cost).toBeCloseTo(twice.cost - once.cost, 5);
    expect(twice.cost).toBeCloseTo(2 * once.cost, 5);
  });
  test('a finger that moves to a string its barre did not cover has jumped', () => {
    // index barre on strings 2 and 1 at fret 1, then the index alone: on string 1 (covered), or on string 3 (not covered)
    const then = (name, string) => planFingering([fnote(0, 'C4', { onset: 0, end: 48, printedString: 2 }), fnote(1, 'F4', { onset: 0, end: 48, printedString: 1 }),
      fnote(2, name, { onset: 48, end: 96, printedString: string })], { anchor: 1, locks: { 0: 1, 1: 1, 2: 1 } });
    const covered = then('F4', 1), away = then('G#3', 3);
    expect(covered.droppedLocks).toEqual([]);
    expect(away.droppedLocks).toEqual([]);
    expect(away.cost - covered.cost).toBeCloseTo(1, 5);
  });
  test('an open string on the thick side of a barre is free; on the thin side it costs 2', () => {
    const barre = fixed([['C3', 5, 1], ['A#3', 3, 1]]);
    expect(fixed([['E2', 6, 0], ['C3', 5, 1], ['A#3', 3, 1]]).cost).toBeCloseTo(barre.cost, 5);
    expect(fixed([['C3', 5, 1], ['A#3', 3, 1], ['E4', 1, 0]]).cost).toBeCloseTo(barre.cost + 2, 5);
  });
  test('an open string never sounds inside a barre that is already held', () => {
    // the barre on strings 5 and 3 is held; D3 can only be the open string 4, which lies inside it
    const notes = [fnote(0, 'C3', { onset: 0, end: 192, heldUntil: 192, printedString: 5 }), fnote(1, 'A#3', { onset: 0, end: 192, heldUntil: 192, printedString: 3 }),
      fnote(2, 'D3', { onset: 96, end: 192, heldUntil: 192, printedString: 4 })];
    const p = planFingering(notes, { anchor: 1, locks: { 0: 1, 1: 1 } });
    checkHand(p, notes);
    const open = p.assign[2] && p.assign[2].fret === 0;
    const barreHeld = !(p.releases || []).length && p.assign[0].finger === 1 && p.assign[1].finger === 1;
    expect(open && barreHeld).toBe(false);
  });
  test('an open string on the thin side of a barre is avoided when the note can be fretted', () => {
    const notes = chord(['C3', 'A#3', 'E4']).map((n, i) => ({ ...n, printedString: [5, 3, null][i] }));
    const p = planFingering(notes, { anchor: 1, locks: { 0: 1, 1: 1 } });
    expect(p.assign[2]).toMatchObject({ string: 2, fret: 5 });
  });
});

// Sor op. 6 No. 10, bars 47-61 (3/4), as "midi.onset.length" in eighths of a beat. Bar 47 beat 1 is
// C#3-A3-E4-G4 with the A a half note; on the "and" of beat 2 come D4 and F4. In second position (C#
// finger 3, A finger 1, E finger 4, G finger 2) the F needs finger 1, so the A is lifted an eighth early.
describe('the plan that may lift held notes early', () => {
  const SOR_47_61 = '49.0.4 57.0.8 64.0.6 67.0.6 45.4.8 62.6.2 65.6.2 57.8.4 61.8.4 64.8.4 50.12.8 62.12.4 65.12.4 57.16.4 '
    + '62.16.4 65.16.4 48.20.4 56.20.4 62.20.4 65.20.4 55.24.8 62.24.6 65.24.6 60.30.2 64.30.2 55.32.4 59.32.4 62.32.4 '
    + '48.36.4 60.36.4 64.36.4 55.38.2 48.40.4 57.40.2 65.40.2 55.42.2 64.42.2 48.44.4 53.44.2 62.44.2 52.46.2 60.46.2 '
    + '48.48.8 60.48.6 64.48.6 55.50.2 60.52.2 59.54.2 65.54.2 48.56.2 67.56.4 48.58.2 53.60.3 57.60.3 65.60.3 69.60.3 '
    + '53.63.1 57.63.1 62.63.1 65.63.1 55.64.4 60.64.4 64.64.4 43.68.4 53.68.4 59.68.4 62.68.4 64.68.0 48.72.4 52.72.8 '
    + '55.72.8 60.72.8 48.76.4 48.80.4 49.84.12 53.84.12 58.84.12 67.84.4 67.88.4 67.92.4 48.96.4 52.96.6 58.96.6 67.96.6 '
    + '48.100.2 53.102.2 57.102.2 65.102.2 48.104.4 55.104.4 58.104.4 64.104.4 48.108.4 53.108.4 57.108.4 65.108.4 65.112.4 65.116.4 '
    + '48.120.4 56.120.4 62.120.6 65.120.6 47.124.2 55.124.8 48.126.2 64.126.2 50.128.4 62.128.4 44.132.4 59.132.4 62.132.4 64.132.4 '
    + '45.136.8 57.136.4 60.136.2 65.136.2 64.138.2 59.140.2 62.140.2 57.142.2 60.142.2 43.144.6 58.144.6 61.144.6 64.144.6 41.150.2 '
    + '57.150.2 62.150.2 65.150.2 40.152.4 55.152.4 64.152.4 67.152.4 41.156.4 53.156.3 62.156.3 69.156.3 57.159.1 62.159.1 65.159.1 '
    + '43.160.4 55.160.4 60.160.4 64.160.4 40.164.4 53.164.4 59.164.4 62.164.4 48.168.8 52.168.8 55.168.8 60.168.8';
  const bars = SOR_47_61.split(' ').map((t, i) => {
    const [midi, onset, len] = t.split('.').map(Number);
    return { ...fnote(i, 'C4'), midi, onset: onset * 12, end: (onset + len) * 12, grace: len === 0 };
  });
  const LIFT = /lift/i;

  test('is the last Fingering choice, after the plans that hold every note', () => {
    const opts = fingeringOptions(bars);
    const lift = opts[opts.length - 1];
    expect(lift.label).toBe('Easier, lifts notes early');
    expect(lift.lift).toBe(true);
    expect(lift.releases.length).toBeGreaterThan(0);
    const held = opts.slice(0, -1);
    held.forEach(o => { expect(o.label).not.toMatch(LIFT); expect(o.releases).toEqual([]); });
    expect(held.map(o => o.cost)).toEqual(held.map(o => o.cost).sort((x, y) => x - y));
    expect(lift.cost).toBeLessThan(opts[0].cost);
    const plain = bars.filter(n => !n.grace);   // checkHand reads an onset as one chord; a grace note comes before its beat
    opts.forEach(o => checkHand(o, plain));
  });
  test('bar 47 takes second position and lifts the A when the F needs its finger, not before', () => {
    const opts = fingeringOptions(bars);
    const lift = opts[opts.length - 1];
    expect([0, 1, 2, 3].map(i => lift.assign[i])).toEqual([{ string: 5, fret: 4, finger: 3 }, { string: 3, fret: 2, finger: 1 },
      { string: 2, fret: 5, finger: 4 }, { string: 1, fret: 3, finger: 2 }]);
    expect(lift.releases[0]).toEqual({ noteIdx: 1, at: 72 });   // the D and F start at 72; the A is written to 96
    expect(opts[0].assign[1]).toEqual({ string: 4, fret: 7, finger: 3 });   // the plan that holds the A stretches for it
  });
  const tiny = rows => rows.map(([midi, onset, end], i) => ({ ...fnote(i, 'C4'), midi, onset: onset * 12, end: end * 12 }));
  test('keeps its name when a lock changes how many notes it lifts, so the choice can stay selected', () => {
    const counts = new Set();
    for (const locks of [{}, { 4: 0 }, { 10: 2 }, { 20: 0 }]) {
      const opts = fingeringOptions(bars, { locks });
      const lift = opts[opts.length - 1];
      if (!lift.lift) continue;
      expect(lift.label).toBe('Easier, lifts notes early');
      counts.add(lift.releases.length);
    }
    expect(counts.size).toBeGreaterThan(0);
  });
  test('the plans that hold every note are the same with or without it, also where they must lift a note', () => {
    const notes = tiny([[70, 0, 3], [60, 0, 3], [64, 1, 3], [54, 1, 2], [46, 2, 3], [54, 2, 4]]);
    const opts = fingeringOptions(notes);
    const held = opts.filter(o => !o.lift);
    expect(held.map(o => o.label)).toEqual(['Middle of the neck', 'Open position']);
    expect(held[0]).toEqual({ ...planFingering(notes, { anchor: 5 }), label: 'Middle of the neck' });
    expect(held[1]).toEqual({ ...planFingering(notes, { anchor: 1 }), label: 'Open position' });
    expect(held.map(o => o.releases.map(r => r.noteIdx))).toEqual([[2], [0]]);   // each had to lift one note
    expect(held.map(o => o.assign[4].finger)).toEqual([3, 4]);
    expect(opts[opts.length - 1].lift).toBe(true);
  });
  test('is offered when it is cheaper, also when it lifts fewer notes than the plan that had to lift some', () => {
    const notes = tiny([[55, 0, 1], [57, 0, 3], [71, 1, 3], [67, 1, 4], [74, 1, 4], [48, 2, 3]]);
    const opts = fingeringOptions(notes);
    const lift = opts[opts.length - 1];
    expect(lift.lift).toBe(true);
    expect(lift.cost).toBeLessThan(opts[0].cost);
    expect(lift.releases.length).toBeLessThan(opts[0].releases.length);
  });
  test('is not offered when lifting a note makes nothing easier', () => {
    const scale = notesOf(['C4', 'D4', 'E4', 'F4', 'G4']);
    fingeringOptions(scale).forEach(o => expect(o.label).not.toMatch(LIFT));
  });
});
