// public/music-media.js
// Media-linking: attach a YouTube URL to a piece, and guess a segment's start time
// in the linked video by duration-weighted proportion. Pure guess/patch fns are
// unit-tested; the push is integration glue over the offline-first store + committer.
import { primaryVoice } from './music-encoding.js';
import { NOTE_TYPE_BEATS } from './music-player.js';
import { mergeIndex, latestDetail } from './music-index.js';

const DEFAULT_BEATS = 1; // quarter, used when duration is null/unknown

// Pure: estimate where `measureRange` (1-based [start,end]) begins in a media file of
// `mediaSeconds`, as (note-beats before the segment ÷ total note-beats) × mediaSeconds.
export function guessSegmentStart(detail, measureRange, mediaSeconds) {
  if (!detail || !measureRange || !mediaSeconds) return 0;
  const v = primaryVoice({ voices: detail.voices || [] });
  const start = measureRange[0];
  let total = 0, before = 0;
  for (let i = 0; i < v.pitch.length; i++) {
    const beats = NOTE_TYPE_BEATS[v.duration[i]] ?? DEFAULT_BEATS;
    total += beats;
    if (v.measureIndex[i] < start) before += beats;
  }
  return total > 0 ? (before / total) * mediaSeconds : 0;
}

// Pure: return copies of the Tier-1 entry and Tier-2 detail with meta.youtube set.
export function applyYouTubeLink(entry, detail, url) {
  return {
    entry: { ...entry, youtube: url },
    detail: { ...detail, meta: { ...detail.meta, youtube: url } },
  };
}

// Integration: link a YouTube URL to piece `id` and persist it. Patches the Tier-1
// entry + Tier-2 detail, writes them to the local store first (synced:false), then
// pushes index.json + the detail. Never rethrows a push failure (mirrors rebuildAndPush).
export async function linkYouTubeAndPush({ system, id, url, currentIndex = [], store, committer, detail: given = null }) {
  const prevEntry = currentIndex.find(e => e.id === id);
  if (!prevEntry) return { pushed: false, index: currentIndex, error: 'piece not found' };
  const detail = given || await latestDetail({ system, id, store }).catch(() => null);
  if (!detail) return { pushed: false, index: currentIndex, error: 'detail not found' };

  const { entry, detail: patched } = applyYouTubeLink(prevEntry, detail, url);
  const index = mergeIndex(currentIndex, [entry]);

  let localError = null;
  try { await store.putPieces(system, [{ entry, detail: patched }]); }
  catch (e) { localError = e.message; }

  const files = [
    { path: `db/music/${system}/index.json`, getContent: () => JSON.stringify(index, null, 2) },
    { path: `db/music/${system}/details/${id}.json`, getContent: () => JSON.stringify(patched) },
  ];

  let pushed = false, pushError = null;
  try { await committer(files); pushed = true; }
  catch (e) { pushError = e.message; }
  if (pushed) { try { await store.markSynced(system, [id]); } catch (e) { if (!localError) localError = e.message; } }

  return { index, pushed, pushError, localError };
}

// Local-first variant of the above: patch both tiers and persist to the store (synced:false)
// WITHOUT pushing. The GitHub commit happens later via the manual pushPending batch. Same guards.
export async function linkYouTubeLocal({ system, id, url, currentIndex = [], store, detail: given = null }) {
  const prevEntry = currentIndex.find(e => e.id === id);
  if (!prevEntry) return { index: currentIndex, error: 'piece not found' };
  const detail = given || await latestDetail({ system, id, store }).catch(() => null);
  if (!detail) return { index: currentIndex, error: 'detail not found' };
  const { entry, detail: patched } = applyYouTubeLink(prevEntry, detail, url);
  const index = mergeIndex(currentIndex, [entry]);
  let localError = null;
  try { await store.putPieces(system, [{ entry, detail: patched }]); }
  catch (e) { localError = e.message; }
  return { index, localError };
}
