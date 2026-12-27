import { measureRangeFromNoteRange } from './music-render.js';
import { collapsedChordSpans } from './music-render.js';
import { chordToneNotesInMeasures } from './music-render.js';
import { measureRangeFromChordMatch } from './music-render.js';
import { responsiveZoom } from './music-render.js';
import { createMusicRenderer, patchPedalGhostNoteCrash } from './music-render.js';
import { resolveTagIndices, followScrollTop, unlitIdentities, groupsInsideBars, stripBracketOnlyTuplets, formatMeasureRanges,
  setSystemBreaks, parseBarRange } from './music-render.js';
import { resolveMatchMeasures } from './music-render.js';
import { voiceColor } from './music-render.js';
import { noteName } from './music-render.js';
import { drawnNotesOf, paintNoteElement } from './music-render.js';
import { notesInWindow, clampAnchorIndex, bandCoversShownRange } from './music-render.js';
import { suppressionKey, notesOfVoice, effectiveMuted } from './music-render.js';
import { pitchClassFromPitch } from './music-render.js';
import { clusterBandsByGap } from './music-render.js';
import { encodeMusicXml, inferChords } from './music-encoding.js';
import { buildIndexEntry } from './music-index.js';
import fs from 'fs';
import jQuery from 'jquery';

const detail = {
  meta: { id: 'x', format: 'musicxml' },
  format: 'musicxml',
  voices: [{
    pitch: [60, 62, 64, 65, 67],
    interval: [], sargam: [], duration: [], chordSymbol: [], lyric: [],
    measureIndex: [1, 1, 2, 2, 3]
  }]
};

describe('measureRangeFromNoteRange', () => {
  test('maps a note-index range to a measure range', () => {
    expect(measureRangeFromNoteRange(detail, [1, 3])).toEqual([1, 2]);
  });
  test('single note maps to its measure', () => {
    expect(measureRangeFromNoteRange(detail, [4, 4])).toEqual([3, 3]);
  });
  test('clamps out-of-bounds indices', () => {
    expect(measureRangeFromNoteRange(detail, [0, 99])).toEqual([1, 3]);
  });
  test('returns null when there are no notes', () => {
    expect(measureRangeFromNoteRange({ voices: [{ pitch: [], measureIndex: [] }] }, [0, 0])).toBeNull();
  });
});

describe('collapsedChordSpans', () => {
  test('collapses consecutive duplicate chords and tracks measure spans', () => {
    const d = {
      voices: [{
        pitch: [1, 2, 3, 4, 5],
        chordSymbol: ['C', 'C', 'G', 'G', 'Am'],
        measureIndex: [1, 1, 2, 2, 3],
        interval: [], sargam: [], duration: [], lyric: []
      }]
    };
    expect(collapsedChordSpans(d)).toEqual([
      { symbol: 'C', measureStart: 1, measureEnd: 1 },
      { symbol: 'G', measureStart: 2, measureEnd: 2 },
      { symbol: 'Am', measureStart: 3, measureEnd: 3 }
    ]);
  });
  test('skips null chord slots', () => {
    const d = {
      voices: [{
        pitch: [1, 2, 3],
        chordSymbol: [null, 'C', null],
        measureIndex: [1, 1, 2],
        interval: [], sargam: [], duration: [], lyric: []
      }]
    };
    expect(collapsedChordSpans(d).map(s => s.symbol)).toEqual(['C']);
  });
});

const CHOPIN = '/Users/satyendra.kumar/Documents/MuseScore3/Scores/Chopin_Nocturne_Op.9_No.2_for_Solo_Guitar.xml';
const haveChopin = (() => { try { return fs.existsSync(CHOPIN); } catch (_) { return false; } })();

(haveChopin ? describe : describe.skip)('collapsedChordSpans pins buildIndexEntry collapse', () => {
  beforeAll(() => { global.$ = global.jQuery = jQuery; });
  test('symbol sequence matches search.chords on real data', () => {
    const xml = fs.readFileSync(CHOPIN, 'utf8');
    const doc = inferChords(encodeMusicXml(xml, { id: 'chopin', system: 'western' }));
    const entry = buildIndexEntry(doc, xml);
    const spans = collapsedChordSpans(doc);
    expect(spans.map(s => s.symbol).join(' ')).toBe(entry.search.chords);
  });
});

describe('chordToneNotesInMeasures', () => {
  // byMeasure keyed by absolute measure number; each note carries a pitch-class `name`.
  const byMeasure = {
    21: [{ name: 'D', el: 'd1' }, { name: 'F', el: 'f1' }, { name: 'A', el: 'a1' }, { name: 'E', el: 'e1' }],
    22: [{ name: 'A', el: 'a2' }, { name: 'C', el: 'c2' }, { name: 'E', el: 'e2' }],
    23: [{ name: 'B', el: 'b3' }, { name: 'D', el: 'd3' }, { name: 'F', el: 'f3' }],
  };
  test('picks only the chord-tone notes within the given measure range', () => {
    // Dm (= D,F,A) at measure 21 only: E is not a chord tone and is excluded.
    const notes = chordToneNotesInMeasures(byMeasure, ['D', 'F', 'A'], [21, 21]);
    expect(notes.map(n => n.el)).toEqual(['d1', 'f1', 'a1']);
  });
  test('spans several measures and skips notes outside the range', () => {
    const notes = chordToneNotesInMeasures(byMeasure, ['B', 'D', 'F'], [22, 23]);
    expect(notes.map(n => n.el)).toEqual(['b3', 'd3', 'f3']);   // Bdim tones live in measure 23
  });
  test('empty tones / bad range yield []', () => {
    expect(chordToneNotesInMeasures(byMeasure, [], [21, 21])).toEqual([]);
    expect(chordToneNotesInMeasures(byMeasure, ['D'], null)).toEqual([]);
  });
  test('offset shifts the sequential range to the rendered (printed) numbering', () => {
    // Pickup piece: rendered notes are keyed by printed = sequential − 1. A chip whose chord sits at
    // SEQUENTIAL measure 22 must look up printed measure 21 — without the offset it lands on 22 (wrong).
    const notes = chordToneNotesInMeasures(byMeasure, ['D', 'F', 'A'], [22, 22], 1);
    expect(notes.map(n => n.el)).toEqual(['d1', 'f1', 'a1']);   // printed 21 = the Dm measure
    // no offset would grab measure 22 (A,C,E) — only A is a Dm tone
    expect(chordToneNotesInMeasures(byMeasure, ['D', 'F', 'A'], [22, 22], 0).map(n => n.el)).toEqual(['a2']);
  });
});

describe('measureRangeFromChordMatch', () => {
  const detail2 = {
    voices: [{
      pitch: [1, 2, 3, 4, 5, 6],
      chordSymbol: ['C', 'C', 'G', 'Am', 'Am', 'F'],
      measureIndex: [1, 1, 2, 3, 3, 4],
      interval: [], sargam: [], duration: [], lyric: []
    }]
  };
  test('maps a chord-index range to a measure range', () => {
    expect(measureRangeFromChordMatch(detail2, [0, 1])).toEqual([1, 2]);
  });
  test('maps a single chord index', () => {
    expect(measureRangeFromChordMatch(detail2, [2, 2])).toEqual([3, 3]);
  });
  test('spans across the whole progression', () => {
    expect(measureRangeFromChordMatch(detail2, [0, 3])).toEqual([1, 4]);
  });
  test('returns null when no chords', () => {
    expect(measureRangeFromChordMatch({ voices: [{ chordSymbol: [], measureIndex: [] }] }, [0, 0])).toBeNull();
  });
  test('multi-voice: chords collapse to one measure-ordered sequence (no per-voice copies)', () => {
    // Both voices carry the same 4-measure progression (as inferChords produces). The
    // collapsed list must be the single progression C/G/Am/F over measures 1..4 — NOT the
    // progression repeated per voice. So index [0,3] resolves to the whole tune [1,4].
    const d = { voices: [
      { chordSymbol: ['C', 'C', 'G', 'Am', 'F'], measureIndex: [1, 1, 2, 3, 4], pitch: [1, 2, 3, 4, 5], interval: [], sargam: [], duration: [], lyric: [] },
      { chordSymbol: ['C', 'G', 'Am', 'F'],       measureIndex: [1, 2, 3, 4],    pitch: [9, 9, 9, 9],    interval: [], sargam: [], duration: [], lyric: [] }
    ]};
    expect(collapsedChordSpans(d).map(s => s.symbol)).toEqual(['C', 'G', 'Am', 'F']);
    expect(measureRangeFromChordMatch(d, [0, 3])).toEqual([1, 4]);
  });

  test('multi-voice: a match near a voice seam stays tight, never spans the whole piece (regression)', () => {
    // Reproduces the Besame Mucho bug: the OLD concatenation placed voice-0's last chord
    // (measure 3) immediately before voice-1's first chord (measure 1), so a matched range
    // straddling that seam resolved via MIN-start/MAX-end to the whole piece. The canonical
    // measure-ordered sequence makes every 2-chord window map to at most 2 adjacent measures.
    const d = { voices: [
      { chordSymbol: ['C', 'G', 'Am'], measureIndex: [1, 2, 3], pitch: [1, 2, 3], interval: [], sargam: [], duration: [], lyric: [] },
      { chordSymbol: ['C', 'G', 'Am'], measureIndex: [1, 2, 3], pitch: [9, 9, 9], interval: [], sargam: [], duration: [], lyric: [] }
    ]};
    const spans = collapsedChordSpans(d);
    // any adjacent pair resolves to a span of <= 2 measures, never [1,3]
    for (let i = 1; i < spans.length; i++) {
      const [lo, hi] = measureRangeFromChordMatch(d, [i - 1, i]);
      expect(hi - lo).toBeLessThanOrEqual(1);
    }
  });
  test('missing range args return null (no throw)', () => {
    const d = { voices: [{ chordSymbol: ['C'], measureIndex: [1], pitch: [1], interval: [], sargam: [], duration: [], lyric: [] }] };
    expect(measureRangeFromChordMatch(d, undefined)).toBeNull();
  });
});

describe('responsiveZoom', () => {
  test('full zoom at/above the baseline width', () => {
    expect(responsiveZoom(900)).toBeCloseTo(1.0);
    expect(responsiveZoom(1800)).toBeCloseTo(1.0);
  });
  test('scales down on narrower viewports', () => {
    expect(responsiveZoom(450)).toBeCloseTo(0.5);
  });
  test('clamps to a 0.4 floor on very narrow viewports', () => {
    expect(responsiveZoom(200)).toBeCloseTo(0.4);
  });
});

// Minimal fake OSMD that records calls.
function fakeOsmd() {
  return {
    calls: [],
    Zoom: 1.0,
    Sheet: { SourceMeasures: [{}, {}, {}, {}] },  // 4 measures
    setOptions(o) { this.calls.push(['setOptions', o]); },
    load(src) { this.calls.push(['load', src]); return Promise.resolve(); },
    render() { this.calls.push(['render']); }
  };
}

// The bundled VexFlow calls note.getNoteHeadBeginX() on every note a pedal is anchored to. A pedal over
// a rest is anchored to a ghost note, which has no noteheads and so no such method — and the throw comes
// out of drawPage, truncating the whole score, not just the pedal. These fakes are the shapes seen on a
// real score (Clair de Lune): a ghost note carrying getAbsoluteX/x_shift but no notehead accessors.
function ghostNote(absX = 100, xShift = 3) {
  return { x_shift: xShift, getAbsoluteX: () => absX, getStave: () => ({ getNoteStartX: () => 10 }) };
}
function fakePedalDrawer(notes, { throwAnyway = false } = {}) {
  const drawn = [];
  const ns = {
    VexFlowMusicSheetDrawer: {
      prototype: {
        drawPedals(staffLine) {
          staffLine.Pedals.forEach((p) => {
            const marking = p.getPedalMarking();
            // Exactly what VexFlow's drawBracketed does: call it unguarded.
            marking.notes.forEach((n) => { if (n) drawn.push(n.getNoteHeadBeginX()); });
            if (throwAnyway) throw new Error('some other pedal failure');
          });
        },
      },
    },
  };
  const staffLine = { Pedals: [{ getPedalMarking: () => ({ notes, render_options: {} }) }] };
  return { ns, staffLine, drawn };
}

describe('patchPedalGhostNoteCrash', () => {
  test('without the patch, a pedal on a rest throws — this is the bug being fixed', () => {
    const { ns, staffLine } = fakePedalDrawer([ghostNote()]);
    expect(() => ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine)).toThrow(/getNoteHeadBeginX/);
  });

  test('patched, the pedal draws at where the notehead would be (absoluteX + x_shift)', () => {
    const { ns, staffLine, drawn } = fakePedalDrawer([ghostNote(100, 3)]);
    expect(patchPedalGhostNoteCrash(ns)).toBe(true);
    expect(() => ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine)).not.toThrow();
    expect(drawn).toEqual([103]);
  });

  test('a note that already has the method is left alone', () => {
    const real = { getAbsoluteX: () => 100, x_shift: 3, getNoteHeadBeginX: () => 999 };
    const { ns, staffLine, drawn } = fakePedalDrawer([real]);
    patchPedalGhostNoteCrash(ns);
    ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine);
    expect(drawn).toEqual([999]);
  });

  test('a pedal that still fails costs its pedals, not the rest of the score', () => {
    const { ns, staffLine } = fakePedalDrawer([ghostNote()], { throwAnyway: true });
    patchPedalGhostNoteCrash(ns);
    expect(() => ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine)).not.toThrow();
  });

  test('the shim is gone after drawing — OSMD\'s own guard depends on the method being absent', () => {
    // applyBordersFromVexflow skips a note via `if (!note.getNoteHeadBeginX) return`, because a ghost
    // note's getBoundingBox() is null and the next line reads .x off it. A shim left attached defeats
    // that guard and moves the crash into the next render's LAYOUT, killing the score outright.
    const note = ghostNote();
    const { ns, staffLine } = fakePedalDrawer([note]);
    patchPedalGhostNoteCrash(ns);
    ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine);
    expect(typeof note.getNoteHeadBeginX).toBe('undefined');
    expect(typeof note.getNoteHeadEndX).toBe('undefined');
  });

  test('the shim is removed even when drawing throws', () => {
    const note = ghostNote();
    const { ns, staffLine } = fakePedalDrawer([note], { throwAnyway: true });
    patchPedalGhostNoteCrash(ns);
    ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine);
    expect(typeof note.getNoteHeadBeginX).toBe('undefined');
  });

  test('a note that had the method keeps it — only shims are removed', () => {
    const real = { getAbsoluteX: () => 100, x_shift: 3, getNoteHeadBeginX: () => 999 };
    const { ns, staffLine } = fakePedalDrawer([real]);
    patchPedalGhostNoteCrash(ns);
    ns.VexFlowMusicSheetDrawer.prototype.drawPedals(staffLine);
    expect(real.getNoteHeadBeginX()).toBe(999);
  });

  test('patching twice does not stack wrappers', () => {
    const { ns } = fakePedalDrawer([ghostNote()]);
    expect(patchPedalGhostNoteCrash(ns)).toBe(true);
    const once = ns.VexFlowMusicSheetDrawer.prototype.drawPedals;
    expect(patchPedalGhostNoteCrash(ns)).toBe(false);
    expect(ns.VexFlowMusicSheetDrawer.prototype.drawPedals).toBe(once);
  });

  test('a namespace without the drawer is a no-op, not a crash', () => {
    expect(patchPedalGhostNoteCrash(null)).toBe(false);
    expect(patchPedalGhostNoteCrash({})).toBe(false);
  });
});

describe('createMusicRenderer', () => {
  test('initialises OSMD with svg/compact options', () => {
    const osmd = fakeOsmd();
    createMusicRenderer({}, { osmdFactory: () => osmd });
    expect(osmd.calls[0]).toEqual(['setOptions', { backend: 'svg', drawingParameters: 'compacttight', drawTitle: false, useXMLMeasureNumbers: true, autoResize: false }]);
  });

  test('loadDetail loads musicxml source, renders, reports total measures', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    const res = await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    expect(res).toEqual({ ok: true, totalMeasures: 4, measureOffset: 0 });
    expect(osmd.calls.some(c => c[0] === 'load' && c[1] === '<xml/>')).toBe(true);
    expect(osmd.calls.some(c => c[0] === 'render')).toBe(true);
  });

  // Three bars, 100 wide, on one system (bars 1-3) and a fourth on the next.
  const barsOsmd = () => {
    const osmd = fakeOsmd();
    const bar = (n, x, y) => [{ stave: { x, width: 100, y, height: 48 }, parentSourceMeasure: { MeasureNumber: n } }];
    osmd.graphic = { measureList: [bar(1, 10, 40), bar(2, 110, 40), bar(3, 210, 40), bar(4, 10, 160)] };
    return osmd;
  };
  const brackets = (box) => [...box.querySelectorAll('.lock-bracket-layer')];

  test('setLockBrackets draws one clickable bracket per system a lock spans, and re-draws it after a render', () => {
    const box = document.createElement('div');
    box.innerHTML = '<svg></svg>';
    const osmd = barsOsmd();
    const r = createMusicRenderer(box, { osmdFactory: () => osmd });
    const onClick = jest.fn();
    r.setLockBrackets([{ from: 2, to: 4, title: 'Remove m2-m4', onClick }]);
    expect(brackets(box)).toHaveLength(2);   // bars 2-3 on the first system, bar 4 on the second
    expect(brackets(box)[0].getAttribute('aria-label')).toBe('Remove m2-m4');
    brackets(box)[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClick).toHaveBeenCalledTimes(1);
    box.querySelector('svg').innerHTML = '';   // a render wipes the svg; the next one brings the brackets back
    osmd.render();
    expect(brackets(box)).toHaveLength(2);
    r.setLockBrackets([]);
    expect(brackets(box)).toHaveLength(0);
  });

  test('setLiftedNotes marks the finger number of a lifted note, and marks it again after a render', () => {
    const mark = '<g class="vf-text cf-fingering" data-measure-index="1" data-midi="57" data-beat-in-bar="0"><text x="10" y="20" font-size="15px" fill="#000000">1</text></g>';
    const box = document.createElement('div');
    box.innerHTML = `<svg>${mark}</svg>`;
    const osmd = barsOsmd();
    const r = createMusicRenderer(box, { osmdFactory: () => osmd });
    r.setLiftedNotes([{ measureIndex: 1, midi: 57, beatInBar: 0, title: 'Lifted early' }]);
    expect(box.querySelectorAll('.cf-lifted .cf-lift-sign')).toHaveLength(1);
    box.querySelector('svg').innerHTML = mark;   // a render draws the marks anew
    expect(box.querySelectorAll('.cf-lifted')).toHaveLength(0);
    osmd.render();
    expect(box.querySelectorAll('.cf-lifted .cf-lift-sign')).toHaveLength(1);
    r.setLiftedNotes([]);
    expect(box.querySelectorAll('.cf-lifted, .cf-lift-sign')).toHaveLength(0);
  });

  test('setLockBrackets ignores a lock without bars or a click handler', () => {
    const box = document.createElement('div');
    box.innerHTML = '<svg></svg>';
    const r = createMusicRenderer(box, { osmdFactory: () => barsOsmd() });
    r.setLockBrackets([{ from: 1, to: 1, title: 'x' }, { from: NaN, to: 2, onClick: () => {} }]);
    expect(brackets(box)).toHaveLength(0);
  });

  test('loadDetail refuses note-text pieces', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    const res = await r.loadDetail({ format: 'note-text', source: 'C D E' });
    expect(res).toEqual({ ok: false, reason: 'not-musicxml' });
    expect(osmd.calls.some(c => c[0] === 'load')).toBe(false);
  });

  test('showSegment sets the measure window and re-renders', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.showSegment([2, 3]);
    const opt = osmd.calls.filter(c => c[0] === 'setOptions').pop()[1];
    expect(opt.drawFromMeasureNumber).toBe(2);
    expect(opt.drawUpToMeasureNumber).toBe(3);
    expect(osmd.calls.some(c => c[0] === 'render')).toBe(true);
  });

  // OSMD turns the draw numbers into places itself, and for a score that opens with a pickup it reads them as
  // places from 0 and ignores a first bar of 1. showBars sets the places directly: written bars, 0 = first.
  test('showBars draws the written bars first to last by place, whatever the bar numbers', () => {
    const osmd = fakeOsmd();
    osmd.rules = { MinMeasureToDrawIndex: 0, MinMeasureToDrawNumber: 5, MaxMeasureToDrawIndex: 99, MaxMeasureToDrawNumber: 7 };
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.showBars(1, 2);
    expect(osmd.rules).toEqual({ MinMeasureToDrawIndex: 1, MinMeasureToDrawNumber: 0, MaxMeasureToDrawIndex: 2, MaxMeasureToDrawNumber: 0 });
    expect(osmd.calls.some(c => c[0] === 'render')).toBe(true);
    expect(r.getShownRange()).toMatchObject({ from: 2, to: 3 });
  });

  test('showFull after showBars draws the whole score again', async () => {
    const osmd = fakeOsmd();
    osmd.rules = {};
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.showBars(2, 3);
    r.showFull();
    const opt = osmd.calls.filter(c => c[0] === 'setOptions').pop()[1];
    expect([opt.drawFromMeasureNumber, opt.drawUpToMeasureNumber]).toEqual([1, 4]);
    expect(r.getShownRange()).toMatchObject({ from: 1, to: 4 });
  });

  test('showFull resets the measure window from measure 1', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.showFull();
    const opt = osmd.calls.filter(c => c[0] === 'setOptions').pop()[1];
    expect(opt.drawFromMeasureNumber).toBe(1);
    expect(opt.drawUpToMeasureNumber).toBe(4);
  });

  test('setZoom sets OSMD Zoom and re-renders', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setZoom(0.5);
    expect(osmd.Zoom).toBe(0.5);
    expect(osmd.calls.some(c => c[0] === 'render')).toBe(true);
  });

  test('applyResponsiveZoom derives zoom from viewport width', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.applyResponsiveZoom(450);
    expect(osmd.Zoom).toBeCloseTo(0.5);
  });

  test('showFull before loadDetail falls back to an open-ended window', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.showFull();
    const opt = osmd.calls.filter(c => c[0] === 'setOptions').pop()[1];
    expect(opt.drawFromMeasureNumber).toBe(1);
    expect(opt.drawUpToMeasureNumber).toBe(Number.MAX_SAFE_INTEGER);
  });

  test('applyResponsiveZoom works when destructured (no this-binding)', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    const { applyResponsiveZoom } = r;   // destructured — would throw if it used `this`
    applyResponsiveZoom(450);
    expect(osmd.Zoom).toBeCloseTo(0.5);
  });
});

describe('resolveMatchMeasures', () => {
  const detail = {
    meta: { id: 'x', format: 'musicxml' }, format: 'musicxml',
    voices: [{
      pitch: [60, 62, 64, 65], interval: [], sargam: [], duration: [],
      chordSymbol: ['C', 'C', 'G', 'G'], lyric: [], measureIndex: [1, 1, 2, 2],
    }],
  };
  test('note match → measure range via note indices', () => {
    expect(resolveMatchMeasures(detail, { kind: 'note', range: [0, 2] })).toEqual([1, 2]);
  });
  test('chord match → measure range via collapsed chord spans', () => {
    expect(resolveMatchMeasures(detail, { kind: 'chord', range: [0, 1], symbols: ['C', 'G'] })).toEqual([1, 2]);
  });
  test('null match → null', () => {
    expect(resolveMatchMeasures(detail, null)).toBeNull();
  });
});

describe('voiceColor', () => {
  test('distinct, stable colors for the first voices', () => {
    expect(typeof voiceColor(0)).toBe('string');
    expect(voiceColor(0)).not.toBe(voiceColor(1));
    expect(voiceColor(0)).toBe(voiceColor(0));
  });
  test('cycles past the palette length', () => {
    expect(voiceColor(6)).toBe(voiceColor(0));
    expect(voiceColor(-1)).toBe(voiceColor(5));
  });
});

describe('createMusicRenderer voice colors', () => {
  test('setVoiceColors re-renders and does not throw on a sheet without instruments', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    const before = osmd.calls.filter(c => c[0] === 'render').length;
    r.setVoiceColors(true);
    expect(osmd.calls.filter(c => c[0] === 'render').length).toBe(before + 1);
  });

  test('setVoiceColors sets NoteheadColor per voice and resets to black on toggle-off', () => {
    const noteA = {}, noteB = {};
    const osmd = fakeOsmd();
    osmd.Sheet.Instruments = [
      { Voices: [{ VoiceEntries: [{ Notes: [noteA] }] }] },
      { Voices: [{ VoiceEntries: [{ Notes: [noteB] }] }] },
    ];
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setVoiceColors(true);
    expect(noteA.NoteheadColor).toBe(voiceColor(0));
    expect(noteB.NoteheadColor).toBe(voiceColor(1));   // global voice index increments across instruments
    r.setVoiceColors(false);
    expect(noteA.NoteheadColor).toBe('#000000');
    expect(noteB.NoteheadColor).toBe('#000000');
  });
});

describe('noteName', () => {
  test('middle C (MIDI 60) → C4', () => { expect(noteName(60)).toBe('C4'); });
  test('sharps and octave boundaries', () => {
    expect(noteName(61)).toBe('C#4');
    expect(noteName(69)).toBe('A4');
    expect(noteName(72)).toBe('C5');
    expect(noteName(48)).toBe('C3');
  });
  test('null / NaN → empty string', () => {
    expect(noteName(null)).toBe('');
    expect(noteName(undefined)).toBe('');
    expect(noteName(NaN)).toBe('');
  });
});

// The compare view is a second OSMD drawing the same piece, and it reaches its notes through these
// two. Both are what let a pane carry the sheet's colours and names.
describe('drawnNotesOf', () => {
  // One graphical measure in OSMD's shape: measureList[i][staff] → staffEntries → voice entries → notes.
  const gmeasure = (number, notes, attached = true) => {
    const el = document.createElement('div');
    if (attached) document.body.appendChild(el);
    return {
      parentSourceMeasure: { MeasureNumber: number },
      staffEntries: [{
        getAbsoluteTimestamp: () => ({ RealValue: 1 }),   // ×4 → beat 4
        graphicalVoiceEntries: [{
          notes: notes.map((halfTone, i) => ({
            sourceNote: { Pitch: { getHalfTone: () => halfTone } },
            vfnote: [{ attrs: { el } }],
            vfnoteIndex: i,
          })),
        }],
      }],
    };
  };

  test('reports each drawn note as (measure, midi, beats) with its notehead index', () => {
    const osmd = { graphic: { measureList: [[gmeasure(4, [48, 52])]] } };
    expect(drawnNotesOf(osmd).map((n) => ({ measure: n.measure, midi: n.midi, beats: n.beats, headIndex: n.headIndex })))
      .toEqual([
        { measure: 4, midi: 60, beats: 4, headIndex: 0 },   // getHalfTone + 12 is the MIDI number
        { measure: 4, midi: 64, beats: 4, headIndex: 1 },
      ]);
  });

  test('skips the measures that were not drawn', () => {
    // measureList holds every measure of the piece whatever window is drawn; only the drawn ones are
    // in the document. Counting the rest reported a 4-bar pane as the whole score.
    const osmd = { graphic: { measureList: [[gmeasure(4, [48])], [gmeasure(9, [50], false)]] } };
    expect(drawnNotesOf(osmd).map((n) => n.measure)).toEqual([4]);
  });

  test('survives the holes OSMD leaves in measureList, and a model that is not there yet', () => {
    expect(drawnNotesOf({ graphic: { measureList: [[undefined]] } })).toEqual([]);
    expect(drawnNotesOf({})).toEqual([]);
    expect(drawnNotesOf(null)).toEqual([]);
  });
});

describe('paintNoteElement', () => {
  test('inks the group and its shapes, and leaves an unstroked shape unstroked', () => {
    const g = document.createElement('div');
    g.innerHTML = '<path stroke="none"></path><ellipse stroke="#000"></ellipse>';
    paintNoteElement(g, '#ff0000');
    const [path, ellipse] = [g.querySelector('path'), g.querySelector('ellipse')];
    expect(g.getAttribute('fill')).toBe('#ff0000');
    expect(path.getAttribute('fill')).toBe('#ff0000');
    expect(path.getAttribute('stroke')).toBe('none');       // a shape drawn without a stroke keeps none
    expect(ellipse.getAttribute('stroke')).toBe('#ff0000'); // one drawn with a stroke follows the fill
  });
});

describe('createMusicRenderer note names', () => {
  test('setNoteNames re-renders and does not throw without a rendered graphic', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    const before = osmd.calls.filter(c => c[0] === 'render').length;
    r.setNoteNames(true);
    expect(osmd.calls.filter(c => c[0] === 'render').length).toBe(before + 1);
  });

  test('getGuessedChords / highlightChord / clearHighlight are safe without a rendered graphic', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    expect(r.getGuessedChords()).toEqual([]);          // no graphic → no chords, no throw
    expect(() => r.highlightChord([])).not.toThrow();
    expect(() => r.clearHighlight()).not.toThrow();
  });

  test('onAfterRender is invoked after each render', () => {
    const osmd = fakeOsmd();
    let calls = 0;
    const r = createMusicRenderer({}, { osmdFactory: () => osmd, onAfterRender: () => { calls++; } });
    r.showSegment([1, 2]);
    expect(calls).toBeGreaterThan(0);
  });
});

describe('notesInWindow', () => {
  const five = [{ order: 0 }, { order: 1 }, { order: 2 }, { order: 3 }, { order: 4 }];
  test('inclusive slice between start and end order', () => {
    expect(notesInWindow(five, 1, 3).map(n => n.order)).toEqual([1, 2, 3]);
  });
  test('single-note window', () => {
    expect(notesInWindow(five, 2, 2).map(n => n.order)).toEqual([2]);
  });
  test('swaps when start > end', () => {
    expect(notesInWindow(five, 3, 1).map(n => n.order)).toEqual([1, 2, 3]);
  });
  test('clamps out-of-range bounds to the array', () => {
    expect(notesInWindow(five, -5, 99).map(n => n.order)).toEqual([0, 1, 2, 3, 4]);
  });
  test('empty input → empty', () => {
    expect(notesInWindow([], 0, 2)).toEqual([]);
    expect(notesInWindow(null, 0, 2)).toEqual([]);
  });
});

describe('clampAnchorIndex', () => {
  // ordered reading-order list of {measure, idx}
  const list = [
    { measure: 1, idx: 0 }, { measure: 1, idx: 1 },
    { measure: 2, idx: 0 }, { measure: 2, idx: 1 }, { measure: 2, idx: 2 },
    { measure: 3, idx: 0 },
  ];
  test('exact match returns its position', () => {
    expect(clampAnchorIndex(list, { measure: 2, idx: 1 })).toBe(3);
    expect(clampAnchorIndex(list, { measure: 1, idx: 0 })).toBe(0);
  });
  test('missing idx within a present measure → nearest idx in that measure', () => {
    expect(clampAnchorIndex(list, { measure: 2, idx: 9 })).toBe(4);   // measure 2's last note
  });
  test('measure scrolled out below → first note', () => {
    expect(clampAnchorIndex(list, { measure: 0, idx: 0 })).toBe(0);
  });
  test('measure scrolled out above → last note', () => {
    expect(clampAnchorIndex(list, { measure: 9, idx: 0 })).toBe(5);
  });
  test('empty list or null anchor → 0', () => {
    expect(clampAnchorIndex([], { measure: 1, idx: 0 })).toBe(0);
    expect(clampAnchorIndex(list, null)).toBe(0);
  });
});

describe('createMusicRenderer chord window', () => {
  test('setChordWindow re-renders and is safe without a rendered graphic', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    const before = osmd.calls.filter(c => c[0] === 'render').length;
    expect(() => r.setChordWindow(true)).not.toThrow();
    expect(osmd.calls.filter(c => c[0] === 'render').length).toBe(before + 1);
    expect(() => r.setChordWindow(false)).not.toThrow();
  });
});

describe('suppression pure helpers', () => {
  test('suppressionKey formats measure:midi:beats with fixed precision', () => {
    expect(suppressionKey({ measure: 2, midi: 60, beats: 4 })).toBe('2:60:4.000000');
    expect(suppressionKey({ measure: 1, midi: 67, beats: 1.5 })).toBe('1:67:1.500000');
  });
  test('notesOfVoice keeps that voice and drops unpitched notes', () => {
    const notes = [
      { measure: 1, midi: 60, onsetBeats: 0, voice: 0 },
      { measure: 1, midi: 64, onsetBeats: 0, voice: 1 },
      { measure: 1, midi: null, onsetBeats: 1, voice: 0 },
    ];
    expect(notesOfVoice(notes, 0)).toEqual([{ measure: 1, midi: 60, beats: 0 }]);
  });
  test('effectiveMuted = suppressed − tempRestored, empty when hearAll', () => {
    const S = [{ measure: 1, midi: 60, beats: 0 }, { measure: 1, midi: 64, beats: 0 }];
    const T = new Set([suppressionKey({ measure: 1, midi: 64, beats: 0 })]);
    expect(effectiveMuted(S, T, false)).toEqual([{ measure: 1, midi: 60, beats: 0 }]);
    expect(effectiveMuted(S, T, true)).toEqual([]);
    // a tempRestored key that isn't in S has no effect
    const T2 = new Set([suppressionKey({ measure: 9, midi: 99, beats: 9 })]);
    expect(effectiveMuted(S, T2, false)).toEqual(S);
  });
});

describe('createMusicRenderer suppression set API', () => {
  test('round-trips the suppressed set and computes the effective muted set', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setSuppressedNotes([{ measure: 1, midi: 60, beats: 0 }, { measure: 1, midi: 64, beats: 0 }]);
    expect(r.getSuppressedNotes()).toEqual([{ measure: 1, midi: 60, beats: 0 }, { measure: 1, midi: 64, beats: 0 }]);
    expect(r.getMutedNotes()).toEqual([{ measure: 1, midi: 60, beats: 0 }, { measure: 1, midi: 64, beats: 0 }]);
    r.setHearAll(true);
    expect(r.getMutedNotes()).toEqual([]);            // hear-all overrides
    expect(r.getSuppressedNotes()).toHaveLength(2);   // saved set intact
    r.setHearAll(false);
    expect(r.getMutedNotes()).toHaveLength(2);
  });

  test('ignores notes missing midi or beats (no NaN keys)', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setSuppressedNotes([
      { measure: 1, midi: 60, beats: 0 },   // valid
      { measure: 1, midi: 62 },             // no beats → dropped
      { measure: 1, beats: 1 },             // no midi  → dropped
    ]);
    expect(r.getSuppressedNotes()).toEqual([{ measure: 1, midi: 60, beats: 0 }]);
  });
});

describe('createMusicRenderer tag filter playback notes', () => {
  test('getFilterNotes merges the checked tags, sorts by onset, de-dups', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setPatterns([
      { name: 'A', notes: [{ measure: 1, midi: 64, beats: 1 }, { measure: 1, midi: 60, beats: 0 }] },
      { name: 'B', notes: [{ measure: 3, midi: 67, beats: 8 }] },
      { name: 'C', notes: [{ measure: 2, midi: 62, beats: 4 }] },   // not in the filter
    ]);
    r.setFilterTags(['A', 'B']);
    expect(r.getFilterNotes()).toEqual([
      { measure: 1, midi: 60, beats: 0 },
      { measure: 1, midi: 64, beats: 1 },
      { measure: 3, midi: 67, beats: 8 },
    ]);
  });

  test('getFilterNotes returns [] when no tags are checked', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setPatterns([{ name: 'A', notes: [{ measure: 1, midi: 60, beats: 0 }] }]);
    expect(r.getFilterNotes()).toEqual([]);
  });

  test('getFilterNotes de-dups a note shared by two checked tags', () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer({}, { osmdFactory: () => osmd });
    r.setPatterns([
      { name: 'A', notes: [{ measure: 1, midi: 60, beats: 0 }] },
      { name: 'B', notes: [{ measure: 1, midi: 60, beats: 0 }] },
    ]);
    r.setFilterTags(['A', 'B']);
    expect(r.getFilterNotes()).toEqual([{ measure: 1, midi: 60, beats: 0 }]);
  });
});

describe('pitchClassFromPitch', () => {
  // Mirror OSMD's Pitch: static getNoteEnumString / accidentalVexflow + the two getters.
  const LETTER = { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'B' };
  const ACC = { sharp: '#', flat: 'b', natural: 'n', doublesharp: '##' };  // none → undefined
  class FakePitch {
    constructor(fundamental, accidental) { this.FundamentalNote = fundamental; this.Accidental = accidental; }
    static getNoteEnumString(t) { return LETTER[t] || ''; }
    static accidentalVexflow(t) { return ACC[t]; }
  }

  test('keeps the notated accidental (the F#-read-as-F fix)', () => {
    expect(pitchClassFromPitch(new FakePitch(5, 'sharp'))).toBe('F#');   // was misread as F
    expect(pitchClassFromPitch(new FakePitch(11, 'flat'))).toBe('Bb');
    expect(pitchClassFromPitch(new FakePitch(7, 'doublesharp'))).toBe('G##');
  });
  test('NONE and NATURAL carry no accidental in the name', () => {
    expect(pitchClassFromPitch(new FakePitch(5, 'none'))).toBe('F');      // accidentalVexflow → undefined
    expect(pitchClassFromPitch(new FakePitch(5, 'natural'))).toBe('F');   // "n" → stripped
  });
  test('null pitch or a non-OSMD object → null (caller falls back to the VexFlow key)', () => {
    expect(pitchClassFromPitch(null)).toBeNull();
    expect(pitchClassFromPitch({ FundamentalNote: 5, Accidental: 'sharp' })).toBeNull();
  });
});

describe('clusterBandsByGap (system clustering, zoom-scaled gap)', () => {
  // Three wrapped systems at y≈100/200/300 (≈100 between mids), each a ~20-tall notehead band.
  const mids = [
    { top: 90, bottom: 110, mid: 100 },
    { top: 95, bottom: 115, mid: 105 },
    { top: 190, bottom: 210, mid: 200 },
    { top: 290, bottom: 310, mid: 300 },
  ];
  test('separates systems when the gap threshold is below the inter-system gap', () => {
    expect(clusterBandsByGap(mids, 60)).toHaveLength(3);
  });
  test('zoomed-down coords with a fixed gap merge into one band — the mobile bug — and a zoom-scaled gap recovers', () => {
    const z = 0.4;
    const scaled = mids.map((m) => ({ top: m.top * z, bottom: m.bottom * z, mid: m.mid * z }));
    expect(clusterBandsByGap(scaled, 60)).toHaveLength(1);        // fixed 60 collapses all lines
    expect(clusterBandsByGap(scaled, 60 * z)).toHaveLength(3);    // gap × zoom restores the 3 systems
  });
  test('empty input → []', () => {
    expect(clusterBandsByGap([], 60)).toEqual([]);
  });
});

import { pitchClassesOf, topChordPerMeasure } from './music-render.js';

describe('pitchClassesOf', () => {
  test('dedupes by name, preserves first-seen order', () => {
    expect(pitchClassesOf([{ name: 'C' }, { name: 'E' }, { name: 'C' }, { name: 'G' }]))
      .toEqual(['C', 'E', 'G']);
  });
  test('ignores entries without a name', () => {
    expect(pitchClassesOf([{ name: 'C' }, {}, { name: null }, { name: 'G' }])).toEqual(['C', 'G']);
  });
  test('null/empty input → []', () => {
    expect(pitchClassesOf(null)).toEqual([]);
    expect(pitchClassesOf([])).toEqual([]);
  });
});

describe('topChordPerMeasure', () => {
  test('takes the first chord of each measure that has one', () => {
    const areas = [
      { measure: 1, chords: [{ name: 'C' }, { name: 'Am' }] },
      { measure: 2, chords: [] },
      { measure: 3, chords: [{ name: 'G' }] },
    ];
    expect(topChordPerMeasure(areas)).toEqual([
      { measure: 1, chord: { name: 'C' } },
      { measure: 3, chord: { name: 'G' } },
    ]);
  });
  test('null input → []', () => {
    expect(topChordPerMeasure(null)).toEqual([]);
  });
});

import { octaveFromMidi, noteSetOf, midiFromVexKey, eventsOf } from './music-render.js';

describe('midiFromVexKey', () => {
  test('parses a VexFlow key (note/octave) into a MIDI number', () => {
    expect(midiFromVexKey('c/4')).toBe(60);    // C4
    expect(midiFromVexKey('b/3')).toBe(59);    // B3 — the register a borrowed B should keep
    expect(midiFromVexKey('bb/3')).toBe(58);   // Bb3
    expect(midiFromVexKey('f#/4')).toBe(66);   // F#4
    expect(midiFromVexKey('cn/5')).toBe(72);   // natural marker stripped → C5
  });
  test('invalid / octaveless input → null', () => {
    expect(midiFromVexKey('b')).toBeNull();
    expect(midiFromVexKey('')).toBeNull();
    expect(midiFromVexKey(null)).toBeNull();
  });
});

describe('octaveFromMidi', () => {
  test('C4 = 60 → "4", E2 = 40 → "2", E4 = 64 → "4"', () => {
    expect(octaveFromMidi(60)).toBe('4');
    expect(octaveFromMidi(40)).toBe('2');
    expect(octaveFromMidi(64)).toBe('4');
  });
  test('B3 = 59 → "3" (octave boundary at C)', () => {
    expect(octaveFromMidi(59)).toBe('3');
  });
  test('non-number → null', () => {
    expect(octaveFromMidi(undefined)).toBeNull();
  });
});

describe('noteSetOf', () => {
  test('keeps name+octave, dedupes same pitch, preserves first-seen order', () => {
    expect(noteSetOf([
      { name: 'C', midi: 60 }, { name: 'E', midi: 64 },
      { name: 'C', midi: 60 }, { name: 'C', midi: 72 },
    ])).toEqual([
      { name: 'C', octave: '4' }, { name: 'E', octave: '4' }, { name: 'C', octave: '5' },
    ]);
  });
  test('ignores entries without a name; null/empty → []', () => {
    expect(noteSetOf([{ name: 'C', midi: 60 }, {}, { name: null, midi: 1 }]))
      .toEqual([{ name: 'C', octave: '4' }]);
    expect(noteSetOf(null)).toEqual([]);
  });
});

describe('eventsOf', () => {
  test('keeps midi+onset+duration in onset order, drops non-numeric midi, defaults missing beat/dur', () => {
    expect(eventsOf([
      { midi: 64, onsetBeats: 2, durBeats: 1 },
      { midi: 60, onsetBeats: 0, durBeats: 2 },
      { midi: 67, onsetBeats: 0 },            // shares onset 0 → same beat (chord); dur defaults to 1
      {}, { midi: null, onsetBeats: 1 },      // dropped (no numeric midi)
    ])).toEqual([
      { midi: 60, beat: 0, durBeats: 2 },
      { midi: 67, beat: 0, durBeats: 1 },
      { midi: 64, beat: 2, durBeats: 1 },
    ]);
    expect(eventsOf(null)).toEqual([]);
  });
});

import { stepWindowAnchors } from './music-render.js';

describe('stepWindowAnchors', () => {
  const n = 10;
  test('moveRight slides both, fixed width; clamps at the end', () => {
    expect(stepWindowAnchors(2, 4, n, 'moveRight')).toEqual({ a: 3, b: 5 });
    expect(stepWindowAnchors(7, 9, n, 'moveRight')).toEqual({ a: 7, b: 9 }); // b at last → no move
  });
  test('moveLeft slides both; clamps at the start', () => {
    expect(stepWindowAnchors(2, 4, n, 'moveLeft')).toEqual({ a: 1, b: 3 });
    expect(stepWindowAnchors(0, 3, n, 'moveLeft')).toEqual({ a: 0, b: 3 }); // a at 0 → no move
  });
  test('expand grows at the end, then falls back to the start edge', () => {
    expect(stepWindowAnchors(2, 4, n, 'expand')).toEqual({ a: 2, b: 5 });
    expect(stepWindowAnchors(3, 9, n, 'expand')).toEqual({ a: 2, b: 9 }); // b at last → grow start
    expect(stepWindowAnchors(0, 9, n, 'expand')).toEqual({ a: 0, b: 9 }); // already full
  });
  test('shrink shrinks at the end but never below one note', () => {
    expect(stepWindowAnchors(2, 4, n, 'shrink')).toEqual({ a: 2, b: 3 });
    expect(stepWindowAnchors(5, 5, n, 'shrink')).toEqual({ a: 5, b: 5 }); // single note → stays
  });
  test('normalizes a reversed range before stepping', () => {
    expect(stepWindowAnchors(6, 3, n, 'moveRight')).toEqual({ a: 4, b: 7 });
  });
});

import { stepWindowToBand } from './music-render.js';

describe('stepWindowToBand', () => {
  // 9 notes across 3 lines: band 0 = idx0-2, band 1 = idx3-5, band 2 = idx6-8.
  const bandOf = [0, 0, 0, 1, 1, 1, 2, 2, 2];
  test('moveDown jumps to the next line at the same position-in-line, keeping width', () => {
    expect(stepWindowToBand(bandOf, 0, 1, +1)).toEqual({ a: 3, b: 4 }); // line0 pos0 → line1 pos0
    expect(stepWindowToBand(bandOf, 1, 2, +1)).toEqual({ a: 4, b: 5 }); // pos1 preserved
  });
  test('moveUp jumps to the previous line', () => {
    expect(stepWindowToBand(bandOf, 4, 5, -1)).toEqual({ a: 1, b: 2 });
  });
  test('no line in that direction → unchanged', () => {
    expect(stepWindowToBand(bandOf, 0, 1, -1)).toEqual({ a: 0, b: 1 }); // already top line
    expect(stepWindowToBand(bandOf, 6, 7, +1)).toEqual({ a: 6, b: 7 }); // already bottom line
  });
  test('clamps position when the target line is shorter', () => {
    const ragged = [0, 0, 0, 0, 1, 1]; // line0 has 4, line1 has 2
    expect(stepWindowToBand(ragged, 3, 3, +1)).toEqual({ a: 5, b: 5 }); // pos3 → clamp to last (pos1)
  });
  test('empty input is safe', () => {
    expect(stepWindowToBand([], 0, 0, +1)).toEqual({ a: 0, b: 0 });
  });
});

import { swapOverlayLayer } from './music-render.js';
import { svgHtmlLabel } from './music-render.js';

describe('svgHtmlLabel', () => {
  // Labels are HTML in a <foreignObject> (not SVG <text>) so glyphs don't collapse on Android/Blink
  // after OSMD's font loads. These pin the structure + positioning the renderer relies on.
  test('wraps the text in a foreignObject > div with the given text', () => {
    const fo = svgHtmlLabel(document, { x: 10, y: 20, fontSize: 9, text: 'Emin+9' });
    expect(fo.tagName.toLowerCase()).toBe('foreignobject');
    const div = fo.firstChild;
    expect(div.tagName.toLowerCase()).toBe('div');
    expect(div.textContent).toBe('Emin+9');
    expect(fo.querySelector('text')).toBeNull();   // must NOT be an SVG <text>
  });

  test("anchor 'start' puts the box left edge at x; baseline maps to box top", () => {
    const fo = svgHtmlLabel(document, { x: 50, y: 30, fontSize: 9, anchor: 'start', text: 'C' });
    expect(Number(fo.getAttribute('x'))).toBe(50);
    expect(Number(fo.getAttribute('y'))).toBe(30 - 9);   // y is the baseline → box top = y - fontSize
  });

  test("anchor 'middle' centres the box on x", () => {
    const fo = svgHtmlLabel(document, { x: 100, y: 30, fontSize: 7, anchor: 'middle', text: 'C4' });
    const w = Number(fo.getAttribute('width'));
    expect(Number(fo.getAttribute('x'))).toBe(100 - w / 2);
    expect(fo.firstChild.getAttribute('style')).toContain('text-align:center');
  });

  test('applies font-size and caller css to the div', () => {
    const fo = svgHtmlLabel(document, { x: 0, y: 0, fontSize: 11, css: 'color:#c62828;font-weight:700;', text: 'G' });
    const style = fo.firstChild.getAttribute('style');
    expect(style).toContain('font-size:11px');
    expect(style).toContain('color:#c62828');
    expect(style).toContain('font-weight:700');
  });
});

describe('swapOverlayLayer', () => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const mkSvg = () => document.createElementNS(SVG_NS, 'svg');

  test('builds a fresh layer and returns true on success', () => {
    const svg = mkSvg();
    const ok = swapOverlayLayer(svg, 'lyr', (layer) => {
      const t = document.createElementNS(SVG_NS, 'text'); t.textContent = 'A'; layer.appendChild(t);
    });
    expect(ok).toBe(true);
    expect(svg.querySelectorAll('g.lyr').length).toBe(1);
    expect(svg.querySelector('g.lyr text').textContent).toBe('A');
  });

  test('a throwing build leaves the PREVIOUS layer intact and returns false', () => {
    const svg = mkSvg();
    swapOverlayLayer(svg, 'lyr', (layer) => { const t = document.createElementNS(SVG_NS, 'text'); t.textContent = 'first'; layer.appendChild(t); });
    const ok = swapOverlayLayer(svg, 'lyr', () => { throw new Error('getBBox boom'); });
    expect(ok).toBe(false);
    expect(svg.querySelectorAll('g.lyr').length).toBe(1);                 // still exactly one
    expect(svg.querySelector('g.lyr text').textContent).toBe('first');   // the OLD one — not blanked
  });

  test('a successful build replaces the old layer (no accumulation)', () => {
    const svg = mkSvg();
    swapOverlayLayer(svg, 'lyr', (l) => { const t = document.createElementNS(SVG_NS, 'text'); t.textContent = '1'; l.appendChild(t); });
    swapOverlayLayer(svg, 'lyr', (l) => { const t = document.createElementNS(SVG_NS, 'text'); t.textContent = '2'; l.appendChild(t); });
    expect(svg.querySelectorAll('g.lyr').length).toBe(1);
    expect(svg.querySelector('g.lyr text').textContent).toBe('2');
  });
});

describe('stripBracketOnlyTuplets', () => {
  const note = (dur, extra = '') => `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${dur}</duration><type>16th</type>${extra}</note>`;
  const wrap = (notes) => `<score-partwise><part id="P1"><measure number="1">${notes}</measure></part></score-partwise>`;
  const bracket = '<notations><tuplet type="start" number="1"/></notations>';
  const ratio = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';

  test('drops a bracket on a note with no ratio — the shape that freezes OSMD', () => {
    const out = stripBracketOnlyTuplets(wrap(note(6, bracket)));
    expect(out).not.toContain('<tuplet');
    expect(out).toContain('<duration>6</duration>');   // the note itself is untouched
  });

  test('keeps a bracket on a real tuplet note', () => {
    expect(stripBracketOnlyTuplets(wrap(note(4, ratio + bracket)))).toContain('<tuplet');
  });

  test('returns the input unchanged when there is no tuplet markup at all', () => {
    const src = wrap(note(6));
    expect(stripBracketOnlyTuplets(src)).toBe(src);
  });

  test('a file whose brackets all have ratios comes back byte-identical', () => {
    const src = wrap(note(4, ratio + bracket));
    expect(stripBracketOnlyTuplets(src)).toBe(src);
  });

  test('unparseable or empty input is passed through, never thrown on', () => {
    expect(stripBracketOnlyTuplets('')).toBe('');
    expect(stripBracketOnlyTuplets(null)).toBe('');
    expect(stripBracketOnlyTuplets('<tuplet not xml')).toBe('<tuplet not xml');
  });
});

describe('highlightExtraNotes persistence', () => {
  // OSMD's Pitch surface pitchClassFromPitch + the MIDI derivation rely on.
  class FakePitch {
    constructor(halfTone) { this.FundamentalNote = 0; this.Accidental = 0; this._h = halfTone; }
    getHalfTone() { return this._h; }
    static getNoteEnumString() { return 'C'; }
    static accidentalVexflow() { return ''; }
  }

  // Fake OSMD whose render() REBUILDS the notehead SVG (fresh, default-colored <path>) — exactly
  // what OSMD's deferred/font-load re-render does, wiping any paint we applied directly.
  function fakeGraphicOsmd() {
    const gnote = {
      vfnote: [{ attrs: { el: null }, keys: ['c/4'] }],
      vfnoteIndex: 0,
      sourceNote: { Pitch: new FakePitch(48) },   // C4 → MIDI 60
    };
    const measure = { parentSourceMeasure: { MeasureNumber: 1 },
      staffEntries: [{ graphicalVoiceEntries: [{ notes: [gnote] }] }] };
    function rebuildNotehead() {
      const root = document.createElement('div');
      const head = document.createElement('span'); head.setAttribute('class', 'vf-notehead');
      const path = document.createElement('path'); path.setAttribute('fill', '#000000');
      head.appendChild(path); root.appendChild(head);
      document.body.appendChild(root);              // connected → not skipped by the isConnected guard
      gnote.vfnote[0].attrs.el = root;
    }
    return {
      calls: [], Zoom: 1, Sheet: { SourceMeasures: [{}] },
      graphic: { measureList: [[measure]] },
      setOptions(o) { this.calls.push(['setOptions', o]); },
      load() { this.calls.push(['load']); return Promise.resolve(); },
      render() { this.calls.push(['render']); rebuildNotehead(); },
      _gnote: gnote,
    };
  }
  const fillOf = (osmd) => osmd._gnote.vfnote[0].attrs.el.querySelector('path').getAttribute('fill');

  test('re-applies the added-note color after a re-render wipes the SVG', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    const n = r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828');
    expect(n).toBe(1);
    expect(fillOf(osmd)).toBe('#C62828');
    // OSMD fires a deferred render (post-construction ~1ms / font load) that rebuilds the notehead.
    osmd.render();
    expect(fillOf(osmd)).toBe('#C62828');   // must be re-applied, not left default
  });

  test('a re-layout keeps the lit noteheads lit in their colour; a plain redraw does not', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    expect(r.highlightNoteGroup([{ measure: 1, pc: 0, inBar: 0 }], [1, 1], 1)).toHaveLength(1);
    const lit = fillOf(osmd);
    expect(lit).not.toBe('#000000');
    r.relayout(900);
    expect(fillOf(osmd)).toBe(lit);
    r.applyResponsiveZoom(900);   // loading a piece / explicit redraw clears
    expect(fillOf(osmd)).toBe('#000000');
  });

  test('a change of zoom level keeps the lit noteheads lit in their colour', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    expect(r.highlightNoteGroup([{ measure: 1, pc: 0, inBar: 0 }], [1, 1], 1)).toHaveLength(1);
    const lit = fillOf(osmd);
    r.setUserZoom(1.5);
    expect(fillOf(osmd)).toBe(lit);
  });

  test('loading a new piece drops stale added-note marks', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<a/>' });
    r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828');
    await r.loadDetail({ format: 'musicxml', source: '<b/>' });   // fresh piece — no marks
    osmd.render();
    expect(fillOf(osmd)).toBe('#000000');
  });

  // While the Suppress-notes toggle is on, the point of the sheet is to show WHICH notes are silenced.
  // Every other painter — tag colours, the variation's added-note ink — runs after the suppression
  // grey and used to bury it, so a suppressed note could look perfectly normal while playing silently.
  const DIM = '#d6d6d6';
  const suppressed = async (osmd, r) => {
    r.setSuppressedNotes([{ measure: 1, midi: 60, beats: 0 }]);
    osmd.render();
  };

  // A rest reaches this code as a StaveNote with a real .vf-notehead and a PLACEHOLDER VexFlow key —
  // b/4 for most rests, d/5 for a whole rest. It has no Pitch, so the vexKey fallback used to read that
  // placeholder and enter the rest into the note stream as a B4/D5 that nothing can sound.
  test('a rest is not a note: its placeholder key does not become a pitch', async () => {
    const osmd = fakeGraphicOsmd();
    // Same graphical shape as the real note beside it; only isRest tells them apart.
    const rest = { vfnote: [{ attrs: { el: null }, keys: ['b/4'] }], vfnoteIndex: 0,
      sourceNote: { Pitch: null, isRest: () => true } };
    const root = document.createElement('div');
    const head = document.createElement('span'); head.setAttribute('class', 'vf-notehead');
    head.appendChild(document.createElement('path'));
    root.appendChild(head); document.body.appendChild(root);
    rest.vfnote[0].attrs.el = root;
    osmd.graphic.measureList[0][0].staffEntries[0].graphicalVoiceEntries[0].notes.push(rest);
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    expect(r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828')).toBe(1);   // the real C4 is there
    expect(r.highlightExtraNotes([{ measure: 1, midi: 71 }], '#C62828')).toBe(0);   // the rest's b/4 is not
  });

  test('suppress mode ON: the grey survives a tag colour', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.setTagRegistry([{ name: 't', color: '#1565c0' }]);
    r.setPatterns([{ name: 't', notes: [{ measure: 1, midi: 60, beats: 0 }] }]);
    r.setSuppressMode(true);
    await suppressed(osmd, r);
    expect(fillOf(osmd)).toBe(DIM);
  });

  test('suppress mode ON: the grey survives the variation added-note ink too', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828');
    r.setSuppressMode(true);
    await suppressed(osmd, r);
    expect(fillOf(osmd)).toBe(DIM);
  });

  test('suppress mode OFF: colours win again, so a motif stays readable', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828');
    r.setSuppressMode(false);
    await suppressed(osmd, r);
    expect(fillOf(osmd)).toBe('#C62828');
  });

  test('suppress mode ON but nothing suppressed: ordinary colours', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828');
    r.setSuppressMode(true);
    osmd.render();
    expect(fillOf(osmd)).toBe('#C62828');
  });

  test('Hear all lifts the grey even in suppress mode — that is what it is for', async () => {
    const osmd = fakeGraphicOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.highlightExtraNotes([{ measure: 1, midi: 60 }], '#C62828');
    r.setSuppressMode(true);
    // Order matters: setSuppressedNotes REPLACES the whole suppression state and clears hearAll, so
    // the note has to be suppressed before Hear-all is switched on.
    r.setSuppressedNotes([{ measure: 1, midi: 60, beats: 0 }]);
    osmd.render();
    expect(fillOf(osmd)).toBe(DIM);          // suppressed and shown as such
    r.setHearAll(true);
    osmd.render();
    expect(fillOf(osmd)).toBe('#C62828');    // …until Hear all lifts it
  });
});

// A tag is stored as (midi, beats) with no voice. In a combined / two-hand score a UNISON — the same
// pitch at the same moment in both hands — gives such an id two candidate noteheads, and taking the
// wrong one drags the other hand into the search scope. Beethoven's "Marmotte" m2 (E minor) is the
// case that surfaced it: the left hand plays E2 B2 E3 while the right hand holds E3.
describe('resolveTagIndices — voice-coherent tag resolution', () => {
  const O = (midi, onsetBeats, voice) => ({ midi, onsetBeats, voice });
  const ordered = [
    O(52, 3, 'rh'),     // 0  E3 right hand
    O(40, 3, 'lh'),     // 1  E2 left hand    ← tagged
    O(47, 3.5, 'lh'),   // 2  B2 left hand    ← tagged
    O(52, 4, 'rh'),     // 3  E3 right hand   (drawn first — the old code took this one)
    O(52, 4, 'lh'),     // 4  E3 left hand    ← tagged
  ];
  const tag = [{ midi: 40, beats: 3 }, { midi: 47, beats: 3.5 }, { midi: 52, beats: 4 }];

  test('a unison resolves to the voice the rest of the tag lives in', () => {
    expect(resolveTagIndices(tag, ordered)).toEqual([1, 2, 4]);
  });

  test('ids that match nothing are dropped; the result stays in reading order', () => {
    const withGhost = [{ midi: 99, beats: 0 }, ...tag];
    expect(resolveTagIndices(withGhost, ordered)).toEqual([1, 2, 4]);
  });

  test('every note ambiguous → first candidate, the long-standing fallback', () => {
    const both = [O(52, 4, 'rh'), O(52, 4, 'lh')];
    expect(resolveTagIndices([{ midi: 52, beats: 4 }], both)).toEqual([0]);
  });

  test('a tag that genuinely spans both hands keeps each note in its own voice', () => {
    const spanning = [{ midi: 52, beats: 3 }, { midi: 47, beats: 3.5 }];   // rh E3 + lh B2
    expect(resolveTagIndices(spanning, ordered)).toEqual([0, 2]);
  });

  test('empty / missing input is not an error', () => {
    expect(resolveTagIndices(null, ordered)).toEqual([]);
    expect(resolveTagIndices([], ordered)).toEqual([]);
  });
});

// Auto-scroll decision for the Follow toggle. Scrolling on every note twitches, so the cursor is left
// alone inside a comfort band and only re-parked once it leaves.
describe('followScrollTop', () => {
  const view = { scrollTop: 0, viewHeight: 600, contentHeight: 3000 };

  test('a cursor comfortably in view is left alone', () => {
    expect(followScrollTop({ ...view, cursorTop: 250, cursorBottom: 300 })).toBeNull();
  });

  test('a cursor below the fold is parked a third of the way down', () => {
    expect(followScrollTop({ ...view, cursorTop: 900, cursorBottom: 950 })).toBe(700);
  });

  test('a cursor scrolled off the top brings the view back up', () => {
    expect(followScrollTop({ ...view, scrollTop: 1000, cursorTop: 900, cursorBottom: 950 })).toBe(700);
  });

  test('inside the margin band still counts as out of view', () => {
    // margin = min(600*0.2, 120) = 120, so the band is [120, 480] at scrollTop 0.
    expect(followScrollTop({ ...view, cursorTop: 470, cursorBottom: 520 })).not.toBeNull();
    expect(followScrollTop({ ...view, cursorTop: 130, cursorBottom: 170 })).toBeNull();
  });

  test('never scrolls past the end of the content, or above the top', () => {
    expect(followScrollTop({ ...view, scrollTop: 0, cursorTop: 2990, cursorBottom: 3000 })).toBe(2400);
    expect(followScrollTop({ ...view, scrollTop: 500, cursorTop: 0, cursorBottom: 10 })).toBe(0);
  });

  test('a sub-pixel move is not worth a scroll', () => {
    expect(followScrollTop({ ...view, scrollTop: 700.4, cursorTop: 900, cursorBottom: 1250 })).toBeNull();
  });

  test('missing or degenerate input is not an error', () => {
    expect(followScrollTop()).toBeNull();
    expect(followScrollTop({ ...view, viewHeight: 0, cursorTop: 10, cursorBottom: 20 })).toBeNull();
    expect(followScrollTop({ ...view, cursorTop: null, cursorBottom: null })).toBeNull();
  });

  test('content shorter than the view is pinned to the top, so there is nothing to do', () => {
    expect(followScrollTop({ cursorTop: 500, cursorBottom: 540, scrollTop: 0, viewHeight: 600, contentHeight: 400 }))
      .toBeNull();
    // …and a container somehow scrolled past its own content is brought back to the top.
    expect(followScrollTop({ cursorTop: 1000, cursorBottom: 1040, scrollTop: 300, viewHeight: 600, contentHeight: 400 }))
      .toBe(0);
  });
});

// A cross-voice unison draws TWO noteheads for one sound. If either is lit, the note is lit — and
// reporting the grey twin as dimmed silences a highlighted note during playback, because the player
// matches identities on (midi, beats) and cannot tell the two noteheads apart.
describe('unlitIdentities', () => {
  const N = (midi, beats, dim, measure = 1) => ({ measure, midi, beats, dim });

  test('a grey notehead whose unison twin is lit is NOT reported as dimmed', () => {
    expect(unlitIdentities([N(52, 4, true), N(52, 4, false)])).toEqual([]);
  });

  test('a genuinely dimmed note is still reported', () => {
    expect(unlitIdentities([N(52, 4, true), N(47, 4, false)]))
      .toEqual([{ measure: 1, midi: 52, beats: 4 }]);
  });

  test('both twins dimmed reports the note once, not twice', () => {
    expect(unlitIdentities([N(52, 4, true), N(52, 4, true)]))
      .toEqual([{ measure: 1, midi: 52, beats: 4 }]);
  });

  test('order follows the reading order of the notes', () => {
    expect(unlitIdentities([N(60, 0, true), N(55, 1, true), N(50, 2, true)]))
      .toEqual([{ measure: 1, midi: 60, beats: 0 }, { measure: 1, midi: 55, beats: 1 }, { measure: 1, midi: 50, beats: 2 }]);
  });

  test('nothing dimmed, or no input, yields an empty list', () => {
    expect(unlitIdentities([N(52, 4, false)])).toEqual([]);
    expect(unlitIdentities([])).toEqual([]);
    expect(unlitIdentities()).toEqual([]);
  });
});

// A motif is a RUN of notes. Narrowing playback to a phrase's bars must therefore weigh whole
// occurrences: keeping the notes of a straddling match that happen to fall inside plays a fragment of
// the tune. This was real — a five-note motif scoped to one phrase came out as four notes.
describe('groupsInsideBars', () => {
  const g = (name, from, to) => ({ name, from, to, notes: [{ measure: from }, { measure: to }] });

  test('keeps an occurrence that lies wholly inside', () => {
    expect(groupsInsideBars([g('a', 10, 12)], [[9, 16]]).map((x) => x.name)).toEqual(['a']);
  });

  test('drops one that straddles the end — that is the fragment bug', () => {
    expect(groupsInsideBars([g('a', 15, 18)], [[9, 16]])).toEqual([]);
  });

  test('drops one that straddles the start', () => {
    expect(groupsInsideBars([g('a', 7, 10)], [[9, 16]])).toEqual([]);
  });

  test('drops one wholly outside', () => {
    expect(groupsInsideBars([g('a', 30, 32)], [[9, 16]])).toEqual([]);
  });

  test('an occurrence touching either edge exactly is inside', () => {
    expect(groupsInsideBars([g('a', 9, 16)], [[9, 16]]).map((x) => x.name)).toEqual(['a']);
  });

  test('several ranges: inside ANY one of them counts', () => {
    const groups = [g('a', 10, 12), g('b', 26, 28), g('c', 20, 22)];
    expect(groupsInsideBars(groups, [[9, 16], [25, 32]]).map((x) => x.name)).toEqual(['a', 'b']);
  });

  test('no bars means no narrowing', () => {
    const groups = [g('a', 10, 12), g('b', 99, 99)];
    expect(groupsInsideBars(groups, null)).toBe(groups);
    expect(groupsInsideBars(groups, [])).toBe(groups);
  });

  test('a group with no measures is not guessed at', () => {
    expect(groupsInsideBars([{ name: 'a', from: null, to: null, notes: [] }], [[1, 8]])).toEqual([]);
  });
});

describe('formatMeasureRanges', () => {
  test('collapses consecutive runs and keeps isolated bars', () => {
    expect(formatMeasureRanges([2, 3, 4, 7, 9, 10])).toBe('2–4, 7, 9–10');
  });

  test('de-dupes and sorts — callers hand it one entry per note', () => {
    expect(formatMeasureRanges([7, 2, 3, 2, 3, 7])).toBe('2–3, 7');
  });

  test('caps the list and says it was capped', () => {
    expect(formatMeasureRanges([1, 3, 5, 7, 9], 3)).toBe('1, 3, 5, …');
  });

  test('nothing to say for an empty or junk list', () => {
    expect(formatMeasureRanges([])).toBe('');
    expect(formatMeasureRanges(null)).toBe('');
    expect(formatMeasureRanges([null, undefined, NaN])).toBe('');
  });

  test('a single bar is just that bar', () => {
    expect(formatMeasureRanges([11, 11])).toBe('11');
  });
});

// One phrase per line rests on this: OSMD only breaks where <print new-system="yes"> says, and only once
// its rule is on — at which point the score's OWN breaks would come alive too, so they have to go.
describe('setSystemBreaks', () => {
  const score = (measures) => `<?xml version="1.0"?><score-partwise><part id="P1">${measures}</part></score-partwise>`;
  const bar = (n, inner = '') => `<measure number="${n}">${inner}<note><pitch><step>C</step><octave>4</octave></pitch></note></measure>`;
  const systemsIn = (xml) => [...xml.matchAll(/<measure number="(\d+)">\s*<print[^>]*new-system="yes"/g)].map((m) => m[1]);

  test('marks exactly the bars asked for', () => {
    const out = setSystemBreaks(score(bar(1) + bar(2) + bar(3) + bar(4)), [2, 4]);
    expect(systemsIn(out)).toEqual(['2', '4']);
  });

  test("the score's own breaks are removed, so only ours decide the layout", () => {
    // Without this the rule would activate breaks nobody asked for — a real library file carries four.
    const src = score(bar(1, '<print new-system="yes"/>') + bar(2) + bar(3, '<print new-page="yes"/>'));
    const out = setSystemBreaks(src, [2]);
    expect(systemsIn(out)).toEqual(['2']);
    expect(out).not.toContain('new-page');
  });

  test('an empty list strips every break and adds none', () => {
    const src = score(bar(1, '<print new-system="yes"/>') + bar(2));
    expect(setSystemBreaks(src, []).includes('new-system')).toBe(false);
    expect(setSystemBreaks(src, null).includes('new-system')).toBe(false);
  });

  test('an existing <print> is reused, keeping whatever else it says', () => {
    const src = score(bar(1) + bar(2, '<print><staff-layout><staff-distance>70</staff-distance></staff-layout></print>'));
    const out = setSystemBreaks(src, [2]);
    expect(systemsIn(out)).toEqual(['2']);
    expect(out).toContain('staff-distance');
    expect(out.match(/<print/g).length).toBe(1);   // reused, not a second one
  });

  test('bars that are not in the score are simply not there to mark', () => {
    const out = setSystemBreaks(score(bar(1) + bar(2)), [2, 99]);
    expect(systemsIn(out)).toEqual(['2']);
  });

  test('printed numbers, not positions — a pickup piece starting at 0 is matched as written', () => {
    const out = setSystemBreaks(score(bar(0) + bar(1) + bar(2)), [1]);
    expect(systemsIn(out)).toEqual(['1']);
  });

  test('unparseable or empty input comes back untouched', () => {
    expect(setSystemBreaks('<score', [1])).toBe('<score');
    expect(setSystemBreaks('', [1])).toBe('');
    expect(setSystemBreaks(null, [1])).toBe('');
  });
});

// Typed by hand into a comparison box, so it takes whatever spelling of a bar range comes naturally.
describe('parseBarRange', () => {
  test('the spellings a person actually types', () => {
    expect(parseBarRange('4-8')).toEqual([4, 8]);
    expect(parseBarRange('m4–8')).toEqual([4, 8]);      // en dash, and the m people say out loud
    expect(parseBarRange(' 4 , 8 ')).toEqual([4, 8]);
    expect(parseBarRange('4 8')).toEqual([4, 8]);
  });

  test('one number is that bar alone', () => {
    expect(parseBarRange('7')).toEqual([7, 7]);
  });

  test('backwards is read as written, not refused', () => {
    expect(parseBarRange('12-9')).toEqual([9, 12]);
  });

  test('a phrase name is null, so the caller tries it as a name instead of drawing a bar', () => {
    expect(parseBarRange('A')).toBeNull();
    expect(parseBarRange('B2')).toBeNull();      // NOT bar 2 — this drew the wrong music before
    expect(parseBarRange('B2\u2032')).toBeNull();
    expect(parseBarRange('Chorus')).toBeNull();
    expect(parseBarRange('')).toBeNull();
    expect(parseBarRange(null)).toBeNull();
  });
});

import { fitNameLine } from './music-render.js';

describe('fitNameLine', () => {
  // One staff line's labels in screen px: noteheads at x (centre) and y (top); em / emShort are the
  // widths of "F#4" / "F#" per px of font size.
  const row = (xs, y = 0, em = 1.6, emShort = 1) => xs.map((x) => ({ x, y, em, emShort }));
  test('labels with room keep the largest size and their octave', () => {
    expect(fitNameLine(row([0, 60, 120]))).toEqual({ px: 11.5, short: false });
  });
  test('closer labels shrink until they fit', () => {
    // 20 px apart: 1.6 * px + 3 must be <= 20, so px <= 10.6
    expect(fitNameLine(row([0, 20, 40, 60]))).toEqual({ px: 10.5, short: false });
  });
  test('when even the smallest full names touch, the whole line keeps only the letters, at the largest size that fits', () => {
    // 14 px apart: full names need 1.6 * 8 + 3 = 15.8 (too wide); letters fit at 1 * px + 3 <= 14, so px 11
    expect(fitNameLine(row([0, 14, 28, 200]))).toEqual({ px: 11, short: true });
  });
  test('letters at the smallest size when nothing else fits', () => {
    expect(fitNameLine(row([0, 4, 8]))).toEqual({ px: 8, short: true });
  });
  test('noteheads far apart up and down never touch', () => {
    expect(fitNameLine([{ x: 0, y: 0, em: 1.6, emShort: 1 }, { x: 5, y: 80, em: 1.6, emShort: 1 }])).toEqual({ px: 11.5, short: false });
  });
  test('the range comes from the caller', () => {
    expect(fitNameLine(row([0, 20]), { maxPx: 9, minPx: 6 })).toEqual({ px: 9, short: false });
    expect(fitNameLine(row([0, 10]), { maxPx: 9, minPx: 6 })).toEqual({ px: 7, short: true });
  });
  test('no labels is a fit at the largest size', () => {
    expect(fitNameLine([])).toEqual({ px: 11.5, short: false });
  });
});

describe("svgHtmlLabel vAlign 'bottom'", () => {
  test('puts the bottom of a box of the given height at y', () => {
    const fo = svgHtmlLabel(document, { x: 0, y: 50, fontSize: 10, anchor: 'middle', vAlign: 'bottom', height: 12.5, text: 'C4' });
    expect(Number(fo.getAttribute('y'))).toBe(37.5);
    expect(Number(fo.getAttribute('height'))).toBe(12.5);
    expect(fo.firstChild.getAttribute('style')).toContain('line-height:12.5px');
  });
});

import { fingeringEntryNotes } from './music-render.js';

describe('fingeringEntryNotes', () => {
  const note = (ht) => ({ Pitch: { getHalfTone: () => ht } });
  const ins = (n) => ({ sourceNote: n });
  const c = note(0), e = note(4), g = note(7);
  it('orders a chord low to high above the staff', () => {
    expect(fingeringEntryNotes([ins(g), ins(c), ins(e)], 'above')).toEqual([c, e, g]);
  });
  it('reverses below the staff', () => {
    expect(fingeringEntryNotes([ins(c), ins(g), ins(e)], 'below')).toEqual([g, e, c]);
  });
  it('keeps a single note', () => {
    expect(fingeringEntryNotes([ins(e)], 'above')).toEqual([e]);
  });
  it('falls back to document order, flipped when the first is the top note above', () => {
    // duplicate source note forces the fallback branch
    expect(fingeringEntryNotes([ins(g), ins(g), ins(c)], 'above', [c, g])).toEqual([c, g, g]);
    expect(fingeringEntryNotes([ins(c), ins(g), ins(g)], 'above', [c, g])).toEqual([c, g, g]);
    expect(fingeringEntryNotes([ins(c), ins(g), ins(g)], 'below', [c, g])).toEqual([g, g, c]);
  });
});

import { patchStringNumbers } from './music-render.js';

describe('patchStringNumbers', () => {
  const fake = () => {
    const mods = [{ string_number: 'III', radius: 0 }, { string_number: '2', radius: 0 }];
    const orig = jest.fn(function () { return 'done'; });
    return { mods, orig, ns: { VexFlowMeasure: { prototype: { createStringNumber: orig } } } };
  };
  it('wraps once and does not double-wrap', () => {
    const { ns, orig } = fake();
    expect(patchStringNumbers(ns)).toBe(true);
    const first = ns.VexFlowMeasure.prototype.createStringNumber;
    expect(first).not.toBe(orig);
    expect(patchStringNumbers(ns)).toBe(false);
    expect(ns.VexFlowMeasure.prototype.createStringNumber).toBe(first);
  });
  it('turns the Roman numeral into an Arabic one with a circle radius', () => {
    const { ns, orig, mods } = fake();
    patchStringNumbers(ns);
    const out = ns.VexFlowMeasure.prototype.createStringNumber.call({}, { vfStaveNote: { getModifiers: () => mods } });
    expect(out).toBe('done');
    expect(orig).toHaveBeenCalledTimes(1);
    expect(mods[0]).toEqual({ string_number: '3', radius: 8 });
    expect(mods[1]).toEqual({ string_number: '2', radius: 0 });
  });
  it('returns false without the class', () => {
    expect(patchStringNumbers({})).toBe(false);
    expect(patchStringNumbers(null)).toBe(false);
  });
});

describe('bandCoversShownRange', () => {
  test('a band over exactly the drawn bars covers them', () => {
    expect(bandCoversShownRange([8, 8], 8, 8)).toBe(true);
    expect(bandCoversShownRange([3, 6], 3, 6)).toBe(true);
  });
  test('a band over part of the drawn bars does not', () => {
    expect(bandCoversShownRange([8, 8], 1, 32)).toBe(false);
    expect(bandCoversShownRange([3, 6], 2, 6)).toBe(false);
  });
  test('no band covers nothing', () => {
    expect(bandCoversShownRange(null, 1, 4)).toBe(false);
  });
});

import { markLiftedFingerings } from './music-render.js';

describe('markLiftedFingerings: the finger marks of notes lifted early', () => {
  const NS = 'http://www.w3.org/2000/svg';
  function sheet(marks) {
    document.body.innerHTML = '<div id="c"></div>';
    const svg = document.createElementNS(NS, 'svg');
    marks.forEach(([mi, midi, inBar, finger]) => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'vf-text cf-fingering');
      g.setAttribute('data-measure-index', String(mi)); g.setAttribute('data-midi', String(midi)); g.setAttribute('data-beat-in-bar', String(inBar));
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', '100'); t.setAttribute('y', '50'); t.setAttribute('font-size', '15px'); t.setAttribute('fill', '#000000');
      t.textContent = String(finger);
      g.appendChild(t); svg.appendChild(g);
    });
    document.getElementById('c').appendChild(svg);
    return document.getElementById('c');
  }
  const marksOf = (c) => [...c.querySelectorAll('.cf-fingering')];

  test('the mark of a lifted note gets the class, the colour, an arrow and the title; the others stay', () => {
    const c = sheet([[46, 57, 0, 1], [46, 64, 0, 4], [46, 57, 2, 2]]);
    markLiftedFingerings(c, [{ measureIndex: 46, midi: 57, beatInBar: 0, title: 'Lifted early: stops at bar 47, beat 2.5' }]);
    const [a, e, later] = marksOf(c);
    expect(a.classList.contains('cf-lifted')).toBe(true);
    expect(a.querySelector('title').textContent).toBe('Lifted early: stops at bar 47, beat 2.5');
    expect(a.querySelectorAll('path.cf-lift-sign')).toHaveLength(1);
    expect(a.querySelector('text').getAttribute('fill')).not.toBe('#000000');
    expect(a.querySelector('text').textContent).toBe('1');   // the number itself is as it was
    [e, later].forEach((m) => {
      expect(m.classList.contains('cf-lifted')).toBe(false);
      expect(m.querySelector('title')).toBeNull();
      expect(m.querySelector('.cf-lift-sign')).toBeNull();
      expect(m.querySelector('text').getAttribute('fill')).toBe('#000000');
    });
  });

  test('marking again does not stack arrows, and an empty list puts every mark back as it was', () => {
    const c = sheet([[46, 57, 0, 1]]);
    const before = c.innerHTML;
    const list = [{ measureIndex: 46, midi: 57, beatInBar: 0, title: 'Lifted early' }];
    markLiftedFingerings(c, list);
    markLiftedFingerings(c, list);
    expect(c.querySelectorAll('.cf-lift-sign')).toHaveLength(1);
    expect(c.querySelectorAll('title')).toHaveLength(1);
    markLiftedFingerings(c, []);
    expect(c.innerHTML).toBe(before);
  });

  test('the place in the bar is matched to a tick, so a triplet position still finds its mark', () => {
    const c = sheet([[3, 60, 0.6666666666666666, 2]]);
    markLiftedFingerings(c, [{ measureIndex: 3, midi: 60, beatInBar: 0.6667, title: 'Lifted early' }]);
    expect(marksOf(c)[0].classList.contains('cf-lifted')).toBe(true);
  });

  test('nothing to mark on a sheet without finger marks', () => {
    document.body.innerHTML = '<div id="c"><svg></svg></div>';
    expect(() => markLiftedFingerings(document.getElementById('c'), [{ measureIndex: 0, midi: 60, beatInBar: 0 }])).not.toThrow();
    expect(() => markLiftedFingerings(null, [])).not.toThrow();
  });
});

import { nearestGroupNote } from './music-render.js';

describe('nearestGroupNote: the rendered note a search match note stands for', () => {
  const low = { midi: 48, onsetBeats: 4 }, high = { midi: 60, onsetBeats: 4 }, later = { midi: 48, onsetBeats: 6 }, e = { midi: 52, onsetBeats: 4 };
  test('without a pitch: the note of that name nearest to the place in the bar', () => {
    expect(nearestGroupNote([e, later, high], { pc: 0, inBar: 0 }, 4)).toBe(high);
    expect(nearestGroupNote([e, later, high], { pc: 0, inBar: 2 }, 4)).toBe(later);
    expect(nearestGroupNote([e], { pc: 0, inBar: 0 }, 4)).toBeNull();
  });
  test('with a pitch: only notes of exactly that pitch, when the bar has one', () => {
    expect(nearestGroupNote([high, low], { pc: 0, inBar: 0, midi: 48 }, 4)).toBe(low);
    expect(nearestGroupNote([high, later], { pc: 0, inBar: 0, midi: 48 }, 4)).toBe(later);   // the right pitch, further away
    expect(nearestGroupNote([high], { pc: 0, inBar: 0, midi: 48 }, 4)).toBe(high);           // no such pitch drawn: by name
  });
  test('the place in the bar counts in beats', () => {
    const a = { midi: 60, onsetBeats: 0 }, b = { midi: 60, onsetBeats: 3 };
    expect(nearestGroupNote([a, b], { pc: 0, inBar: 2, midi: 60 }, 0, 1.5)).toBe(b);
  });
});

// The cursor sits in a box that scrolls (the phone preview, the fullscreen preview), partly covered by bars and sheets.
describe('scrollCursorIntoView in a scrolling box', () => {
  const rect = (top, bottom) => () => ({ top, bottom, height: bottom - top, width: 2 });
  function setup({ boxTop = 0, boxHeight = 844, scrollHeight = 3000, scrollTop, cursor }) {
    const box = document.createElement('div');
    box.style.overflowY = 'auto';
    Object.defineProperty(box, 'clientHeight', { value: boxHeight });
    Object.defineProperty(box, 'scrollHeight', { value: scrollHeight });
    box.scrollTop = scrollTop;
    box.getBoundingClientRect = rect(boxTop, boxTop + boxHeight);
    box.scrollTo = jest.fn();
    const el = document.createElement('img');
    el.getBoundingClientRect = rect(...cursor);
    box.appendChild(el);
    document.body.appendChild(box);
    const osmd = fakeOsmd();
    osmd.cursor = { cursorElement: el };
    return { box, renderer: createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd }) };
  }
  const insets = { top: 55, bottom: window.innerHeight - 262 };   // 55..262 of the window shows

  afterEach(() => { document.body.innerHTML = ''; });

  test('a cursor under a covering sheet is parked a third of the way down what shows', () => {
    const { box, renderer } = setup({ scrollTop: 433, cursor: [269, 285] });
    expect(renderer.scrollCursorIntoView(insets)).toBe(true);
    expect(box.scrollTo).toHaveBeenCalledWith({ top: 433 + 269 - (55 + 69), behavior: 'smooth' });
  });

  test('a cursor in the part that shows is left alone', () => {
    const { box, renderer } = setup({ scrollTop: 433, cursor: [140, 156] });
    expect(renderer.scrollCursorIntoView(insets)).toBe(false);
    expect(box.scrollTo).not.toHaveBeenCalled();
  });

  test('the box scrolls no further than its own end', () => {
    const { box, renderer } = setup({ scrollTop: 2100, cursor: [728, 744] });
    renderer.scrollCursorIntoView(insets);
    expect(box.scrollTo).toHaveBeenCalledWith({ top: 3000 - 844, behavior: 'smooth' });
  });

  test('a box that starts below the top and runs past the window shows only its part of the window', () => {
    const top = window.innerHeight - 300;   // 300px of the box shows
    const { box, renderer } = setup({ boxTop: top, boxHeight: 600, scrollTop: 0, cursor: [top + 350, top + 370] });
    renderer.scrollCursorIntoView();
    expect(box.scrollTo).toHaveBeenCalledWith({ top: 250, behavior: 'smooth' });
  });
});
