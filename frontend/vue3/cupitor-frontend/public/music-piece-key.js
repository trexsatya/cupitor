// Save a piece's analysis key through the existing atomic entry/detail store.
// The caller supplies the original saved detail, never a transposed view.
import { normalizeKeyOverride, keyOverrideDetail } from './music-key.js';
import { unpushedDetail } from './music-index.js';
import { midiToName, toSargam, primaryVoice } from './music-encoding.js';

export async function savePieceKeyOverride({ store, system, id, entry, detail, keyOverride = null, automaticKeyDetail = null, updatedAt = null }) {
  const key = normalizeKeyOverride(keyOverride);
  if (keyOverride && !key) throw new Error('Choose a valid major or minor key.');
  if (!entry || entry.id !== id || !detail) throw new Error('Open a piece from the library first.');
  // An unpushed copy carries edits made since the piece was opened; any other held copy may be an old one.
  const saved = await unpushedDetail({ system, id, store }) || detail;
  if (saved.meta && saved.meta.id && saved.meta.id !== id) throw new Error('Piece detail does not match the selected piece.');
  const meta = { ...(saved.meta || {}), keyOverride: key };
  const automatic = automaticKeyDetail || meta.keyDetail;
  const resolved = keyOverrideDetail(key) || automatic;
  const effective = key || (automatic && automatic.key) || meta.key;
  const voices = (saved.voices || []).map(v => ({ ...v, sargam: (v.pitch || []).map(m => toSargam(midiToName(m), effective)) }));
  const nextDetail = { ...saved, meta, voices };
  const voice = primaryVoice(nextDetail);
  const nextEntry = { ...entry, keyOverride: key, guessedKey: resolved ? resolved.label : null,
    keyConfidence: resolved ? resolved.confidence : null, keyAmbiguous: resolved ? !!resolved.ambiguous : null,
    search: { ...(entry.search || {}), sargam: (voice.sargam || []).filter(Boolean).join(' ') },
    updatedAt: updatedAt || entry.updatedAt };
  await store.putPieces(system, [{ entry: nextEntry, detail: nextDetail }]);
  return { entry: nextEntry, detail: nextDetail, keyDetail: resolved };
}
