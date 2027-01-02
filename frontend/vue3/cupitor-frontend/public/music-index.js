// public/music-index.js
import { primaryVoice, packContour, noteTimelineOf, parseNoteTimeline, encodeNoteText, encodeMusicXml, inferChords, canonicalChordSpans } from './music-encoding.js';
import { countPieces } from './music-split.js';
import { normalizeFolder } from './music-folders.js';
import { detectKey, normalizeKeyOverride, keyOverrideDetail } from './music-key.js';
import { durationTypeToNumber } from './music-reference-data.js';

export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

function channelsOf(doc) {
  const v = primaryVoice(doc);
  const present = ['pitch', 'interval', 'sargam'];
  if (v.duration.some(d => d !== null)) present.push('duration');
  if (v.chordSymbol.some(c => c !== null)) present.push('chordSymbol');
  if (v.lyric.some(l => l !== null)) present.push('lyric');
  return present;
}

const PC_NAMES = ["C","Cs","D","Ds","E","F","Fs","G","Gs","A","As","B"];

// Every sounded note as detectKey input: {midi, measure, onset, durBeats}. Duration comes from the
// note TYPE ('quarter' → 0.25 of a whole), which is all the weighting needs — relative lengths; an
// unwritten type counts as a quarter (note-text pieces carry no durations at all).
function keyNotesOf(doc) {
  const out = [];
  (doc.voices || []).forEach((v) => (v.pitch || []).forEach((midi, i) => out.push({
    midi, measure: v.measureIndex ? v.measureIndex[i] : 0, onset: v.onset ? v.onset[i] : i,
    durBeats: (v.duration && durationTypeToNumber(v.duration[i])) || 0.25,
  })));
  return out;
}

export function buildIndexEntry(doc, source) {
  const v = primaryVoice(doc);
  const noteCount = doc.voices.reduce((n, vv) => n + vv.pitch.length, 0);
  // Tonal center: the notated signature narrowed to ONE of its two keys by the cadences (detectKey).
  // encodeMusicXml already did this work and left it in meta.keyDetail — reuse it so the library badge
  // and the open piece can never disagree; re-derive only for docs that carry no detail (note-text).
  const override = keyOverrideDetail(doc.meta.keyOverride);
  const keyDetail = override || doc.meta.keyDetail || detectKey(keyNotesOf(doc), { fifths: null, hasSignature: false });
  const guessedKey = noteCount || override ? keyDetail.label : null;
  // Chord search indexes ONE measure-ordered progression (not each voice concatenated — that
  // repeated the progression per voice and produced cross-voice false matches; see canonicalChordSpans).
  const chords = canonicalChordSpans(doc.voices).map(s => s.symbol);
  const noteTimeline = noteTimelineOf(doc);   // every note on one timeline, for the Notes search
  return {
    id: doc.meta.id,
    title: doc.meta.title,
    system: doc.meta.system,
    format: doc.meta.format,
    sourceUrl: doc.meta.sourceUrl,
    youtube: doc.meta.youtube,
    key: doc.meta.key,
    keyOverride: override ? override.key : null,
    guessedKey,
    // How much the key badge can be trusted, and why — a piece with no (or a contradicted) key
    // signature reads 'low'/'medium' so the list can mark it instead of asserting a key it guessed.
    keyConfidence: noteCount || override ? keyDetail.confidence : null,
    keyAmbiguous: noteCount || override ? !!keyDetail.ambiguous : null,
    time: doc.meta.time,
    tempo: doc.meta.tempo,
    instrument: doc.meta.instrument,
    voiceCount: doc.voices.length,
    noteCount,
    // How many pieces the source packs (>1 → offer to split it). MusicXML only; note-text is 1.
    pieceCount: doc.meta.format === 'musicxml' && source ? countPieces(source) : 1,
    channels: channelsOf(doc),
    search: {
      contour: packContour(v.interval),
      pitchClasses: v.pitch.map(m => PC_NAMES[((m % 12) + 12) % 12]).join(' '),
      sargam: v.sargam.filter(Boolean).join(' '),
      chords: chords.join(' '),
      // the melody's first MIDI pitch: with the contour it gives every pitch, for a search with octaves
      ...(v.pitch.length && Number.isFinite(v.pitch[0]) ? { firstPitch: v.pitch[0] } : {}),
      ...(noteTimeline ? { noteTimeline } : {})
    },
    detailPath: `details/${doc.meta.id}.json`,
    contentHash: fnv1a(source),
    tags: [],         // user-assigned labels; preserved across rebuilds (see computeChanges)
    note: '',         // free-text practice note; user metadata, preserved across rebuilds too
    updatedAt: null   // stamped by the caller (Date is unavailable in some contexts)
  };
}

// Pure: keep only the entries that carry at least one of the active tags. An empty/absent
// active set means "no filter" → all entries. Used by the library list and the search input.
export function filterByTags(entries, activeTags) {
  const active = activeTags instanceof Set ? activeTags : new Set(activeTags || []);
  if (!active.size) return entries || [];
  return (entries || []).filter(e => (e.tags || []).some(t => active.has(t)));
}

// Pure: remove a piece from the library — drop its index entry AND every vocab entry that
// belongs to it (cascade). Returns fresh arrays; inputs are untouched.
export function removePieceFromLibrary(index, vocab, id) {
  return {
    index: (index || []).filter(e => e.id !== id),
    vocab: (vocab || []).filter(v => v.pieceId !== id),
  };
}

export function splitTiers(doc, source) {
  const entry = buildIndexEntry(doc, source);
  const detail = { meta: doc.meta, voices: doc.voices, format: doc.meta.format, source };
  return { entry, detail };
}

export function getSystemFromUrl(href) {
  const url = new URL(href || (typeof window !== 'undefined' ? window.location.href : 'https://x/'));
  let value = new URLSearchParams(url.search).get('system');
  if (value !== 'sargam') value = 'western';   // default western, mirrors lang default 'swedish'
  return { name: value };
}

export function getMusicResourceUrl(system) {
  const name = system || getSystemFromUrl().name;
  return `https://raw.githubusercontent.com/trexsatya/trexsatya.github.io/gh-pages/db/music/${name}`;
}

export function mergeIndex(existing, entries) {
  const byId = new Map(existing.map(e => [e.id, e]));
  entries.forEach(e => byId.set(e.id, e));
  return Array.from(byId.values());
}

// Pure: overlay local store records onto the published index for display. `remoteIndex` is null when the
// published list could not be read; then every local record is shown.
// Local unpushed (synced:false) records override the published ones (they are newer) and are flagged in
// `unpushedIds`. A pushed record whose published entry is still the one from before the push
// (`awaiting.entryWas`) also overrides it: the site has not caught up yet. Those ids are listed in
// `lagging`; pushed ids whose published entry has moved on are listed in `caughtUp`.
// A pushed record that the published list no longer has was deleted elsewhere: it is left out and listed
// in `gone`. Pieces deleted here (`deleted`: [{ id, base?, pushed? }]) are left out. One not pushed yet is
// listed in `deletedIds`, whatever the published list says: the push decides. One already pushed stays
// out only while the site still serves the piece as it was deleted; after that it is listed in
// `settledDeleted`, to be forgotten.
// `published` is the published list as it truly stands (lagging entries as pushed), null when not known.
export function mergeLocalRemote(remoteIndex = [], localRecords = [], { deleted = [] } = {}) {
  const known = Array.isArray(remoteIndex);
  const byId = new Map((remoteIndex || []).map(e => [e.id, e]));
  const unpushedIds = new Set(), lagging = new Set(), caughtUp = [], gone = [];
  const truly = new Map(byId);
  for (const rec of (localRecords || [])) {
    const e = rec && rec.entry;
    if (!e) continue;
    if (rec.synced === false) {
      byId.set(e.id, e);
      unpushedIds.add(e.id);
    } else if (rec.awaiting && 'entryWas' in rec.awaiting) {
      if (fingerprint(byId.get(e.id)) === rec.awaiting.entryWas) { byId.set(e.id, e); truly.set(e.id, e); lagging.add(e.id); }
      else caughtUp.push(e.id);
    } else if (!byId.has(e.id)) {
      if (known && !rec.awaiting) gone.push(e.id); else byId.set(e.id, e);
    }
  }
  const deletedIds = [], settledDeleted = [];
  for (const d of (deleted || [])) {
    if (d.pushed) {
      if (known && !(truly.has(d.id) && 'base' in d && same(truly.get(d.id), d.base))) { settledDeleted.push(d.id); continue; }
      truly.delete(d.id);
    } else deletedIds.push(d.id);
    byId.delete(d.id); unpushedIds.delete(d.id);
  }
  return { index: Array.from(byId.values()), unpushedIds, lagging, caughtUp, gone, deletedIds, settledDeleted,
    published: known ? Array.from(truly.values()) : null };
}

// A short, stable mark of a published entry or detail (null when there is none).
export function fingerprint(value) {
  const text = JSON.stringify(value == null ? null : value);
  return `${text.length}:${fnv1a(text)}`;
}

// Which copy of a pushed piece's detail to show: this device's (`local`) while the site still serves
// the detail from before the push, the published one (`remote`) in every other case.
export function freshestDetail({ local = null, remote = null, awaiting = null } = {}) {
  const lagging = !!(local && awaiting && 'detailWas' in awaiting && fingerprint(remote) === awaiting.detailWas);
  return { detail: lagging ? local : remote, lagging };
}

// The detail of a piece as it stands now. This device's copy counts only when it is its own latest: not
// pushed yet, or pushed while the site still serves the file from before the push. A copy merely left
// here from earlier work is never returned; the published detail is. Throws when the site cannot be read.
export async function latestDetail({ system, id, store, read = readPublished }) {
  const held = store.getHeld ? await store.getHeld(system, id).catch(() => null) : null;
  if (held && held.unpushed && held.detail) return held.detail;
  const published = await read(`${getMusicResourceUrl(system)}/details/${id}.json`);
  const awaiting = held && held.awaiting;
  if (!awaiting || !('detailWas' in awaiting)) return published;
  const pick = freshestDetail({ local: held.detail, remote: published, awaiting });
  if (!pick.lagging) await store.settleAwaiting(system, [id], 'detailWas').catch(() => {});
  return pick.detail;
}

// This device's copy when nothing on the site needs asking: an unpushed one. Else null.
export async function unpushedDetail({ system, id, store }) {
  const held = store.getHeld ? await store.getHeld(system, id).catch(() => null) : null;
  return (held && held.unpushed && held.detail) || null;
}

// latestDetail for every piece this device holds a copy of, a few at a time: { rows: [{ id, detail }],
// unread } where `unread` counts the pieces whose current detail could not be read.
export async function latestHeldDetails({ system, store, read = readPublished, skip = null }) {
  const ids = (await store.getHeldIds(system)).filter(id => id !== skip);
  const rows = []; let unread = 0, next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const detail = await latestDetail({ system, id, store, read }).catch(() => null);
      if (detail) rows.push({ id, detail }); else unread++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, worker));
  return { rows, unread };
}

// What the site serves right now for the pieces about to be pushed: id -> { entryWas, detailWas }.
// A part that cannot be read is left out, so the published copy is trusted for it after the push.
async function publishedBefore(system, unpushed, read) {
  const awaiting = {};
  const put = (id, part, value) => { (awaiting[id] = awaiting[id] || {})[part] = fingerprint(value); };
  const index = await read(`${getMusicResourceUrl(system)}/index.json`).catch(() => undefined);
  await Promise.all(unpushed.map(async ({ entry, detail }) => {
    if (Array.isArray(index)) put(entry.id, 'entryWas', index.find(e => e && e.id === entry.id));
    if (detail == null) return;
    const was = await read(`${getMusicResourceUrl(system)}/details/${entry.id}.json`).catch(() => undefined);
    if (was !== undefined) put(entry.id, 'detailWas', was);
  }));
  return awaiting;
}
// Reads one published JSON file; null when the site has no such file.
async function readPublished(url) {
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function encodePiece(piece) {
  const meta = { id: piece.id, title: piece.title, system: piece.system, key: piece.key,
                 keyOverride: normalizeKeyOverride(piece.keyOverride),
                 sourceUrl: piece.sourceUrl, youtube: piece.youtube, instrument: piece.instrument };
  const doc = piece.format === 'musicxml'
    ? encodeMusicXml(piece.source, meta)
    : encodeNoteText(piece.source, meta);
  return inferChords(doc);   // fill chordSymbol (harmony tags already win — inferChords only fills nulls)
}

// Pure: encode + diff pieces against the current index. No network, no storage.
// Pure: ids of index entries whose search summary is short of something a search reads: no note timeline
// (note-text pieces have none by design), a timeline without octaves, or a melody without its first
// pitch. Rebuild with nothing ticked re-encodes these.
export function idsNeedingNoteTimeline(index) {
  return (index || []).filter((e) => {
    const search = e.search || {};
    if (search.pitchClasses && !Number.isFinite(search.firstPitch)) return true;
    if (e.format === 'note-text') return false;
    const timeline = parseNoteTimeline(search.noteTimeline);
    return timeline === null || !timeline.hasOctaves;
  }).map(e => e.id);
}

export function computeChanges({ system, pieces, currentIndex = [], force = false, forceIds = null, updatedAt = null }) {
  const currentById = new Map(currentIndex.map(e => [e.id, e]));
  const changedPieces = [];   // [{ entry, detail }]
  const changed = [];
  const failed = [];          // [{ id, title, error }] — one bad piece never fails the batch
  for (const piece of pieces) {
    try {
      const prev = currentById.get(piece.id);
      const choice = prev && Object.prototype.hasOwnProperty.call(prev, 'keyOverride') ? prev.keyOverride : piece.keyOverride;
      const doc = encodePiece({ ...piece, keyOverride: choice });
      doc.meta.system = system;
      // Links and instrument the caller did not pass (a rebuild from the library list carries only id, title,
      // format, source, key) stay as the entry had them, in the index and in the detail.
      if (prev) ['youtube', 'sourceUrl', 'instrument'].forEach((f) => { if (doc.meta[f] == null && prev[f] != null) doc.meta[f] = prev[f]; });
      const { entry, detail } = splitTiers(doc, piece.source);
      entry.updatedAt = updatedAt;
      if (prev && prev.tags && prev.tags.length) entry.tags = prev.tags;   // tags are user metadata — survive rebuilds
      if (prev && prev.note) entry.note = prev.note;                       // …and so is the practice note
      const folder = normalizeFolder(prev ? prev.folder : piece.folder);   // the library folder; a new piece brings its own
      if (folder) entry.folder = folder;
      const forced = force || (forceIds && forceIds.has(piece.id));
      if (!forced && prev && prev.contentHash === entry.contentHash) continue; // unchanged
      changedPieces.push({ entry, detail });
      changed.push(entry.id);
    } catch (e) {
      failed.push({ id: piece.id, title: piece.title || piece.id, error: e && e.message });
    }
  }
  const index = mergeIndex(currentIndex, changedPieces.map(p => p.entry));
  return { changed, changedPieces, index, failed };
}

const NOOP_STORE = {
  async putPieces() {}, async markSynced() {},
  async getEntries() { return []; }, async getDetail() { return null; }, async getUnpushed() { return []; }
};

// committer: async (files:[{path, getContent(current)}]) => any   (wraps GitHubUtils.commitMultipleFiles)
// store: created via createMusicStore() (music-local-store.js); defaults to a no-op
//        so callers/tests that don't care about local persistence still work.
// Writes changed pieces to the local store BEFORE pushing, so a push failure never
// loses data. Never rethrows a push failure — reports it via { pushed:false, pushError }.
export async function rebuildAndPush({ system, pieces, currentIndex = [], committer, store = NOOP_STORE, force = false, updatedAt = null }) {
  const { changed, changedPieces, index } = computeChanges({ system, pieces, currentIndex, force, updatedAt });
  if (changed.length === 0) return { changed, index, pushed: false };

  let localError = null;
  try { await store.putPieces(system, changedPieces); }
  catch (e) { localError = e.message; }

  const files = [
    { path: `db/music/${system}/index.json`, getContent: () => JSON.stringify(index, null, 2) },
    ...changedPieces.map(({ entry, detail }) => ({
      path: `db/music/${system}/details/${entry.id}.json`,
      getContent: () => JSON.stringify(detail)
    }))
  ];

  let pushed = false, pushError = null;
  try { await committer(files); pushed = true; }
  catch (e) { pushError = e.message; }

  if (pushed) {
    try { await store.markSynced(system, changed); }
    catch (e) { if (!localError) localError = e.message; }
  }
  return { changed, index, pushed, pushError, localError };
}

export async function loadIndex(system) {
  const res = await fetch(`${getMusicResourceUrl(system)}/index.json`);
  if (!res.ok) return [];
  return res.json();
}

// Re-push pieces still sitting in the local store as synced:false. Pushes the full
// current index plus one detail file per unpushed piece. Never rethrows.
export async function retryPush({ system, currentIndex = [], committer, store }) {
  const unpushed = await store.getUnpushed(system);
  if (!unpushed.length) return { pushed: false, changed: [] };
  const files = [
    { path: `db/music/${system}/index.json`, getContent: () => JSON.stringify(currentIndex, null, 2) },
    ...unpushed.map(({ entry, detail }) => ({
      path: `db/music/${system}/details/${entry.id}.json`,
      getContent: () => JSON.stringify(detail)
    }))
  ];
  const ids = unpushed.map(u => u.entry.id);
  try {
    await committer(files);
    await store.markSynced(system, ids);
    return { pushed: true, changed: ids };
  } catch (e) {
    return { pushed: false, pushError: e.message, changed: [] };
  }
}

// JSON with object keys sorted, so the same data written in another key order compares equal.
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const same = (a, b) => stable(a == null ? null : a) === stable(b == null ? null : b);

// Three-way merge of two lists of records, matched by `key`. `base` is the published list this device
// last agreed with, `mine` is this device's list, `theirs` is the published list now. Per record: left
// alone here, the published one stands (a deletion elsewhere included); left alone there, this device's
// stands (a deletion here included); changed on both sides, this device's stands and its key is listed in
// `conflicts`, except that a record deleted on one side and edited on the other is kept as edited.
// The published order is kept; records added here go last.
export function mergeByKey(base, mine, theirs, key = 'id') {
  const map = (list) => new Map((list || []).filter(e => e && e[key] != null).map(e => [e[key], e]));
  const b = map(base), m = map(mine), t = map(theirs);
  const merged = [], conflicts = [];
  const pick = (k) => {
    const be = b.get(k), me = m.get(k), te = t.get(k);
    if (same(me, te) || same(me, be)) return te;
    if (same(te, be)) return me;
    conflicts.push(k);
    return me || te;
  };
  for (const k of t.keys()) { const out = pick(k); if (out) merged.push(out); }
  for (const k of m.keys()) if (!t.has(k)) { const out = pick(k); if (out) merged.push(out); }
  return { merged, conflicts };
}

// One library entry changed here, merged field by field with the published one: a field left alone here
// takes the published value; a field changed on both sides keeps this device's value.
function mergeEntryFields(base, mine, theirs) {
  if (!theirs || !base) return mine;
  const out = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const value = same(mine[k], base[k]) ? theirs[k] : mine[k];
    if (value !== undefined) out[k] = value;
  }
  return out;
}

// The library list to publish. This device contributes only what it changed: the entries of its unpushed
// pieces (`changedIds`) and the pieces it deleted (`deleted`: [{ id, base? }]). Everything else is the
// published list as it is now (`theirs`), so pieces added, edited or deleted elsewhere are kept that way.
// An unpushed entry is merged against the published entry its change started from: `bases` (id -> entry,
// null when it was not published then) where known, else the entry in `base`. A piece deleted here is
// removed (`removed`) unless it was changed elsewhere since the deletion; then it stays (`kept`). A
// deletion with no known base is applied. A piece changed here that was published and is gone from the
// published list was deleted elsewhere: the change is published again with the piece, unless it has no
// piece file to go with it (`entryOnly`: tags, a folder, a note); then it stays deleted (`dropped`).
export function mergeIndexForPush({ base = null, mine = [], theirs = [], changedIds = [], bases = new Map(), deleted = [], entryOnly = new Set() }) {
  const byId = (list) => new Map((list || []).filter(e => e && e.id != null).map(e => [e.id, e]));
  const b = byId(base), m = byId(mine), t = byId(theirs), changed = new Set(changedIds);
  const gone = new Map((deleted || []).map(d => [d.id, d]));
  const conflicts = [], removed = [], kept = [], dropped = [];
  const out = [];
  const baseOf = (id) => (bases.has(id) ? bases.get(id) : b.get(id));
  for (const [id, te] of t) {
    if (changed.has(id) && m.has(id)) {
      const be = baseOf(id);
      if (be && !same(te, be) && !same(m.get(id), te)) conflicts.push(id);
      out.push(mergeEntryFields(be, m.get(id), te));
    } else if (gone.has(id) && (!('base' in gone.get(id)) || same(te, gone.get(id).base))) removed.push(id);
    else { if (gone.has(id)) kept.push(id); out.push(te); }
  }
  for (const id of changed) {
    if (t.has(id) || !m.has(id)) continue;
    if (baseOf(id) && entryOnly.has(id)) dropped.push(id);   // deleted elsewhere, and no piece file here to publish
    else out.push(m.get(id));                                  // new here, or edited here after a deletion elsewhere
  }
  return { index: out, conflicts, removed, kept, dropped };
}

// The published list inside a file about to be rewritten; a file that is not a JSON list stops the push.
function publishedList(current, name) {
  let value;
  try { value = JSON.parse(current); } catch (_) { value = null; }
  if (!Array.isArray(value)) throw new Error(`the published ${name} could not be read`);
  return value;
}

// The single manual-push entry point for the local-first model: commits everything pending in
// ONE batch commit — the library list, one detail file per unpushed piece THAT HAS a local
// detail (tag-only / link-only edits carry no detail, so only index.json reflects them), the removal of
// the detail file of each piece deleted here, vocab.json when pushVocab and tags.json when pushTags. The
// three lists are merged with what is published at the moment of the commit (mergeIndexForPush,
// mergeByKey). The library list merges each piece against the published entry stored with its change,
// else against `baseIndex`; the other two against `baseVocab` and `baseTags`. So a change published from
// elsewhere meanwhile is kept. A piece deleted here that stays because it changed elsewhere keeps its
// vocabulary too. A list with no published file yet is written as this device has it.
// On success marks all pending pieces synced (with their entries as published), marks the deletions as
// pushed and returns the lists as published. Never rethrows.
// committer: async (files, prepareFiles) => any. `prepareFiles({ read })`, when given, returns the files
// to commit, read against the commit's own snapshot (see GitHubUtils.commitMultipleFiles).
export async function pushPending({ system, currentIndex = [], baseIndex = null, vocab = [], baseVocab = null, pushVocab = false,
  tags = [], baseTags = null, pushTags = false, committer, store, read = readPublished }) {
  const unpushed = await store.getUnpushed(system);
  const deleted = store.getDeleted ? (await store.getDeleted(system)).filter(d => !d.pushed) : [];
  const awaiting = await publishedBefore(system, unpushed, read);
  const ids = unpushed.map(u => u.entry.id);
  const bases = new Map(unpushed.filter(u => 'base' in u).map(u => [u.entry.id, u.base]));
  const entryOnly = new Set(unpushed.filter(u => u.detail == null).map(u => u.entry.id));
  const out = { index: currentIndex, vocab, tags, conflicts: [], kept: [], dropped: [] };   // as committed: a retried commit merges again
  const indexPath = `db/music/${system}/index.json`;
  const mergeIndex = (current) => current == null ? { index: currentIndex, conflicts: [], removed: [], kept: [], dropped: [] }
    : mergeIndexForPush({ base: baseIndex, mine: currentIndex, theirs: publishedList(current, 'library list'), changedIds: ids, bases, deleted, entryOnly });
  const files = [
    { path: indexPath, getContent: (current) => {
      const merged = mergeIndex(current);
      out.index = merged.index; out.conflicts = merged.conflicts; out.kept = merged.kept; out.dropped = merged.dropped; out.removed = merged.removed;
      return JSON.stringify(merged.index, null, 2);
    } },
    ...unpushed.filter(u => u.detail != null).map(({ entry, detail }) => ({
      path: `db/music/${system}/details/${entry.id}.json`,
      getContent: () => JSON.stringify(detail)
    }))
  ];
  if (pushVocab) files.push({ path: `db/music/${system}/vocab.json`, getContent: async (current, snapshot) => {
    if (current == null) out.vocab = vocab || [];
    else {
      const theirs = publishedList(current, 'vocabulary');
      const merged = mergeByKey(baseVocab, vocab, theirs).merged;
      // The vocabulary of a piece deleted here went with it. Where the piece stays after all, so does that.
      const kept = deleted.length && snapshot && snapshot.read ? new Set(mergeIndex(await snapshot.read(indexPath)).kept) : new Set();
      const have = new Set(merged.map(v => v.id));
      out.vocab = kept.size ? merged.concat(theirs.filter(v => v && kept.has(v.pieceId) && !have.has(v.id))) : merged;
    }
    return JSON.stringify(out.vocab, null, 2);
  } });
  if (pushTags) files.push({ path: `db/music/${system}/tags.json`, getContent: (current) => {
    out.tags = current == null ? (tags || []) : mergeByKey(baseTags, tags, publishedList(current, 'motif list'), 'name').merged;
    return JSON.stringify(out.tags, null, 2);
  } });
  // The detail file of a piece goes only when its deletion is applied, which the published list decides.
  const withRemovals = async ({ read: readAtCommit }) => [...files,
    ...mergeIndex(await readAtCommit(indexPath)).removed.map(id => ({ path: `db/music/${system}/details/${id}.json`, delete: true }))];
  try {
    await committer(files, deleted.length ? withRemovals : undefined);
    await store.markSynced(system, ids, awaiting, new Map(out.index.map(e => [e.id, e])));
    if (deleted.length) {
      // A removed piece stays hidden here until the site stops serving it; the other deletions are over.
      const removed = new Set(out.removed || []);
      await store.markDeletedPushed(system, [...removed]);
      await store.clearDeleted(system, deleted.map(d => d.id).filter(id => !removed.has(id)));
    }
    for (const id of out.dropped) await store.deletePiece(system, id);   // deleted elsewhere: nothing of it stays here
    if (store.rememberPublished) store.rememberPublished(system, out.index);
    return { pushed: true, changed: ids, ...out };
  } catch (e) {
    return { pushed: false, pushError: e.message, changed: [] };
  }
}

// The library for the Manager's list: the published list overlaid with this device's records. Pieces
// deleted elsewhere are dropped from this device; pushed deletions the site has caught up with are
// forgotten. `remote` is the published list as it truly stands (null when it could not be read, a
// missing file or one that is not a list included): the store is told,
// so a later change here records what it started from, and it is the base of the merge at the next push.
export async function loadLibrary(system, store, read = readPublished) {
  const remote = await read(`${getMusicResourceUrl(system)}/index.json`).then(list => (Array.isArray(list) ? list : null), () => null);
  const local = await store.getEntries(system).catch(() => []);
  const deleted = store.getDeleted ? await store.getDeleted(system).catch(() => []) : [];
  const lib = mergeLocalRemote(remote, local, { deleted });
  if (lib.caughtUp.length && store.settleAwaiting) await store.settleAwaiting(system, lib.caughtUp, 'entryWas').catch(() => {});
  for (const id of lib.gone) await store.deletePiece(system, id).catch(() => {});
  if (lib.settledDeleted.length) await store.clearDeleted(system, lib.settledDeleted).catch(() => {});
  if (store.rememberPublished) store.rememberPublished(system, lib.published);
  // A copy: the page edits the entries it shows in place, and the merge base must stay what was published.
  return { ...lib, remote: lib.published && JSON.parse(JSON.stringify(lib.published)) };
}
