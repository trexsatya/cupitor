/**
 * @jest-environment jsdom
 */
import { nextFretWindow, movedShapeChips, shiftVoicing, shapeSound, shapeParts, shownShape, fingersForShape, buildTrail, cycleIndex, commonPositions, stringArrows, extraKeysForVoicing, fingeringSteps, liftedMarks, init, chipFret } from './fretboard-panel.js';

describe('stringArrows', () => {
  // A string (5) fret3 = C3, fret7 = E3. Voicing stacks both on string 5.
  const voicing = [{ string: 5, fret: 3 }, { string: 5, fret: 7 }];
  test('ascending sequence on one string → an "up" arrow (toward higher frets)', () => {
    const seq = [{ name: 'C', octave: '3' }, { name: 'E', octave: '3' }];
    expect(stringArrows(voicing, seq, true)).toEqual([{ string: 5, minFret: 3, maxFret: 7, dir: 'up' }]);
  });
  test('descending sequence → a "down" arrow', () => {
    const seq = [{ name: 'E', octave: '3' }, { name: 'C', octave: '3' }];
    expect(stringArrows(voicing, seq, true)).toEqual([{ string: 5, minFret: 3, maxFret: 7, dir: 'down' }]);
  });
  test('out-and-back (n1,n2,n1) → a bidirectional arrow', () => {
    const seq = [{ name: 'C', octave: '3' }, { name: 'E', octave: '3' }, { name: 'C', octave: '3' }];
    expect(stringArrows(voicing, seq, true)).toEqual([{ string: 5, minFret: 3, maxFret: 7, dir: 'bi' }]);
  });
  test('no movement (single note, or repeated same fret) → no arrow', () => {
    expect(stringArrows(voicing, [{ name: 'C', octave: '3' }], true)).toEqual([]);
    expect(stringArrows(voicing, [{ name: 'C', octave: '3' }, { name: 'C', octave: '3' }], true)).toEqual([]);
  });
  test('notes on different strings produce no arrow', () => {
    const v = [{ string: 5, fret: 3 }, { string: 4, fret: 2 }];   // C3 on s5, E3 on s4
    const seq = [{ name: 'C', octave: '3' }, { name: 'E', octave: '3' }];
    expect(stringArrows(v, seq, true)).toEqual([]);
  });
});

describe('commonPositions with a tuning', () => {
  test('drop D: string 6 fret 0 is D', () => {
    const voicing = [{ string: 6, fret: 0 }];
    expect([...commonPositions(voicing, [{ name: 'D' }], false, [64, 59, 55, 50, 45, 38])]).toEqual(['6:0']);
    expect([...commonPositions(voicing, [{ name: 'D' }], false)]).toEqual([]);
  });
});

describe('commonPositions', () => {
  test('pitch-class match (matchOctave off): position whose note appears in the previous step', () => {
    // Voicing: low-E open (E2), A/fret3 (C3), D/fret2 (E3). Previous step has C & G (any octave).
    const voicing = [{ string: 6, fret: 0 }, { string: 5, fret: 3 }, { string: 4, fret: 2 }];
    const keys = commonPositions(voicing, [{ name: 'C' }, { name: 'G' }], false);
    expect([...keys]).toEqual(['5:3']);
  });
  test('enharmonic match counts (Db ≡ C#)', () => {
    const voicing = [{ string: 5, fret: 4 }];   // A string fret 4 = C#3
    expect([...commonPositions(voicing, [{ name: 'Db' }], false)]).toEqual(['5:4']);
  });
  test('matchOctave on: requires the same octave, not just pitch class', () => {
    // A/fret3 = C3. Previous step has C4 → NOT common when matching octave; common when not.
    const voicing = [{ string: 5, fret: 3 }];
    expect(commonPositions(voicing, [{ name: 'C', octave: '4' }], true).size).toBe(0);
    expect([...commonPositions(voicing, [{ name: 'C', octave: '3' }], true)]).toEqual(['5:3']);
    expect([...commonPositions(voicing, [{ name: 'C', octave: '4' }], false)]).toEqual(['5:3']);
  });
  test('no previous notes / empty voicing → empty set', () => {
    expect(commonPositions([{ string: 1, fret: 0 }], [], false).size).toBe(0);
    expect(commonPositions(null, [{ name: 'C' }], false).size).toBe(0);
  });
});

describe('extraKeysForVoicing', () => {
  // string 5 / fret 3 = C3 (MIDI 48); string 1 / fret 0 = open high E4 (MIDI 64); string 4 / fret 2 = E3 (MIDI 52).
  const voicing = [{ string: 5, fret: 3 }, { string: 1, fret: 0 }, { string: 4, fret: 2 }];

  test('rings positions whose sounding MIDI is in the highlight set', () => {
    const keys = extraKeysForVoicing(voicing, new Set([48, 64]));
    expect([...keys].sort()).toEqual(['1:0', '5:3']);
  });

  test('a MIDI not present in the voicing produces no key', () => {
    expect([...extraKeysForVoicing(voicing, new Set([100]))]).toEqual([]);
  });

  test('MIDI is register-exact — C4 (60) does not match the C3 (48) position', () => {
    expect([...extraKeysForVoicing(voicing, new Set([60]))]).toEqual([]);
    expect([...extraKeysForVoicing(voicing, new Set([48]))]).toEqual(['5:3']);
  });

  test('empty highlight set or missing voicing → empty set', () => {
    expect(extraKeysForVoicing(voicing, new Set()).size).toBe(0);
    expect(extraKeysForVoicing(null, new Set([48])).size).toBe(0);
    expect(extraKeysForVoicing(voicing, null).size).toBe(0);
  });
});

describe('cycleIndex', () => {
  test('wraps forward and backward', () => {
    expect(cycleIndex(0, 4, +1)).toBe(1);
    expect(cycleIndex(3, 4, +1)).toBe(0);
    expect(cycleIndex(0, 4, -1)).toBe(3);
  });
  test('count of 0 stays at 0', () => {
    expect(cycleIndex(0, 0, +1)).toBe(0);
  });
});

describe('buildTrail', () => {
  const path = { voicings: [['v0'], ['v1'], ['v2']] };       // one fake voicing per step
  const stepVoicings = [[['v0'], ['v0b']], [['v1'], ['v1b']], [['v2']]];

  test('includes steps 0..stepIdx with ages counting back from current', () => {
    const trail = buildTrail(path, stepVoicings, 2, new Map());
    expect(trail).toEqual([
      { voicing: ['v0'], age: 2 },
      { voicing: ['v1'], age: 1 },
      { voicing: ['v2'], age: 0 },
    ]);
  });

  test('a per-step override swaps that step voicing from stepVoicings', () => {
    const overrides = new Map([[1, 1]]); // step 1 → voicing index 1 (v1b)
    const trail = buildTrail(path, stepVoicings, 2, overrides);
    expect(trail[1]).toEqual({ voicing: ['v1b'], age: 1 });
  });

  test('stepIdx 0 yields a single current-step entry', () => {
    expect(buildTrail(path, stepVoicings, 0, new Map())).toEqual([{ voicing: ['v0'], age: 0 }]);
  });

  test('an out-of-range override index is ignored (keeps the path voicing)', () => {
    const overrides = new Map([[1, 9]]);
    const trail = buildTrail(path, stepVoicings, 2, overrides);
    expect(trail[1]).toEqual({ voicing: ['v1'], age: 1 });
  });
});

const XML = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
</measure></part></score-partwise>`;

describe('fingeringSteps', () => {
  const notes = [
    { noteIdx: 0, midi: 64, onset: 0, end: 48, measure: '1', measureIndex: 0, beatInMeasure: 0 },
    { noteIdx: 1, midi: 55, onset: 0, end: 96, measure: '1', measureIndex: 0, beatInMeasure: 0 },
    { noteIdx: 2, midi: 67, onset: 96, end: 144, measure: '2', measureIndex: 1, beatInMeasure: 1.5 },
    { noteIdx: 3, midi: 67, onset: 144, end: 192, measure: '2', measureIndex: 1, beatInMeasure: 2.5, tieContinue: true },
    { noteIdx: 4, midi: 30, onset: 192, end: 240, measure: '2', measureIndex: 1, beatInMeasure: 3.5 },
  ];
  const plan = { assign: {
    0: { string: 1, fret: 0, finger: 0 }, 1: { string: 3, fret: 0, finger: 0 },
    2: { string: 1, fret: 3, finger: 3 }, 3: { string: 1, fret: 3, finger: 3 } } };

  test('fingeringSteps groups by onset', () => {
    const steps = fingeringSteps(notes, plan);
    expect(steps.length).toBe(2);   // tied-to note and unplaced note make no step
    expect(steps[0].name).toBe('m1 · beat 1');
    expect(steps[0].voicing).toEqual([{ string: 1, fret: 0 }, { string: 3, fret: 0 }]);
    expect(steps[0].fingers.get('1:0')).toBe(0);
    expect(steps[0].measures).toEqual([1, 1]);
    expect(steps[0].events).toEqual([{ midi: 64, beat: 0, durBeats: 1 }, { midi: 55, beat: 0, durBeats: 2 }]);
    expect(steps[1].name).toBe('m2 · beat 2.5');
    expect(steps[1].measures).toEqual([2, 2]);
    expect(steps[1].fingers.get('1:3')).toBe(3);
    expect(steps[1].events[0].beat).toBe(2);
  });

  test('the step band number is the renderer\'s own number for the bar', () => {
    const n = (noteIdx, measure, measureIndex) => ({ noteIdx, midi: 64, onset: noteIdx * 48, end: noteIdx * 48 + 48, heldUntil: noteIdx * 48 + 48,
      measure, measureIndex, beatInMeasure: 0, grace: false, tieContinue: false });
    const plan = { assign: { 0: { string: 1, fret: 0, finger: 0 }, 1: { string: 1, fret: 0, finger: 0 } } };
    const numbers = [0, 5];   // a pickup bar, then an excerpt numbered from 5
    expect(fingeringSteps([n(0, 'x', 0), n(1, 'y', 1)], plan, (i) => numbers[i]).map((s) => s.measures)).toEqual([[0, 0], [5, 5]]);
    expect(fingeringSteps([n(0, 'x', 0), n(1, 'y', 1)], plan).map((s) => s.measures)).toEqual([[1, 1], [2, 2]]);
  });
});

describe('liftedMarks: the notes a plan lifts early, as the sheet finds their finger marks', () => {
  const n = (noteIdx, midi, onset, end, measureIndex, beatInMeasure, extra = {}) => ({ noteIdx, midi, onset, end, heldUntil: end,
    measure: String(measureIndex + 47), measureIndex, beatInMeasure, grace: false, tieContinue: false, ...extra });
  const notes = [n(0, 57, 0, 96, 0, 0), n(1, 64, 0, 48, 0, 0), n(2, 65, 72, 96, 0, 1.5), n(3, 60, 144, 192, 1, 0)];

  test('one entry per lifted note: its bar, pitch and place in the bar, and where the finger lets go', () => {
    expect(liftedMarks(notes, { releases: [{ noteIdx: 0, at: 72 }] })).toEqual([
      { measureIndex: 0, midi: 57, beatInBar: 0, title: 'Lifted early: stops at bar 47, beat 2.5' }]);
  });

  test('a note lifted in a later bar names that bar', () => {
    expect(liftedMarks(notes, { releases: [{ noteIdx: 2, at: 144 }] })[0].title).toBe('Lifted early: stops at bar 48, beat 1');
  });

  test('no releases, no plan or an unknown note: nothing', () => {
    expect(liftedMarks(notes, { releases: [] })).toEqual([]);
    expect(liftedMarks(notes, { assign: {} })).toEqual([]);
    expect(liftedMarks(notes, null)).toEqual([]);
    expect(liftedMarks(notes, { releases: [{ noteIdx: 99, at: 72 }] })).toEqual([]);
  });

  test('a lift at a time where no note starts still marks the note', () => {
    expect(liftedMarks(notes, { releases: [{ noteIdx: 0, at: 60 }] })).toEqual([
      { measureIndex: 0, midi: 57, beatInBar: 0, title: 'Lifted early' }]);
  });
});

const PHRASE_XML = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
<part id="P1">${[1, 2, 3].map((m) => `<measure number="${m + 9}">${m === 1 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' : ''}${['E', 'G', 'E', 'G'].map((st) => `<note><pitch><step>${st}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`).join('')}</measure>`).join('')}</part></score-partwise>`;

function makePanel({ xml = XML } = {}) {
  document.body.innerHTML = `<details id="p"><svg id="svg"></svg>
    <select id="src"><option value="fingering">F</option><option value="guessed">G</option><option value="window">W</option><option value="matched">M</option><option value="phrases">P</option></select>
    <span id="shapes"><button id="shp"></button><b id="shl"></b><button id="shn"></button></span>
    <label id="ways">Ways <select id="paths"></select></label><label id="combos">C <select id="combos2"></select></label>
    <button id="first"></button><button id="next"></button><input id="stepIn">
    <div id="frow" hidden><select id="opts"></select><input type="checkbox" id="sheet"><input type="checkbox" id="str" checked>
    <label id="tabl" hidden><input type="checkbox" id="tab"> Follow the score's tab</label>
    <button id="keep"></button><span id="fmsg"></span></div>
    <div id="lrow" hidden><span id="llabel"></span><div id="llist"></div></div><div id="lchips" hidden></div><span id="msg"></span>
    <div id="others" hidden></div><input type="checkbox" id="othersChk" checked><input type="checkbox" id="threeChk"></details>`;
  const $ = (id) => document.getElementById(id);
  const renderer = {
    getSourceXml: jest.fn(() => xml),
    setSheetDecorator: jest.fn(() => Promise.resolve()),
    getGuessedChordSequence: jest.fn(() => []), getWindowNoteSet: jest.fn(() => null),
    setChordsSuppressed: jest.fn(),
    highlightStepMeasures: jest.fn(), clearStepHighlight: jest.fn(), hideCursor: jest.fn(), showCursorAtBeat: jest.fn(),
    setLockBrackets: jest.fn(), setLiftedNotes: jest.fn(),
    guessBestKey: jest.fn(() => ({ tonicPc: 0, mode: 'major' })),
  };
  const hooks = { onFingeringChange: jest.fn() };
  const panel = init(renderer, {
    panel: $('p'), svg: $('svg'), firstBtn: $('first'), nextBtn: $('next'), stepInput: $('stepIn'), source: $('src'),
    shapePrev: $('shp'), shapeNext: $('shn'), shapeLabel: $('shl'),
    pathSelect: $('paths'), comboSelect: $('combos2'), msg: $('msg'),
    fingerRow: $('frow'), fingerOpts: $('opts'), fingerSheet: $('sheet'), fingerString: $('str'), fingerTab: $('tab'), fingerTabLabel: $('tabl'),
    fingerKeep: $('keep'), fingerMsg: $('fmsg'),
    lockRow: $('lrow'), lockLabel: $('llabel'), lockList: $('llist'), lockChips: $('lchips'),
    otherFrets: $('others'), otherFretsChk: $('othersChk'), threeNotesChk: $('threeChk'),
  }, hooks);
  return { $, renderer, hooks, panel };
}

// The chip puts the marks on the sheet at once; most tests want the plain panel, so they untick and let the reload settle.
// Picks a source in the source list, as a user does.
function choose($, name) {
  $('src').value = name;
  $('src').dispatchEvent(new Event('change'));
}
async function chipOnly($) {
  choose($, 'fingering');
  $('sheet').checked = false;
  $('sheet').dispatchEvent(new Event('change'));
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
}


describe('Fingering is the source the fretboard starts on', () => {
  const open = async ($) => { $('p').open = true; await new Promise((r) => setTimeout(r)); await Promise.resolve(); };

  test('it is selected at first; nothing is planned and nothing marks the sheet before the fretboard is used', () => {
    const { $, panel, renderer } = makePanel();
    expect(panel.getSource()).toBe('fingering');
    expect($('src').value).toBe('fingering');
    expect($('frow').hidden).toBe(false);
    // what the page does when a piece loads, and after a transpose or a key change
    panel.setKept(null, {}, '', XML, []);
    panel.replanFingering();
    panel.capture();
    panel.setLocks({});
    expect(panel._state.fingering).toBe(null);
    expect(panel._state.steps.length).toBe(0);
    expect($('sheet').checked).toBe(false);
    expect(panel.marksShown()).toBe(false);
    expect(panel.decoratorFor(XML, {}, [])).toBe(null);
    expect(renderer.setSheetDecorator).not.toHaveBeenCalled();
    expect(renderer.setChordsSuppressed).not.toHaveBeenCalledWith(true);
  });

  test('opening the fretboard plans the fingering and puts its marks on the sheet, as picking Fingering does', async () => {
    const { $, panel, renderer } = makePanel();
    panel.setKept(null, {}, '', XML, []);
    await open($);
    expect(panel._state.steps.length).toBeGreaterThan(0);
    expect(panel._state.stepsAreFingering).toBe(true);
    expect($('sheet').checked).toBe(true);
    expect(renderer.setSheetDecorator).toHaveBeenCalledTimes(1);
    expect(typeof renderer.setSheetDecorator.mock.calls[0][0]).toBe('function');
    // from then on a piece that loads is planned at once
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();   // the marks are on the sheet
    renderer.getSourceXml.mockReturnValue(PHRASE_XML);
    panel.setKept(null, {}, '', PHRASE_XML, []);
    expect(panel.getFingering().notes.length).toBe(12);   // the other piece's notes
  });

  test('another source picked first is what opens, and Fingering picked later marks the sheet then', async () => {
    const { $, panel, renderer } = makePanel();
    choose($, 'guessed');
    expect(panel.getSource()).toBe('guessed');
    expect($('sheet').checked).toBe(false);
    await open($);
    expect(panel._state.fingering).toBe(null);
    expect(renderer.setSheetDecorator).not.toHaveBeenCalled();
    choose($, 'fingering');
    expect($('sheet').checked).toBe(true);
    expect(panel._state.stepsAreFingering).toBe(true);
  });

  test('a source the page points to before the fretboard is used opens instead of Fingering', async () => {
    const { $, panel } = makePanel();
    panel.setSource('phrases');
    await open($);
    expect(panel.getSource()).toBe('phrases');
    expect($('sheet').checked).toBe(false);
    expect(panel._state.fingering).toBe(null);
  });

  test('steps handed in (a variation) show with Fingering still selected, and mark nothing', () => {
    const { $, panel, renderer } = makePanel();
    panel.captureSteps([{ name: 'C', notes: [{ name: 'C' }, { name: 'E' }] }]);
    expect(panel._state.steps.length).toBe(1);
    expect($('sheet').checked).toBe(false);
    expect(renderer.setSheetDecorator).not.toHaveBeenCalled();
  });
});

describe('Fingering chip', () => {
  test('a kept fingering is the first option, loads its locks, and a message is shown', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    const planned = panel.getFingering().plan.assign;
    panel.setKept({ ...planned }, { 0: 2 }, '', XML);
    expect($('opts').options[0].textContent).toBe('Kept');
    expect(panel._state.locks).toEqual({ 0: 2 });
    panel.setKept(null, {}, 'Kept fingering no longer matches this piece', XML);
    expect($('opts').options[0].textContent).toMatch(/ · effort/);
    expect($('fmsg').textContent).toContain('no longer matches');
  });

  test('a lock plans again: Kept stays as saved and a new plan is shown', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    const planned = panel.getFingering().plan.assign;
    panel.setKept(JSON.parse(JSON.stringify(planned)), {}, '', XML);
    expect($('opts').selectedOptions[0].textContent).toBe('Kept');
    panel.setLocks({ 0: 2 });
    expect($('opts').options[0].textContent).toBe('Kept');
    expect($('opts').selectedOptions[0].textContent).not.toBe('Kept');
    expect(panel._state.fingering.options[0].assign).toEqual(planned);
    expect(panel.getFingering().plan.assign[0].finger).toBe(2);
  });

  test('a lock that takes the selected plan off the list shows the cheapest new plan, not Kept', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    panel.setKept(JSON.parse(JSON.stringify(panel.getFingering().plan.assign)), {}, '', XML);
    const f = panel._state.fingering;
    f.optIdx = f.options.length - 1;
    f.options[f.optIdx].label = 'Easier, lifts notes early';   // a plan this piece will not offer again
    panel.setLocks({ 0: 2 });
    expect($('opts').options[0].textContent).toBe('Kept');
    expect($('opts').selectedIndex).toBe(1);
    expect(panel.getFingering().plan.assign[0].finger).toBe(2);
  });

  test('the sheet is told which notes the shown plan lifts early, and none once the marks are off', async () => {
    const { $, panel, renderer } = makePanel();
    choose($, 'fingering');
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(renderer.setLiftedNotes).toHaveBeenLastCalledWith([]);   // this plan holds every note
    const f = panel._state.fingering;
    f.options[1] = { ...f.options[1], assign: { ...f.options[1].assign }, releases: [{ noteIdx: 0, at: f.notes[1].onset }] };
    $('opts').value = '1'; $('opts').dispatchEvent(new Event('change'));
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    const list = renderer.setLiftedNotes.mock.calls.at(-1)[0];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ measureIndex: f.notes[0].measureIndex, midi: f.notes[0].midi, beatInBar: f.notes[0].beatInMeasure });
    $('sheet').checked = false; $('sheet').dispatchEvent(new Event('change'));
    expect(renderer.setLiftedNotes).toHaveBeenLastCalledWith([]);
  });

  test('a kept fingering keeps the notes it lifts early', async () => {
    const { $, panel, renderer } = makePanel();
    choose($, 'fingering');
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    const f = panel._state.fingering;
    const releases = [{ noteIdx: 0, at: f.notes[1].onset }];
    panel.setKept(JSON.parse(JSON.stringify(f.plan.assign)), {}, '', XML, [], releases);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect($('opts').selectedOptions[0].textContent).toBe('Kept');
    expect(panel.getFingering().plan.releases).toEqual(releases);
    expect(renderer.setLiftedNotes.mock.calls.at(-1)[0]).toHaveLength(1);
    panel.setKept(JSON.parse(JSON.stringify(f.plan.assign)), {}, '', XML, []);   // kept without lifted notes
    expect(panel.getFingering().plan.releases).toEqual([]);
  });

  test('Kept is offered only while the sheet is the source it was kept for', async () => {
    const { $, panel, renderer } = makePanel();
    await chipOnly($);
    panel.setKept(JSON.parse(JSON.stringify(panel.getFingering().plan.assign)), {}, '', XML);
    renderer.getSourceXml.mockReturnValue(XML.replace('<step>E</step>', '<step>F</step>'));
    panel.replanFingering();
    expect([...$('opts').options].some((o) => o.textContent === 'Kept')).toBe(false);
    renderer.getSourceXml.mockReturnValue(XML);
    panel.replanFingering();
    expect($('opts').options[0].textContent).toBe('Kept');
  });

  test('chip switches hide Ways to play and show the fingering row', async () => {
    const { $ } = makePanel();
    choose($, 'guessed');
    expect($('frow').hidden).toBe(true);
    expect($('ways').hidden).toBe(false);
    await chipOnly($);
    expect($('frow').hidden).toBe(false);
    expect($('ways').hidden).toBe(true);
    expect($('combos').hidden).toBe(true);
    expect($('opts').options.length).toBeGreaterThan(0);
    expect($('opts').options[0].textContent).toMatch(/ · effort \d+$/);
    choose($, 'guessed');
    expect($('frow').hidden).toBe(true);
    expect($('ways').hidden).toBe(false);
  });

  test('selecting the chip plans and exposes getFingering + steps with fingers', async () => {
    const { $, panel, hooks } = makePanel();
    await chipOnly($);
    const f = panel.getFingering();
    expect(f.notes.length).toBe(4);
    expect(Object.keys(f.plan.assign).length).toBe(4);
    expect(hooks.onFingeringChange).toHaveBeenCalled();
    expect(panel._state.steps.length).toBe(3);
    expect($('svg').querySelectorAll('.fb-dot-label').length).toBe(1);
  });

  test('the chip puts the marks on the sheet at once; unticking takes them off and they stay off', async () => {
    const { $, renderer } = makePanel();
    expect($('sheet').checked).toBe(false);
    choose($, 'fingering');
    expect($('sheet').checked).toBe(true);
    expect(renderer.setSheetDecorator).toHaveBeenCalledTimes(1);
    const fn = renderer.setSheetDecorator.mock.calls[0][0];
    expect(typeof fn).toBe('function');
    expect(fn(XML)).toMatch(/<fingering/);
    await Promise.resolve(); await Promise.resolve();
    $('sheet').checked = false; $('sheet').dispatchEvent(new Event('change'));
    expect(renderer.setSheetDecorator).toHaveBeenLastCalledWith(null);
    await Promise.resolve(); await Promise.resolve();
    choose($, 'fingering');   // the chip again, while it is selected: a refresh, the switch stays as the user left it
    expect($('sheet').checked).toBe(false);
  });

  test('setLocks re-plans and replanFingering keeps the option', async () => {
    const { $, panel, hooks } = makePanel();
    await chipOnly($);
    hooks.onFingeringChange.mockClear();
    panel.setLocks({ 0: 2 });
    expect(hooks.onFingeringChange).toHaveBeenCalled();
    expect(panel.getFingering().plan.assign[0].finger).toBe(2);
    $('opts').value = '1'; $('opts').dispatchEvent(new Event('change'));
    const lbl = panel.getFingering().plan.label;
    panel.replanFingering();
    expect(panel.getFingering().plan.label).toBe(lbl);
  });

  test('no source xml shows a message and no plan', async () => {
    const { $, panel } = makePanel({ xml: null });
    await chipOnly($);
    expect(panel.getFingering()).toBeNull();
    expect($('msg').textContent).not.toBe('');
  });
});

describe('Phrase locks', () => {
  const opts = ($) => [...$('llist').querySelectorAll('button.fb-lock-opt')];
  const pick = ($, text) => opts($).find((b) => b.textContent.includes(text)).click();
  const pressed = ($) => opts($).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.trim());
  test('a selection lists suggestion buttons with their effort, picking one adds a chip, the lock box shows only with a selection', async () => {
    const { $, panel } = makePanel({ xml: PHRASE_XML });
    await chipOnly($);
    expect($('lrow').hidden).toBe(true);
    panel.setSelection({ fromMeasure: 2, toMeasure: 3 });
    panel.refreshSuggestions();
    expect($('lrow').hidden).toBe(false);
    expect($('llabel').textContent).toBe('Lock selection (m11–m12):');
    expect($('llist').querySelector('input')).toBeNull();
    const labels = opts($).map((b) => b.textContent.trim());
    expect(labels[0]).toMatch(/^✓ As planned now \(/);
    expect(labels.some((l) => /^String 2 · around fret 8 · effort \d+ · all notes fit$/.test(l))).toBe(true);
    expect(pressed($)).toHaveLength(1);
    expect(opts($)[0].getAttribute('aria-pressed')).toBe('true');
    const before = JSON.stringify(panel.getFingering().plan.assign);
    pick($, 'String 2 ·');
    expect(panel._state.phraseLocks).toHaveLength(1);
    expect($('lchips').hidden).toBe(false);
    expect($('lchips').textContent).toBe('m11–m12 · string 2 ✕');
    expect(panel.getFingering().phraseLocks).toEqual([{ fromNoteIdx: 4, toNoteIdx: 11, string: 2 }]);
    expect(JSON.stringify(panel.getFingering().plan.assign)).not.toBe(before);
    expect(panel.getFingering().plan.assign[5]).toMatchObject({ string: 2, fret: 8 });
    panel.refreshSuggestions();
    expect(pressed($)).toHaveLength(1);
    expect(pressed($)[0]).toMatch(/^✓ String 2 ·/);
    pick($, 'String 3 ·');
    expect(panel._state.phraseLocks).toHaveLength(1);
    expect(panel._state.phraseLocks[0].string).toBe(3);
    panel.setSelection(null);
    expect($('lrow').hidden).toBe(true);
  });
  test('the ✕ beside the active lock removes it, as the chip does', async () => {
    const { $, panel } = makePanel({ xml: PHRASE_XML });
    await chipOnly($);
    panel.setSelection({ fromMeasure: 2, toMeasure: 3 });
    panel.refreshSuggestions();
    const before = JSON.stringify(panel.getFingering().plan.assign);
    expect($('llist').querySelector('.fb-lock-x')).toBeNull();
    pick($, 'String 2 ·');
    panel.refreshSuggestions();
    const x = $('llist').querySelectorAll('.fb-lock-x');
    expect(x).toHaveLength(1);
    expect(x[0].textContent).toBe('✕');
    expect(x[0].previousElementSibling.getAttribute('aria-pressed')).toBe('true');
    x[0].click();
    expect(panel._state.phraseLocks).toEqual([]);
    expect($('lchips').hidden).toBe(true);
    expect(JSON.stringify(panel.getFingering().plan.assign)).toBe(before);
    panel.refreshSuggestions();
    expect(pressed($)[0]).toMatch(/^✓ As planned now/);
    pick($, 'String 2 ·');
    panel.refreshSuggestions();
    $('lchips').querySelector('button').click();
    expect(panel._state.phraseLocks).toEqual([]);
  });
  test('As planned now adds no lock; setKept loads saved phrase locks and decoratorFor replaces them', async () => {
    const { $, panel } = makePanel({ xml: PHRASE_XML });
    await chipOnly($);
    panel.setSelection({ fromMeasure: 1, toMeasure: 1 });
    panel.refreshSuggestions();
    opts($)[0].click();
    expect(panel._state.phraseLocks).toEqual([]);
    panel.setKept(null, {}, '', PHRASE_XML, [{ fromNoteIdx: 0, toNoteIdx: 3, position: 7 }]);
    expect($('lchips').textContent).toBe('m10 · position 7 ✕');
    panel.decoratorFor(PHRASE_XML, {}, []);
    expect(panel._state.phraseLocks).toEqual([]);
  });
  test('each lock is a bracket over its bars on the sheet; clicking one removes the lock', async () => {
    const { $, renderer, panel } = makePanel({ xml: PHRASE_XML });
    await chipOnly($);
    expect(renderer.setLockBrackets).toHaveBeenLastCalledWith([]);
    panel.setSelection({ fromMeasure: 2, toMeasure: 3 });
    panel.refreshSuggestions();
    pick($, 'String 2 ·');
    const items = renderer.setLockBrackets.mock.calls.at(-1)[0];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ from: 2, to: 3, title: expect.stringContaining('m11–m12 · string 2') });
    items[0].onClick();
    expect(panel._state.phraseLocks).toEqual([]);
    expect(renderer.setLockBrackets.mock.calls.at(-1)[0]).toEqual([]);
  });
  test('brackets go when the source is not Fingering', async () => {
    const { $, renderer, panel } = makePanel({ xml: PHRASE_XML });
    await chipOnly($);
    panel.setKept(null, {}, '', PHRASE_XML, [{ fromNoteIdx: 0, toNoteIdx: 3, position: 7 }]);
    expect(renderer.setLockBrackets.mock.calls.at(-1)[0]).toHaveLength(1);
    panel.setSource('guessed');
    expect(renderer.setLockBrackets.mock.calls.at(-1)[0]).toEqual([]);
  });
});

describe('Source control and shape controls', () => {
  test('the source list shows the source, and picking in it changes the source', async () => {
    const { $, panel } = makePanel();
    expect($('src').value).toBe('fingering');   // Fingering is the one selected at first
    panel.setSource('phrases');
    expect($('src').value).toBe('phrases');
    choose($, 'window');
    expect(panel.getSource()).toBe('window');
    panel.setSource('fingering');
    expect($('src').value).toBe('fingering');
  });
  test('the shape controls show for every source but Fingering', async () => {
    const { $, panel } = makePanel();
    expect($('shapes').hidden).toBe(true);   // it starts on Fingering
    panel.setSource('guessed'); expect($('shapes').hidden).toBe(false);
    panel.setSource('window'); expect($('shapes').hidden).toBe(false);
    panel.setSource('matched'); expect($('shapes').hidden).toBe(false);
    panel.setSource('phrases'); expect($('shapes').hidden).toBe(false);
    panel.setSource('fingering'); expect($('shapes').hidden).toBe(true);
    panel.setSource('guessed'); expect($('shapes').hidden).toBe(false);
  });
});

describe('Fingering re-plan', () => {
  test('capture() keeps the selected option and re-applies its marks', async () => {
    const { $, renderer, panel } = makePanel();
    await chipOnly($);
    $('sheet').checked = true; $('sheet').dispatchEvent(new Event('change'));
    expect($('opts').options.length).toBeGreaterThan(1);
    $('opts').value = '1'; $('opts').dispatchEvent(new Event('change'));
    renderer.setSheetDecorator.mockClear();
    return Promise.resolve().then(() => {
      panel.capture();
      expect($('opts').value).toBe('1');
      expect(renderer.setSheetDecorator).toHaveBeenCalledTimes(1);
      expect(typeof renderer.setSheetDecorator.mock.calls[0][0]).toBe('function');
    });
  });

  test('setLocks during an in-flight reload runs one replan with the latest locks', async () => {
    const { $, renderer, panel } = makePanel();
    await chipOnly($);
    let resolve;
    renderer.setSheetDecorator.mockImplementation(() => new Promise((r) => { resolve = r; }));
    $('sheet').checked = true; $('sheet').dispatchEvent(new Event('change'));   // reload in flight
    renderer.getSourceXml.mockClear();
    panel.setLocks({ 0: 2 });
    panel.setLocks({ 0: 3 });
    expect(renderer.getSourceXml).not.toHaveBeenCalled();
    renderer.setSheetDecorator.mockImplementation(() => Promise.resolve());
    resolve();
    await Promise.resolve(); await Promise.resolve();
    expect(renderer.getSourceXml).toHaveBeenCalledTimes(1);
    expect(panel.getFingering().plan.assign[0].finger).toBe(3);
  });
});

describe('Fingering tuning fit', () => {
  const note = (step, oct) => `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>1</duration><type>quarter</type></note>`;
  const xmlOf = (notes) => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${notes.join('')}</measure></part></score-partwise>`;
  test('notes written an octave above the guitar are planned with the tuning shifted up', async () => {
    const { $, panel } = makePanel({ xml: xmlOf([note('E', 5), note('G', 5), note('A', 5), note('C', 6), note('A', 5)]) });
    await chipOnly($);
    expect(panel._state.fingering.tuning).toEqual([76, 71, 67, 62, 57, 52]);
    expect(panel.getFingering().plan.unplaced).toEqual([]);
  });
});

describe('Fingering marks in one load', () => {
  const sheetOn = ($) => { $('sheet').checked = true; };
  test('decoratorFor takes the locks and returns the decorator only while the marks are on', async () => {
    const { $, panel, renderer } = makePanel();
    renderer.getSheetDecorator = jest.fn(() => null);
    await chipOnly($);
    expect(panel.decoratorFor(XML, { 2: 3 })).toBeNull();
    expect(panel._state.locks).toEqual({ 2: 3 });
    sheetOn($);
    const dec = panel.decoratorFor(XML, {});
    expect(typeof dec).toBe('function');
    expect(dec(XML)).toMatch(/<fingering/);
    expect(panel.marksShown()).toBe(true);
    expect(panel.getSource()).toBe('fingering');
  });
  test('a replan after a load that already wrote the marks does not reload the sheet', async () => {
    const { $, panel, renderer } = makePanel();
    await chipOnly($);
    sheetOn($);
    let current = null;
    renderer.getSheetDecorator = jest.fn(() => current);
    renderer.setSheetDecorator.mockClear();
    current = panel.decoratorFor(XML, {});   // the page loads the sheet with it
    panel.capture();
    expect(renderer.setSheetDecorator).not.toHaveBeenCalled();
    current = null;                          // a plain load drops the marks: the replan writes them again
    panel.capture();
    expect(renderer.setSheetDecorator).toHaveBeenCalledTimes(1);
  });
  test('marks count as shown only for the Fingering source with the sheet switch on', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    expect(panel.marksShown()).toBe(false);
    sheetOn($);
    expect(panel.marksShown()).toBe(true);
    choose($, 'guessed');
    expect(panel.getSource()).toBe('guessed');
    expect(panel.marksShown()).toBe(false);
  });
  test('printed fingers that were ignored are not counted as dropped locks', async () => {
    const e2 = XML.replace('<step>E</step><octave>4</octave></pitch>', '<step>E</step><octave>2</octave></pitch><notations><technical><fingering>2</fingering></technical></notations>');
    const { $, panel } = makePanel({ xml: e2 });
    await chipOnly($);
    expect($('fmsg').textContent).toMatch(/printed finger/);
    expect($('fmsg').textContent).not.toMatch(/lock/);
    expect(panel.getFingering().plan.droppedLocks).toEqual([]);
  });
});

const TAB_XML = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1"><measure number="1">`
  + `<attributes><divisions>1</divisions><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef></attributes>`
  + [['E', 4, 1], ['G', 4, 1]].map(([st, o, s]) => `<note><pitch><step>${st}</step><octave>${o}</octave></pitch><duration>1</duration><staff>1</staff></note>`).join('')
  + `<backup><duration>2</duration></backup>`
  + `<note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><staff>2</staff><notations><technical><string>2</string><fret>5</fret></technical></notations></note>`
  + `<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><staff>2</staff><notations><technical><string>1</string><fret>9</fret></technical></notations></note>`
  + `</measure></part></score-partwise>`;

describe('the score has a TAB staff', () => {
  test('String numbers start unchecked and the follow switch shows, checked; without a tab it is the other way round', () => {
    const t = makePanel({ xml: TAB_XML });
    choose(t.$, 'fingering');
    expect(t.$('str').checked).toBe(false);
    expect(t.$('tab').checked).toBe(true);
    expect(t.$('tabl').hidden).toBe(false);
    const p = makePanel();
    choose(p.$, 'fingering');
    expect(p.$('str').checked).toBe(true);
    expect(p.$('tabl').hidden).toBe(true);
  });
  test('following the tab fixes the strings; the tab note on string 1 fret 9 is inconsistent (G4 is not 64+9) and counted', async () => {
    const t = makePanel({ xml: TAB_XML });
    await chipOnly(t.$);
    const a = t.panel.getFingering().plan.assign;
    expect(a[0].string).toBe(2);   // E4 at string 2 fret 5, as the tab says (the plan alone would pick the open string)
    expect(t.$('fmsg').textContent).toContain('1 tab note');
    t.$('tab').checked = false;
    t.$('tab').dispatchEvent(new Event('change'));
    expect(t.panel.getFingering().plan.assign[0].string).toBe(1);
    expect(t.$('fmsg').textContent).not.toContain('tab note');
  });
  test('chord names are hidden on the sheet while the marks are on, and come back when they go off', () => {
    const t = makePanel({ xml: TAB_XML });
    choose(t.$, 'fingering');
    t.$('sheet').checked = true;
    t.$('sheet').dispatchEvent(new Event('change'));
    expect(t.renderer.setChordsSuppressed).toHaveBeenLastCalledWith(true);
    t.$('sheet').checked = false;
    t.$('sheet').dispatchEvent(new Event('change'));
    expect(t.renderer.setChordsSuppressed).toHaveBeenLastCalledWith(false);
  });
});

// A piece with a TAB staff: each [step, octave, string, fret] is a notation note and its tab note; `shift` transposes the notation.
const tabPieceXml = (rows, shift = 0) => {
  const midiOf = { E: 4, F: 5, G: 7, A: 9, B: 11, C: 0, D: 2 };
  const name = (midi) => { const names = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'], alt = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0]; const o = Math.floor(midi / 12) - 1; return `<pitch><step>${names[midi % 12]}</step>${alt[midi % 12] ? '<alter>1</alter>' : ''}<octave>${o}</octave></pitch>`; };
  const nn = (midi, staff, tech = '') => `<note>${name(midi)}<duration>1</duration><staff>${staff}</staff>${tech}</note>`;
  const midis = rows.map(([m]) => m);
  return `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1"><measure number="1">`
    + `<attributes><divisions>1</divisions><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef></attributes>`
    + midis.map((m) => nn(m + shift, 1)).join('') + `<backup><duration>${rows.length}</duration></backup>`
    + rows.map(([m, s, f]) => nn(m, 2, `<notations><technical><string>${s}</string><fret>${f}</fret></technical></notations>`)).join('')
    + `</measure></part></score-partwise>`;
};

describe('the saved tab after a transpose', () => {
  test('a transposed piece follows the saved tab strings with none ignored', async () => {
    const SAVED = tabPieceXml([[64, 2, 5], [67, 2, 8], [57, 3, 2]]);   // E4 s2 f5, G4 s2 f8, A3 s3 f2
    const MOVED = tabPieceXml([[64, 2, 5], [67, 2, 8], [57, 3, 2]], 2);
    const t = makePanel({ xml: MOVED });
    t.panel.setKept(null, {}, '', null, []);
    await chipOnly(t.$);
    t.panel.setKept({ 0: { string: 1, fret: 0, finger: 0 } }, {}, '', SAVED);
    const a = t.panel.getFingering().plan.assign;
    expect(a[0].string).toBe(2);   // F#4 at string 2 fret 7, as the saved tab says
    expect(a[2].string).toBe(3);
    expect(t.$('fmsg').textContent).not.toContain('tab note');
    expect(t.panel._state.notesCache.tab.ignored).toBe(0);
  });
});

describe('Follow the score\'s tab while Kept is selected', () => {
  test('toggling it plans again and moves off Kept; no ignored-tab count is shown for Kept', async () => {
    const t = makePanel({ xml: TAB_XML });
    await chipOnly(t.$);
    const planned = JSON.parse(JSON.stringify(t.panel.getFingering().plan.assign));
    t.panel.setKept(planned, {}, '', TAB_XML);
    expect(t.$('opts').selectedOptions[0].textContent).toBe('Kept');
    expect(t.$('fmsg').textContent).not.toContain('tab note');
    t.$('tab').checked = false;
    t.$('tab').dispatchEvent(new Event('change'));
    expect(t.$('opts').selectedOptions[0].textContent).not.toBe('Kept');
    expect(t.panel.getFingering().plan.assign[0].string).toBe(1);   // planned without the tab
  });
});


describe('Arrow keys step in fullscreen', () => {
  const fullscreen = (el) => Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
  const press = (key, target = document.body, init = {}) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
  };
  afterEach(() => { delete document.fullscreenElement; });

  test('Right and Left step forward and back while the panel is fullscreen', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    expect(panel._state.steps.length).toBeGreaterThan(2);
    fullscreen($('p'));
    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(panel._state.stepIdx).toBe(1);
    press('ArrowRight');
    expect(panel._state.stepIdx).toBe(2);
    press('ArrowLeft');
    expect(panel._state.stepIdx).toBe(1);
  });

  test('the keys do nothing when the panel is not fullscreen', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    expect(press('ArrowRight').defaultPrevented).toBe(false);
    expect(panel._state.stepIdx).toBe(0);
    fullscreen(document.body);   // something else is fullscreen
    press('ArrowRight');
    expect(panel._state.stepIdx).toBe(0);
  });

  test('a list and a slider keep their arrows, and a key with a modifier does not step', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    fullscreen($('p'));
    expect(press('ArrowRight', $('opts')).defaultPrevented).toBe(false);
    expect(panel._state.stepIdx).toBe(0);
    const slider = document.createElement('input');
    slider.type = 'range';
    $('p').appendChild(slider);
    expect(press('ArrowRight', slider).defaultPrevented).toBe(false);   // the slider moves instead
    expect(panel._state.stepIdx).toBe(0);
    press('ArrowRight', $('p'), { altKey: true });
    expect(panel._state.stepIdx).toBe(0);
  });

  test('the source list keeps its arrow keys: they do not step', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    fullscreen($('p'));
    press('ArrowRight', $('src'));
    expect(panel._state.stepIdx).toBe(0);
  });

  test('a tick box does not swallow the keys', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    fullscreen($('p'));
    press('ArrowRight', $('str'));
    expect(panel._state.stepIdx).toBe(1);
  });
});

describe('Swiping across the neck steps', () => {
  const touch = (el, type, x, y, extra = {}) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: y }, extra);
    el.dispatchEvent(e);
    return e;
  };
  const swipe = (el, dx, dy = 0, extra = {}) => { touch(el, 'pointerdown', 200, 100, extra); touch(el, 'pointerup', 200 + dx, 100 + dy, extra); };

  test('left goes to the next step, right to the one before; the ends hold', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    swipe($('svg'), -80);
    expect(panel._state.stepIdx).toBe(1);
    swipe($('svg'), -60, 20);
    expect(panel._state.stepIdx).toBe(2);
    swipe($('svg'), 80);
    swipe($('svg'), 80);
    swipe($('svg'), 80);
    expect(panel._state.stepIdx).toBe(0);
  });

  test('a tap, a short drag, an up-down drag, a mouse drag and a cancelled touch do not step', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    swipe($('svg'), 0);
    swipe($('svg'), -30);
    swipe($('svg'), -60, 50);
    swipe($('svg'), -80, 0, { pointerType: 'mouse' });
    touch($('svg'), 'pointerdown', 200, 100); touch($('svg'), 'pointercancel', 100, 100); touch($('svg'), 'pointerup', 100, 100);
    expect(panel._state.stepIdx).toBe(0);
  });

  test('a swipe does not also click what is under the finger; the next tap does', async () => {
    const { $ } = makePanel();
    await chipOnly($);
    let clicks = 0;
    $('svg').addEventListener('click', () => { clicks += 1; });
    swipe($('svg'), -80);
    $('svg').dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
    expect(clicks).toBe(0);
    $('svg').dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
    expect(clicks).toBe(1);
  });
});

describe('Back to the first step', () => {
  test('the button goes to step 1 and keeps the chosen shapes', async () => {
    const { $, panel } = makePanel();
    await chipOnly($);
    $('next').click(); $('next').click();
    expect(panel._state.stepIdx).toBe(2);
    panel._state.overrides.set(1, 0);
    $('first').click();
    expect(panel._state.stepIdx).toBe(0);
    expect(panel._state.overrides.size).toBe(1);
    $('first').click();   // already there: stays
    expect(panel._state.stepIdx).toBe(0);
  });

  test('it stops a running play', async () => {
    jest.useFakeTimers();
    try {
      const { $, panel } = makePanel();
      await chipOnly($);
      $('next').click();
      panel._state.playing = true;
      panel._state.timer = setInterval(() => {}, 1000);
      $('first').click();
      expect(panel._state.playing).toBe(false);
      expect(panel._state.stepIdx).toBe(0);
    } finally { jest.useRealTimers(); }
  });
});

describe('Chord name in fullscreen', () => {
  const setFullscreen = (el) => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  const title = ($) => { const t = $('svg').querySelector('.fb-title'); return t ? t.textContent : ''; };
  afterEach(() => { delete document.fullscreenElement; });

  // XML: bar 1 is E4 (beat 1), G4 (beat 2), C4+E4 (beat 3)
  test('a fingering step shows the chord the sheet names at that beat, only while the panel is fullscreen', async () => {
    const { $, renderer, panel } = makePanel();
    renderer.getChordLabels = jest.fn(() => [{ measure: 1, beat: 0, name: 'Em' }, { measure: 1, beat: 2, name: 'C' }]);
    await chipOnly($);
    expect(title($)).toBe('m1 · beat 1');
    setFullscreen($('p'));
    expect(title($)).toBe('Em — m1 · beat 1');
    $('next').click();
    expect(title($)).toBe('Em — m1 · beat 2');   // the chord lasts until the next one in the bar
    $('next').click();
    expect(title($)).toBe('C — m1 · beat 3');
    setFullscreen(null);
    expect(title($)).toBe('m1 · beat 3');
    expect(panel._state.stepIdx).toBe(2);
  });

  test('a step before the first chord of its bar takes that chord; a bar with no chord shows the step name alone', async () => {
    const { $, renderer } = makePanel();
    renderer.getChordLabels = jest.fn(() => [{ measure: 1, beat: 2, name: 'C' }]);
    await chipOnly($);
    setFullscreen($('p'));
    expect(title($)).toBe('C — m1 · beat 1');
    renderer.getChordLabels = jest.fn(() => [{ measure: 7, beat: 0, name: 'G' }]);
    setFullscreen($('p'));
    expect(title($)).toBe('m1 · beat 1');
  });

  test('a sheet that names no chords leaves the title as it is', async () => {
    const { $ } = makePanel();   // the renderer has no getChordLabels
    await chipOnly($);
    setFullscreen($('p'));
    expect(title($)).toBe('m1 · beat 1');
  });
});

describe('nextFretWindow', () => {
  test('starts at the nut while everything fits within the first five frets', () => {
    expect(nextFretWindow(null, 2, 3)).toEqual({ from: 1, to: 5 });
    expect(nextFretWindow({ from: 4, to: 8 }, 4, 5)).toEqual({ from: 1, to: 5 });
  });

  test('the first window starts at the lowest fret needed', () => {
    expect(nextFretWindow(null, 5, 7)).toEqual({ from: 5, to: 9 });
  });

  test('stays where it is while everything fits', () => {
    expect(nextFretWindow({ from: 5, to: 9 }, 6, 9)).toEqual({ from: 5, to: 9 });
  });

  test('moves up or down by the smallest shift that fits', () => {
    expect(nextFretWindow({ from: 5, to: 9 }, 8, 11)).toEqual({ from: 7, to: 11 });
    expect(nextFretWindow({ from: 5, to: 9 }, 3, 6)).toEqual({ from: 3, to: 7 });
  });

  test('widens to a span of more than five frets, and narrows again when it is gone', () => {
    expect(nextFretWindow({ from: 5, to: 9 }, 2, 10)).toEqual({ from: 2, to: 10 });
    expect(nextFretWindow({ from: 2, to: 10 }, 7, 8)).toEqual({ from: 4, to: 8 });
  });

  test('stays on the neck: from fret 1 to its last fret', () => {
    expect(nextFretWindow(null, 1, 2)).toEqual({ from: 1, to: 5 });
    expect(nextFretWindow(null, 11, 12)).toEqual({ from: 8, to: 12 });
    expect(nextFretWindow(null, 17, 19, 5, 19)).toEqual({ from: 15, to: 19 });
  });

  test('with no fretted note it keeps the window, or starts at the nut', () => {
    expect(nextFretWindow({ from: 5, to: 9 }, null, null)).toEqual({ from: 5, to: 9 });
    expect(nextFretWindow(null, null, null)).toEqual({ from: 1, to: 5 });
  });
});

describe('Fret window on a phone', () => {
  const nums = ($) => [...$('svg').querySelectorAll('.fb-fret-num div')].map((d) => +d.textContent);
  const onPhone = () => { window.matchMedia = jest.fn((q) => ({ matches: q === '(max-width: 699.98px)' })); };
  const setFullscreen = (el) => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  afterEach(() => { delete window.matchMedia; delete document.fullscreenElement; });

  test('a phone draws five frets, in fullscreen too; a wider screen draws the whole neck', async () => {
    onPhone();
    const { $ } = makePanel();
    await chipOnly($);
    expect(nums($).length).toBe(5);
    setFullscreen($('p'));
    expect(nums($).length).toBe(5);
    setFullscreen(null);
    expect(nums($).length).toBe(5);
    window.matchMedia = jest.fn(() => ({ matches: false }));
    setFullscreen($('p'));
    expect(nums($).length).toBeGreaterThanOrEqual(12);
  });

  test('a capture of plain chords is windowed too, in fullscreen as well', async () => {
    onPhone();
    const { $, panel } = makePanel();
    $('p').open = true;
    await new Promise((r) => setTimeout(r));   // let the toggle event run inside the test
    panel.captureSteps([{ name: 'C', notes: [{ name: 'C', octave: '3' }, { name: 'E', octave: '3' }] }]);
    expect(nums($).length).toBe(5);
    setFullscreen($('p'));
    expect(nums($).length).toBe(5);
  });

  test('the window holds the current step and the two before it; an older one neither widens it nor shows outside it', async () => {
    onPhone();
    const { $, panel } = makePanel();
    $('p').open = true;
    await new Promise((r) => setTimeout(r));   // let the toggle event run inside the test
    panel._state.matchOctave = true;   // D5 lies only at fret 10, F2 only at fret 1
    const one = (name, octave) => ({ name, notes: [{ name, octave }] });
    panel.captureSteps([one('D', '5'), one('F', '2'), one('F', '2'), one('F', '2')]);
    const columns = () => [...$('svg').querySelectorAll('.fb-dot')].map((d) => d.getAttribute('data-age'));
    $('next').click(); $('next').click();   // D5 is two steps back
    expect(nums($)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(columns()).toContain('2');
    $('next').click();   // three steps back
    expect(nums($)).toEqual([1, 2, 3, 4, 5]);
    expect(columns()).toEqual(['2', '1', '0']);
  });

  test('new steps start the window afresh', () => {
    onPhone();
    const { $, panel } = makePanel();
    panel._state.matchOctave = true;   // G2 lies only at fret 3, C5 only at fret 8
    panel.captureSteps([{ name: 'low', notes: [{ name: 'G', octave: '2' }] }]);
    expect(nums($)).toEqual([1, 2, 3, 4, 5]);
    panel.captureSteps([{ name: 'high', notes: [{ name: 'C', octave: '5' }] }]);
    expect(nums($)).toEqual([8, 9, 10, 11, 12]);   // carried on from the first capture it would be 4 to 8
  });

  test('with All fingerings the window covers every option, not only the selected one', async () => {
    onPhone();
    localStorage.setItem('cupitor:music:fbAllFingerings', '1');
    try {
      const G4_XML = XML.replace(/<note>[\s\S]*<\/note>/, '<note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>');
      const { $, panel } = makePanel({ xml: G4_XML });
      await chipOnly($);
      const { options, optIdx, notes } = panel._state.fingering;
      const first = options.map((o) => fingeringSteps(notes, o, () => 0)[0].voicing);
      const frets = (v) => v.map((p) => p.fret).filter((f) => f > 0);
      const own = frets(first[optIdx]);
      const others = first.flatMap(frets);
      // The case under test: another option plays outside five frets around the selected one.
      expect(Math.max(...others)).toBeGreaterThan(Math.max(5, Math.min(...own) + 4));
      const drawn = new Set([...$('svg').querySelectorAll('.fb-dot')].map((d) => d.getAttribute('data-pos')));
      expect(drawn).toEqual(new Set(first.flat().map((p) => `${p.string}:${p.fret}`)));
      others.forEach((f) => expect(nums($)).toContain(f));
    } finally { localStorage.removeItem('cupitor:music:fbAllFingerings'); }
  });

  test('a wide window draws the whole neck', async () => {
    window.matchMedia = jest.fn(() => ({ matches: false }));
    const { $ } = makePanel();
    await chipOnly($);
    expect(nums($).length).toBeGreaterThanOrEqual(12);
  });
});

test('goToStep shows the step of that number, and ignores a number there is no step for', async () => {
  const { $, panel } = makePanel();
  await chipOnly($);
  const last = panel._state.steps.length;
  expect(last).toBeGreaterThan(2);
  panel.goToStep(last);
  expect(panel._state.stepIdx).toBe(last - 1);
  panel.goToStep(2);
  expect(panel._state.stepIdx).toBe(1);
  for (const n of [0, -1, last + 1, 1.5, undefined]) panel.goToStep(n);
  expect(panel._state.stepIdx).toBe(1);
});

test('a number typed in the step box jumps there, and the box empties', async () => {
  const { $, panel } = makePanel();
  await chipOnly($);
  const type = (value) => { $('stepIn').value = value; $('stepIn').dispatchEvent(new Event('change')); };
  type(' 3 ');
  expect(panel._state.stepIdx).toBe(2);
  expect($('stepIn').value).toBe('');
  for (const bad of ['', '0', '999', 'two', '2.5']) type(bad);
  expect(panel._state.stepIdx).toBe(2);
});

describe('shiftVoicing', () => {
  test('moves every note the same number of frets, on its own string', () => {
    const v = [{ string: 5, fret: 3 }, { string: 3, fret: 0 }];
    expect(shiftVoicing(v, 5)).toEqual([{ string: 5, fret: 8 }, { string: 3, fret: 5 }]);
    expect(shiftVoicing(v, 0)).toBe(v);
  });
});

describe('shapeSound', () => {
  test('a chord when the notes spell one; else the notes, lowest first', () => {
    expect(shapeSound([{ string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }])).toBe('C');
    expect(shapeSound([{ string: 5, fret: 0 }, { string: 4, fret: 2 }, { string: 2, fret: 1 }])).toBe('Amin');
    expect(shapeSound([{ string: 4, fret: 2 }, { string: 5, fret: 3 }])).toBe('C E');
    expect(shapeSound([{ string: 1, fret: 0 }, { string: 6, fret: 0 }])).toBe('E');
    expect(shapeSound([])).toBe('');
  });
  test('flats in a key with flats, sharps otherwise; a tuning moves the notes', () => {
    const v = [{ string: 5, fret: 1 }];
    expect(shapeSound(v)).toBe('A#');
    expect(shapeSound(v, { key: { tonicPc: 0, mode: 'major' } })).toBe('A#');
    expect(shapeSound(v, { key: { tonicPc: 5, mode: 'major' } })).toBe('Bb');
    expect(shapeSound([{ string: 6, fret: 0 }], { tuning: [64, 59, 55, 50, 45, 38] })).toBe('D');
  });
});

describe('fingersForShape', () => {
  const fingers = (v, tuning) => Object.fromEntries(fingersForShape(v, tuning));
  test('a shape up the neck gets a finger for every note', () => {
    expect(fingers([{ string: 5, fret: 8 }, { string: 4, fret: 7 }, { string: 3, fret: 5 }])).toEqual({ '5:8': 4, '4:7': 3, '3:5': 1 });
  });
  test('a barre: one finger across the strings at its fret', () => {
    expect(fingers([{ string: 6, fret: 3 }, { string: 5, fret: 5 }, { string: 4, fret: 5 }, { string: 3, fret: 4 }, { string: 2, fret: 3 }, { string: 1, fret: 3 }]))
      .toEqual({ '6:3': 1, '5:5': 3, '4:5': 4, '3:4': 2, '2:3': 1, '1:3': 1 });
  });
  test('an open string is 0', () => {
    expect(fingers([{ string: 3, fret: 0 }, { string: 2, fret: 5 }])).toEqual({ '3:0': 0, '2:5': 1 });
  });
  test('a note the hand cannot reach with the others is "?"', () => {
    const f = fingers([{ string: 6, fret: 1 }, { string: 5, fret: 12 }]);
    expect(Object.values(f).filter((x) => x === '?').length).toBe(1);
    expect(Object.values(f).filter((x) => x !== '?').every((x) => x >= 1 && x <= 4)).toBe(true);
  });
  test('a place given twice is fingered once; no shape, no fingers; a tuning is used', () => {
    expect(fingers([{ string: 2, fret: 5 }, { string: 2, fret: 5 }])).toEqual({ '2:5': 1 });
    expect(fingers([])).toEqual({});
    expect(fingers(null)).toEqual({});
    expect(fingers([{ string: 6, fret: 2 }], [64, 59, 55, 50, 45, 38])).toEqual({ '6:2': 1 });
  });
});

describe('movedShapeChips', () => {
  const C = { tonicPc: 0, mode: 'major' };
  const cShape = [{ string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }, { string: 2, fret: 1 }, { string: 1, fret: 0 }];   // x32010
  const labels = (chips) => chips.map((c) => c.label);
  const current = (chips) => chips.filter((c) => c.current).map((c) => c.label);

  test('a major shape in C major: its own place, and the frets where it is F or G; D, with its F sharp, is left out', () => {
    const chips = movedShapeChips(cShape, { key: C });
    expect(chips.map((c) => c.shift)).toEqual([0, 5, 7]);
    expect(labels(chips)).toEqual(['3 · C', '8 · F', '10 · G']);   // the fret of the root, on the A string
    expect(chips.map((c) => c.title)).toEqual(["The step's own place: C", 'The same shape 5 frets up from its own place: F', 'The same shape 7 frets up from its own place: G']);
    expect(current(chips)).toEqual(['3 · C']);
  });

  test('the list is the same wherever the shape is shown; only the mark moves', () => {
    const plain = ({ current: _, ...chip }) => chip;
    const atHome = movedShapeChips(cShape, { key: C });
    for (const shift of [5, 7]) {
      const moved = movedShapeChips(cShape, { key: C, shift });
      expect(moved.map(plain)).toEqual(atHome.map(plain));
      expect(moved.filter((c) => c.current).map((c) => c.shift)).toEqual([shift]);
    }
  });

  test('a minor shape lands on the minor chords of the key', () => {
    const am = [{ string: 5, fret: 0 }, { string: 4, fret: 2 }, { string: 3, fret: 2 }, { string: 2, fret: 1 }, { string: 1, fret: 0 }];   // x02210
    expect(labels(movedShapeChips(am, { key: C }))).toEqual(['0 · Amin', '5 · Dmin', '7 · Emin']);
    expect(labels(movedShapeChips(am, { key: { tonicPc: 9, mode: 'minor' } }))).toEqual(['0 · Amin', '5 · Dmin', '7 · Emin']);
  });

  test('the shape stays on the neck: no fret below the nut or above the last one', () => {
    const f = [{ string: 6, fret: 1 }, { string: 5, fret: 3 }, { string: 4, fret: 3 }, { string: 3, fret: 2 }, { string: 2, fret: 1 }, { string: 1, fret: 1 }];   // 133211
    expect(labels(movedShapeChips(f, { key: C }))).toEqual(['1 · F', '3 · G', '8 · C']);
    expect(labels(movedShapeChips(f, { key: C, maxFret: 9 }))).toEqual(['1 · F', '3 · G']);
    expect(labels(movedShapeChips(f, { key: C, maxFret: 19 }))).toEqual(['1 · F', '3 · G', '8 · C', '13 · F', '15 · G']);
    expect(movedShapeChips(f, { key: C })[1].title).toBe('The same shape 2 frets up from its own place: G');
  });

  test('a key with flats spells its chords with flats', () => {
    const f = [{ string: 6, fret: 1 }, { string: 5, fret: 3 }, { string: 4, fret: 3 }, { string: 3, fret: 2 }, { string: 2, fret: 1 }, { string: 1, fret: 1 }];
    expect(labels(movedShapeChips(f, { key: { tonicPc: 5, mode: 'major' } }))).toEqual(['1 · F', '6 · Bb', '8 · C']);
  });

  test('the fret a chip names: the root of the chord there, or with that off the first pressed fret', () => {
    expect(labels(movedShapeChips(cShape, { key: C, fromRoot: false }))).toEqual(['1 · C', '5 · F', '7 · G']);   // moved up, its open strings are pressed too
    // an open root counts as fret 0; pressed frets only: the open strings are skipped
    const e = [{ string: 6, fret: 0 }, { string: 5, fret: 2 }, { string: 4, fret: 2 }, { string: 3, fret: 1 }];   // 022100, E major
    expect(chipFret(e, e)).toBe(0);
    expect(chipFret(e, e, { fromRoot: false })).toBe(1);
    // the root twice: the lower one
    const gBar = [{ string: 6, fret: 3 }, { string: 5, fret: 5 }, { string: 4, fret: 5 }, { string: 3, fret: 4 }, { string: 1, fret: 3 }];
    expect(chipFret(gBar, gBar)).toBe(3);
    // a part is numbered by the root of the whole chord; no chord at all: the first pressed fret
    const cmaj7 = [{ string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }, { string: 2, fret: 0 }];   // x3200x
    expect(chipFret(cmaj7, cmaj7.filter((p) => p.string !== 3))).toBe(3);
    const notes = [{ string: 6, fret: 0 }, { string: 5, fret: 2 }, { string: 4, fret: 2 }];   // E B E
    expect(chipFret(notes, notes)).toBe(2);
    const openOnly = [{ string: 6, fret: 0 }, { string: 5, fret: 0 }];
    expect(chipFret(openOnly, openOnly)).toBe(0);
  });

  test("the shape's own place is listed even when its notes are not in the key; a place below it reads as down", () => {
    const d = [{ string: 4, fret: 0 }, { string: 3, fret: 2 }, { string: 2, fret: 3 }, { string: 1, fret: 2 }];   // xx0232, D major
    expect(labels(movedShapeChips(d, { key: C }))).toEqual(['0 · D', '3 · F', '5 · G']);
    const g = [{ string: 6, fret: 3 }, { string: 5, fret: 5 }, { string: 4, fret: 5 }];   // G D G
    expect(movedShapeChips(g, { key: C })[1]).toMatchObject({ shift: -3, label: '2 · E B', title: 'The same shape 3 frets down from its own place: E B' });
  });

  test("the shape's own place comes first, whatever its fret; the others follow, lowest fret first", () => {
    const g = [{ string: 6, fret: 3 }, { string: 5, fret: 5 }, { string: 4, fret: 5 }];   // G D G
    const chips = movedShapeChips(g, { key: C });
    expect(chips.map((c) => c.shift)).toEqual([0, -3, -2, 2, 5, 7]);
    expect(labels(chips)).toEqual(['3 · G D', '2 · E B', '1 · F C', '5 · A E', '8 · C G', '10 · D A']);
    expect(labels(movedShapeChips(g, { key: C, shift: 5 }))).toEqual(labels(chips));   // and it stays first while another fret is shown
  });

  test('fewer notes than a chord: every note must be in the key, and the label names the notes, lowest first', () => {
    expect(labels(movedShapeChips([{ string: 4, fret: 2 }, { string: 5, fret: 3 }], { key: C }))).toEqual(['2 · C E', '7 · F A', '9 · G B']);
    expect(labels(movedShapeChips([{ string: 2, fret: 1 }], { key: C })))
      .toEqual(['1 · C', '0 · B', '3 · D', '5 · E', '6 · F', '8 · G', '10 · A', '12 · B']);
  });

  test('a tuning moves the notes', () => {
    expect(labels(movedShapeChips([{ string: 6, fret: 0 }], { key: { tonicPc: 2, mode: 'major' }, tuning: [64, 59, 55, 50, 45, 38], maxFret: 4 })))
      .toEqual(['0 · D', '2 · E', '4 · F#']);
  });

  test('a place where the hand cannot hold the shape is left out, though its notes are in the key', () => {
    // C E G B with two open strings, the fretted notes far up the neck. Five frets up it is Fmaj7, all in
    // the key, but the open strings become fret 5 while the others sit at 12 and 13: too wide a stretch.
    const wide = [{ string: 6, fret: 8 }, { string: 5, fret: 7 }, { string: 3, fret: 0 }, { string: 2, fret: 0 }];
    expect(shapeSound(shiftVoicing(wide, 5), { key: C })).toBe('Fmaj7');
    expect([...fingersForShape(shiftVoicing(wide, 5)).values()]).toContain('?');
    expect(movedShapeChips(wide, { key: C, maxFret: 17 })).toEqual([]);
    // its parts are offered only where they can be held: at its own place, not five frets up
    const parts = movedShapeChips(wide, { key: C, maxFret: 17, threeNotes: true });
    expect(parts.map((c) => c.label)).toEqual(['8 · Cmaj7', '8 · C', '8 · Cmaj7 no 5']);
    // the step's own place stays listed even when the planner cannot finger it
    const cannot = [{ string: 6, fret: 1 }, { string: 5, fret: 12 }];
    expect([...fingersForShape(cannot).values()]).toContain('?');
    expect(movedShapeChips([{ string: 6, fret: 1 }, { string: 5, fret: 3 }], { key: C })[0].label).toBe('1 · F C');
  });

  test('a shape with nowhere else to go has no list', () => {
    const g7 = [{ string: 6, fret: 3 }, { string: 5, fret: 2 }, { string: 4, fret: 0 }, { string: 3, fret: 0 }, { string: 2, fret: 0 }, { string: 1, fret: 1 }];
    expect(movedShapeChips(g7, { key: C })).toEqual([]);
  });

  test('no key, or no shape: nothing', () => {
    expect(movedShapeChips(cShape, {})).toEqual([]);
    expect(movedShapeChips(cShape)).toEqual([]);
    expect(movedShapeChips([], { key: C })).toEqual([]);
    expect(movedShapeChips(null, { key: C })).toEqual([]);
  });
});

describe('Three-note parts of a four-note chord', () => {
  const C = { tonicPc: 0, mode: 'major' };
  const g7 = [{ string: 6, fret: 3 }, { string: 5, fret: 2 }, { string: 4, fret: 0 }, { string: 3, fret: 0 }, { string: 2, fret: 0 }, { string: 1, fret: 1 }];   // 320001: G B D G B F
  const cmaj7 = [{ string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }, { string: 2, fret: 0 }];   // x3200x: C E G B
  const labels = (chips) => chips.map((c) => c.label);
  const places = (v) => v.map((p) => `${p.string}:${p.fret}`).join(' ');

  test('shapeParts: the whole shape, and with the switch its 1-3-5 and 1-3-7 parts; a doubled note goes with its twin', () => {
    expect(shapeParts(g7).map((p) => p.part)).toEqual(['all']);
    const parts = shapeParts(g7, { threeNotes: true });
    expect(parts.map((p) => p.part)).toEqual(['all', 'triad', 'no5']);
    expect(parts[0].voicing).toBe(g7);
    expect(places(parts[1].voicing)).toBe('6:3 5:2 4:0 3:0 2:0');   // without the F
    expect(places(parts[2].voicing)).toBe('6:3 5:2 3:0 2:0 1:1');   // without the D
  });
  test('shapeParts: only a chord of four different notes has parts', () => {
    const triad = [{ string: 5, fret: 3 }, { string: 4, fret: 2 }, { string: 3, fret: 0 }];
    const cluster = [{ string: 6, fret: 0 }, { string: 5, fret: 1 }, { string: 4, fret: 1 }, { string: 3, fret: 2 }];   // E A# D# A: no chord
    for (const v of [triad, cluster, [], null]) expect(shapeParts(v, { threeNotes: true }).map((p) => p.part)).toEqual(['all']);
  });

  test('G7 in C major: the whole shape fits nowhere else, its triad is G here and C five frets up, and G7 without the fifth stays', () => {
    expect(movedShapeChips(g7, { key: C })).toEqual([]);
    const chips = movedShapeChips(g7, { key: C, threeNotes: true });
    expect(chips.map((c) => [c.part, c.shift])).toEqual([['all', 0], ['triad', 0], ['triad', 5], ['no5', 0]]);
    expect(labels(chips)).toEqual(['3 · G7', '3 · G', '8 · C', '3 · G7 no 5']);   // the part without the fifth comes last
    expect(chips.map((c) => c.title)).toEqual(["The step's own place: G7", 'Root, third and fifth of the shape, at its own place: G',
      'Root, third and fifth of the shape, 5 frets up from its own place: C', 'The shape without its fifth, at its own place: G7 no 5']);
    expect(chips.map((c) => c.current)).toEqual([true, false, false, false]);
  });
  test('Cmaj7 in C major: whole shape, triad and no-fifth part, each where its notes stay in the key', () => {
    expect(labels(movedShapeChips(cmaj7, { key: C, threeNotes: true })))
      .toEqual(['3 · Cmaj7', '3 · C', '8 · Fmaj7', '8 · F', '10 · G', '3 · Cmaj7 no 5', '8 · Fmaj7 no 5']);
  });
  test('the list stays as it is while a part is shown; the mark is on that part at that fret', () => {
    const atHome = movedShapeChips(g7, { key: C, threeNotes: true });
    const chips = movedShapeChips(g7, { key: C, threeNotes: true, shift: 5, part: 'triad' });
    expect(labels(chips)).toEqual(labels(atHome));
    expect(chips.filter((c) => c.current).map((c) => [c.part, c.shift])).toEqual([['triad', 5]]);
    expect(movedShapeChips(g7, { key: C, threeNotes: true, shift: 0, part: 'triad' }).filter((c) => c.current).map((c) => c.label)).toEqual(['3 · G']);
  });

  test('shownShape: the part, moved, and what it sounds', () => {
    expect(shownShape(g7, undefined, { key: C })).toEqual({ voicing: g7, sound: 'G7' });
    const up = shownShape(g7, { shift: 5, part: 'triad' }, { key: C });
    expect(places(up.voicing)).toBe('6:8 5:7 4:5 3:5 2:5');
    expect(up.sound).toBe('C');
    const no5 = shownShape(g7, { shift: 0, part: 'no5' }, { key: C });
    expect(places(no5.voicing)).toBe('6:3 5:2 3:0 2:0 1:1');
    expect(no5.sound).toBe('G7 no 5');
    expect(places(shownShape(g7, { shift: 2, part: 'all' }, { key: C }).voicing)).toBe('6:5 5:4 4:2 3:2 2:2 1:3');
  });

  describe('in the panel', () => {
    const KEY = 'cupitor:music:fbThreeNoteShapes';
    const chips = ($) => [...$('others').querySelectorAll('button[data-shift]')];
    const dots = ($) => $('svg').querySelectorAll('.fb-dot[data-age="0"]').length;
    const title = ($) => $('svg').querySelector('.fb-title').textContent;
    const g7step = [{ name: 'G7', notes: [{ name: 'G' }, { name: 'B' }, { name: 'D' }, { name: 'F' }] }];
    const flip = ($, on) => { $('threeChk').checked = on; $('threeChk').dispatchEvent(new Event('change')); };
    afterEach(() => localStorage.removeItem(KEY));

    test('off: only the whole shape; on: the parts too, and a click shows three of the notes', () => {
      const { $, panel } = makePanel();
      panel.captureSteps(g7step);
      const home = panel._state.paths[0].voicings[0];
      expect(chips($).every((c) => c.dataset.part === 'all')).toBe(true);   // G7 alone fits nowhere else: no chips at all
      expect(chips($).length).toBe(0);
      flip($, true);
      expect(localStorage.getItem(KEY)).toBe('1');
      expect(chips($).map((c) => c.textContent)).toEqual(movedShapeChips(home, { key: C, threeNotes: true }).map((c) => c.label));
      const triad = chips($).find((c) => c.dataset.part === 'triad' && c.dataset.shift !== '0');
      expect(triad).toBeTruthy();
      const all = dots($);
      triad.click();
      expect(panel._state.moved.get(0)).toEqual({ shift: +triad.dataset.shift, part: 'triad' });
      expect(dots($)).toBeLessThan(all);
      expect(title($)).toBe('G7 → ' + shownShape(home, panel._state.moved.get(0), { key: C }).sound);
      expect(chips($).filter((c) => c.getAttribute('aria-pressed') === 'true')).toEqual([chips($).find((c) => c.dataset.part === 'triad' && c.dataset.shift === triad.dataset.shift)]);
      chips($).find((c) => c.dataset.part === 'all' && c.dataset.shift === '0').click();
      expect(panel._state.moved.has(0)).toBe(false);
      expect(dots($)).toBe(all);
      expect(title($)).toBe('G7');
    });

    test('a part at its own place is shown as moved too, and switching off brings the whole shape back', () => {
      const { $, panel } = makePanel();
      panel.captureSteps(g7step);
      flip($, true);
      const all = dots($);
      chips($).find((c) => c.dataset.part === 'triad' && c.dataset.shift === '0').click();
      expect(dots($)).toBeLessThan(all);
      expect(title($)).toBe('G7 → G');
      flip($, false);
      expect(localStorage.getItem(KEY)).toBe('0');
      expect(panel._state.moved.size).toBe(0);
      expect(dots($)).toBe(all);
      expect(chips($).every((c) => c.dataset.part === 'all')).toBe(true);
    });

    test('the choice is kept for the next visit; without one the switch is as the page has it', () => {
      let { $ } = makePanel();
      expect($('threeChk').checked).toBe(false);
      flip($, true);
      ({ $ } = makePanel());
      expect($('threeChk').checked).toBe(true);
    });

    test('Fingering: a part at its own place keeps the plan\'s fingers', async () => {
      const xml = XML.replace('<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>',
        ['E', 'G', 'B'].map((st) => `<note><chord/><pitch><step>${st}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`).join(''));
      const { $, panel } = makePanel({ xml });
      await chipOnly($);
      flip($, true);
      panel.goToStep(panel._state.steps.length);
      const s = panel._state.steps[panel._state.stepIdx];
      expect(s.voicing.length).toBe(4);   // C E G B
      const part = chips($).find((c) => c.dataset.part === 'triad' && c.dataset.shift === '0');
      expect(part).toBeTruthy();
      part.click();
      const shown = shownShape(s.voicing, { shift: 0, part: 'triad' }, { tuning: panel._state.fingering.tuning }).voicing;
      const texts = [...$('svg').querySelectorAll('.fb-dot[data-age="0"]')].length;
      expect(texts).toBe(3);
      shown.forEach((p) => expect(s.fingers.has(`${p.string}:${p.fret}`)).toBe(true));
    });
  });
});

describe('Other frets chips', () => {
  const KEY = 'cupitor:music:fbOtherFrets';
  const C = { tonicPc: 0, mode: 'major' };
  const chips = ($) => [...$('others').querySelectorAll('button[data-shift]')];
  const isHome = (c) => c.dataset.shift === '0' && c.dataset.part === 'all';
  const away = ($) => chips($).find((c) => !isHome(c));   // the first chip that is not the step's own place
  const pressed = ($) => chips($).filter((c) => c.getAttribute('aria-pressed') === 'true');
  const labels = ($) => [...$('svg').querySelectorAll('.fb-dot-label')].map((d) => d.textContent);
  const home = (panel, i = 0) => (panel._state.overrides.has(i)
    ? panel._state.stepVoicings[i][panel._state.overrides.get(i)] : panel._state.paths[0].voicings[i]);
  const chord = [{ name: 'C', notes: [{ name: 'C' }, { name: 'E' }, { name: 'G' }] }, { name: 'F', notes: [{ name: 'F' }, { name: 'A' }, { name: 'C' }] }];
  afterEach(() => localStorage.removeItem(KEY));

  test('a chip for the shape\'s own place and for every fret it can move to in the key; a click shows the same shape there', () => {
    const { $, panel } = makePanel();
    panel.captureSteps(chord);
    const shape = home(panel);
    const want = movedShapeChips(shape, { key: C }).map((c) => c.label);
    expect(want.length).toBeGreaterThan(1);
    expect($('others').hidden).toBe(false);
    expect(chips($).map((c) => c.textContent)).toEqual(want);
    expect($('others').querySelector('span').textContent).toBe('Also at fret (C major)');   // the key the chips keep to
    expect(pressed($).length).toBe(1);
    expect(isHome(pressed($)[0])).toBe(true);   // at first the step's own place is the one shown
    expect(labels($)).toEqual(shape.map((p) => '' + p.fret));
    const pick = away($), k = +pick.dataset.shift, text = pick.textContent;
    const before = chips($);
    pick.focus();
    pick.click();
    expect(panel._state.moved.get(0)).toEqual({ shift: k, part: 'all' });
    // the very same chips: the row is not built again, so it keeps its scroll and the chip its focus
    expect(chips($).every((c, i) => c === before[i])).toBe(true);
    expect(document.activeElement).toBe(pick);
    expect(labels($)).toEqual(shape.map((p) => '' + (p.fret + k)));   // every dot the same number of frets on
    // the title says what the shape sounds there
    expect($('svg').querySelector('.fb-title').textContent).toBe('C → ' + shapeSound(shiftVoicing(shape, k), { key: C }));
    // the chips are where they were; the mark is on the one clicked
    expect(chips($).map((c) => c.textContent)).toEqual(want);
    expect(pressed($).map((c) => c.textContent)).toEqual([text]);
    pressed($)[0].click();   // the one shown: nothing changes
    expect(panel._state.moved.get(0)).toEqual({ shift: k, part: 'all' });
    chips($).find(isHome).click();
    expect(panel._state.moved.has(0)).toBe(false);
    expect($('svg').querySelector('.fb-title').textContent).toBe('C');
    expect(labels($)).toEqual(shape.map((p) => '' + p.fret));
    expect(chips($).map((c) => c.textContent)).toEqual(want);
    expect(isHome(pressed($)[0])).toBe(true);
  });

  test('a moved shape stays while stepping; another shape of the step, or Reset, starts at its own place', () => {
    const { $, panel } = makePanel();
    panel.captureSteps(chord);
    away($).click();
    $('next').click();
    expect(panel._state.stepIdx).toBe(1);
    expect(panel._state.moved.has(1)).toBe(false);
    expect(chips($).map((c) => c.textContent)).toEqual(movedShapeChips(home(panel, 1), { key: C }).map((c) => c.label));
    $('first').click();
    expect(panel._state.moved.has(0)).toBe(true);
    $('shn').click();
    expect(panel._state.moved.has(0)).toBe(false);
    expect(labels($)).toEqual(home(panel).map((p) => '' + p.fret));
    away($).click();
    expect(panel._state.moved.size).toBe(1);
    panel.reset();
    expect(panel._state.moved.size).toBe(0);
  });

  test('a step with no such fret, or a sheet with no key, shows no chips; the row keeps its line, unseen', () => {
    const { $, panel, renderer } = makePanel();
    const unseen = () => {
      expect(chips($).length).toBe(0);
      expect($('others').hidden).toBe(false);
      expect($('others').classList.contains('fb-none')).toBe(true);
      expect($('others').getAttribute('aria-hidden')).toBe('true');
      expect([...$('others').querySelectorAll('button')].every((b) => b.disabled && b.tabIndex === -1)).toBe(true);
    };
    panel.captureSteps(chord);
    expect($('others').classList.contains('fb-none')).toBe(false);
    expect($('others').hasAttribute('aria-hidden')).toBe(false);
    panel.captureSteps([{ name: 'none', notes: [] }]);
    unseen();
    renderer.guessBestKey.mockReturnValue(null);
    panel.captureSteps(chord);
    unseen();
  });

  test('with no steps there is no row', () => {
    const { $, panel } = makePanel();
    panel.captureSteps(chord);
    panel.captureSteps([]);
    expect($('others').hidden).toBe(true);
  });

  describe('with Fingering', () => {
    test('the planned shape moves as it is, and every dot shows the finger that plays it there, never a fret', async () => {
      const { $, panel } = makePanel();
      await chipOnly($);
      const s = panel._state.steps[0], tuning = panel._state.fingering.tuning;
      const want = movedShapeChips(s.voicing, { key: C, tuning, maxFret: panel._state.fingering.numFrets });
      expect(want.length).toBeGreaterThan(1);
      expect(chips($).map((c) => c.textContent)).toEqual(want.map((c) => c.label));
      const planned = labels($);
      const pick = away($), k = +pick.dataset.shift;
      pick.click();
      const moved = shiftVoicing(s.voicing, k);
      const there = fingersForShape(moved, tuning);
      expect(labels($)).toEqual(moved.map((p) => '' + there.get(`${p.string}:${p.fret}`)));
      expect(labels($).every((t) => /^[0-4?]$/.test(t))).toBe(true);
      const dots = [...$('svg').querySelectorAll('.fb-dot[data-age="0"]')];
      expect(dots.length).toBe(s.voicing.length);
      chips($).find(isHome).click();
      expect(labels($)).toEqual(planned);
    });

    test('a new plan starts every step at its own place', async () => {
      const { $, panel } = makePanel();
      await chipOnly($);
      away($).click();
      expect(panel._state.moved.size).toBe(1);
      panel.setLocks({});
      expect(panel._state.moved.size).toBe(0);
    });

    test('with All fingerings a moved shape is drawn in place of the options', async () => {
      localStorage.setItem('cupitor:music:fbAllFingerings', '1');
      try {
        const { $ } = makePanel();
        await chipOnly($);
        expect($('svg').querySelectorAll('[data-pos]').length).toBeGreaterThan(0);
        away($).click();
        expect($('svg').querySelectorAll('[data-pos]').length).toBe(0);
        expect($('svg').querySelectorAll('.fb-dot[data-age="0"]').length).toBeGreaterThan(0);
        chips($).find(isHome).click();
        expect($('svg').querySelectorAll('[data-pos]').length).toBeGreaterThan(0);
      } finally { localStorage.removeItem('cupitor:music:fbAllFingerings'); }
    });
  });

  test('the switch is on at first; off hides the row, and the choice is kept for the next visit', () => {
    let { $, panel } = makePanel();
    expect($('othersChk').checked).toBe(true);
    panel.captureSteps(chord);
    $('othersChk').checked = false;
    $('othersChk').dispatchEvent(new Event('change'));
    expect($('others').hidden).toBe(true);
    expect(localStorage.getItem(KEY)).toBe('0');
    ({ $, panel } = makePanel());
    expect($('othersChk').checked).toBe(false);
    panel.captureSteps(chord);
    expect($('others').hidden).toBe(true);
    $('othersChk').checked = true;
    $('othersChk').dispatchEvent(new Event('change'));
    expect($('others').hidden).toBe(false);
    expect(chips($).length).toBeGreaterThan(0);
    expect(localStorage.getItem(KEY)).toBe('1');
  });
});
