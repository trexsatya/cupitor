import { IDBFactory } from 'fake-indexeddb';
import { createMusicStore } from './music-local-store.js';
import { savePieceKeyOverride } from './music-piece-key.js';
import { normalizeKeyOverride, keyOverrideDetail, keyForTransposedView, keyExplanation } from './music-key.js';
import { encodeNoteText } from './music-encoding.js';
import { buildIndexEntry, computeChanges, pushPending } from './music-index.js';
import { createMusicRenderer } from './music-render.js';

const automatic = { key: 'C', tonicPc: 0, mode: 'major', label: 'C major', source: 'cadence', confidence: 'medium', ambiguous: false };
function fixture() {
  const source = 'C4 E4 F4 G4';
  const doc = encodeNoteText(source, { id: 'study', title: 'Study', key: 'C' }); doc.meta.keyDetail = automatic;
  const detail = { ...doc, format: 'note-text', source, patterns: [{ name: 'Keep', notes: [] }], beatCounters: { '1:1': { dx: 4 } } };
  const entry = { ...buildIndexEntry(doc, source), tags: ['guitar'], note: 'Keep this note' };
  return { store: createMusicStore({ indexedDB: new IDBFactory() }), source, detail, entry, system: 'western', id: 'study', automaticKeyDetail: automatic };
}

test('saved choices accept major/minor aliases and reject malformed external metadata', () => {
  expect(normalizeKeyOverride('F# minor')).toBe('F#m');
  expect(normalizeKeyOverride('B♭ major')).toBe('Bb');
  for (const value of ['garbage', 'C dorian', 'auto', '', null, { key: 'C' }]) expect(normalizeKeyOverride(value)).toBeNull();
  expect(keyOverrideDetail('Dm')).toMatchObject({ key: 'Dm', tonicPc: 2, mode: 'minor', source: 'manual', confidence: 'high', ambiguous: false });
  expect(keyExplanation(keyOverrideDetail('Dm'))).toBe('D minor · saved manual key override');
  expect(keyForTransposedView('F#m', 2)).toBe('G#m');
  expect(keyForTransposedView('F#m', 2, 'major')).toBe('Ab');
});

test('saving is atomic, local-first, and preserves pitches, source and other edits', async () => {
  const f = fixture(), before = structuredClone(f.detail);
  const saved = await savePieceKeyOverride({ ...f, keyOverride: 'Am' });
  const detail = await f.store.getDetail('western', 'study');
  expect(detail.meta).toMatchObject({ key: 'C', keyOverride: 'Am', keyDetail: automatic });
  expect(detail.source).toBe(f.source);
  expect(detail.voices[0].pitch).toEqual(before.voices[0].pitch);
  expect(detail.patterns).toEqual(before.patterns); expect(detail.beatCounters).toEqual(before.beatCounters);
  expect(detail.voices[0].sargam).not.toEqual(before.voices[0].sargam);
  expect(saved.entry).toMatchObject({ keyOverride: 'Am', guessedKey: 'A minor', keyConfidence: 'high', keyAmbiguous: false, tags: ['guitar'], note: 'Keep this note' });
  expect((await f.store.getUnpushed('western'))[0].detail.meta.keyOverride).toBe('Am');
  expect(f.detail).toEqual(before); expect(f.entry.keyOverride).toBeNull();
});

test('a later metadata edit is preserved instead of writing an old open-piece snapshot', async () => {
  const f = fixture();
  await f.store.putPieces(f.system, [{ entry: f.entry, detail: { ...f.detail, phrases: [{ name: 'New phrase' }] } }]);
  const saved = await savePieceKeyOverride({ ...f, keyOverride: 'Dm' });
  expect(saved.detail.phrases).toEqual([{ name: 'New phrase' }]);
});

test('manual keys survive source changes and forced rebuilds; clearing cannot resurrect an old override', async () => {
  const f = fixture(), saved = await savePieceKeyOverride({ ...f, keyOverride: 'Am' });
  const piece = { id: f.id, format: 'note-text', source: f.source + ' A4', key: 'C', keyOverride: 'Gm' };
  for (const force of [true, false]) {
    const rebuilt = computeChanges({ system: f.system, pieces: [piece], currentIndex: [saved.entry], force });
    expect(rebuilt.changedPieces[0].entry).toMatchObject({ keyOverride: 'Am', guessedKey: 'A minor' });
    expect(rebuilt.changedPieces[0].detail.meta.keyOverride).toBe('Am');
  }
  const cleared = await savePieceKeyOverride({ ...f, entry: saved.entry, keyOverride: null });
  expect(cleared.entry).toMatchObject({ keyOverride: null, guessedKey: 'C major', keyConfidence: 'medium' });
  expect(cleared.detail.voices[0].sargam).toEqual(f.detail.voices[0].sargam);
  const rebuilt = computeChanges({ system: f.system, pieces: [piece], currentIndex: [cleared.entry], force: true });
  expect(rebuilt.changedPieces[0].detail.meta.keyOverride).toBeNull();
});

test('piece/system isolation and push payloads retain the selected key', async () => {
  const f = fixture(), saved = await savePieceKeyOverride({ ...f, keyOverride: 'F#m' });
  await f.store.putPieces('sargam', [{ entry: f.entry, detail: f.detail }]);
  expect((await f.store.getDetail('sargam', f.id)).meta.keyOverride).toBeNull();
  const files = [];
  await pushPending({ system: f.system, currentIndex: [saved.entry], store: f.store, committer: async batch => { files.push(...batch); } });
  const index = JSON.parse(await files.find(f => f.path.endsWith('/index.json')).getContent());
  const detail = JSON.parse(await files.find(f => f.path.includes('/details/')).getContent());
  expect(index[0].keyOverride).toBe('F#m'); expect(detail.meta.keyOverride).toBe('F#m'); expect(detail.source).toBe(f.source);
});

test('a failed save or invalid choice does not change the piece in memory', async () => {
  const f = fixture(), original = structuredClone(f.detail);
  f.store.putPieces = async () => { throw new Error('quota'); };
  await expect(savePieceKeyOverride({ ...f, keyOverride: 'Dm' })).rejects.toThrow('quota');
  await expect(savePieceKeyOverride({ ...f, keyOverride: 'garbage' })).rejects.toThrow('valid major or minor');
  expect(f.detail).toEqual(original); expect(f.entry.keyOverride).toBeNull();
});

test('the renderer applies the manual mode to actual chord guesses and retains it in a segment', async () => {
  const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: text => ({ width: String(text).length * 6 }) });
  const oldBox = SVGElement.prototype.getBBox;
  SVGElement.prototype.getBBox = () => ({ x: 10, y: 10, width: 10, height: 10 });
  const host = document.createElement('div'); document.body.appendChild(host); Object.defineProperty(host, 'offsetWidth', { value: 900 });
  const { OpenSheetMusicDisplay } = require('./vendor/opensheetmusicdisplay.min.js');
  const renderer = createMusicRenderer(host, { beatCounters: false, osmdFactory: c => new OpenSheetMusicDisplay(c, { autoResize: false }) });
  const chord = '<note><pitch><step>A</step><octave>3</octave></pitch><duration>4</duration><type>whole</type></note><note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>';
  const source = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${chord}</measure><measure number="2">${chord}</measure></part></score-partwise>`;
  try {
    await renderer.loadDetail({ source, format: 'musicxml', meta: { key: 'C', keyOverride: 'D' } });
    expect(renderer.guessBestKey()).toMatchObject({ key: 'D', source: 'manual' });
    expect(renderer.getGuessedChordSequence()[0].name).toBe('Amaj');
    renderer.showSegment([2, 2]); expect(renderer.guessBestKey().key).toBe('D');
    expect(renderer.getWhatIfChords().scale.label).toBe('D major');
    renderer.setKeyOverride('C'); expect(renderer.getGuessedChordSequence()[0].name).toBe('Amin');
    renderer.setKeyOverride(null); expect(renderer.guessBestKey().source).not.toBe('manual');
  } finally {
    renderer.osmd.clear(); host.remove(); canvas.mockRestore();
    if (oldBox) SVGElement.prototype.getBBox = oldBox; else delete SVGElement.prototype.getBBox;
  }
});

test('a copy left on the device from earlier published work is not written back with the new key', async () => {
  const f = fixture();
  await f.store.putPieces(f.system, [{ entry: f.entry, detail: { ...f.detail, phrases: [{ name: 'Old phrase' }] } }]);
  await f.store.markSynced(f.system, [f.id]);
  const opened = { ...f.detail, phrases: [{ name: 'Published since' }] };
  const saved = await savePieceKeyOverride({ ...f, detail: opened, keyOverride: 'Dm' });
  expect(saved.detail.phrases).toEqual([{ name: 'Published since' }]);
  expect((await f.store.getUnpushed(f.system))[0].detail.phrases).toEqual([{ name: 'Published since' }]);
});
