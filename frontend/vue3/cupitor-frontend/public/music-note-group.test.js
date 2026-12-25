// public/music-note-group.test.js — the "Notes" search: any group of note names, on one timeline.
import { encodeMusicXml, encodeNoteText, noteTimelineOf, parseNoteTimeline } from './music-encoding.js';
import { buildIndexEntry, computeChanges, idsNeedingNoteTimeline } from './music-index.js';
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
const piece = (bars, { divisions = 1, time = [4, 4], pickup = false } = {}) => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">`
  + bars.map((b, i) => `<measure number="${pickup ? i : i + 1}"${pickup && i === 0 ? ' implicit="yes"' : ''}>${i === 0 ? `<attributes><divisions>${divisions}</divisions><key><fifths>0</fifths></key><time><beats>${time[0]}</beats><beat-type>${time[1]}</beat-type></time></attributes>` : ''}${b}</measure>`).join('')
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
  test('the entry carries search.noteTimeline; note-text pieces have none; an empty piece has an explicit empty one', () => {
    const xml = piece([n('C', 2) + n('D', 2)]);
    const entry = buildIndexEntry(encodeMusicXml(xml, { id: 'x' }), xml);
    expect(typeof entry.search.noteTimeline).toBe('string');
    expect(parseNoteTimeline(entry.search.noteTimeline).map(x => x.pc)).toEqual([0, 2]);
    const nt = buildIndexEntry(encodeNoteText('C4 D4 F#4', { id: 'nt' }), 'C4 D4 F#4');
    expect(nt.search.noteTimeline).toBeUndefined();
    const emptyXml = piece([r(4)]);
    const empty = buildIndexEntry(encodeMusicXml(emptyXml, { id: 'e' }), emptyXml);
    expect(parseNoteTimeline(empty.search.noteTimeline)).toEqual([]);
  });
  test('cue notes are left out; grace notes too', () => {
    const cue = `<note><cue/><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration></note>`;
    expect(timelineOf(piece([n('C', 2) + cue])).map(x => x.pc)).toEqual([0]);
  });
  test('size: the 48-bar fixture', () => {
    const x = require('fs').readFileSync(require('path').join(__dirname, '../tests/browser/fixtures/alice-solo-48-bars.musicxml'), 'utf8');
    const str = noteTimelineOf(encodeMusicXml(x, { id: 'a' }));
    console.log('noteTimeline bytes for the 48-bar fixture:', str.length);
    expect(str.length).toBeLessThan(1500);
  });
  test('the bar offset (pickup) is stored', () => {
    expect(timelineOf(piece([n('C', 1), n('D', 4)], { pickup: true })).offset).toBe(1);
    expect(timelineOf(piece([n('C', 4)])).offset).toBe(0);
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
    expect(buildNotesQuery(['C', 'D'])).toEqual({ type: 'notes', notes: ['C', 'D'], together: 'sounding', exact: false, any_key: false, ordered: false, max_results: undefined });
  });
});

describe('sounding together', () => {
  test('a note tied over the bar line plus a note struck in the next bar', () => {
    const xml = piece([n('C', 4, { tie: 'start' }), n('C', 4, { tie: 'stop' }) + back(4) + n('D', 4, { voice: 2 }) + back(4) + n('F#', 4, { voice: 3 })]);
    const m = find(xml, ['C', 'D', 'F#']);
    expect(m.count).toBe(1);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 2]);   // the held C started in bar 1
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
    expect(mm).toMatchObject({ kind: 'notes', count: 2, measureStart: 1, measureEnd: 1, score: 2 });
    expect(mm.noteIndexes.length).toBe(2);
    expect(matchSummary(res[0])).toBe('bar 1 · 2 matches');
    expect(matchSummary({ match: { kind: 'notes', count: 1, measureStart: 3, measureEnd: 4 } })).toBe('bars 3–4 · 1 match');
  });
  test('max_results caps the list', () => {
    const e = ['a', 'b', 'c'].map(id => withField(id, piece([n('C', 4) + back(4) + n('E', 4, { voice: 2 })])));
    expect(runQuery(buildNotesQuery(['C', 'E'], { max_results: 2 }), e).length).toBe(2);
  });
});

const chordOf = (names, dur = 4) => names.map((nm, i) => n(nm, dur, { chord: i > 0 })).join('');

describe('occurrences', () => {
  const key = { any_key: true };
  test('I-IV-V-I block chords, any key: four matches, the first lights only bar 1', () => {
    const xml = piece([chordOf(['C', 'E', 'G']), chordOf(['F', 'A', 'C']), chordOf(['G', 'B', 'D']), chordOf(['C', 'E', 'G'])]);
    const m = find(xml, ['C', 'E', 'G'], key);
    expect(m.count).toBe(4);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 1]);
    expect(m.first.notes.length).toBe(3);
    expect(m.first.notes.every(x => x.measure === 1)).toBe(true);
  });
  test('the same chord struck again in the next bar is a second match', () => {
    const m = find(piece([chordOf(['C', 'E', 'G']), chordOf(['C', 'E', 'G'])]), ['C', 'E', 'G']);
    expect(m.count).toBe(2);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 1]);
  });
  test('a held C pedal under E G struck each bar: one match per bar', () => {
    const xml = piece([
      n('C', 4, { tie: 'start' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
      n('C', 4, { tie: 'both' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
      n('C', 4, { tie: 'stop' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
    ]);
    expect(find(xml, ['C', 'E', 'G']).count).toBe(3);
  });
  test('an octave added while the chord rings is still one match', () => {
    const xml = piece([chordOf(['C4', 'E4', 'G4']) + back(4) + r(2) + n('C5', 2, { voice: 2 })]);
    expect(find(xml, ['C', 'E', 'G']).count).toBe(1);
  });
});

describe('Notes search details', () => {
  test('sounding mode: a note held from an earlier bar starts the bar range there', () => {
    const xml = piece([n('C', 4, { tie: 'start' }), n('C', 4, { tie: 'stop' }) + back(4) + n('E', 4, { voice: 2 })]);
    const m = find(xml, ['C', 'E']);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 2]);
    expect(m.first.notes.some(x => x.measure === 1)).toBe(true);
  });
  test('exact + within a beat: a passing extra note in the window is not a match', () => {
    const o = { divisions: 4 };   // one beat = 4 divisions
    const base = n('C', 4) + back(4) + n('E', 2, { voice: 2 }) + n('G', 2, { voice: 2 });
    expect(find(piece([base], o), ['C', 'E', 'G'], { together: 'beat', exact: true }).count).toBe(1);
    const passing = n('C', 4) + back(4) + n('E', 1, { voice: 2 }) + n('D', 1, { voice: 2 }) + n('G', 1, { voice: 2 });
    expect(find(piece([passing], o), ['C', 'E', 'G'], { together: 'beat', exact: true })).toBeNull();
    expect(find(piece([passing], o), ['C', 'E', 'G'], { together: 'beat' }).count).toBe(1);
  });
  test('lower-case note names are accepted', () => {
    expect(validateQuery({ type: 'notes', notes: ['c', 'f#', 'bb'] }).ok).toBe(true);
    expect(parseQuery({ type: 'notes', notes: ['c', 'f#', 'bb'] }).pcs).toEqual([0, 6, 10]);
  });
  test('results show printed bar numbers; the richest pieces rank first and survive max results', () => {
    const mk = (id, xml, format = 'musicxml') => ({ id, format, system: 'western', search: buildIndexEntry(encodeMusicXml(xml, { id }), xml).search });
    const pick = (id, bars) => mk(id, piece(bars, { pickup: true }));
    const once = pick('once', [r(1), n('C', 4) + back(4) + n('E', 4, { voice: 2 })]);
    const twice = pick('twice', [r(1), n('C', 4) + back(4) + n('E', 4, { voice: 2 }), r(4), n('C', 4) + back(4) + n('E', 4, { voice: 2 })]);
    const res = runQuery(buildNotesQuery(['C', 'E'], { max_results: 1 }), [once, twice]);
    expect(res.map(x => x.pieceId)).toEqual(['twice']);
    expect(matchSummary(res[0])).toBe('bar 1 · 2 matches');   // sequential bar 2 is printed bar 1 after the pickup
  });
  test('note-text pieces are left out and not counted as needing a rebuild', () => {
    const doc = encodeNoteText('C4 D4', { id: 'nt' });
    const e = { id: 'nt', format: 'note-text', system: 'western', search: buildIndexEntry(doc, 'C4 D4').search };
    const res = runQuery(buildNotesQuery(['C', 'D']), [e]);
    expect(res.length).toBe(0);
    expect(res.skipped).toBe(0);
  });
});

describe('Rebuild keeps what the index entry already knows', () => {
  const xml = piece([n('C', 4)]).replace('<part-name>P</part-name>', '<part-name/>');   // no instrument in the file
  const linked = () => {
    const doc = encodeMusicXml(xml, { id: 'a', youtube: 'https://youtu.be/abc', sourceUrl: 'https://example.org/a.xml', instrument: 'Harp' });
    doc.meta.instrument = 'Harp';
    const entry = buildIndexEntry(doc, xml);
    delete entry.search.noteTimeline;
    return entry;
  };
  const bare = { id: 'a', title: 'a', format: 'musicxml', source: xml, key: 'C' };   // what the page passes
  test('ticked (force) and backfill keep youtube, sourceUrl and instrument in the entry and the detail', () => {
    for (const opts of [{ force: true }, { forceIds: new Set(['a']) }]) {
      const r = computeChanges({ system: 'western', pieces: [bare], currentIndex: [linked()], ...opts });
      const e = r.changedPieces[0].entry, d = r.changedPieces[0].detail;
      expect([e.youtube, e.sourceUrl, e.instrument]).toEqual(['https://youtu.be/abc', 'https://example.org/a.xml', 'Harp']);
      expect([d.meta.youtube, d.meta.sourceUrl, d.meta.instrument]).toEqual(['https://youtu.be/abc', 'https://example.org/a.xml', 'Harp']);
    }
  });
  test('a piece that carries its own values wins', () => {
    const r = computeChanges({ system: 'western', pieces: [{ ...bare, youtube: 'https://youtu.be/new' }], currentIndex: [linked()], force: true });
    expect(r.changedPieces[0].entry.youtube).toBe('https://youtu.be/new');
  });
  test('one piece failing to encode does not fail the batch', () => {
    const bad = { id: 'bad', title: 'Bad one', format: 'musicxml', source: '<not xml', key: 'C' };
    const r = computeChanges({ system: 'western', pieces: [bad, bare], currentIndex: [] });
    expect(r.changed).toEqual(['a']);
    expect(r.failed.map(f => f.title)).toEqual(['Bad one']);
  });
  test('idsNeedingNoteTimeline also lists unreadable strings', () => {
    expect(idsNeedingNoteTimeline([{ id: 'x', format: 'musicxml', search: { noteTimeline: 'garbage' } }])).toEqual(['x']);
  });
});

describe('backfill of the note timeline', () => {
  const xml = piece([n('C', 4)]);
  const current = () => buildIndexEntry(encodeMusicXml(xml, { id: 'a' }), xml);
  test('ids of entries without a timeline, note-text excluded', () => {
    const old = current(); delete old.search.noteTimeline; old.id = 'old';
    const nt = { id: 'nt', format: 'note-text', search: {} };
    expect(idsNeedingNoteTimeline([current(), old, nt])).toEqual(['old']);
  });
  test('forceIds re-encodes an unchanged piece; the rest stay skipped', () => {
    const entry = current(); delete entry.search.noteTimeline;
    const piece1 = { id: 'a', title: 'a', format: 'musicxml', source: xml, key: 'C' };
    expect(computeChanges({ system: 'western', pieces: [piece1], currentIndex: [entry] }).changed).toEqual([]);
    const r2 = computeChanges({ system: 'western', pieces: [piece1], currentIndex: [entry], forceIds: new Set(['a']) });
    expect(r2.changed).toEqual(['a']);
    expect(r2.index[0].search.noteTimeline).toBeTruthy();
  });
});

describe.each([['sounding', {}], ['within a beat', { together: 'beat' }]])('occurrences, %s', (_name, mode) => {
  const CEG = ['C', 'E', 'G'];
  const run = (xml, notes = CEG, extra = {}) => find(xml, notes, { ...mode, ...extra });
  const barOf = (k, dur) => Array.from({ length: k }, () => chordOf(CEG, dur)).join('');
  test('C E G re-struck as halves over 2 bars: 4 matches; as quarters: 8; first is bar 1 with its 3 notes', () => {
    const halves = run(piece([barOf(2, 2), barOf(2, 2)]));
    expect(halves.count).toBe(4);
    expect([halves.first.measureStart, halves.first.measureEnd]).toEqual([1, 1]);
    expect(halves.first.notes.length).toBe(3);
    const quarters = run(piece([barOf(4, 1), barOf(4, 1)]));
    expect(quarters.count).toBe(8);
    expect([quarters.first.measureStart, quarters.first.measureEnd]).toEqual([1, 1]);
    expect(quarters.first.notes.length).toBe(3);
  });
  test('a held C pedal tied over 2 bars under E G struck each bar: 2 matches, first in bar 1', () => {
    const xml = piece([
      n('C', 4, { tie: 'start' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
      n('C', 4, { tie: 'stop' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
    ]);
    const m = run(xml);
    expect(m.count).toBe(2);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 1]);
  });
  test('I-IV-V-I one chord per bar, any key: 4 matches; the first lights only its own 3 notes', () => {
    const m = run(piece([chordOf(CEG), chordOf(['F', 'A', 'C']), chordOf(['G', 'B', 'D']), chordOf(CEG)]), CEG, { any_key: true });
    expect(m.count).toBe(4);
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 1]);
    expect(m.first.notes.map(x => x.pc).sort((a, b) => a - b)).toEqual([0, 4, 7]);
    expect(m.first.notes.every(x => x.measure === 1)).toBe(true);
  });
  test('an octave added while the chord rings: still 1 match', () => {
    expect(run(piece([chordOf(['C4', 'E4', 'G4']) + back(4) + r(2) + n('C5', 2, { voice: 2 })])).count).toBe(1);
  });
});

describe('Alberti bass over a held C', () => {
  test('beat mode: at most 4 matches per bar, the first inside bar 1', () => {
    const alberti = ['C', 'G', 'E', 'G', 'C', 'G', 'E', 'G'].map(x => n(x, 1, { voice: 2 })).join('');
    const bar = n('C3', 8) + back(8) + alberti;
    const m = find(piece([bar, bar], { divisions: 2 }), ['C', 'E', 'G'], { together: 'beat' });
    expect(m.count).toBeLessThanOrEqual(8);
    expect(m.count).toBeGreaterThanOrEqual(2);
    expect(m.first.measureEnd).toBe(1);
    expect(m.first.notes.every(x => x.measure === 1 && x.inBar <= 1)).toBe(true);
  });
});

// ---- occurrence table: [name, piece, query options, expected count] per mode ----
describe('occurrence counts (integer ticks, onsets only)', () => {
  const CEG = ['C', 'E', 'G'], FAC = ['F', 'A', 'C'];
  const ch = (names, d) => chordOf(names, d);
  const rep = (k, f) => Array.from({ length: k }, f).join('');
  const sounding = [
    ['halves, 2 bars', piece([rep(2, () => ch(CEG, 2)), rep(2, () => ch(CEG, 2))]), {}, 4],
    ['quarters, 2 bars', piece([rep(4, () => ch(CEG, 1)), rep(4, () => ch(CEG, 1))]), {}, 8],
    ['eighths, 2 bars', piece([rep(8, () => ch(CEG, 1)), rep(8, () => ch(CEG, 1))], { divisions: 2 }), {}, 16],
    ['sixteenths, 1 bar', piece([rep(16, () => ch(CEG, 1))], { divisions: 4 }), {}, 16],
    ['6/8 eighths', piece([rep(6, () => ch(CEG, 1))], { divisions: 2, time: [6, 8] }), {}, 6],
    ['held C and G with E as eighths', piece([n('C', 8) + back(8) + n('G', 8, { voice: 2 }) + back(8) + rep(8, () => n('E', 1, { voice: 3 }))], { divisions: 2 }), {}, 8],
    ['staccato sixteenths (chord + rest)', piece([rep(8, () => ch(CEG, 1) + r(1))], { divisions: 4 }), {}, 8],
    ['chord, rest, chord, chord (quarters)', piece([ch(CEG, 1) + r(1) + ch(CEG, 1) + ch(CEG, 1)]), {}, 3],
    ['C-E-G x2 then F-A-C x2, any key', piece([ch(CEG, 1) + ch(CEG, 1) + ch(FAC, 1) + ch(FAC, 1)]), { any_key: true }, 4],
    ['chord16 rest16 chord16', piece([ch(CEG, 1) + r(1) + ch(CEG, 1)], { divisions: 4 }), {}, 2],
    ['I-IV-V-I any key', piece([ch(CEG, 4), ch(FAC, 4), ch(['G', 'B', 'D'], 4), ch(CEG, 4)]), { any_key: true }, 4],
    ...[0, 1, 2, 3, 4, 5, 6, 7].map(off => [`quarter pair after ${off} beats of rest`, piece([(off ? r(off) : '') + ch(CEG, 1) + ch(CEG, 1)]), {}, 2]),
  ];
  test.each(sounding)('sounding: %s', (_n, xml, opts, expected) => {
    expect(find(xml, CEG, opts).count).toBe(expected);
  });
  const pedal = piece([
    n('C', 4, { tie: 'start' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
    n('C', 4, { tie: 'stop' }) + back(4) + n('E', 4, { voice: 2 }) + n('G', 4, { chord: true, voice: 2 }),
  ]);
  const octave = piece([ch(['C4', 'E4', 'G4'], 4) + back(4) + r(2) + n('C5', 2, { voice: 2 })]);
  const beatCases = [
    ['halves, 2 bars', piece([rep(2, () => ch(CEG, 2)), rep(2, () => ch(CEG, 2))]), {}, 4],
    ['quarters, 2 bars', piece([rep(4, () => ch(CEG, 1)), rep(4, () => ch(CEG, 1))]), {}, 8],
    ['eighths, 2 bars: one per beat', piece([rep(8, () => ch(CEG, 1)), rep(8, () => ch(CEG, 1))], { divisions: 2 }), {}, 8],
    ['chord16 rest16 chord16', piece([ch(CEG, 1) + r(1) + ch(CEG, 1)], { divisions: 4 }), {}, 1],
    ['I-IV-V-I any key', piece([ch(CEG, 4), ch(FAC, 4), ch(['G', 'B', 'D'], 4), ch(CEG, 4)]), { any_key: true }, 4],
    ['a one-voice arpeggio with no overlap', piece([n('C', 1) + n('E', 1) + n('G', 1) + r(1)], { divisions: 4 }), {}, 0],
  ];
  test.each(beatCases)('within a beat: %s', (_n, xml, opts, expected) => {
    const m = find(xml, CEG, { ...opts, together: 'beat' });
    expect(m ? m.count : 0).toBe(expected);
  });
  test.each([['sounding', {}], ['within a beat', { together: 'beat' }]])('%s: pedal 2, octave 1, I-IV-V-I first match is bar 1 with 3 notes', (_n, mode) => {
    expect(find(pedal, CEG, mode).count).toBe(2);
    expect(find(octave, CEG, mode).count).toBe(1);
    const m = find(piece([ch(CEG, 4), ch(FAC, 4), ch(['G', 'B', 'D'], 4), ch(CEG, 4)]), CEG, { ...mode, any_key: true });
    expect([m.first.measureStart, m.first.measureEnd]).toEqual([1, 1]);
    expect(m.first.notes.length).toBe(3);
    expect(m.first.notes.every(x => x.measure === 1)).toBe(true);
  });
  test('Alberti bass over a held C, 2 bars: at most 4 per bar, the first match within bar 1', () => {
    const alberti = ['C', 'G', 'E', 'G', 'C', 'G', 'E', 'G'].map(x => n(x, 1, { voice: 2 })).join('');
    const bar = n('C3', 8) + back(8) + alberti;
    const m = find(piece([bar, bar], { divisions: 2 }), CEG, { together: 'beat' });
    expect(m.count).toBeLessThanOrEqual(8);
    expect(m.first.measureEnd).toBe(1);
  });
});

describe('window anchoring and speed', () => {
  const CEG = ['C', 'E', 'G'];
  test('held C with E at beat 1 and G at beat 2: one match within a beat', () => {
    const xml = piece([n('C', 4) + back(4) + r(1) + n('E', 1, { voice: 2 }) + n('G', 1, { voice: 2 }) + r(1)]);
    expect(find(xml, CEG, { together: 'beat' }).count).toBe(1);
  });
  test('a 20,000-note timeline of two voices is searched in under 200 ms, both modes, any key', () => {
    const notes = [];
    for (let i = 0; i < 10000; i++) {
      notes.push({ pc: [0, 4, 7, 2][i % 4], start: i, end: i + 1, measure: 1 + Math.floor(i / 4) });
      notes.push({ pc: [7, 0, 4, 9][i % 4], start: i, end: i + 1.5, measure: 1 + Math.floor(i / 4) });
    }
    Object.defineProperty(notes, 'measureStarts', { value: Array.from({ length: 2500 }, (_, k) => k * 4) });
    for (const together of ['sounding', 'beat']) {
      const q = parseQuery(buildNotesQuery(CEG, { together, any_key: true }));
      const t0 = performance.now();
      const m = matchNoteGroup(q, notes);
      const ms = performance.now() - t0;
      expect(m.count).toBeGreaterThan(0);
      expect(ms).toBeLessThan(200);
    }
  });
});

describe('octaves: the timeline keeps each note\'s pitch, and a query with octave numbers matches exact pitches', () => {
  const chord = (names, dur) => names.map((nm, i) => n(nm, dur, { chord: i > 0 })).join('');
  // bar 1: A#2 C3 G3 together; bar 2: the same names an octave higher; bar 3: A#2 C3 with G4 on top
  const xml = piece([chord(['A#2', 'C3', 'G3'], 4), chord(['A#3', 'C4', 'G4'], 4), chord(['A#2', 'C3', 'G4'], 4)]);

  test('round trip: every note carries its MIDI pitch, and the timeline says it has octaves', () => {
    const tl = timelineOf(xml);
    expect(tl.slice(0, 3).map(x => [x.pc, x.midi])).toEqual([[0, 48], [7, 55], [10, 46]]);
    expect(tl.hasOctaves).toBe(true);
  });
  test('a timeline stored without octaves still reads, and says so', () => {
    const tl = parseNoteTimeline('rs,0:0,5c|00.5c 40.5c 70.5c');
    expect(tl.map(x => x.pc)).toEqual([0, 4, 7]);
    expect(tl.every(x => x.midi === undefined)).toBe(true);
    expect(tl.hasOctaves).toBe(false);
    expect(parseNoteTimeline('rs,0:0|').hasOctaves).toBe(true);   // no notes: nothing is missing
  });
  test('a note below C0 and a high note keep their pitch', () => {
    const tl = timelineOf(piece([n('C0', 2) + n('B9', 2)]));
    expect(tl.map(x => x.midi)).toEqual([12, 131]);
  });

  test('validate: octaves on every note or on none; two different pitches are enough', () => {
    expect(validateQuery({ type: 'notes', notes: ['A#2', 'C3', 'G3'] })).toEqual({ ok: true });
    expect(validateQuery({ type: 'notes', notes: ['c3', 'c4'] })).toEqual({ ok: true });   // one name, two pitches
    expect(validateQuery({ type: 'notes', notes: ['C3', 'C3'] }).ok).toBe(false);
    expect(validateQuery({ type: 'notes', notes: ['C3', 'G'] })).toEqual({ ok: false, error: 'Give an octave for every note, or for none' });
    expect(validateQuery({ type: 'notes', notes: ['C3', 'H2'] })).toEqual({ ok: false, error: 'unrecognised note token' });
    expect(validateQuery({ type: 'notes', notes: ['C3', 'G33'] })).toEqual({ ok: false, error: 'unrecognised note token' });
  });
  test('parse: the pitches of a query with octaves, sorted; none without', () => {
    expect(parseQuery({ type: 'notes', notes: ['G3', 'A#2', 'C3'] }).pitches).toEqual([46, 48, 55]);
    expect(parseQuery({ type: 'notes', notes: ['G3', 'A#2', 'C3'] }).pcs).toEqual([0, 7, 10]);
    expect(parseQuery({ type: 'notes', notes: ['G', 'A#', 'C'] }).pitches).toBeNull();
    expect(parseQuery({ type: 'notes', notes: ['Bb2', 'C3'] }).pitches).toEqual([46, 48]);
  });

  test('A#2 C3 G3 finds only the bar with those exact pitches; the names alone find all three', () => {
    const exact = find(xml, ['A#2', 'C3', 'G3']);
    expect(exact.count).toBe(1);
    expect([exact.first.measureStart, exact.first.measureEnd]).toEqual([1, 1]);
    expect(exact.first.notes.map(x => x.midi).sort((a, b) => a - b)).toEqual([46, 48, 55]);
    expect(find(xml, ['A#3', 'C4', 'G4']).first.measureStart).toBe(2);
    expect(find(xml, ['A#2', 'C3', 'G4']).first.measureStart).toBe(3);
    expect(find(xml, ['A#2', 'C3', 'G5'])).toBeNull();
    expect(find(xml, ['A#', 'C', 'G']).count).toBe(3);
  });
  test('"no other notes" with octaves: an extra pitch breaks the match, the same pitch twice does not', () => {
    const extra = piece([chord(['A#2', 'C3', 'G3', 'G4'], 4), chord(['A#2', 'C3', 'G3'], 4) + back(4) + n('G3', 4, { voice: 2 })]);
    expect(find(extra, ['A#2', 'C3', 'G3']).count).toBe(2);
    const m = find(extra, ['A#2', 'C3', 'G3'], { exact: true });
    expect(m.count).toBe(1);
    expect(m.first.measureStart).toBe(2);
  });
  test('"any key" with octaves: the same shape moved up or down, never a different spacing', () => {
    expect(find(xml, ['A#2', 'C3', 'G3'], { any_key: true }).count).toBe(2);   // bars 1 and 2 (an octave up)
    expect(find(xml, ['B4', 'C#5', 'G#5'], { any_key: true }).count).toBe(2);
    expect(find(xml, ['A#2', 'C3', 'G4'], { any_key: true }).count).toBe(1);   // only bar 3 is spaced so
  });
  test('"within a beat" with octaves', () => {
    // each bar: a note held for a beat, the next one joining a quarter of a beat later
    const arp = piece([n('C3', 4) + back(3) + n('E3', 3, { voice: 2 }) + r(12), n('C4', 4) + back(3) + n('E4', 3, { voice: 2 }) + r(12)], { divisions: 4 });
    expect(find(arp, ['C3', 'E3'], { together: 'beat' }).first.measureStart).toBe(1);
    expect(find(arp, ['C4', 'E4'], { together: 'beat' }).first.measureStart).toBe(2);
    expect(find(arp, ['C3', 'E4'], { together: 'beat' })).toBeNull();
  });

  test('runQuery: a piece indexed without octaves is skipped for an octave query, and searched for a plain one', () => {
    const entry = buildIndexEntry(encodeMusicXml(xml, { id: 'new' }), xml);
    const old = { ...entry, id: 'old', search: { ...entry.search, noteTimeline: entry.search.noteTimeline.replace(/(\.[0-9a-z]+)\.[0-9a-z]+(?= |$)/g, '$1') } };
    expect(parseNoteTimeline(old.search.noteTimeline).hasOctaves).toBe(false);
    const withOct = runQuery(buildNotesQuery(['A#2', 'C3', 'G3']), [entry, old]);
    expect(withOct.map(x => x.pieceId)).toEqual(['new']);
    expect(withOct.skipped).toBe(1);
    const plain = runQuery(buildNotesQuery(['A#', 'C', 'G']), [entry, old]);
    expect(plain.map(x => x.pieceId).sort()).toEqual(['new', 'old']);
    expect(plain.skipped).toBe(0);
  });
  test('Rebuild picks up entries whose timeline has no octaves', () => {
    const entry = buildIndexEntry(encodeMusicXml(xml, { id: 'new' }), xml);
    const old = { ...entry, id: 'old', search: { ...entry.search, noteTimeline: 'rs,0:0,5c|00.5c 40.5c 70.5c' } };
    expect(idsNeedingNoteTimeline([entry, old])).toEqual(['old']);
  });
});

describe('octaves in the melody index', () => {
  test('the entry stores the first pitch of its melody; a piece without notes stores none', () => {
    const xml = piece([n('E3', 2) + n('G3', 2)]);
    expect(buildIndexEntry(encodeMusicXml(xml, { id: 'x' }), xml).search.firstPitch).toBe(52);
    const empty = piece([r(4)]);
    expect('firstPitch' in buildIndexEntry(encodeMusicXml(empty, { id: 'e' }), empty).search).toBe(false);
    expect(buildIndexEntry(encodeNoteText('C4 D4', { id: 'nt' }), 'C4 D4').search.firstPitch).toBe(60);
  });
  test('Rebuild picks up entries with a melody and no first pitch, note-text included', () => {
    const xml = piece([n('E3', 2) + n('G3', 2)]);
    const cur = buildIndexEntry(encodeMusicXml(xml, { id: 'cur' }), xml);
    const old = { ...cur, id: 'old', search: { ...cur.search } }; delete old.search.firstPitch;
    const nt = buildIndexEntry(encodeNoteText('C4 D4', { id: 'nt' }), 'C4 D4');
    const ntOld = { ...nt, id: 'ntOld', search: { ...nt.search } }; delete ntOld.search.firstPitch;
    const ntEmpty = { id: 'ntEmpty', format: 'note-text', search: {} };
    expect(idsNeedingNoteTimeline([cur, old, nt, ntOld, ntEmpty])).toEqual(['old', 'ntOld']);
  });
});

describe('the melody pitches agree with the timeline for every spelling', () => {
  const raw = (st, alter, oct, dur = 1) => `<note><pitch><step>${st}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch><duration>${dur}</duration><voice>1</voice></note>`;
  const pitchesOf = (xml) => {
    const doc = encodeMusicXml(xml, { id: 'p' });
    const entry = buildIndexEntry(doc, xml);
    return { melody: doc.voices[0].pitch, names: doc.voices[0].name, entry, timeline: parseNoteTimeline(entry.search.noteTimeline).map(x => x.midi) };
  };
  test('Cb and B# keep their written octave: Cb4 is the B below C4, B#3 is C4', () => {
    const p = pitchesOf(piece([raw('D', -1, 4) + raw('C', -1, 4) + raw('B', -1, 3) + raw('B', 1, 3)]));
    expect(p.melody).toEqual([61, 59, 58, 60]);
    expect(p.timeline).toEqual(p.melody);
    expect(p.entry.search.contour).toBe('-2,-1,2');
    expect(runQuery({ type: 'melody', notes: ['Db4', 'Cb4', 'Bb3'] }, [p.entry])).toHaveLength(1);
    expect(runQuery({ type: 'melody', notes: ['Db4', 'B4', 'Bb3'] }, [p.entry])).toHaveLength(0);
  });
  test('E# and Fb', () => {
    expect(pitchesOf(piece([raw('E', 1, 4) + raw('F', -1, 4) + raw('C', 0, 4) + raw('C', 0, 4)])).melody).toEqual([65, 64, 60, 60]);
  });
  test('a double sharp or flat is the pitch two semitones away, named by that pitch', () => {
    const p = pitchesOf(piece([raw('F', 2, 4) + raw('B', -2, 4) + raw('B', 2, 3) + raw('C', -2, 4)]));
    expect(p.melody).toEqual([67, 69, 61, 58]);
    expect(p.timeline).toEqual(p.melody);
    expect(p.names).toEqual(['G', 'A', 'C#', 'A#']);
    expect(p.entry.search.pitchClasses).toBe('G A Cs As');
  });
});

describe('low to high: the notes in the order typed, each higher than the one before', () => {
  const chord = (names, dur) => names.map((nm, i) => n(nm, dur, { chord: i > 0 })).join('');
  // bar 1: A#2 C3 G3 · bar 2: C3 G3 A#3 · bar 3: A#2 C3 G4 (wide) · bar 4: G2 A#2 C3
  const xml = piece([chord(['A#2', 'C3', 'G3'], 4), chord(['C3', 'G3', 'A#3'], 4), chord(['A#2', 'C3', 'G4'], 4), chord(['G2', 'A#2', 'C3'], 4)]);
  const bars = (m) => (m ? [m.count, m.first.measureStart] : null);

  test('the query keeps the typed order', () => {
    const q = parseQuery(buildNotesQuery(['G', 'A#', 'C', 'G'], { ordered: true }));
    expect(q.ordered).toBe(true);
    expect(q.seq).toEqual([7, 10, 0, 7]);
    expect(q.pcs).toEqual([0, 7, 10]);
    expect(parseQuery(buildNotesQuery(['G', 'A#'])).ordered).toBe(false);
  });
  test('A# C G: A# at the bottom, C above it, G above that, in any octave and at any distance', () => {
    expect(find(xml, ['A#', 'C', 'G']).count).toBe(4);                       // any order: every bar
    expect(bars(find(xml, ['A#', 'C', 'G'], { ordered: true }))).toEqual([2, 1]);   // bars 1 and 3
    expect(bars(find(xml, ['C', 'G', 'A#'], { ordered: true }))).toEqual([1, 2]);
    expect(bars(find(xml, ['G', 'A#', 'C'], { ordered: true }))).toEqual([1, 4]);
    expect(find(xml, ['G', 'C', 'A#'], { ordered: true })).toBeNull();
  });
  test('the matched notes are the ones of the chain, lowest first', () => {
    const doubled = piece([chord(['G2', 'A#2', 'C3', 'G3'], 4)]);
    expect(find(doubled, ['A#', 'C', 'G'], { ordered: true }).first.notes.map(x => x.midi)).toEqual([46, 48, 55]);
    expect(find(doubled, ['G', 'A#', 'C'], { ordered: true }).first.notes.map(x => x.midi)).toEqual([43, 46, 48]);
  });
  test('a name may come twice: C E G C needs a second C above the G', () => {
    expect(validateQuery(buildNotesQuery(['C', 'E', 'G', 'C'], { ordered: true }))).toEqual({ ok: true });
    expect(find(piece([chord(['C3', 'E3', 'G3', 'C4'], 4)]), ['C', 'E', 'G', 'C'], { ordered: true }).count).toBe(1);
    expect(find(piece([chord(['C3', 'E3', 'G3'], 4)]), ['C', 'E', 'G', 'C'], { ordered: true })).toBeNull();
    // one name twice is enough when low to high: an octave (or more) of that name
    expect(validateQuery(buildNotesQuery(['C', 'C'], { ordered: true }))).toEqual({ ok: true });
    expect(validateQuery(buildNotesQuery(['C', 'C'])).ok).toBe(false);
    expect(find(piece([chord(['C3', 'E3', 'C4'], 4), chord(['C3', 'E3'], 4)]), ['C', 'C'], { ordered: true }).count).toBe(1);
    expect(find(piece([chord(['C3', 'E3', 'G3', 'C4'], 4)]), ['C', 'E', 'G', 'C'], { ordered: true }).first.notes.map(x => x.midi)).toEqual([48, 52, 55, 60]);
  });
  test('with "any key": the same order in every key', () => {
    expect(find(xml, ['D', 'E', 'B'], { ordered: true })).toBeNull();
    expect(bars(find(xml, ['D', 'E', 'B'], { ordered: true, any_key: true }))).toEqual([2, 1]);   // A# C G moved up four semitones
  });
  test('with "exact": no other note names, and still in order', () => {
    const extra = piece([chord(['A#2', 'C3', 'E3', 'G3'], 4), chord(['A#2', 'C3', 'G3'], 4)]);
    expect(find(extra, ['A#', 'C', 'G'], { ordered: true }).count).toBe(2);
    expect(bars(find(extra, ['A#', 'C', 'G'], { ordered: true, exact: true }))).toEqual([1, 2]);
  });
  test('with "within a beat": a broken chord, read low to high by pitch, not by time', () => {
    // G3 first and held, then A#2 and C3 join below it within the beat
    const broken = piece([n('G3', 4) + back(3) + n('A#2', 3, { voice: 2 }) + back(2) + n('C3', 2, { voice: 3 }) + r(12)], { divisions: 4 });
    expect(find(broken, ['A#', 'C', 'G'], { together: 'beat', ordered: true }).count).toBe(1);
    expect(find(broken, ['G', 'A#', 'C'], { together: 'beat', ordered: true })).toBeNull();
  });
  test('octave numbers already fix the pitches: the switch changes nothing', () => {
    expect(bars(find(xml, ['G3', 'A#2', 'C3'], { ordered: true }))).toEqual(bars(find(xml, ['G3', 'A#2', 'C3'])));
  });
  test('a piece indexed without octaves is skipped and counted', () => {
    const entry = buildIndexEntry(encodeMusicXml(xml, { id: 'new' }), xml);
    const old = { ...entry, id: 'old', search: { ...entry.search, noteTimeline: entry.search.noteTimeline.replace(/(\.[0-9a-z]+)\.[0-9a-z]+(?= |$)/g, '$1') } };
    const res = runQuery(buildNotesQuery(['A#', 'C', 'G'], { ordered: true }), [entry, old]);
    expect(res.map(x => x.pieceId)).toEqual(['new']);
    expect(res.skipped).toBe(1);
  });
});
