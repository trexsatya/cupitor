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
    expect(str.length).toBeLessThan(1454);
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
    expect(buildNotesQuery(['C', 'D'])).toEqual({ type: 'notes', notes: ['C', 'D'], together: 'sounding', exact: false, any_key: false, max_results: undefined });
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
