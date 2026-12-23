// public/fingering-xml.test.js — fingering marks written into a display copy of MusicXML.
import { addFingeringMarks, unisonTwins } from './fingering-xml.js';
import { stringIsObvious } from './fingering-plan.js';

const note = (step, extra = '', tail = '') => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration>${extra}<voice>1</voice>${tail}</note>`;
const piece = (...bars) => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/><score-part id="P2"/></part-list>`
  + `<part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${b}</measure>`).join('')}</part>`
  + `<part id="P2"><measure number="1">${note('A')}</measure></part></score-partwise>`;
const parse = (x) => new DOMParser().parseFromString(x, 'application/xml');
const notesOf = (x) => Array.from(parse(x).getElementsByTagName('part')[0].getElementsByTagName('note'));
const tech = (n, tag) => Array.from(n.getElementsByTagName(tag)).map(e => e.textContent);

describe('addFingeringMarks', () => {
  test('adds technical marks to the right notes', () => {
    const xml = piece(note('C') + note('D'), note('E'));
    const out = addFingeringMarks(xml, { 0: { string: 3, fret: 5, finger: 1 }, 2: { string: 2, fret: 5, finger: 0 } });
    const ns = notesOf(out);
    expect(tech(ns[0], 'fingering')).toEqual(['1']);
    expect(tech(ns[0], 'string')).toEqual(['3']);
    expect(ns[0].getElementsByTagName('fingering')[0].getAttribute('placement')).toBe('above');
    expect(ns[1].getElementsByTagName('notations').length).toBe(0);
    expect(tech(ns[2], 'fingering')).toEqual(['0']);
    expect(tech(ns[2], 'string')).toEqual(['2']);
    expect(ns.length).toBe(3);
    expect(parse(out).getElementsByTagName('part')[1].getElementsByTagName('notations').length).toBe(0);   // second part untouched
  });
  test('notations go before lyric', () => {
    const xml = piece(note('C', '', '<lyric><text>a</text></lyric>'));
    const n = notesOf(addFingeringMarks(xml, { 0: { string: 3, fret: 5, finger: 1 } }))[0];
    const names = Array.from(n.children).map(c => c.tagName);
    expect(names.indexOf('notations')).toBeLessThan(names.indexOf('lyric'));
  });
  test('showString false omits <string>', () => {
    const out = addFingeringMarks(piece(note('C')), { 0: { string: 3, fret: 5, finger: 3 } }, { showString: false });
    expect(tech(notesOf(out)[0], 'fingering')).toEqual(['3']);
    expect(notesOf(out)[0].getElementsByTagName('string').length).toBe(0);
  });
  test('existing notations kept, existing fingering replaced', () => {
    const xml = piece(note('C', '', '<notations><articulations><staccato/></articulations><technical><up-bow/><fingering>4</fingering><string>6</string></technical></notations>'));
    const n = notesOf(addFingeringMarks(xml, { 0: { string: 3, fret: 5, finger: 1 } }))[0];
    expect(n.getElementsByTagName('notations').length).toBe(1);
    expect(n.getElementsByTagName('staccato').length).toBe(1);
    expect(n.getElementsByTagName('up-bow').length).toBe(1);
    expect(tech(n, 'fingering')).toEqual(['1']);
    expect(tech(n, 'string')).toEqual(['3']);
  });
  test('tie-stop notes get no mark', () => {
    const xml = piece(note('C', '<tie type="stop"/>') + note('D', '', '<notations><tied type="stop"/></notations>'));
    const out = addFingeringMarks(xml, { 0: { string: 3, fret: 5, finger: 1 }, 1: { string: 3, fret: 7, finger: 3 } });
    expect(tech(notesOf(out)[0], 'fingering')).toEqual([]);
    expect(tech(notesOf(out)[1], 'fingering')).toEqual([]);
  });
  test('note count and pitches unchanged; removing marks gives the original document', () => {
    const xml = piece(note('C') + note('D', '', '<notations><technical><up-bow/></technical></notations>'));
    const out = addFingeringMarks(xml, { 0: { string: 3, fret: 5, finger: 1 }, 1: { string: 3, fret: 7, finger: 3 } });
    const d = parse(out);
    Array.from(d.getElementsByTagName('note')).forEach(n => {
      ['fingering', 'string'].forEach(t => Array.from(n.getElementsByTagName(t)).forEach(e => e.remove()));
      Array.from(n.getElementsByTagName('technical')).forEach(e => { if (!e.children.length) e.remove(); });
      Array.from(n.getElementsByTagName('notations')).forEach(e => { if (!e.children.length) e.remove(); });
    });
    expect(d.documentElement.isEqualNode(parse(xml).documentElement)).toBe(true);
  });
  test('empty assign returns the input unchanged', () => {
    const xml = piece(note('C'));
    expect(addFingeringMarks(xml, {})).toBe(xml);
    expect(addFingeringMarks(xml, null)).toBe(xml);
  });
  test('unparsable input is returned unchanged', () => {
    expect(addFingeringMarks('<a>', { 0: { string: 2, fret: 5, finger: 0 } })).toBe('<a>');
  });
  test('notes on a TAB staff never get marks', () => {
    const xml = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"/></part-list><part id="P1"><measure number="1">`
      + `<attributes><divisions>1</divisions><staves>2</staves><clef number="1"><sign>G</sign></clef><clef number="2"><sign>TAB</sign></clef></attributes>`
      + note('C', '<staff>1</staff>') + note('C', '', '<staff>2</staff>') + `</measure></part></score-partwise>`;
    const out = addFingeringMarks(xml, { 0: { string: 3, fret: 5, finger: 1 }, 1: { string: 3, fret: 5, finger: 1 } });
    const ns = notesOf(out);
    expect(tech(ns[0], 'fingering')).toEqual(['1']);
    expect(ns[1].getElementsByTagName('notations').length).toBe(0);
  });
  test('a unison pair gets one fingering mark, on the lower noteIdx', () => {
    const xml = piece(note('C') + '<backup><duration>1</duration></backup>' + note('C').replace('<voice>1</voice>', '<voice>2</voice>'));
    const a = { string: 3, fret: 5, finger: 1 };
    const out = addFingeringMarks(xml, { 0: a, 1: { ...a } });
    const ns = notesOf(out);
    expect(out.match(/<fingering/g).length).toBe(1);
    expect(tech(ns[0], 'fingering')).toEqual(['1']);
    expect(ns[1].getElementsByTagName('fingering').length).toBe(0);
  });
  test('a given skip set replaces the twin search', () => {
    const xml = piece(note('C') + '<backup><duration>1</duration></backup>' + note('C').replace('<voice>1</voice>', '<voice>2</voice>'));
    const a = { string: 3, fret: 5, finger: 1 };
    const none = addFingeringMarks(xml, { 0: a, 1: { ...a } }, { skip: new Set() });
    expect(none.match(/<fingering/g).length).toBe(2);
    const twin = addFingeringMarks(xml, { 0: a, 1: { ...a } }, { skip: new Set([0]) });
    expect(tech(notesOf(twin)[0], 'fingering')).toEqual([]);
    expect(tech(notesOf(twin)[1], 'fingering')).toEqual(['1']);
  });
});

describe('unisonTwins and strings', () => {
  test('a unison split by different printed strings has no twin; the same or one missing string keeps it', () => {
    const base = { midi: 60, onset: 0 };
    expect([...unisonTwins([{ noteIdx: 0, ...base, printedString: 2 }, { noteIdx: 1, ...base, printedString: 1 }])]).toEqual([]);
    expect([...unisonTwins([{ noteIdx: 0, ...base, printedString: 2 }, { noteIdx: 1, ...base, printedString: 2 }])]).toEqual([1]);
    expect([...unisonTwins([{ noteIdx: 0, ...base, printedString: 2 }, { noteIdx: 1, ...base }])]).toEqual([1]);
  });
});

describe('unisonTwins', () => {
  const n = (noteIdx, over = {}) => ({ noteIdx, midi: 60, onset: 0, grace: false, tieContinue: false, ...over });
  test('the higher noteIdx of a same-time same-pitch pair; ties and other pitches are not twins', () => {
    expect([...unisonTwins([n(1), n(0), n(2, { midi: 62 }), n(3, { tieContinue: true }), n(4, { onset: 48 })])]).toEqual([1]);
  });
});

describe('string marks only where the string is not obvious', () => {
  const STD = [64, 59, 55, 50, 45, 40];
  test('stringIsObvious: the lowest-fret position for the pitch', () => {
    expect(stringIsObvious(STD, 1, 0)).toBe(true);    // E4 open
    expect(stringIsObvious(STD, 2, 5)).toBe(false);   // E4 at string 2 fret 5
    expect(stringIsObvious(STD, 3, 4)).toBe(false);   // B3 at string 3 fret 4; string 2 is open
    expect(stringIsObvious(STD, 2, 0)).toBe(true);
    expect(stringIsObvious(STD, 6, 3)).toBe(true);    // G2 string 6 fret 3
    expect(stringIsObvious(STD, 5, 8)).toBe(false);   // F3 at string 5 fret 8; string 4 fret 3 is lower
  });
  test('the tuning decides', () => {
    const drop = [64, 59, 55, 50, 45, 38];
    expect(stringIsObvious(STD, 6, 5)).toBe(false);    // A2: string 5 is open
    expect(stringIsObvious(drop, 6, 5)).toBe(true);    // G2 in drop D: string 6 fret 5 is the only place
  });
  test('addFingeringMarks writes <string> only for the non-obvious notes, a finger on every note', () => {
    const xml = piece(note('C') + note('E') + note('E'));
    const out = addFingeringMarks(xml, { 0: { string: 2, fret: 1, finger: 1 }, 1: { string: 1, fret: 0, finger: 0 }, 2: { string: 2, fret: 5, finger: 1 } }, { tuning: STD });
    const ns = notesOf(out);
    expect(ns.map(x => tech(x, 'fingering'))).toEqual([['1'], ['0'], ['1']]);
    expect(ns.map(x => tech(x, 'string'))).toEqual([[], [], ['2']]);   // C4 string 2 fret 1 is the lowest-fret place too
  });
});
