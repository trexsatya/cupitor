// public/music-chords.test.js
import { matchingChords, guessChordsForMeasure, guessChords, guessChordAreas, chordDisplayName, chordOccurrenceNotes,
  stackInfo, rankMatches, bestChords, bestChordsCompleting, verticalStacks, stackChord, verticalChords } from './music-chords.js';

test('diminished and flat-nine chords recognize the score’s enharmonic spellings', () => {
  const notes = ['F', 'D', 'Ab', 'B', 'E'].map((name, left) => ({ name, left }));
  expect(matchingChords(notes).map(c => c.name)).toEqual(expect.arrayContaining(['Fdim7', 'E7b9']));
  expect(chordOccurrenceNotes(notes, 'Fdim7').map(n => n.name)).toEqual(['F', 'D', 'Ab', 'B']);
  expect(chordOccurrenceNotes(notes, 'E7b9')).toHaveLength(5);
});

test('equivalent chord names prefer the spelling actually written in the score', () => {
  expect(stackChord(['F#', 'A#', 'D'].map((name, i) => ({ name, left: 0, midi: [54, 58, 62][i] }))).name).toBe('F#aug');
  expect(stackChord(['Eb', 'G', 'Bb'].map((name, i) => ({ name, left: 0, midi: [51, 55, 58][i] }))).name).toBe('Ebmaj');
});

// Notes printed vertically (sharing a beat) are the harmony the score states outright — those chords
// must always be reported, never lost to a melodic guess or a display cap.
describe('vertical (same-beat) chords', () => {
  const DICT = { Cmaj: { notes: ['C', 'E', 'G'] }, Gmaj: { notes: ['G', 'B', 'D'] },
    Cmaj7: { notes: ['C', 'E', 'G', 'B'] }, Em: { notes: ['E', 'G', 'B'] } };
  const col = (names, left, baseMidi = 60) => names.map((name, i) => ({ name, left, midi: baseMidi + i * 4 }));

  test('every beat that spells a chord is listed, in playing order', () => {
    const notes = [...col(['C', 'E', 'G'], 0), ...col(['G', 'B', 'D'], 10, 55)];
    expect(verticalChords(notes, DICT).map((c) => c.name)).toEqual(['Cmaj', 'Gmaj']);
  });
  test('the chord that explains the WHOLE column wins (C-E-G-B is Cmaj7, not Cmaj + a stray B)', () => {
    expect(stackChord(col(['C', 'E', 'G', 'B'], 0), DICT).name).toBe('Cmaj7');
  });
  test('a repeated chord collapses to one entry; a real change keeps both', () => {
    const repeated = [...col(['C', 'E', 'G'], 0), ...col(['C', 'E', 'G'], 10)];
    expect(verticalChords(repeated, DICT).map((c) => c.name)).toEqual(['Cmaj']);
    const changing = [...col(['C', 'E', 'G'], 0), ...col(['G', 'B', 'D'], 10, 55), ...col(['C', 'E', 'G'], 20)];
    expect(verticalChords(changing, DICT).map((c) => c.name)).toEqual(['Cmaj', 'Gmaj', 'Cmaj']);
  });
  test('same beat, different x still counts as one chord (VexFlow offsets cluster noteheads)', () => {
    // onsetBeats says these three sound together even though their drawn x differs.
    const notes = [{ name: 'C', left: 0, midi: 60, onsetBeats: 4 }, { name: 'E', left: 7, midi: 64, onsetBeats: 4 },
      { name: 'G', left: 3, midi: 67, onsetBeats: 4 }];
    expect(verticalStacks(notes).length).toBe(1);
    expect(verticalChords(notes, DICT).map((c) => c.name)).toEqual(['Cmaj']);
  });
  // Sor op. 6 No. 10, bar 50: C and E sound on beat 1 over a low C, the G follows an eighth later, and
  // beat 2 stacks C-A-F.
  describe('a stack finished by the notes that follow it (tails)', () => {
    const D = { ...DICT, Fmaj: { notes: ['F', 'A', 'C'] }, Amin: { notes: ['A', 'C', 'E'] } };
    const n = (name, midi, onsetBeats) => ({ name, midi, onsetBeats, left: onsetBeats * 20 });
    const beat1 = [n('C', 48, 0), n('C', 60, 0), n('E', 64, 0)];
    const beat2 = [n('C', 48, 1), n('A', 57, 1), n('F', 65, 1)];
    const rest = [n('E', 64, 1.5), n('G', 55, 1.5), n('D', 62, 2), n('F', 53, 2), n('C', 48, 2), n('C', 60, 2.5), n('E', 52, 2.5)];
    const bar50 = [...beat1, n('G', 55, 0.5), ...beat2, ...rest];

    test('the stack and its tail name the chord where the stack sounds', () => {
      const found = verticalChords(bar50, D, { tails: true });
      expect(found.map((c) => c.name)).toEqual(['Cmaj', 'Fmaj']);
      expect(found[0].onset).toBe(0);
      expect(verticalChords(bar50, D).map((c) => c.name)).toEqual(['Fmaj']);   // off unless asked for
    });
    test('a note after the next stack, or after the beat, is not part of the tail', () => {
      expect(verticalChords([...beat1, ...beat2, n('G', 55, 1.5)], D, { tails: true }).map((c) => c.name)).toEqual(['Fmaj']);
      expect(verticalChords([...beat1, n('G', 55, 1.5)], D, { tails: true })).toEqual([]);
    });
    test('the chord must be rooted on the lowest note of the stack (C-E then A is not A minor)', () => {
      expect(verticalChords([...beat1, n('A', 57, 0.5)], D, { tails: true })).toEqual([]);
    });
    // Sor op. 6 No. 12, bar 16: D# and F# on the beat, then B, then a passing A# on the next beat.
    test('a tail note that is not in the chord, or that starts on the next beat, finishes nothing', () => {
      const Dm = { ...D, 'D#min': { notes: ['D#', 'F#', 'A#'] } };
      const stack = [n('D#', 51, 0), n('F#', 66, 0)];
      expect(verticalChords([...stack, n('A#', 58, 1)], Dm, { tails: true })).toEqual([]);
      expect(verticalChords([...stack, n('B', 59, 0.5), n('A#', 58, 0.75)], Dm, { tails: true })).toEqual([]);
      expect(verticalChords([...stack, n('A#', 58, 0.5)], Dm, { tails: true }).map((c) => c.name)).toEqual(['D#min']);
    });
    // These use the full chord dictionary, which also holds 6, +9 and sus4 chords.
    describe('with the full chord dictionary', () => {
      const G = [n('G', 55, 1), n('B', 59, 1), n('D', 62, 1)];   // a printed chord on beat 2
      const names = (notes) => verticalChords(notes, undefined, { tails: true }).map((c) => c.name);
      test('bar 50 reads C then F', () => {
        expect(names(bar50)).toEqual(['Cmaj', 'Fmaj']);
      });
      test('a passing note in the tail does not turn the chord into a 6 or an added 9', () => {
        expect(names([n('C', 48, 0), n('E', 64, 0), n('D', 62, 0.25), n('G', 67, 0.5), ...G])).toEqual(['Gmaj']);
        expect(names([n('C', 48, 0), n('E', 64, 0), n('G', 67, 0.25), n('A', 69, 0.5), ...G])).toEqual(['Gmaj']);
      });
      test('a bare fifth with a fourth after it is not named (no third sounds)', () => {
        expect(names([n('C', 48, 0), n('G', 55, 0), n('F', 65, 0.5), ...G])).toEqual(['Gmaj']);
      });
      test('two voices on the same pitch are not a stack', () => {
        expect(names([n('A', 57, 0), n('A', 57, 0), n('C', 60, 0.25), n('E', 64, 0.5), ...G])).toEqual(['Gmaj']);
      });
      test('a lower note still held under the stack is the real bass, so the stack is not named from its own lowest note', () => {
        const held = { ...n('G', 43, 0), durBeats: 3 };
        const top = [n('G', 55, 0), n('B', 59, 0), n('D', 62, 0)];
        expect(names([held, ...top, n('B', 59, 1), n('D', 62, 1), n('F', 65, 1.5)])).toEqual(['Gmaj']);
      });
      test('a note held over the stack from above counts too (G held over B-D then F is not B diminished)', () => {
        const held = { ...n('G', 67, 0), durBeats: 3 };
        const top = [n('G', 55, 2), n('B', 59, 2), n('D', 62, 2)];
        expect(names([held, n('B', 59, 1), n('D', 62, 1), n('F', 65, 1.5), ...top])).toEqual(['Gmaj']);
      });
      test('a held note that belongs to the chord keeps the name (low C held under C-E then G)', () => {
        const held = { ...n('C', 36, 0), durBeats: 3 };
        const top = [n('G', 55, 2), n('B', 59, 2), n('D', 62, 2)];
        expect(names([held, n('C', 60, 1), n('E', 64, 1), n('G', 67, 1.5), ...top])).toEqual(['Cmaj', 'Gmaj']);
      });
      test('a note exactly one beat later is outside the tail, also at a triplet position', () => {
        const at = 5 / 3, later = 8 / 3;   // later - at is a hair under 1 in floating point
        expect(names([n('C', 48, at), n('E', 64, at), n('G', 55, later), n('G', 55, 0), n('B', 59, 0), n('D', 62, 0)])).toEqual(['Gmaj']);
      });
    });
    test('a stack that spells a chord by itself keeps that name', () => {
      const full = [n('E', 52, 0), n('G', 55, 0), n('B', 59, 0), n('C', 60, 0.5)];
      expect(verticalChords(full, D, { tails: true }).map((c) => c.name)).toEqual(['Em']);
    });
  });
  test('fewer than three pitch classes spells nothing (an octave or a bare fifth is not a chord)', () => {
    expect(stackChord(col(['C', 'C'], 0), DICT)).toBe(null);
    expect(verticalChords([...col(['C', 'G'], 0)], DICT)).toEqual([]);
  });
  test('printed chords survive the display limit; melodic guesses are what gets capped', () => {
    const notes = [...col(['C', 'E', 'G'], 0), ...col(['G', 'B', 'D'], 10, 55)];
    expect(bestChords(notes, DICT, { limit: 1 }).map((c) => c.name)).toEqual(['Cmaj', 'Gmaj']);
    expect(bestChords(notes, DICT, { limit: 1, verticals: false }).length).toBe(1);
  });
});

describe('power chord quality follows the key MODE, not just its tonic', () => {
  test('Eb + Bb with no third is Eb major in C minor, and unnameable in C major', () => {
    const notes = [{ name: 'Eb', left: 0, midi: 63 }, { name: 'Bb', left: 0, midi: 70 }];
    expect(bestChords(notes, undefined, { key: 'Cm' })[0].name).toBe('Ebmaj');
    expect(bestChords(notes, undefined, { key: 'C' })).toEqual([]);   // bIII is not diatonic in C major
  });
});

describe('stackInfo (vertical-stack evidence)', () => {
  // notes sharing `left` sound together (a real chord stack); bass = lowest midi of the primary stack.
  test('detects a stack by shared onset and reads its bass; no stacks when all onsets differ', () => {
    const stacked = [{ name: 'G', left: 0, midi: 55 }, { name: 'B', left: 0, midi: 59 }, { name: 'D', left: 0, midi: 62 }];
    const si = stackInfo(stacked);
    expect(si.hasStacks).toBe(true);
    expect(si.bassName).toBe('G');                 // lowest midi
    expect([...si.stackPCs].sort((a, b) => a - b)).toEqual([2, 7, 11]); // D,G,B pitch-classes
    const melodic = [{ name: 'C', left: 0, midi: 60 }, { name: 'E', left: 1, midi: 64 }];
    expect(stackInfo(melodic).hasStacks).toBe(false);
  });
  test('without midi the bass is null (ranking then degrades to coverage)', () => {
    expect(stackInfo([{ name: 'C', left: 0 }, { name: 'E', left: 0 }]).bassPC).toBe(null);
  });
});

describe('rankMatches (stack-aware ordering)', () => {
  const dict = { Gmaj: { notes: ['G', 'B', 'D'] }, Gsus4: { notes: ['G', 'C', 'D'] } };
  test('a chord fully realised in the stack outranks one completed by a melodic note', () => {
    // G,B,D sound together (stack); C is a passing melody note → Gsus4 should NOT win over Gmaj.
    const notes = [{ name: 'G', left: 0, midi: 55 }, { name: 'B', left: 0, midi: 59 },
      { name: 'D', left: 0, midi: 62 }, { name: 'C', left: 1, midi: 60 }];
    expect(rankMatches(matchingChords(notes, dict), notes)[0].name).toBe('Gmaj');
  });
});

describe('bestChords (stack-aware + key-resolved power chord)', () => {
  test('a bare power chord (root+fifth, no third) is named from the key', () => {
    // A + E sounding together, no third anywhere. In key C, A is the vi degree → A minor.
    const notes = [{ name: 'A', left: 0, midi: 57 }, { name: 'E', left: 0, midi: 64 }];
    expect(bestChords(notes, undefined, { key: 'C' })[0].name).toBe('Amin');
    expect(bestChords(notes, undefined, { key: null })).toEqual([]);  // no third, no key → nothing to name
  });
});

describe('bestChordsCompleting (chord finished across a barline)', () => {
  const dict = { Gmaj: { notes: ['G', 'B', 'D'] } };
  test('a same-bass chord is completed by a neighbour tone when the measure alone cannot', () => {
    const own = [{ name: 'G', left: 0, midi: 55 }, { name: 'B', left: 0, midi: 59 }]; // G,B — no D in-measure
    const neighbor = [{ name: 'D', left: 9, midi: 62 }];                              // D arrives next measure
    expect(bestChordsCompleting(own, neighbor, dict, {})[0].name).toBe('Gmaj');
  });
  test('a complete in-measure chord is NOT altered by neighbours', () => {
    const own = [{ name: 'G', left: 0, midi: 55 }, { name: 'B', left: 0, midi: 59 }, { name: 'D', left: 0, midi: 62 }];
    const neighbor = [{ name: 'C', left: 9, midi: 60 }, { name: 'F', left: 10, midi: 65 }];
    expect(bestChordsCompleting(own, neighbor, dict, {})[0].name).toBe('Gmaj');
  });
});

describe('chordDisplayName', () => {
  test('plain major triad drops "maj" (Gmaj → G), accidentals kept', () => {
    expect(chordDisplayName('Gmaj')).toBe('G');
    expect(chordDisplayName('Cmaj')).toBe('C');
    expect(chordDisplayName('F#maj')).toBe('F#');
    expect(chordDisplayName('Ebmaj')).toBe('Eb');
  });
  test('non-plain-major qualities are unchanged', () => {
    expect(chordDisplayName('Gmaj7')).toBe('Gmaj7');   // major 7th: "maj" is meaningful
    expect(chordDisplayName('Bdim')).toBe('Bdim');
    expect(chordDisplayName('Em')).toBe('Em');
    expect(chordDisplayName('G7')).toBe('G7');
    expect(chordDisplayName('Gmaj+9')).toBe('Gmaj+9');
  });
  test('null/empty pass through', () => {
    expect(chordDisplayName('')).toBe('');
    expect(chordDisplayName(null)).toBe(null);
  });
});

describe('chordOccurrenceNotes (complete occurrences across a stream)', () => {
  const DICT = { Cmaj: { notes: ['C', 'E', 'G'] }, G7: { notes: ['G', 'B', 'D', 'F'] } };
  const nn = (name, left) => ({ name, left });

  test('a complete triad → its three notes', () => {
    const out = chordOccurrenceNotes([nn('C', 0), nn('E', 1), nn('G', 2)], 'Cmaj', DICT);
    expect(out.map((x) => x.name)).toEqual(['C', 'E', 'G']);
  });
  test('a missing tone → no occurrence', () => {
    expect(chordOccurrenceNotes([nn('C', 0), nn('E', 1)], 'Cmaj', DICT)).toEqual([]);
  });
  test('intruding non-chord notes within the span are skipped, tones kept', () => {
    const out = chordOccurrenceNotes([nn('C', 0), nn('E', 1), nn('X', 2), nn('G', 3)], 'Cmaj', DICT);
    expect(out.map((x) => x.name)).toEqual(['C', 'E', 'G']);
  });
  test('an isolated chord tone too far from the others is excluded', () => {
    const notes = [nn('C', 0), nn('X', 1), nn('Y', 2), nn('Z', 3), nn('E', 4), nn('G', 5)];
    expect(chordOccurrenceNotes(notes, 'Cmaj', DICT)).toEqual([]);
  });
  test('two separate occurrences both light up', () => {
    const notes = [nn('C', 0), nn('E', 1), nn('G', 2), nn('A', 3), nn('A', 4), nn('A', 5),
                   nn('C', 6), nn('E', 7), nn('G', 8)];
    expect(chordOccurrenceNotes(notes, 'Cmaj', DICT).map((x) => x.name)).toEqual(['C', 'E', 'G', 'C', 'E', 'G']);
  });
  test('unknown chord / empty input → []', () => {
    expect(chordOccurrenceNotes([nn('C', 0)], 'Zzz', DICT)).toEqual([]);
    expect(chordOccurrenceNotes([], 'Cmaj', DICT)).toEqual([]);
  });
});

const DICT = {
  Cmaj: { notes: ['C', 'E', 'G'] },
  Am:   { notes: ['A', 'C', 'E'] },
  G7:   { notes: ['G', 'B', 'D', 'F'] },
};
const n = (name, left) => ({ name, left });

describe('matchingChords', () => {
  test('matches only chords whose every tone is present, with the contributing notes', () => {
    const ms = matchingChords([n('C', 0), n('E', 1), n('G', 2)], DICT);
    expect(ms.map((m) => m.name)).toEqual(['Cmaj']);
    expect(ms[0].notes.map((x) => x.name)).toEqual(['C', 'E', 'G']);
  });
  test('a missing tone means no match (G7 needs B and D and F)', () => {
    expect(matchingChords([n('G', 0), n('B', 1)], DICT)).toEqual([]);
  });
  test('extra notes are fine; only the chord tones are returned as contributing notes', () => {
    const ms = matchingChords([n('A', 0), n('C', 1), n('E', 2), n('D', 3)], DICT);
    expect(ms.map((m) => m.name)).toEqual(['Am']);
    expect(ms[0].notes.map((x) => x.name)).toEqual(['A', 'C', 'E']);
  });
});

describe('guessChordsForMeasure', () => {
  test('finds a chord across an onset window and records its notes', () => {
    // C and E and G stacked at one onset (same left), then a passing D.
    const notes = [n('C', 10), n('E', 10), n('G', 10), n('D', 30)];
    const found = guessChordsForMeasure(notes, DICT);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].chords.map((c) => c.name)).toContain('Cmaj');
  });
  test('empty input → []', () => {
    expect(guessChordsForMeasure([], DICT)).toEqual([]);
    expect(guessChordsForMeasure(null, DICT)).toEqual([]);
  });
});

describe('guessChords (flat, per-measure, de-duplicated)', () => {
  test('returns {measure,name,notes}; dedupes repeats within a measure', () => {
    const byMeasure = {
      1: [n('C', 10), n('E', 10), n('G', 10), n('C', 40), n('E', 40), n('G', 40)],
      2: [n('A', 10), n('C', 10), n('E', 10)],
    };
    const out = guessChords(byMeasure, DICT);
    const m1 = out.filter((c) => c.measure === 1).map((c) => c.name);
    const m2 = out.filter((c) => c.measure === 2).map((c) => c.name);
    expect(m1).toEqual(['Cmaj']);        // both C/E/G groups collapse to one Cmaj chip
    expect(m2).toEqual(['Am']);
    expect(out[0].notes.length).toBeGreaterThanOrEqual(3); // contributing notes preserved for highlighting
  });

  test('a scale-rich measure is capped, not flooded with every diatonic chord', () => {
    // A full diatonic scale spread across onsets matches most of the diatonic chord family;
    // the per-measure cap must keep the chip count sane (real dictionary).
    const byMeasure = { 1: ['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((name, i) => n(name, i * 10)) };
    const out = guessChords(byMeasure);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(3);
  });
});

describe('guessChordAreas (overlapping windows → proximal areas, best N per area)', () => {
  test('overlapping windows in one proximal run merge into a single area', () => {
    const notes = [n('C', 10), n('E', 10), n('G', 10), n('B', 40)];
    const areas = guessChordAreas(notes, DICT, { windowSize: 4, maxPerArea: 3 });
    expect(areas.length).toBe(1);
    expect(areas[0].chords.map((c) => c.name)).toContain('Cmaj');
    expect(areas[0].x).toBe(10);
  });
  test('a melodic gap between chord clusters yields separate areas', () => {
    const notes = [n('C', 10), n('E', 10), n('G', 10), n('D', 20), n('F', 22), n('A', 40), n('C', 40), n('E', 40)];
    const areas = guessChordAreas(notes, DICT, { windowSize: 4 });
    expect(areas.length).toBe(2);
    expect(areas[0].chords[0].name).toBe('Cmaj');
    expect(areas[1].chords[0].name).toBe('Am');
  });
  test('empty / single-note input → []', () => {
    expect(guessChordAreas([], DICT)).toEqual([]);
    expect(guessChordAreas([n('C', 0)], DICT)).toEqual([]);
  });
});

describe('integration with the real chord dictionary', () => {
  test('a C/E/G triad yields a chord whose tones are exactly C,E,G', () => {
    const ms = matchingChords([{ name: 'C' }, { name: 'E' }, { name: 'G' }]);
    expect(ms.some((m) => m.chordTones.slice().sort().join() === 'C,E,G')).toBe(true);
  });
});
