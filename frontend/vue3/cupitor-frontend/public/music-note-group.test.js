// public/music-note-group.test.js — the "Notes" search: any group of note names, on one timeline.
import { encodeMusicXml, encodeNoteText, noteTimelineOf, parseNoteTimeline } from './music-encoding.js';
import { buildIndexEntry } from './music-index.js';
import { validateQuery, parseQuery, matchNoteGroup, runQuery } from './music-query.js';
import { buildNotesQuery, matchSummary } from './music-search-ui.js';

beforeAll(() => { global.$ = global.jQuery = require('jquery'); });

// ---- tiny MusicXML builder: durations in divisions; `n` = a note, `r` = a rest ----
const step = (name) => {
  const m = /^([A-G])([#b]?)(\d)?$/.exec(name);
  const alter = m[2] === '#' ? '<alter>1</alter>' : m[2] === 'b' ? '<alter>-1</alter>' : '';
  return `<pitch><step>${m[1]}</step>${alter}<octave>${m[3] || 4}</octave></pitch>`;
};
const n = (name, dur, o = {}) => `<note>${o.chord ? '<chord/>' : ''}${step(name)}<duration>${dur}</duration>`
  + `${o.tie === 'start' || o.tie === 'both' ? '<tie type="start"/>' : ''}${o.tie === 'stop' || o.tie === 'both' ? '<tie type="stop"/>' : ''}`
  + `<voice>${o.voice || 1}</voice></note>`;
const r = (dur) => `<note><rest/><duration>${dur}</duration></note>`;
const back = (dur) => `<backup><duration>${dur}</duration></backup>`;
const piece = (bars, { divisions = 1, time = [4, 4] } = {}) => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">`
  + bars.map((b, i) => `<measure number="${i + 1}">${i === 0 ? `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>${time[0]}</beats><beat-type>${time[1]}</beat-type></time></attributes>` : ''}${b}</measure>`).join('')
  + `</part></score-partwise>`;

const timelineOf = (xml) => parseNoteTimeline(noteTimelineOf(encodeMusicXml(xml, { id: 't' })));
const find = (xml, notes, opts = {}) => matchNoteGroup(parseQuery(buildNotesQuery(notes, opts)), timelineOf(xml));

describe('timeline encoding', () => {
  test('round trip: pitch class, start, end and bar of each note, in beats', () => {
    const tl = timelineOf(piece([n('C', 2) + n('E', 2), n('G', 4)]));
    expect(tl.map(x => [x.pc, x.start, x.end, x.measure])).toEqual([[0, 0, 2, 1], [4, 2, 4, 1], [7, 4, 8, 2]]);
  });
  test('a tie makes one sounding span over the bar line', () => {
    const tl = timelineOf(piece([n('C', 4, { tie: 'start' }), n('C', 2, { tie: 'stop' }) + n('D', 2)]));
    expect(tl.filter(x => x.pc === 0).map(x => [x.start, x.end])).toEqual([[0, 6]]);
  });
  test('divisions and beat: eighths are half a beat; 6/8 beat is a dotted quarter', () => {
    expect(timelineOf(piece([n('C', 1) + n('D', 1)], { divisions: 2 })).map(x => x.end)).toEqual([0.5, 1]);
    expect(timelineOf(piece([n('C', 3) + n('D', 3)], { divisions: 2, time: [6, 8] })).map(x => [x.start, x.end])).toEqual([[0, 1], [1, 2]]);
  });
  test('backup voices share one timeline', () => {
    const tl = timelineOf(piece([n('C', 4) + back(4) + n('E', 2, { voice: 2 }) + n('G', 2, { voice: 2 })]));
    expect(tl.map(x => [x.pc, x.start, x.end])).toEqual([[0, 0, 4], [4, 0, 2], [7, 2, 4]]);
  });
  test('the entry carries search.noteTimeline; note-text steps are one beat each', () => {
    const doc = encodeNoteText('C4 D4 F#4', { id: 'nt' });
    const entry = buildIndexEntry(doc, 'C4 D4 F#4');
    expect(typeof entry.search.noteTimeline).toBe('string');
    expect(parseNoteTimeline(entry.search.noteTimeline).map(x => [x.pc, x.start, x.end])).toEqual([[0, 0, 1], [2, 1, 2], [6, 2, 3]]);
  });
  test('malformed or missing field parses to null', () => {
    expect(parseNoteTimeline(undefined)).toBeNull();
    expect(parseNoteTimeline('garbage')).toBeNull();
  });
});

describe('Notes query', () => {
  test('one note is refused; duplicates and enharmonics collapse', () => {
    expect(validateQuery({ type: 'notes', notes: ['C'] })).toEqual({ ok: false, error: 'Pick two or more notes' });
    expect(validateQuery({ type: 'notes', notes: ['C', 'C'] }).ok).toBe(false);
    expect(validateQuery({ type: 'notes', notes: ['C', 'B#'] }).ok).toBe(false);
    expect(validateQuery({ type: 'notes', notes: ['C', 'H'] }).ok).toBe(false);
    expect(validateQuery({ type: 'notes', notes: ['C', 'D'] }).ok).toBe(true);
    expect(parseQuery({ type: 'notes', notes: ['C#', 'Db', 'E'] }).pcs).toEqual([1, 4]);
  });
  test('buildNotesQuery defaults', () => {
    expect(buildNotesQuery(['C', 'D'])).toEqual({ type: 'notes', notes: ['C', 'D'], together: 'sounding', exact: false, any_key: false, max_results: undefined });
  });
});

describe('sounding together', () => {
  test('a note tied over the bar line plus a note struck in the next bar', () => {
    const xml = piece([n('C', 4, { tie: 'start' }), n('C', 4, { tie: 'stop' }) + back(4) + n('D', 4, { voice: 2 }) + back(4) + n('F#', 4, { voice: 3 })]);
    const m = find(xml, ['C', 'D', 'F#']);
    expect(m.count).toBe(1);
    expect(m.first.measureStart).toBe(2);
    expect(find(piece([n('C', 4), n('D', 4) + back(4) + n('F#', 4, { voice: 2 })]), ['C', 'D', 'F#'])).toBeNull();
  });
  test('a held note counts with later notes; one that has stopped does not', () => {
    const held = piece([n('C', 4) + back(4) + r(2) + n('E', 2, { voice: 2 })]);
    expect(find(held, ['C', 'E']).count).toBe(1);
    expect(find(piece([n('C', 2) + n('E', 2)]), ['C', 'E'])).toBeNull();
  });
  test('several voices with backup are on one timeline', () => {
    const xml = piece([n('C', 2) + n('D', 2) + back(4) + n('E', 4, { voice: 2 })]);
    expect(find(xml, ['D', 'E']).count).toBe(1);
    expect(find(xml, ['C', 'D'])).toBeNull();
  });
  test('exact: a passing extra note in the same moment is not a match; loose accepts it', () => {
    const xml = piece([n('C', 4) + back(4) + n('D', 4, { voice: 2 }) + back(4) + n('F#', 4, { voice: 3 }) + back(4) + n('E', 4, { voice: 4 })]);
    expect(find(xml, ['C', 'D', 'F#'], { exact: true })).toBeNull();
    expect(find(xml, ['C', 'D', 'F#']).count).toBe(1);
    expect(find(piece([n('C', 4) + back(4) + n('D', 4, { voice: 2 }) + back(4) + n('F#', 4, { voice: 3 })]), ['C', 'D', 'F#'], { exact: true }).count).toBe(1);
  });
  test('any key: C D F# finds D E G#', () => {
    const xml = piece([n('D', 4) + back(4) + n('E', 4, { voice: 2 }) + back(4) + n('G#', 4, { voice: 3 })]);
    expect(find(xml, ['C', 'D', 'F#'])).toBeNull();
    expect(find(xml, ['C', 'D', 'F#'], { any_key: true }).count).toBe(1);
  });
  test('counts separate matches, not every moment of one', () => {
    const xml = piece([n('C', 4) + back(4) + n('E', 4, { voice: 2 }), r(4), n('C', 4) + back(4) + n('E', 4, { voice: 2 })]);
    expect(find(xml, ['C', 'E']).count).toBe(2);
  });
});

describe('within a beat', () => {
  // 4/4, eighths (divisions 2): beat 4 is bar 1's last, bar 2 starts at 8 divisions.
  test('a broken chord with its first note held, from the last beat of a bar over the bar line', () => {
    const xml = piece([r(6) + n('C', 2, { tie: 'start' }), n('C', 2, { tie: 'stop' }) + back(2) + n('E', 1, { voice: 2 }) + n('G', 1, { voice: 2 }) + r(6)], { divisions: 2 });
    const m = find(xml, ['C', 'E', 'G'], { together: 'beat' });
    expect(m.count).toBe(1);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 2]);
    expect(find(xml, ['C', 'E', 'G'])).toBeNull();   // E and G never sound together with C as one moment
  });
  test('stacking: a one-beat arpeggio C D F# with no overlap is not a match; with C held it is', () => {
    const line = piece([n('C', 1) + n('D', 1) + n('F#', 1) + r(1)], { divisions: 4 });
    expect(find(line, ['C', 'D', 'F#'], { together: 'beat' })).toBeNull();
    const held = piece([n('C', 3) + back(3) + r(1) + n('D', 1, { voice: 2 }) + n('F#', 1, { voice: 2 }) + r(1)], { divisions: 4 });
    expect(find(held, ['C', 'D', 'F#'], { together: 'beat' }).count).toBe(1);
  });
  test('notes more than a beat apart, or only one after another, do not match', () => {
    const xml = piece([r(1) + n('C', 1) + n('E', 2) + n('G', 1) + r(3)], { divisions: 1, time: [4, 4] });
    expect(find(xml, ['C', 'G'], { together: 'beat' })).toBeNull();
    expect(find(xml, ['C', 'E'], { together: 'beat' })).toBeNull();   // neighbours, but never sounding together
  });
  test('note-text: a line of steps never stacks, so it never matches', () => {
    const tl = parseNoteTimeline(noteTimelineOf(encodeNoteText('C4 D4 F#4', { id: 'nt' })));
    expect(matchNoteGroup(parseQuery(buildNotesQuery(['C', 'D'], { together: 'beat' })), tl)).toBeNull();   // a line: nothing stacked
    expect(matchNoteGroup(parseQuery(buildNotesQuery(['C', 'D'])), tl)).toBeNull();
  });
});

describe('runQuery in Notes mode', () => {
  const withField = (id, xml) => ({ id, system: 'western', search: buildIndexEntry(encodeMusicXml(xml, { id }), xml).search });
  test('results carry bars and the match count; entries without the field are counted as skipped', () => {
    const hit = withField('hit', piece([n('C', 4) + back(4) + n('E', 4, { voice: 2 }), r(4), n('C', 4) + back(4) + n('E', 4, { voice: 2 })]));
    const miss = withField('miss', piece([n('D', 4)]));
    const old = { id: 'old', system: 'western', search: { chords: 'C' } };
    const res = runQuery(buildNotesQuery(['C', 'E']), [hit, miss, old]);
    expect(res.map(x => x.pieceId)).toEqual(['hit']);
    expect(res.skipped).toBe(1);
    const mm = res[0].match;
    expect(mm).toMatchObject({ kind: 'notes', count: 2, measureStart: 1, measureEnd: 1 });
    expect(mm.noteIndexes.length).toBe(2);
    expect(matchSummary(res[0])).toBe('bar 1 · 2 matches');
    expect(matchSummary({ match: { kind: 'notes', count: 1, measureStart: 3, measureEnd: 4 } })).toBe('bars 3–4 · 1 match');
  });
  test('max_results caps the list', () => {
    const e = ['a', 'b', 'c'].map(id => withField(id, piece([n('C', 4) + back(4) + n('E', 4, { voice: 2 })])));
    expect(runQuery(buildNotesQuery(['C', 'E'], { max_results: 2 }), e).length).toBe(2);
  });
});
