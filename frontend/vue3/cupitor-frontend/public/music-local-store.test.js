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
    expect(await store.getUnpushed('western')).toEqual([{ entry: { ...entryA, tags: ['x'] }, detail: null, base: entryA }]);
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

describe('what an unpushed change started from, and deletions made here', () => {
  const pub = { id: 'a', title: 'A' };
  let store;
  beforeEach(() => { store = createMusicStore({ indexedDB: new IDBFactory() }); });

  test('the first change records the published entry; later changes keep it; a push forgets it', async () => {
    store.rememberPublished('western', [pub]);
    await store.putPieces('western', [{ entry: { ...pub, tags: ['x'] }, detail: null }]);
    store.rememberPublished('western', [{ ...pub, keyOverride: 'Dm' }]);   // the list read again after a reload
    await store.putPieces('western', [{ entry: { ...pub, tags: ['x', 'y'] }, detail: null }]);
    expect((await store.getUnpushed('western'))[0].base).toEqual(pub);
    await store.markSynced('western', ['a']);
    await store.putPieces('western', [{ entry: { ...pub, tags: [] }, detail: null }]);
    expect((await store.getUnpushed('western'))[0].base).toEqual({ ...pub, keyOverride: 'Dm' });
  });
  test('the base is the entry as published, even when the page edits that same object in place', async () => {
    const shown = { ...pub, tags: [] };
    store.rememberPublished('western', [shown]);
    shown.tags = ['x'];
    await store.putPieces('western', [{ entry: shown, detail: null }]);
    expect((await store.getUnpushed('western'))[0].base.tags).toEqual([]);
  });
  test('a piece that was not published then has a null base; with no published list known there is none', async () => {
    await store.putPieces('western', [{ entry: { id: 'n' }, detail: null }]);
    expect('base' in (await store.getUnpushed('western'))[0]).toBe(false);
    store.rememberPublished('western', [pub]);
    await store.putPieces('western', [{ entry: { id: 'm' }, detail: null }]);
    expect((await store.getUnpushed('western')).find(u => u.entry.id === 'm').base).toBe(null);
  });
  test('a deletion is held until cleared, with the published entry it was made against', async () => {
    store.rememberPublished('western', [pub]);
    await store.putPieces('western', [{ entry: pub, detail: { source: 's' } }]);
    await store.markSynced('western', ['a']);
    await store.markDeleted('western', 'a');
    expect(await store.getDeleted('western')).toEqual([{ id: 'a', base: pub }]);
    expect(await store.getEntries('western')).toEqual([]);
    expect(await store.getUnpushed('western')).toEqual([]);
    expect(await store.getHeld('western', 'a')).toBe(null);
    expect(await store.getDeleted('sargam')).toEqual([]);
    await store.clearDeleted('western', ['a']);
    expect(await store.getDeleted('western')).toEqual([]);
  });
  test('deleting an edited piece keeps the base of the edit; deleting a never-published piece leaves no mark', async () => {
    store.rememberPublished('western', [pub]);
    await store.putPieces('western', [{ entry: { ...pub, tags: ['x'] }, detail: null }, { entry: { id: 'new' }, detail: null }]);
    store.rememberPublished('western', [{ ...pub, title: 'Later' }]);
    await store.markDeleted('western', 'a');
    await store.markDeleted('western', 'new');
    expect(await store.getDeleted('western')).toEqual([{ id: 'a', base: pub }]);
  });
  test('a pushed deletion is marked so, and adding the piece again then starts from nothing', async () => {
    store.rememberPublished('western', [pub]);
    await store.markDeleted('western', 'a');
    await store.markDeletedPushed('western', ['a']);
    expect(await store.getDeleted('western')).toEqual([{ id: 'a', base: pub, pushed: true }]);
    store.rememberPublished('western', []);
    await store.putPieces('western', [{ entry: { id: 'a', title: 'New' }, detail: null }]);
    expect(await store.getDeleted('western')).toEqual([]);
    expect((await store.getUnpushed('western'))[0].base).toBe(null);
  });
  test('with no published list known, a pushed piece starts from its own pushed entry', async () => {
    await store.putPieces('western', [{ entry: pub, detail: null }]);
    await store.markSynced('western', ['a']);
    await store.putPieces('western', [{ entry: { ...pub, tags: ['x'] }, detail: null }]);
    expect((await store.getUnpushed('western'))[0].base).toEqual(pub);
    await store.markSynced('western', ['a']);
    await store.markDeleted('western', 'a');
    expect(await store.getDeleted('western')).toEqual([{ id: 'a', base: { ...pub, tags: ['x'] } }]);
  });
  test('a push records the entries as published', async () => {
    await store.putPieces('western', [{ entry: { ...pub, tags: ['x'] }, detail: null }]);
    await store.markSynced('western', ['a'], {}, new Map([['a', { ...pub, tags: ['x'], keyOverride: 'Dm' }]]));
    expect((await store.getEntries('western'))[0].entry.keyOverride).toBe('Dm');
  });
  test('a piece recorded as never published that the published list does have leaves a deletion mark', async () => {
    store.rememberPublished('western', []);
    await store.putPieces('western', [{ entry: pub, detail: null }]);   // base: null
    store.rememberPublished('western', [pub]);                          // it was published after all
    await store.markDeleted('western', 'a');
    expect(await store.getDeleted('western')).toEqual([{ id: 'a', base: pub }]);
  });
  test('a piece added again after its deletion is an edit from the same base', async () => {
    store.rememberPublished('western', [pub]);
    await store.markDeleted('western', 'a');
    await store.putPieces('western', [{ entry: { ...pub, title: 'Again' }, detail: null }]);
    expect(await store.getDeleted('western')).toEqual([]);
    expect((await store.getUnpushed('western'))[0].base).toEqual(pub);
  });
});
