// public/fingering-notes.test.js — the notes the guitar fingering planner reads from MusicXML.
import { fingeringNotesFromXml } from './fingering-notes.js';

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
