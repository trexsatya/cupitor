// public/music-index.test.js
import { encodeNoteText, primaryVoice } from './music-encoding.js';
import { loadLibrary, fnv1a, buildIndexEntry, splitTiers, getSystemFromUrl, getMusicResourceUrl, mergeIndex, rebuildAndPush, computeChanges, mergeLocalRemote, fingerprint, freshestDetail, retryPush, filterByTags, removePieceFromLibrary, pushPending, latestDetail, latestHeldDetails, mergeByKey, mergeIndexForPush } from './music-index.js';

const txt = 'G4# D5# D5 C5#\nB4 C5# B4 A4# G4#';

describe('index assembly', () => {
  test('fnv1a is stable and changes with input', () => {
    expect(fnv1a('abc')).toBe(fnv1a('abc'));
    expect(fnv1a('abc')).not.toBe(fnv1a('abd'));
    expect(typeof fnv1a('abc')).toBe('string');
  });

  test('primaryVoice returns the voice with the most notes', () => {
    const doc = encodeNoteText(txt, { id: 'jethalal_bgm', key: 'G#m' });
    expect(primaryVoice(doc).pitch.length).toBe(9);
  });

  test('buildIndexEntry: metadata + packed search fields + pointer + hash', () => {
    const doc = encodeNoteText(txt, { id: 'jethalal_bgm', title: 'Jethalal BGM', system: 'western', key: 'G#m' });
    const entry = buildIndexEntry(doc, txt);
    expect(entry.id).toBe('jethalal_bgm');
    expect(entry.system).toBe('western');
    expect(entry.format).toBe('note-text');
    expect(entry.noteCount).toBe(9);
    expect(entry.voiceCount).toBe(1);
    expect(entry.channels).toEqual(['pitch', 'interval', 'sargam']);
    expect(entry.search.contour).toBe('7,-1,-1,-2,2,-2,-1,-2');
    expect(entry.detailPath).toBe('details/jethalal_bgm.json');
    expect(entry.contentHash).toBe(fnv1a(txt));
    expect(entry.tags).toEqual([]);   // new pieces start untagged
    expect(entry.guessedKey).toMatch(/^[A-G][#b]? (major|minor)$/);   // Krumhansl guess, e.g. "G# minor"
  });

  test('splitTiers: detail carries voices + inline source', () => {
    const doc = encodeNoteText(txt, { id: 'jethalal_bgm', key: 'G#m' });
    const { entry, detail } = splitTiers(doc, txt);
    expect(entry.id).toBe('jethalal_bgm');
    expect(detail.format).toBe('note-text');
    expect(detail.source).toBe(txt);
    expect(detail.voices[0].pitch.length).toBe(9);
  });
});

describe('system routing (mirrors ?lang=)', () => {
  test('defaults to western when ?system is absent', () => {
    expect(getSystemFromUrl('https://x/music.html').name).toBe('western');
  });
  test('reads ?system=sargam', () => {
    expect(getSystemFromUrl('https://x/music.html?system=sargam').name).toBe('sargam');
  });
  test('resource url points at db/music/<system> on gh-pages', () => {
    expect(getMusicResourceUrl('western'))
      .toBe('https://raw.githubusercontent.com/trexsatya/trexsatya.github.io/gh-pages/db/music/western');
    expect(getMusicResourceUrl('sargam'))
      .toBe('https://raw.githubusercontent.com/trexsatya/trexsatya.github.io/gh-pages/db/music/sargam');
  });
});

describe('rebuild & push (payload assembly)', () => {
  test('mergeIndex replaces entry by id, keeps others', () => {
    const existing = [{ id: 'a', noteCount: 1 }, { id: 'b', noteCount: 2 }];
    const merged = mergeIndex(existing, [{ id: 'b', noteCount: 99 }, { id: 'c', noteCount: 3 }]);
    expect(merged.find(e => e.id === 'b').noteCount).toBe(99);
    expect(merged.find(e => e.id === 'a').noteCount).toBe(1);
    expect(merged.find(e => e.id === 'c').noteCount).toBe(3);
  });

  test('rebuildAndPush builds index.json + one detail file per changed piece', async () => {
    const calls = [];
    const fakeCommitter = async (files) => { calls.push(files); return { ok: true }; };
    const pieces = [{ id: 'jethalal_bgm', title: 'Jethalal BGM', format: 'note-text',
                      source: 'G4# A4# B4', key: 'G#m' }];
    const result = await rebuildAndPush({
      system: 'western', pieces, currentIndex: [], committer: fakeCommitter, updatedAt: '2026-06-20'
    });
    expect(result.changed).toEqual(['jethalal_bgm']);
    const files = calls[0];
    const paths = files.map(f => f.path);
    expect(paths).toContain('db/music/western/index.json');
    expect(paths).toContain('db/music/western/details/jethalal_bgm.json');
    const idxFile = files.find(f => f.path === 'db/music/western/index.json');
    const idx = JSON.parse(await idxFile.getContent(null));
    expect(idx[0].id).toBe('jethalal_bgm');
    expect(idx[0].updatedAt).toBe('2026-06-20');
  });

  test('rebuildAndPush skips pieces whose contentHash is unchanged', async () => {
    const fakeCommitter = async () => ({ ok: true });
    const src = 'G4# A4# B4';
    const first = await rebuildAndPush({ system: 'western',
      pieces: [{ id: 'x', format: 'note-text', source: src, key: 'C' }],
      currentIndex: [], committer: fakeCommitter });
    const existing = first.index;            // index after first build
    const second = await rebuildAndPush({ system: 'western',
      pieces: [{ id: 'x', format: 'note-text', source: src, key: 'C' }],
      currentIndex: existing, committer: fakeCommitter });
    expect(second.changed).toEqual([]);      // unchanged -> skipped
  });

  test('runs chord inference — entry gains chordSymbol channel + search.chords', async () => {
    const fakeCommitter = async () => ({ ok: true });
    const res = await rebuildAndPush({ system: 'western',
      pieces: [{ id: 'triad', format: 'note-text', source: 'C4 E4 G4', key: 'C' }],
      currentIndex: [], committer: fakeCommitter });
    const entry = res.index.find(e => e.id === 'triad');
    expect(entry.channels).toContain('chordSymbol');
    expect(entry.search.chords).toBe('C');
  });
});

describe('computeChanges (pure)', () => {
  // Tags and the practice note are the user's own metadata: a rebuild re-derives everything else from
  // the source, so anything typed by hand has to be carried over or it is silently lost on re-import.
  test('a rebuild keeps the practice note and the tags', () => {
    const first = computeChanges({
      system: 'western',
      pieces: [{ id: 'triad', format: 'note-text', source: 'C4 E4 G4', key: 'C' }],
      currentIndex: [], updatedAt: '2026-06-20',
    });
    const edited = first.index.map((e) => ({ ...e, tags: ['warmup'], note: 'slow the last bar' }));
    const again = computeChanges({
      system: 'western',
      pieces: [{ id: 'triad', format: 'note-text', source: 'C4 E4 G4 B4', key: 'C' }],   // source changed
      currentIndex: edited, updatedAt: '2026-06-21',
    });
    const entry = again.index.find((e) => e.id === 'triad');
    expect(entry.note).toBe('slow the last bar');
    expect(entry.tags).toEqual(['warmup']);
  });

  test('a fresh piece starts with an empty note', () => {
    const { index } = computeChanges({
      system: 'western',
      pieces: [{ id: 'triad2', format: 'note-text', source: 'C4 E4 G4', key: 'C' }],
      currentIndex: [], updatedAt: '2026-06-20',
    });
    expect(index.find((e) => e.id === 'triad2').note).toBe('');
  });

  test('a rebuild keeps the folder of a piece', () => {
    const piece = { id: 'triad', format: 'note-text', source: 'C4 E4 G4', key: 'C' };
    const first = computeChanges({ system: 'western', pieces: [piece] });
    const filed = first.index.map((e) => ({ ...e, folder: 'Chords/Seventh' }));
    const again = computeChanges({ system: 'western', currentIndex: filed,
      pieces: [{ ...piece, source: 'C4 E4 G4 B4', folder: 'Elsewhere' }] });
    expect(again.changed).toEqual(['triad']);
    expect(again.index[0].folder).toBe('Chords/Seventh');
  });

  test('a rebuild leaves a top-level piece at the top level', () => {
    const piece = { id: 'triad', format: 'note-text', source: 'C4 E4 G4', key: 'C' };
    const first = computeChanges({ system: 'western', pieces: [piece] });
    expect(first.index[0]).not.toHaveProperty('folder');
    const again = computeChanges({ system: 'western', currentIndex: first.index, force: true,
      pieces: [{ ...piece, folder: 'Elsewhere' }] });
    expect(again.index[0]).not.toHaveProperty('folder');
  });

  test('a new piece takes its folder, normalized', () => {
    const { index } = computeChanges({ system: 'western',
      pieces: [{ id: 'triad', format: 'note-text', source: 'C4 E4 G4', key: 'C', folder: ' Chords//Seventh/ ' }] });
    expect(index[0].folder).toBe('Chords/Seventh');
  });

  test('returns changed ids, paired entry+detail, and merged index', () => {
    const { changed, changedPieces, index } = computeChanges({
      system: 'western',
      pieces: [{ id: 'triad', format: 'note-text', source: 'C4 E4 G4', key: 'C' }],
      currentIndex: [], updatedAt: '2026-06-20',
    });
    expect(changed).toEqual(['triad']);
    expect(changedPieces).toHaveLength(1);
    expect(changedPieces[0].entry.id).toBe('triad');
    expect(changedPieces[0].entry.system).toBe('western');
    expect(changedPieces[0].entry.updatedAt).toBe('2026-06-20');
    expect(changedPieces[0].detail.format).toBe('note-text');
    expect(index.find(e => e.id === 'triad')).toBeTruthy();
  });

  test('skips a piece whose contentHash is unchanged, unless force', () => {
    const args = {
      system: 'western',
      pieces: [{ id: 'x', format: 'note-text', source: 'C4 E4 G4', key: 'C' }],
      currentIndex: [],
    };
    const first = computeChanges(args);
    const second = computeChanges({ ...args, currentIndex: first.index });
    expect(second.changed).toEqual([]);
    const forced = computeChanges({ ...args, currentIndex: first.index, force: true });
    expect(forced.changed).toEqual(['x']);
  });
});

describe('mergeLocalRemote (pure)', () => {
  const remote = [{ id: 'a', title: 'A-remote' }, { id: 'b', title: 'B-remote' }];

  test('remote-only: passes through, no unpushed', () => {
    const { index, unpushedIds } = mergeLocalRemote(remote, []);
    expect(index.map(e => e.id).sort()).toEqual(['a', 'b']);
    expect(unpushedIds.size).toBe(0);
  });

  test('local unpushed overrides remote and is flagged', () => {
    const local = [{ entry: { id: 'a', title: 'A-local' }, synced: false }];
    const { index, unpushedIds } = mergeLocalRemote(remote, local);
    expect(index.find(e => e.id === 'a').title).toBe('A-local');
    expect(unpushedIds.has('a')).toBe(true);
    expect(unpushedIds.size).toBe(1);
  });

  test('a pushed piece the published list no longer has was deleted elsewhere: it is left out', () => {
    const local = [{ entry: { id: 'c', title: 'C-local' }, synced: true }];
    const { index, unpushedIds, gone } = mergeLocalRemote(remote, local);
    expect(index.map(e => e.id).sort()).toEqual(['a', 'b']);
    expect(gone).toEqual(['c']);
    expect(unpushedIds.size).toBe(0);
  });
  test('the published list could not be read: every local piece is shown, none counts as deleted elsewhere', () => {
    const local = [{ entry: { id: 'c', title: 'C-local' }, synced: true }];
    const lib = mergeLocalRemote(null, local);
    expect(lib.index.map(e => e.id)).toEqual(['c']);
    expect(lib.gone).toEqual([]);
    expect(lib.published).toBe(null);
  });
  test('a piece edited here and deleted elsewhere stays, as not pushed', () => {
    const lib = mergeLocalRemote(remote, [{ entry: { id: 'c' }, synced: false }]);
    expect(lib.index.map(e => e.id).sort()).toEqual(['a', 'b', 'c']);
    expect(lib.gone).toEqual([]);
  });
  test('a piece deleted here and not pushed yet is left out, and the deletion waits even when the list read lacks the piece', () => {
    // 'zz' was pushed from here a moment ago and the site does not list it yet: its deletion must not be forgotten.
    const lib = mergeLocalRemote(remote, [], { deleted: [{ id: 'a' }, { id: 'zz' }] });
    expect(lib.index.map(e => e.id)).toEqual(['b']);
    expect(lib.deletedIds).toEqual(['a', 'zz']);
    expect(lib.settledDeleted).toEqual([]);
    expect(lib.published.map(e => e.id)).toEqual(['a', 'b']);
  });
  test('a pushed deletion keeps the piece out while the site still serves it as it was; after that it is settled', () => {
    const lagging = mergeLocalRemote(remote, [], { deleted: [{ id: 'a', base: remote[0], pushed: true }] });
    expect(lagging.index.map(e => e.id)).toEqual(['b']);
    expect(lagging.deletedIds).toEqual([]);                          // nothing left to push
    expect(lagging.published.map(e => e.id)).toEqual(['b']);
    const caughtUp = mergeLocalRemote([remote[1]], [], { deleted: [{ id: 'a', base: remote[0], pushed: true }] });
    expect(caughtUp.settledDeleted).toEqual(['a']);
    // Added again elsewhere under the same id: it shows.
    const again = mergeLocalRemote([{ id: 'a', title: 'New A' }, remote[1]], [], { deleted: [{ id: 'a', base: remote[0], pushed: true }] });
    expect(again.index.map(e => e.id)).toEqual(['a', 'b']);
    expect(again.settledDeleted).toEqual(['a']);
  });
  test('the published list as it truly stands holds a lagging piece as pushed', () => {
    const pushed = { id: 'a', title: 'A-pushed' };
    const lib = mergeLocalRemote(remote, [{ entry: pushed, synced: true, awaiting: { entryWas: fingerprint(remote[0]) } }]);
    expect(lib.published.find(e => e.id === 'a')).toEqual(pushed);
  });

  test('local synced already in remote: remote wins, not flagged', () => {
    const local = [{ entry: { id: 'a', title: 'A-stale-local' }, synced: true }];
    const { index, unpushedIds } = mergeLocalRemote(remote, local);
    expect(index.find(e => e.id === 'a').title).toBe('A-remote');
    expect(unpushedIds.size).toBe(0);
  });

  test('handles empty / missing inputs', () => {
    const { index, unpushedIds } = mergeLocalRemote([], []);
    expect(index).toEqual([]);
    expect(unpushedIds.size).toBe(0);
  });
});

describe('rebuildAndPush with local store', () => {
  function fakeStore() {
    const calls = { put: [], synced: [] };
    return {
      calls,
      async putPieces(system, items) { calls.put.push({ system, ids: items.map(i => i.entry.id) }); },
      async markSynced(system, ids) { calls.synced.push({ system, ids }); },
      async getEntries() { return []; },
      async getDetail() { return null; },
      async getUnpushed() { return []; },
    };
  }
  const piece = { id: 'p1', format: 'note-text', source: 'C4 E4 G4', key: 'C' };

  test('writes to the store before pushing, then marks synced on success', async () => {
    const order = [];
    const store = fakeStore();
    const origPut = store.putPieces;
    store.putPieces = async (...a) => { order.push('put'); return origPut(...a); };
    const committer = async () => { order.push('push'); };
    const res = await rebuildAndPush({ system: 'western', pieces: [piece], currentIndex: [], committer, store });
    expect(res.pushed).toBe(true);
    expect(order).toEqual(['put', 'push']);
    expect(store.calls.put[0].ids).toEqual(['p1']);
    expect(store.calls.synced[0].ids).toEqual(['p1']);
  });

  test('push failure: returns pushed:false + pushError, store still written, no rethrow, NOT marked synced', async () => {
    const store = fakeStore();
    const committer = async () => { throw new Error('offline'); };
    const res = await rebuildAndPush({ system: 'western', pieces: [piece], currentIndex: [], committer, store });
    expect(res.pushed).toBe(false);
    expect(res.pushError).toBe('offline');
    expect(store.calls.put[0].ids).toEqual(['p1']); // saved locally
    expect(store.calls.synced).toEqual([]);         // never marked synced
  });

  test('local write failure: surfaces localError but still attempts push', async () => {
    const store = fakeStore();
    store.putPieces = async () => { throw new Error('quota'); };
    let pushed = false;
    const committer = async () => { pushed = true; };
    const res = await rebuildAndPush({ system: 'western', pieces: [piece], currentIndex: [], committer, store });
    expect(res.localError).toBe('quota');
    expect(pushed).toBe(true);
    expect(res.pushed).toBe(true);
  });
});

describe('retryPush', () => {
  const unpushedFixture = [
    { entry: { id: 'u1', title: 'U1' }, detail: { meta: { id: 'u1' }, format: 'note-text', source: 'x' } },
  ];
  function storeWithUnpushed(list) {
    const calls = { synced: [] };
    return {
      calls,
      async getUnpushed() { return list; },
      async markSynced(system, ids) { calls.synced.push({ system, ids }); },
    };
  }

  test('pushes index.json (full current index) + a detail file per unpushed piece, then marks synced', async () => {
    let pushedFiles = null;
    const committer = async (files) => { pushedFiles = files; };
    const store = storeWithUnpushed(unpushedFixture);
    const currentIndex = [{ id: 'u1', title: 'U1' }, { id: 'already', title: 'Already' }];
    const res = await retryPush({ system: 'western', currentIndex, committer, store });
    expect(res.pushed).toBe(true);
    expect(res.changed).toEqual(['u1']);
    const paths = pushedFiles.map(f => f.path);
    expect(paths).toContain('db/music/western/index.json');
    expect(paths).toContain('db/music/western/details/u1.json');
    expect(paths).not.toContain('db/music/western/details/already.json');
    const idx = JSON.parse(await pushedFiles.find(f => f.path === 'db/music/western/index.json').getContent(null));
    expect(idx.map(e => e.id).sort()).toEqual(['already', 'u1']);
    expect(store.calls.synced[0].ids).toEqual(['u1']);
  });

  test('committer throws: returns pushed:false + pushError, does not mark synced, no rethrow', async () => {
    const store = storeWithUnpushed(unpushedFixture);
    const committer = async () => { throw new Error('rate limit'); };
    const res = await retryPush({ system: 'western', currentIndex: [{ id: 'u1' }], committer, store });
    expect(res.pushed).toBe(false);
    expect(res.pushError).toBe('rate limit');
    expect(res.changed).toEqual([]);
    expect(store.calls.synced).toEqual([]);
  });
});

describe('tags: preserved across a rebuild', () => {
  test('computeChanges carries the prior entry tags onto a rebuilt (changed) entry', () => {
    const doc = encodeNoteText(txt, { id: 'p', title: 'P', system: 'western', key: 'G#m' });
    const first = computeChanges({ system: 'western', pieces: [{ id: 'p', title: 'P', format: 'note-text', source: txt, key: 'G#m' }] });
    // user tagged the piece after the first build
    const tagged = first.index.map(e => e.id === 'p' ? { ...e, tags: ['licks', 'study'] } : e);
    // re-import with changed source → entry is rebuilt; tags must survive
    const second = computeChanges({
      system: 'western', currentIndex: tagged, force: true,
      pieces: [{ id: 'p', title: 'P', format: 'note-text', source: txt + '\nA4', key: 'G#m' }],
    });
    expect(second.index.find(e => e.id === 'p').tags).toEqual(['licks', 'study']);
  });
});

describe('filterByTags (pure)', () => {
  const lib = [
    { id: 'a', tags: ['jazz', 'study'] },
    { id: 'b', tags: ['rock'] },
    { id: 'c' },                       // untagged
  ];
  test('no active tags → all entries unchanged', () => {
    expect(filterByTags(lib, new Set()).map(e => e.id)).toEqual(['a', 'b', 'c']);
    expect(filterByTags(lib, []).map(e => e.id)).toEqual(['a', 'b', 'c']);
  });
  test('keeps entries having ANY active tag', () => {
    expect(filterByTags(lib, new Set(['study'])).map(e => e.id)).toEqual(['a']);
    expect(filterByTags(lib, new Set(['jazz', 'rock'])).map(e => e.id)).toEqual(['a', 'b']);
  });
  test('an untagged entry never matches a filter', () => {
    expect(filterByTags(lib, new Set(['anything'])).map(e => e.id)).toEqual([]);
  });
});

describe('removePieceFromLibrary (pure)', () => {
  test('drops the piece from the index and all its vocab entries', () => {
    const index = [{ id: 'p' }, { id: 'q' }];
    const vocab = [{ id: 'p_1_2', pieceId: 'p' }, { id: 'q_1_1', pieceId: 'q' }, { id: 'p_3_4', pieceId: 'p' }];
    const out = removePieceFromLibrary(index, vocab, 'p');
    expect(out.index.map(e => e.id)).toEqual(['q']);
    expect(out.vocab.map(v => v.id)).toEqual(['q_1_1']);
  });
});

describe('pushPending', () => {
  function storeWith(unpushed) {
    const calls = { synced: [] };
    return { calls, async getUnpushed() { return unpushed; }, async markSynced(system, ids) { calls.synced.push(ids); } };
  }
  test('one commit: index.json + non-null unpushed details + vocab.json (when pushVocab); skips null details', async () => {
    let files = null;
    const committer = async (f) => { files = f; };
    const store = storeWith([
      { entry: { id: 'withDetail' }, detail: { format: 'x', source: 's' } },
      { entry: { id: 'tagOnly' }, detail: null },   // tag-only edit: no local detail → skip the detail file
    ]);
    const index = [{ id: 'withDetail' }, { id: 'tagOnly' }];
    const vocab = [{ id: 'v1' }];
    const res = await pushPending({ system: 'western', currentIndex: index, vocab, pushVocab: true, committer, store });
    expect(res.pushed).toBe(true);
    const paths = files.map(f => f.path);
    expect(paths).toContain('db/music/western/index.json');
    expect(paths).toContain('db/music/western/details/withDetail.json');
    expect(paths).not.toContain('db/music/western/details/tagOnly.json');   // null detail skipped
    expect(paths).toContain('db/music/western/vocab.json');
    expect(JSON.parse(await files.find(f => f.path.endsWith('vocab.json')).getContent(null))).toEqual(vocab);
    expect(store.calls.synced[0]).toEqual(['withDetail', 'tagOnly']);   // both marked synced
  });
  test('pushVocab false → no vocab.json', async () => {
    let files = null;
    const committer = async (f) => { files = f; };
    const store = storeWith([]);
    const res = await pushPending({ system: 'western', currentIndex: [{ id: 'a' }], vocab: [], pushVocab: false, committer, store });
    expect(res.pushed).toBe(true);
    expect(files.map(f => f.path)).toEqual(['db/music/western/index.json']);
  });
  test('pushTags true → tags.json with the registry; false → none', async () => {
    let files = null;
    const committer = async (f) => { files = f; };
    const tags = [{ name: 'riff', color: '#e6194B' }];
    let res = await pushPending({ system: 'western', currentIndex: [{ id: 'a' }], tags, pushTags: true, committer, store: storeWith([]) });
    expect(res.pushed).toBe(true);
    expect(files.map(f => f.path)).toContain('db/music/western/tags.json');
    expect(JSON.parse(await files.find(f => f.path.endsWith('tags.json')).getContent(null))).toEqual(tags);
    res = await pushPending({ system: 'western', currentIndex: [{ id: 'a' }], tags, pushTags: false, committer, store: storeWith([]) });
    expect(files.map(f => f.path)).not.toContain('db/music/western/tags.json');
  });
  test('committer throws → pushed:false + pushError, not marked synced', async () => {
    const store = storeWith([{ entry: { id: 'a' }, detail: { x: 1 } }]);
    const committer = async () => { throw new Error('offline'); };
    const res = await pushPending({ system: 'western', currentIndex: [{ id: 'a' }], vocab: [], pushVocab: true, committer, store });
    expect(res.pushed).toBe(false);
    expect(res.pushError).toBe('offline');
    expect(store.calls.synced).toEqual([]);
  });
});

describe('a pushed piece while the published site lags behind', () => {
  const old = { id: 'a', title: 'A' }, mine = { id: 'a', title: 'A', keyOverride: 'F#m' }, theirs = { id: 'a', title: 'A', keyOverride: 'Dm' };

  test('list: the pushed entry stands while the site serves the entry from before the push', () => {
    const local = [{ entry: mine, synced: true, awaiting: { entryWas: fingerprint(old) } }];
    const lib = mergeLocalRemote([old], local);
    expect(lib.index).toEqual([mine]);
    expect([...lib.lagging]).toEqual(['a']);
    expect([...lib.unpushedIds]).toEqual([]);
    expect(lib.caughtUp).toEqual([]);
  });
  test('list: once the site serves anything else, the published entry wins', () => {
    const local = [{ entry: mine, synced: true, awaiting: { entryWas: fingerprint(old) } }];
    expect(mergeLocalRemote([mine], local)).toMatchObject({ index: [mine], caughtUp: ['a'] });
    expect(mergeLocalRemote([theirs], local)).toMatchObject({ index: [theirs], caughtUp: ['a'] });
  });
  test('list: a new piece stands while the site has no entry for it', () => {
    const local = [{ entry: mine, synced: true, awaiting: { entryWas: fingerprint(undefined) } }];
    expect(mergeLocalRemote([], local).index).toEqual([mine]);
  });
  test('sheet: this device\'s detail stands only while the site serves the detail from before the push', () => {
    const was = { meta: { id: 'a' } }, local = { meta: { id: 'a', keyOverride: 'F#m' } }, other = { meta: { id: 'a', keyOverride: 'Dm' } };
    const awaiting = { detailWas: fingerprint(was) };
    expect(freshestDetail({ local, remote: was, awaiting })).toEqual({ detail: local, lagging: true });
    expect(freshestDetail({ local, remote: structuredClone(local), awaiting })).toEqual({ detail: local, lagging: false });
    expect(freshestDetail({ local, remote: other, awaiting })).toEqual({ detail: other, lagging: false });
    expect(freshestDetail({ local, remote: was, awaiting: null })).toEqual({ detail: was, lagging: false });
    expect(freshestDetail({ local: null, remote: was, awaiting })).toEqual({ detail: was, lagging: false });
  });
  test('push: remembers what the site served for each pushed piece just before the commit', async () => {
    const synced = [];
    const store = { async getUnpushed() { return [{ entry: mine, detail: { meta: { id: 'a', keyOverride: 'F#m' } } }, { entry: { id: 'new' }, detail: { meta: { id: 'new' } } }, { entry: { id: 'tagged' }, detail: null }]; },
      async markSynced(system, ids, awaiting) { synced.push({ ids, awaiting }); } };
    const site = { 'index.json': [old, { id: 'tagged' }], 'details/a.json': { meta: { id: 'a' } }, 'details/new.json': null };
    const read = async url => { const key = url.replace(/^.*\/western\//, ''); if (!(key in site)) throw new Error('unreachable'); return site[key]; };
    const res = await pushPending({ system: 'western', currentIndex: [mine], committer: async () => {}, store, read });
    expect(res.pushed).toBe(true);
    expect(synced).toEqual([{ ids: ['a', 'new', 'tagged'], awaiting: {
      a: { entryWas: fingerprint(old), detailWas: fingerprint({ meta: { id: 'a' } }) },
      new: { entryWas: fingerprint(undefined), detailWas: fingerprint(null) },
      tagged: { entryWas: fingerprint({ id: 'tagged' }) } } }]);
  });
  test('push: a file that cannot be read is not remembered, so the published copy is trusted for it', async () => {
    const synced = [];
    const store = { async getUnpushed() { return [{ entry: mine, detail: { meta: { id: 'a' } } }]; }, async markSynced(system, ids, awaiting) { synced.push(awaiting); } };
    await pushPending({ system: 'western', currentIndex: [mine], committer: async () => {}, store, read: async () => { throw new Error('offline'); } });
    expect(synced).toEqual([{}]);
  });
});

describe('latestDetail: which copy of a piece stands now', () => {
  const mine = { meta: { id: 'a' }, v: 'mine' }, site = { meta: { id: 'a' }, v: 'site' }, before = { meta: { id: 'a' }, v: 'before' };
  const storeWith = (held) => {
    const settled = [];
    return { settled, async getHeld() { return held; }, async getHeldIds() { return ['a']; }, async settleAwaiting(system, ids, part) { settled.push([ids, part]); } };
  };
  const reads = (value) => { const urls = []; const read = async (url) => { urls.push(url); if (value instanceof Error) throw value; return value; }; read.urls = urls; return read; };

  test('an unpushed copy stands, and the site is not asked', async () => {
    const read = reads(site);
    expect(await latestDetail({ system: 'western', id: 'a', store: storeWith({ detail: mine, unpushed: true, awaiting: null }), read })).toBe(mine);
    expect(read.urls).toEqual([]);
  });
  test('a copy left from earlier published work gives way to the published piece', async () => {
    const read = reads(site);
    expect(await latestDetail({ system: 'western', id: 'a', store: storeWith({ detail: mine, unpushed: false, awaiting: null }), read })).toBe(site);
    expect(read.urls[0]).toMatch(/details\/a\.json$/);
  });
  test('nothing held: the published piece', async () => {
    expect(await latestDetail({ system: 'western', id: 'a', store: storeWith(null), read: reads(site) })).toBe(site);
  });
  test('an entry-only edit holds no detail: the published piece', async () => {
    expect(await latestDetail({ system: 'western', id: 'a', store: storeWith({ detail: null, unpushed: true, awaiting: null }), read: reads(site) })).toBe(site);
  });
  test('pushed while the site lags: this device\'s copy; once the site moves on: the published one, and the mark is settled', async () => {
    const awaiting = { detailWas: fingerprint(before) };
    const lagging = storeWith({ detail: mine, unpushed: false, awaiting });
    expect(await latestDetail({ system: 'western', id: 'a', store: lagging, read: reads(before) })).toBe(mine);
    expect(lagging.settled).toEqual([]);
    const moved = storeWith({ detail: mine, unpushed: false, awaiting });
    expect(await latestDetail({ system: 'western', id: 'a', store: moved, read: reads(site) })).toBe(site);
    expect(moved.settled).toEqual([[['a'], 'detailWas']]);
  });
  test('a site that cannot be read is an error, never a quiet fall back to a copy left here', async () => {
    await expect(latestDetail({ system: 'western', id: 'a', store: storeWith({ detail: mine, unpushed: false, awaiting: null }), read: reads(new Error('offline')) })).rejects.toThrow('offline');
  });
  test('latestHeldDetails reads every held piece as it stands now, skips one on request and counts the unreadable', async () => {
    const held = { a: { detail: mine, unpushed: true, awaiting: null }, b: { detail: mine, unpushed: false, awaiting: null },
      c: { detail: mine, unpushed: false, awaiting: null }, open: { detail: mine, unpushed: true, awaiting: null } };
    const store = { async getHeldIds() { return Object.keys(held); }, async getHeld(system, id) { return held[id]; } };
    const read = async (url) => { if (/\/c\.json$/.test(url)) throw new Error('offline'); return site; };
    const res = await latestHeldDetails({ system: 'western', store, read, skip: 'open' });
    expect(res.unread).toBe(1);
    expect(res.rows.sort((x, y) => x.id.localeCompare(y.id))).toEqual([{ id: 'a', detail: mine }, { id: 'b', detail: site }]);
  });
});

describe('mergeIndexForPush: the library list to publish', () => {
  const a = { id: 'a', title: 'A', tags: [] }, b = { id: 'b', title: 'B', tags: [] }, c = { id: 'c', title: 'C' };

  test('a piece added elsewhere stays, next to the piece edited here', () => {
    const mine = [{ ...a, tags: ['x'] }, b];
    const res = mergeIndexForPush({ base: [a, b], mine, theirs: [a, b, c], changedIds: ['a'] });
    expect(res.index).toEqual([{ ...a, tags: ['x'] }, b, c]);
    expect(res.conflicts).toEqual([]);
  });
  test('an edit published elsewhere to a piece not touched here stays', () => {
    const res = mergeIndexForPush({ base: [a, b], mine: [{ ...a, tags: ['x'] }, b], theirs: [a, { ...b, title: 'B2' }], changedIds: ['a'] });
    expect(res.index[1]).toEqual({ ...b, title: 'B2' });
  });
  test('a piece deleted elsewhere stays deleted, even though this device still lists it', () => {
    const res = mergeIndexForPush({ base: [a, b], mine: [{ ...a, tags: ['x'] }, b], theirs: [a], changedIds: ['a'] });
    expect(res.index.map(e => e.id)).toEqual(['a']);
  });
  test('a piece deleted here goes; one deleted here but edited elsewhere since stays', () => {
    const gone = mergeIndexForPush({ mine: [a], theirs: [a, b, c], deleted: [{ id: 'b', base: b }] });
    expect(gone.index.map(e => e.id)).toEqual(['a', 'c']);
    expect(gone.removed).toEqual(['b']);
    const stays = mergeIndexForPush({ mine: [a], theirs: [a, { ...b, title: 'B2' }], deleted: [{ id: 'b', base: b }] });
    expect(stays.index.map(e => e.title)).toEqual(['A', 'B2']);
    expect(stays.kept).toEqual(['b']);
    expect(stays.removed).toEqual([]);
  });
  test('a piece this device merely does not list is not deleted', () => {
    expect(mergeIndexForPush({ base: [a, b], mine: [a], theirs: [a, b] }).index.map(e => e.id)).toEqual(['a', 'b']);
  });
  test('a deletion with no known base is applied', () => {
    expect(mergeIndexForPush({ mine: [a], theirs: [a, b], deleted: [{ id: 'b' }] }).index.map(e => e.id)).toEqual(['a']);
  });
  test('a piece changed here and deleted elsewhere: published again with its piece file, left deleted without one', () => {
    const mine = { ...b, tags: ['x'] };
    const withFile = mergeIndexForPush({ mine: [a, mine], theirs: [a], changedIds: ['b'], bases: new Map([['b', b]]) });
    expect(withFile.index.map(e => e.id)).toEqual(['a', 'b']);
    const entryOnly = mergeIndexForPush({ mine: [a, mine], theirs: [a], changedIds: ['b'], bases: new Map([['b', b]]), entryOnly: new Set(['b']) });
    expect(entryOnly.index.map(e => e.id)).toEqual(['a']);
    expect(entryOnly.dropped).toEqual(['b']);
    // A piece that is new here (no published base) is published even as an entry alone.
    const fresh = mergeIndexForPush({ mine: [a, mine], theirs: [a], changedIds: ['b'], bases: new Map([['b', null]]), entryOnly: new Set(['b']) });
    expect(fresh.index.map(e => e.id)).toEqual(['a', 'b']);
  });
  test('an unpushed entry merges against the published entry its change started from, not the list read later', () => {
    // Started from `a`; another device then set the key; this page was reloaded and read that list.
    const theirs = { ...a, keyOverride: 'Dm' };
    const mine = { ...a, tags: ['x'] };
    const late = mergeIndexForPush({ base: [theirs], mine: [mine], theirs: [theirs], changedIds: ['a'] });
    expect(late.index[0].keyOverride).toBeUndefined();   // the list read later as base: the other device's key is lost
    const res = mergeIndexForPush({ base: [theirs], mine: [mine], theirs: [theirs], changedIds: ['a'], bases: new Map([['a', a]]) });
    expect(res.index[0]).toEqual({ ...a, tags: ['x'], keyOverride: 'Dm' });
  });
  test('the same piece changed on both sides: fields merge, this device wins where both changed one, and it is reported', () => {
    const mine = [{ ...a, tags: ['x'], title: 'Mine' }];
    const theirs = [{ ...a, keyOverride: 'Dm', title: 'Theirs' }];
    const res = mergeIndexForPush({ base: [a], mine, theirs, changedIds: ['a'] });
    expect(res.index).toEqual([{ id: 'a', title: 'Mine', tags: ['x'], keyOverride: 'Dm' }]);
    expect(res.conflicts).toEqual(['a']);
  });
  test('a field removed here is removed; a new piece made here is added last', () => {
    const res = mergeIndexForPush({ base: [{ ...a, folder: 'F' }], mine: [a, c], theirs: [{ ...a, folder: 'F' }, b], changedIds: ['a', 'c'] });
    expect(res.index).toEqual([a, b, c]);
  });
  test('a piece edited here after it was deleted elsewhere is published again', () => {
    const res = mergeIndexForPush({ base: [a, b], mine: [{ ...a, tags: ['x'] }, b], theirs: [b], changedIds: ['a'] });
    expect(res.index.map(e => e.id)).toEqual(['b', 'a']);
  });
  test('without a base nothing is deleted, and an edited entry is published as this device has it', () => {
    const res = mergeIndexForPush({ mine: [{ ...a, tags: ['x'] }], theirs: [a, b], changedIds: ['a'] });
    expect(res.index).toEqual([{ ...a, tags: ['x'] }, b]);
  });
});

describe('mergeByKey: vocabulary and motif lists', () => {
  const one = { id: 1, t: 'one' }, two = { id: 2, t: 'two' }, three = { id: 3, t: 'three' };
  test('additions on both sides are kept; a deletion on either side holds', () => {
    expect(mergeByKey([one, two], [one, two, three], [one]).merged).toEqual([one, three]);
    expect(mergeByKey([one, two], [two], [one, two, three]).merged).toEqual([two, three]);
  });
  test('an edit on one side wins over the untouched other side; on both sides this device wins and it is reported', () => {
    expect(mergeByKey([one], [one], [{ id: 1, t: 'theirs' }]).merged).toEqual([{ id: 1, t: 'theirs' }]);
    const res = mergeByKey([one], [{ id: 1, t: 'mine' }], [{ id: 1, t: 'theirs' }]);
    expect(res.merged).toEqual([{ id: 1, t: 'mine' }]); expect(res.conflicts).toEqual([1]);
  });
  test('deleted on one side and edited on the other: the edit is kept', () => {
    expect(mergeByKey([one], [], [{ id: 1, t: 'theirs' }]).merged).toEqual([{ id: 1, t: 'theirs' }]);
    expect(mergeByKey([one], [{ id: 1, t: 'mine' }], []).merged).toEqual([{ id: 1, t: 'mine' }]);
  });
  test('the same data in another key order is not a change; motifs match by name', () => {
    expect(mergeByKey([one], [{ t: 'one', id: 1 }], [{ id: 1, t: 'theirs' }]).merged).toEqual([{ id: 1, t: 'theirs' }]);
    expect(mergeByKey([{ name: 'm', color: 'red' }], [{ name: 'm', color: 'red' }, { name: 'n', color: 'blue' }], [{ name: 'm', color: 'red' }, { name: 'o', color: 'tan' }], 'name').merged.map(x => x.name)).toEqual(['m', 'o', 'n']);
  });
});

describe('pushPending merges with what is published at the commit', () => {
  const a = { id: 'a', title: 'A' }, b = { id: 'b', title: 'B' }, c = { id: 'c', title: 'C' };
  const storeOf = (unpushed) => ({ async getUnpushed() { return unpushed; }, async markSynced() {} });
  const published = (site) => async (files) => { for (const f of files) site[f.path.replace(/^.*\//, '')] = await f.getContent(site[f.path.replace(/^.*\//, '')] ?? null); };

  test('the list, vocabulary and motifs published from elsewhere since this page loaded are kept', async () => {
    const site = { 'index.json': JSON.stringify([a, b, c]), 'vocab.json': JSON.stringify([{ id: 'v1' }, { id: 'v3' }]), 'tags.json': JSON.stringify([{ name: 'm' }, { name: 'o' }]) };
    const mine = { ...a, tags: ['x'] };
    const res = await pushPending({ system: 'western', store: storeOf([{ entry: mine, detail: null }]), committer: published(site), read: async () => null,
      currentIndex: [mine, b], baseIndex: [a, b],
      vocab: [{ id: 'v1' }, { id: 'v2' }], baseVocab: [{ id: 'v1' }], pushVocab: true,
      tags: [{ name: 'm' }, { name: 'n' }], baseTags: [{ name: 'm' }], pushTags: true });
    expect(res.pushed).toBe(true);
    expect(JSON.parse(site['index.json'])).toEqual([mine, b, c]);
    expect(res.index).toEqual([mine, b, c]);
    expect(res.vocab.map(v => v.id)).toEqual(['v1', 'v3', 'v2']);
    expect(JSON.parse(site['tags.json']).map(t => t.name)).toEqual(['m', 'o', 'n']);
  });
  test('a piece deleted here: its entry and its detail file go; the deletion is then forgotten', async () => {
    const site = { 'index.json': JSON.stringify([a, b]) };
    const cleared = [];
    const pushedMarks = [];
    const store = { ...storeOf([]), async getDeleted() { return [{ id: 'b', base: b }, { id: 'old', base: c, pushed: true }]; },
      async clearDeleted(system, ids) { cleared.push(...ids); }, async markDeletedPushed(system, ids) { pushedMarks.push(...ids); } };
    let plan = null;
    const committer = async (files, prepare) => { plan = await prepare({ read: async () => site['index.json'] }); await published(site)(plan.filter(f => !f.delete)); };
    const res = await pushPending({ system: 'western', store, committer, read: async () => null, currentIndex: [a] });
    expect(res.pushed).toBe(true);
    expect(JSON.parse(site['index.json'])).toEqual([a]);
    expect(plan.filter(f => f.delete).map(f => f.path)).toEqual(['db/music/western/details/b.json']);
    expect(pushedMarks).toEqual(['b']);   // kept as pushed, so the piece stays out while the site lags
    expect(cleared).toEqual([]);
  });
  test('a piece deleted here but changed elsewhere since is kept, with its file, and reported', async () => {
    const b2 = { ...b, title: 'B2' };
    const site = { 'index.json': JSON.stringify([a, b2]) };
    const site2 = { ...site, 'vocab.json': JSON.stringify([{ id: 'v1', pieceId: 'a' }, { id: 'v2', pieceId: 'b' }]) };
    const cleared = [];
    const store = { ...storeOf([]), async getDeleted() { return [{ id: 'b', base: b }]; }, async clearDeleted(system, ids) { cleared.push(...ids); }, async markDeletedPushed() {} };
    let plan = null;
    const committer = async (files, prepare) => {
      const read = async () => site2['index.json'];
      plan = await prepare({ read });
      for (const f of plan.filter(f => !f.delete)) { const name = f.path.replace(/^.*\//, ''); site2[name] = await f.getContent(site2[name] ?? null, { read }); }
    };
    // The deletion took the piece's vocabulary with it on this device.
    const res = await pushPending({ system: 'western', store, committer, read: async () => null, currentIndex: [a],
      vocab: [{ id: 'v1', pieceId: 'a' }], baseVocab: [{ id: 'v1', pieceId: 'a' }, { id: 'v2', pieceId: 'b' }], pushVocab: true });
    expect(res.index).toEqual([a, b2]);
    expect(res.kept).toEqual(['b']);
    expect(plan.some(f => f.delete)).toBe(false);
    expect(res.vocab.map(v => v.id)).toEqual(['v1', 'v2']);   // the kept piece keeps its vocabulary
    expect(JSON.parse(site2['vocab.json']).map(v => v.id)).toEqual(['v1', 'v2']);
    expect(cleared).toEqual(['b']);
  });
  test('a tag edit on a piece deleted elsewhere does not publish an entry with no piece file; the piece leaves this device', async () => {
    const site = { 'index.json': JSON.stringify([a]) };
    const dropped = [];
    const store = { ...storeOf([{ entry: { ...b, tags: ['x'] }, detail: null, base: b }]), async deletePiece(system, id) { dropped.push(id); } };
    const res = await pushPending({ system: 'western', store, committer: published(site), read: async () => null, currentIndex: [a, { ...b, tags: ['x'] }] });
    expect(res.index).toEqual([a]);
    expect(res.dropped).toEqual(['b']);
    expect(dropped).toEqual(['b']);
  });
  test('the pushed pieces are recorded with their entries as published', async () => {
    const theirs = { ...a, keyOverride: 'Dm' }, mine = { ...a, tags: ['x'] };
    const site = { 'index.json': JSON.stringify([theirs]) };
    let recorded = null;
    const store = { async getUnpushed() { return [{ entry: mine, detail: null, base: a }]; }, async markSynced(system, ids, awaiting, entries) { recorded = entries.get('a'); } };
    await pushPending({ system: 'western', store, committer: published(site), read: async () => null, currentIndex: [mine] });
    expect(recorded).toEqual({ ...a, tags: ['x'], keyOverride: 'Dm' });
  });
  test('the base stored with an unpushed piece is used in place of the list read at page load', async () => {
    const theirs = { ...a, keyOverride: 'Dm' }, mine = { ...a, tags: ['x'] };
    const site = { 'index.json': JSON.stringify([theirs]) };
    const res = await pushPending({ system: 'western', store: storeOf([{ entry: mine, detail: null, base: a }]), committer: published(site), read: async () => null,
      currentIndex: [mine], baseIndex: [theirs] });
    expect(res.index).toEqual([{ ...a, tags: ['x'], keyOverride: 'Dm' }]);
  });
  test('no published list yet: this device\'s list is written as it is', async () => {
    const site = {};
    const res = await pushPending({ system: 'western', store: storeOf([{ entry: a, detail: null }]), committer: published(site), read: async () => null, currentIndex: [a, b] });
    expect(JSON.parse(site['index.json'])).toEqual([a, b]);
    expect(res.index).toEqual([a, b]);
  });
  test('a published list that is not a list stops the push instead of being overwritten', async () => {
    const site = { 'index.json': '{"oops":1}' };
    const res = await pushPending({ system: 'western', store: storeOf([{ entry: a, detail: null }]), committer: published(site), read: async () => null, currentIndex: [a] });
    expect(res.pushed).toBe(false);
    expect(res.pushError).toMatch(/library list could not be read/);
    expect(site['index.json']).toBe('{"oops":1}');
  });
});

describe('loadLibrary', () => {
  const a = { id: 'a', title: 'A' };
  const storeOf = (rows) => { const calls = { deleted: [], remembered: undefined };
    return { calls, async getEntries() { return rows; }, async deletePiece(system, id) { calls.deleted.push(id); }, rememberPublished(system, list) { calls.remembered = list; } }; };
  test('a piece deleted elsewhere is removed from this device', async () => {
    const store = storeOf([{ entry: { id: 'gone' }, synced: true }]);
    const lib = await loadLibrary('western', store, async () => [a]);
    expect(lib.index).toEqual([a]);
    expect(store.calls.deleted).toEqual(['gone']);
    expect(store.calls.remembered).toEqual([a]);
    expect(lib.remote).toEqual([a]);
    expect(lib.remote[0]).not.toBe(lib.index[0]);   // a copy: the page edits its entries in place
  });
  test.each([['cannot be read', async () => { throw new Error('offline'); }], ['is missing', async () => null], ['is not a list', async () => ({ oops: 1 })]])(
    'a published list that %s removes nothing from this device', async (_, read) => {
      const store = storeOf([{ entry: { id: 'mine' }, synced: true }]);
      const lib = await loadLibrary('western', store, read);
      expect(lib.index.map(e => e.id)).toEqual(['mine']);
      expect(store.calls.deleted).toEqual([]);
      expect(lib.remote).toBe(null);
      expect(store.calls.remembered).toBe(null);
    });
});
