// public/music-local-store.test.js
import { IDBFactory } from 'fake-indexeddb';
import { createMusicStore } from './music-local-store.js';

// Fresh isolated IndexedDB per store instance.
function freshStore() {
  return createMusicStore({ indexedDB: new IDBFactory() });
}

const entryA = { id: 'a', title: 'A', contentHash: 'h1', search: { chords: 'C' } };
const entryB = { id: 'b', title: 'B', contentHash: 'h2', search: { chords: 'G' } };
const detailA = { meta: { id: 'a' }, voices: [], format: 'musicxml', source: '<a/>' };
const detailB = { meta: { id: 'b' }, voices: [], format: 'note-text', source: 'b' };

describe('createMusicStore', () => {
  test('putPieces then getEntries returns entries with synced:false', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    const rows = await store.getEntries('western');
    expect(rows).toEqual([{ entry: entryA, synced: false }]);
  });

  test('getDetail returns the stored detail, null when absent', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    expect(await store.getDetail('western', 'a')).toEqual(detailA);
    expect(await store.getDetail('western', 'missing')).toBeNull();
  });

  // Editing only a piece's index ENTRY — tags, a practice note — carries no detail. Writing the null
  // through used to overwrite a good cached detail with nothing, and since the piece then counted as
  // unpushed, the next open read that null and refused to open the piece at all.
  test('an entry-only edit does not wipe the cached detail', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    await store.putPieces('western', [{ entry: { ...entryA, note: 'slow the coda' }, detail: null }]);
    expect(await store.getDetail('western', 'a')).toEqual(detailA);
    const rows = await store.getEntries('western');
    expect(rows[0].entry.note).toBe('slow the coda');
  });

  test('an entry-only edit on a piece with no cached detail stores no detail (not a null one)', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryB, detail: undefined }]);
    expect(await store.getDetail('western', 'b')).toBeNull();
    expect((await store.getEntries('western'))[0].entry).toEqual(entryB);
  });

  test('deletePiece removes the entry and its detail (other pieces untouched)', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }, { entry: entryB, detail: detailB }]);
    await store.deletePiece('western', 'a');
    const rows = await store.getEntries('western');
    expect(rows.map(r => r.entry.id)).toEqual(['b']);
    expect(await store.getDetail('western', 'a')).toBeNull();
    expect(await store.getDetail('western', 'b')).toEqual(detailB);
  });

  test('deletePiece on a missing id is a no-op (no throw)', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    await expect(store.deletePiece('western', 'nope')).resolves.toBeUndefined();
    expect((await store.getEntries('western')).map(r => r.entry.id)).toEqual(['a']);
  });

  test('systems are isolated (same id, different system)', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    await store.putPieces('sargam', [{ entry: { ...entryA, title: 'A-sargam' }, detail: detailB }]);
    const w = await store.getEntries('western');
    const s = await store.getEntries('sargam');
    expect(w).toHaveLength(1);
    expect(s).toHaveLength(1);
    expect(w[0].entry.title).toBe('A');
    expect(s[0].entry.title).toBe('A-sargam');
    expect(await store.getDetail('sargam', 'a')).toEqual(detailB);
  });

  test('putPieces overwrites an existing id and resets synced:false', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    await store.markSynced('western', ['a']);
    expect((await store.getEntries('western'))[0].synced).toBe(true);
    const entryA2 = { ...entryA, contentHash: 'h1b' };
    await store.putPieces('western', [{ entry: entryA2, detail: detailA }]);
    const rows = await store.getEntries('western');
    expect(rows).toHaveLength(1);
    expect(rows[0].entry.contentHash).toBe('h1b');
    expect(rows[0].synced).toBe(false);
  });

  test('markSynced keeps what the site served before the push; a later edit or a settle drops it', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    expect(await store.getAwaiting('western', 'a')).toBe(null);
    await store.markSynced('western', ['a'], { a: { entryWas: 'e', detailWas: 'd' } });
    expect(await store.getAwaiting('western', 'a')).toEqual({ entryWas: 'e', detailWas: 'd' });
    expect((await store.getEntries('western'))[0].awaiting).toEqual({ entryWas: 'e', detailWas: 'd' });
    await store.settleAwaiting('western', ['a'], 'detailWas');
    expect(await store.getAwaiting('western', 'a')).toEqual({ entryWas: 'e' });
    await store.settleAwaiting('western', ['a'], 'entryWas');
    expect(await store.getAwaiting('western', 'a')).toBe(null);
    expect((await store.getEntries('western'))[0]).toEqual({ entry: entryA, synced: true });

    await store.markSynced('western', ['a'], { a: { detailWas: 'd' } });
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    expect(await store.getAwaiting('western', 'a')).toBe(null);
    await store.markSynced('western', ['a']);
    expect(await store.getAwaiting('western', 'a')).toBe(null);
  });

  test('an entry-only edit of a published piece drops the copy kept from before: it may be older than the published one', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);
    await store.markSynced('western', ['a']);                       // published; another device may publish a newer one later
    await store.putPieces('western', [{ entry: { ...entryA, tags: ['x'] }, detail: null }]);   // tags or a folder
    expect(await store.getDetail('western', 'a')).toBe(null);
    expect(await store.getUnpushed('western')).toEqual([{ entry: { ...entryA, tags: ['x'] }, detail: null }]);
  });

  test('an entry-only edit keeps a detail that is this device\'s own pending or just-pushed edit', async () => {
    const store = freshStore();
    await store.putPieces('western', [{ entry: entryA, detail: detailA }]);                     // not pushed yet
    await store.putPieces('western', [{ entry: { ...entryA, tags: ['x'] }, detail: null }]);
    expect(await store.getDetail('western', 'a')).toEqual(detailA);
    await store.markSynced('western', ['a'], { a: { detailWas: 'old' } });                      // pushed; the site still lags
    await store.putPieces('western', [{ entry: { ...entryA, tags: ['y'] }, detail: null }]);
    expect(await store.getDetail('western', 'a')).toEqual(detailA);
    expect((await store.getUnpushed('western'))[0].detail).toEqual(detailA);
  });

  test('markSynced flips only the named ids', async () => {
    const store = freshStore();
    await store.putPieces('western', [
      { entry: entryA, detail: detailA },
      { entry: entryB, detail: detailB },
    ]);
    await store.markSynced('western', ['a']);
    const rows = await store.getEntries('western');
    const byId = Object.fromEntries(rows.map(r => [r.entry.id, r.synced]));
    expect(byId).toEqual({ a: true, b: false });
  });

  test('getUnpushed returns only synced:false records paired with their detail', async () => {
    const store = freshStore();
    await store.putPieces('western', [
      { entry: entryA, detail: detailA },
      { entry: entryB, detail: detailB },
    ]);
    await store.markSynced('western', ['a']);
    const unpushed = await store.getUnpushed('western');
    expect(unpushed).toEqual([{ entry: entryB, detail: detailB }]);
  });

  test('putVocab then getVocab round-trips per system; missing system → []', async () => {
    const store = freshStore();
    const vocab = [{ id: 'x_1_2', category: 'licks' }];
    await store.putVocab('western', vocab);
    expect(await store.getVocab('western')).toEqual(vocab);
    expect(await store.getVocab('sargam')).toEqual([]);   // isolated per system
  });
});

describe('getHeld: the copy held here and what is known about it', () => {
  const entry = { id: 'a', title: 'A' }, detail = { meta: { id: 'a' }, source: 'x' };
  const fresh = async () => freshStore();

  test('nothing held: null', async () => {
    expect(await (await fresh()).getHeld('western', 'a')).toBeNull();
  });
  test('an unpushed copy, then a pushed one, then one the site lags behind', async () => {
    const store = await fresh();
    await store.putPieces('western', [{ entry, detail }]);
    expect(await store.getHeld('western', 'a')).toEqual({ detail, unpushed: true, awaiting: null });
    await store.markSynced('western', ['a']);
    expect(await store.getHeld('western', 'a')).toEqual({ detail, unpushed: false, awaiting: null });
    await store.markSynced('western', ['a'], { a: { detailWas: '1:x' } });
    expect(await store.getHeld('western', 'a')).toEqual({ detail, unpushed: false, awaiting: { detailWas: '1:x' } });
  });
  test('getHeldIds lists the pieces of one system that hold a detail', async () => {
    const store = await fresh();
    await store.putPieces('western', [{ entry, detail }, { entry: { id: 'b' }, detail: null }]);
    await store.putPieces('sargam', [{ entry: { id: 'c' }, detail }]);
    expect(await store.getHeldIds('western')).toEqual(['a']);
  });
});
