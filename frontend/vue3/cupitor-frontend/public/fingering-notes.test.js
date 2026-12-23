// public/fingering-notes.test.js — the notes the guitar fingering planner reads from MusicXML.
import { fingeringNotesFromXml, tuningFromXml, octaveChangeFromXml, tabStringsFromXml, tabStringsOnNotes } from './fingering-notes.js';

const step = (name) => {
  const m = /^([A-G])([#b]?)(\d)?$/.exec(name);
  const alter = m[2] === '#' ? '<alter>1</alter>' : m[2] === 'b' ? '<alter>-1</alter>' : '';
  return `<pitch><step>${m[1]}</step>${alter}<octave>${m[3] || 4}</octave></pitch>`;
};
const n = (name, dur, o = {}) => `<note>${o.chord ? '<chord/>' : ''}${o.cue ? '<cue/>' : ''}${step(name)}<duration>${dur}</duration>`
  + `${o.tie === 'stop' ? '<tie type="stop"/>' : ''}<voice>${o.voice || 1}</voice>`
  + `${o.finger || o.string ? `<notations><technical>${o.finger ? `<fingering>${o.finger}</fingering>` : ''}${o.string ? `<string>${o.string}</string>` : ''}</technical></notations>` : ''}</note>`;
const grace = (name) => `<note><grace/>${step(name)}</note>`;
const r = (dur) => `<note><rest/><duration>${dur}</duration></note>`;
const back = (dur) => `<backup><duration>${dur}</duration></backup>`;
const fwd = (dur) => `<forward><duration>${dur}</duration></forward>`;
const piece = (bars, { divisions = 1, extraPart = '' } = {}) => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1">`
  + bars.map((b, i) => `<measure number="${i + 1}">${i === 0 ? `<attributes><divisions>${divisions}</divisions></attributes>` : ''}${b}</measure>`).join('')
  + `</part>${extraPart}</score-partwise>`;

describe('fingeringNotesFromXml', () => {
  test('two quarters C4 D4 → onsets [0,48], ends [48,96], noteIdx [0,1]', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1) + n('D', 1)]));
    expect(f.map(x => x.onset)).toEqual([0, 48]);
    expect(f.map(x => x.end)).toEqual([48, 96]);
    expect(f.map(x => x.noteIdx)).toEqual([0, 1]);
    expect(f.map(x => x.midi)).toEqual([60, 62]);
    expect(f[0]).toMatchObject({ measure: '1', beatInMeasure: 0, grace: false, tieContinue: false, printedFinger: null, printedString: null });
    expect(f[1].beatInMeasure).toBe(1);
  });
  test('a rest in between still counts in noteIdx', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1) + r(1) + n('D', 1)]));
    expect(f.map(x => [x.noteIdx, x.onset])).toEqual([[0, 0], [2, 96]]);
  });
  test('<chord/> note shares the onset; sorted by midi', () => {
    const f = fingeringNotesFromXml(piece([n('E', 2) + n('C', 2, { chord: true }) + n('D', 1)]));
    expect(f.map(x => [x.midi, x.onset, x.end])).toEqual([[60, 0, 96], [64, 0, 96], [62, 96, 144]]);
  });
  test('backup/forward give a second voice its own onsets', () => {
    const f = fingeringNotesFromXml(piece([n('C', 4) + back(4) + fwd(1) + n('E', 1, { voice: 2 }) + n('G', 2, { voice: 2 })]));
    expect(f.map(x => [x.midi, x.onset, x.end])).toEqual([[60, 0, 192], [64, 48, 96], [67, 96, 192]]);
  });
  test('divisions: rounded to integer ticks', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1) + n('D', 1)], { divisions: 3 }));
    expect(f.map(x => [x.onset, x.end])).toEqual([[0, 16], [16, 32]]);
  });
  test('cue note skipped, grace note kept with zero length', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1) + n('E', 1, { cue: true }) + grace('B') + n('D', 1)]));
    expect(f.map(x => [x.noteIdx, x.midi, x.onset, x.end, x.grace])).toEqual([[0, 60, 0, 48, false], [3, 62, 96, 144, false], [2, 71, 96, 96, true]]);
  });
  test('tie-stop note has tieContinue true', () => {
    const f = fingeringNotesFromXml(piece([n('C', 2) + n('C', 2, { tie: 'stop' })]));
    expect(f.map(x => x.tieContinue)).toEqual([false, true]);
  });
  test('printed <fingering>3</fingering><string>2</string> are read', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1, { finger: 3, string: 2 }) + n('D', 1)]));
    expect([f[0].printedFinger, f[0].printedString, f[1].printedFinger, f[1].printedString]).toEqual([3, 2, null, null]);
  });
  test('second part ignored', () => {
    const p2 = `<part id="P2"><measure number="1"><attributes><divisions>1</divisions></attributes>${n('G', 4)}</measure></part>`;
    expect(fingeringNotesFromXml(piece([n('C', 1)], { extraPart: p2 })).map(x => x.midi)).toEqual([60]);
  });
  test('invalid xml → []', () => {
    expect(fingeringNotesFromXml('<score-partwise><part>')).toEqual([]);
    expect(fingeringNotesFromXml('')).toEqual([]);
    expect(fingeringNotesFromXml(null)).toEqual([]);
  });
  test('measureIndex is the position in the part, even with a pickup numbered 0', () => {
    const xml = piece([n('C', 1), n('D', 1)]).replace('number="1"', 'number="0"').replace('number="2"', 'number="1"');
    const f = fingeringNotesFromXml(xml);
    expect(f.map(x => [x.measure, x.measureIndex])).toEqual([['0', 0], ['1', 1]]);
  });
  test('tie chain: heldUntil is the end of the chain across a barline', () => {
    const f = fingeringNotesFromXml(piece([n('C', 2), n('C', 2, { tie: 'stop' })]));
    expect(f.map(x => [x.end, x.heldUntil, x.tieContinue])).toEqual([[96, 96, false], [192, 192, true]]);
    const g = fingeringNotesFromXml(piece([n('C', 2).replace('<voice>', '<tie type="start"/><voice>'), n('C', 2, { tie: 'stop' })]));
    expect(g.map(x => [x.end, x.heldUntil, x.tieContinue])).toEqual([[96, 192, false], [192, 192, true]]);
  });
  test('grace chord takes the onset of its grace note', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1) + grace('D') + grace('F').replace('<grace/>', '<grace/><chord/>') + n('E', 1)]));
    expect(f.filter(x => x.grace).map(x => [x.midi, x.onset, x.end])).toEqual([[62, 48, 48], [65, 48, 48]]);
  });
  test('beatInMeasure in measure 2', () => {
    const f = fingeringNotesFromXml(piece([n('C', 4), n('D', 1) + n('E', 1)]));
    expect(f.map(x => x.beatInMeasure)).toEqual([0, 0, 1]);
  });
  test('<tied type="stop"> sets tieContinue', () => {
    const x = piece([n('C', 1) + n('C', 1).replace('<voice>', '<voice>').replace('</note>', '<notations><tied type="stop"/></notations></note>')]);
    expect(fingeringNotesFromXml(x).map(f => f.tieContinue)).toEqual([false, true]);
  });
  test('chord notes with different durations keep their own end', () => {
    const f = fingeringNotesFromXml(piece([n('C', 2) + n('E', 1, { chord: true })]));
    expect(f.map(x => [x.midi, x.end])).toEqual([[60, 96], [64, 48]]);
  });
});

const withStaff = (name, dur, staff) => n(name, dur).replace('</note>', `<staff>${staff}</staff></note>`);
const attrs = (inner) => `<attributes><divisions>1</divisions>${inner}</attributes>`;
const tabPiece = (clefs, body, details = '') => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1">`
  + `<measure number="1">${attrs(`<staves>2</staves>${clefs}${details}`)}${body}</measure></part></score-partwise>`;
const CLEFS = '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef>';

describe('TAB staff', () => {
  test('a two-staff part gives FNotes for staff 1 only; noteIdx keeps counting every note', () => {
    const body = withStaff('E', 1, 1) + withStaff('G', 1, 1) + back(2) + withStaff('E', 1, 2) + withStaff('G', 1, 2);
    const f = fingeringNotesFromXml(tabPiece(CLEFS, body));
    expect(f.map(x => [x.noteIdx, x.midi, x.onset])).toEqual([[0, 64, 0], [1, 67, 48]]);
  });
  test('a single-staff part whose clef is TAB gives no FNotes', () => {
    const xml = piece([n('C', 1)]).replace('<attributes><divisions>1</divisions></attributes>',
      '<attributes><divisions>1</divisions><clef><sign>TAB</sign><line>5</line></clef></attributes>');
    expect(fingeringNotesFromXml(xml)).toEqual([]);
  });
  test('withTab keeps the TAB notes, marked tab', () => {
    const body = withStaff('E', 1, 1) + back(1) + withStaff('E', 1, 2);
    const f = fingeringNotesFromXml(tabPiece(CLEFS, body), { withTab: true });
    expect(f.map(x => [x.noteIdx, !!x.tab])).toEqual([[0, false], [1, true]]);
  });
});

describe('tuningFromXml', () => {
  const tune = (lines) => `<staff-details number="2"><staff-lines>6</staff-lines>${lines.map(([l, s, o, a]) =>
    `<staff-tuning line="${l}"><tuning-step>${s}</tuning-step>${a ? `<tuning-alter>${a}</tuning-alter>` : ''}<tuning-octave>${o}</tuning-octave></staff-tuning>`).join('')}</staff-details>`;
  const STD = [[1, 'E', 2], [2, 'A', 2], [3, 'D', 3], [4, 'G', 3], [5, 'B', 3], [6, 'E', 4]];
  test('drop D: string 1 first', () => {
    const drop = STD.map(l => (l[0] === 1 ? [1, 'D', 2] : l));
    expect(tuningFromXml(tabPiece(CLEFS, withStaff('E', 1, 1), tune(drop)))).toEqual([64, 59, 55, 50, 45, 38]);
  });
  test('standard tuning, and null when absent or not six strings', () => {
    expect(tuningFromXml(tabPiece(CLEFS, withStaff('E', 1, 1), tune(STD)))).toEqual([64, 59, 55, 50, 45, 40]);
    expect(tuningFromXml(piece([n('C', 1)]))).toBeNull();
    expect(tuningFromXml(tabPiece(CLEFS, withStaff('E', 1, 1), tune(STD.slice(0, 4))))).toBeNull();
    expect(tuningFromXml('not xml')).toBeNull();
  });
  test('a tab part after a notation part supplies the tuning; part 1 wins when it has one', () => {
    const det = (o) => `<staff-details><staff-lines>6</staff-lines>${[['C', 2], ['G', 2], ['D', 3], ['G', 3], ['B', 3], ['E', 4]].map(([s, oct], i) =>
      `<staff-tuning line="${i + 1}"><tuning-step>${s}</tuning-step><tuning-octave>${oct + o}</tuning-octave></staff-tuning>`).join('')}</staff-details>`;
    const two = (d1, d2) => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/><score-part id="P2"/></part-list>`
      + `<part id="P1"><measure number="1"><attributes>${d1}</attributes>${n('C', 1)}</measure></part>`
      + `<part id="P2"><measure number="1"><attributes>${d2}</attributes>${n('C', 1)}</measure></part></score-partwise>`;
    expect(tuningFromXml(two('', det(0)))).toEqual([64, 59, 55, 50, 43, 36]);
    expect(tuningFromXml(two(det(1), det(0)))).toEqual([76, 71, 67, 62, 55, 48]);
  });
});

describe('octaveChangeFromXml', () => {
  const doc = (t) => `<score-partwise><part id="P1"><measure number="1"><attributes>${t}</attributes></measure></part></score-partwise>`;
  test('reads <transpose><octave-change>, 0 when absent', () => {
    expect(octaveChangeFromXml(doc('<transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>'))).toBe(-1);
    expect(octaveChangeFromXml(doc('<divisions>1</divisions>'))).toBe(0);
    expect(octaveChangeFromXml(null)).toBe(0);
  });
  test('a note carries its voice', () => {
    const f = fingeringNotesFromXml(piece([n('C', 1, { voice: 2 }) + n('D', 1)]));
    expect(f.map(x => x.voice)).toEqual(['2', '1']);
  });
});

describe('tabStringsFromXml', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  const tabNote = (name, dur, string, fret) => withStaff(name, dur, 2).replace('</note>', `<notations><technical><string>${string}</string><fret>${fret}</fret></technical></notations></note>`);
  // E4 on string 1 fret 0, G4 on string 2 fret 8, A4 claimed on string 1 fret 3 (that is G4: inconsistent)
  const body = withStaff('E', 1, 1) + withStaff('G', 1, 1) + withStaff('A', 1, 1)
    + back(3) + tabNote('E', 1, 1, 0) + tabNote('G', 1, 2, 8) + tabNote('A', 1, 1, 3);
  test('a consistent tab note gives its notation note the string; an inconsistent one is ignored and counted', () => {
    const t = tabStringsFromXml(tabPiece(CLEFS, body), STD);
    expect(t).toEqual({ hasTab: true, strings: { 0: 1, 1: 2 }, ignored: 1 });
  });
  test('a tab note must match onset and midi', () => {
    const shifted = withStaff('E', 1, 1) + back(1) + fwd(1) + tabNote('E', 1, 1, 0);
    expect(tabStringsFromXml(tabPiece(CLEFS, shifted), STD).strings).toEqual({});
  });
  test('the tuning decides consistency', () => {
    const drop = [64, 59, 55, 50, 45, 38];
    const low = withStaff('D', 1, 1).replace(/<octave>4/, '<octave>2') + back(1) + tabNote('D', 1, 6, 0).replace(/<octave>4/, '<octave>2');
    expect(tabStringsFromXml(tabPiece(CLEFS, low), drop)).toEqual({ hasTab: true, strings: { 0: 6 }, ignored: 0 });
    expect(tabStringsFromXml(tabPiece(CLEFS, low), STD)).toEqual({ hasTab: true, strings: {}, ignored: 1 });
  });
  test('a unison in two voices takes two different strings, in document order', () => {
    // F#4 twice: tab has it on string 2 (fret 7) then string 1 (fret 2)
    const body = withStaff('F#', 1, 1) + back(1) + withStaff('F#', 1, 1).replace('<voice>1', '<voice>2')
      + back(1) + tabNote('F#', 1, 2, 7) + back(1) + tabNote('F#', 1, 1, 2);
    expect(tabStringsFromXml(tabPiece(CLEFS, body), STD)).toEqual({ hasTab: true, strings: { 0: 2, 1: 1 }, ignored: 0 });
  });
  test('an inconsistent tab note does not block a consistent later one at the same onset and pitch', () => {
    const body = withStaff('E', 1, 1) + back(1) + tabNote('E', 1, 1, 3) + back(1) + tabNote('E', 1, 2, 5);
    expect(tabStringsFromXml(tabPiece(CLEFS, body), STD)).toEqual({ hasTab: true, strings: { 0: 2 }, ignored: 1 });
  });
  test('no tab staff, or no xml: hasTab false', () => {
    expect(tabStringsFromXml(piece([n('C', 1)]), STD)).toEqual({ hasTab: false, strings: {}, ignored: 0 });
    expect(tabStringsFromXml('', STD)).toEqual({ hasTab: false, strings: {}, ignored: 0 });
  });
});

describe('tabStringsOnNotes', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  test('keeps the saved strings for transposed pitches; a string that cannot hold the pitch is skipped and counted', () => {
    const saved = { hasTab: true, strings: { 0: 2, 1: 1 }, ignored: 1 };
    const notes = [{ noteIdx: 0, midi: 66 }, { noteIdx: 1, midi: 84 }];   // string 1 would need fret 20
    expect(tabStringsOnNotes(saved, notes, STD)).toEqual({ hasTab: true, strings: { 0: 2 }, ignored: 2 });
  });
});
