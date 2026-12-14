import { hasOtherData, readUrl, sourceIdentity, captureSourceContext, source } from './data-source.js'
import { fetchWithRetry } from './net.js'
import { readWordMaps, OTHER_MAP_PREFIX } from './word-maps-store.js'
import { visibleToReaders } from './shared-visibility.js'
import { isOwnerOf } from './account-state.js'

// The other learner's word maps, read-only from their public repo. Nothing is
// written to the learner's storage or repo. One load per other-source identity
// is kept for the page session. A failed load is kept for a minute, so that
// searching does not fetch everything again on every key press, then retried.
const ROOT_FILE = 'word-maps.json'
const FETCH_OPTIONS = { tries: 2, timeoutMs: 8000, passthrough404: true }
const RETRY_AFTER_MS = 60 * 1000
const loads = new Map(), loaded = new Map()

export const otherWordMapsEnabled = () => hasOtherData('wordMaps')

// Resolves to the maps, each with its id prefixed by OTHER_MAP_PREFIX. A
// missing root file means they have no maps: an empty list. Maps the owner of
// the language marked as not shared are left out. A listed part
// that is missing or unreadable rejects.
export function loadOtherWordMaps({ fetchFn } = {}) {
  if (!otherWordMapsEnabled()) return Promise.resolve([])
  const identity = sourceIdentity('other')
  if (loads.has(identity)) return loads.get(identity)
  const context = captureSourceContext()
  const owner = source('other')?.owner
  const read = async path => {
    const res = await fetchWithRetry(readUrl('other', path), FETCH_OPTIONS, fetchFn ? { fetch: fetchFn } : {})
    context.assertCurrent()
    return res.status === 404 ? null : res.text()
  }
  const load = (async () => {
    const root = await read(ROOT_FILE)
    if (root == null) return []
    const maps = await readWordMaps(root, read)
    context.assertCurrent()
    // Only the owner of the language marks maps as not shared.
    const shown = isOwnerOf(owner) ? visibleToReaders(maps) : maps
    return shown.map(map => ({ ...map, id: OTHER_MAP_PREFIX + map.id }))
  })()
  loads.set(identity, load)
  load.then(maps => { if (loads.get(identity) === load) loaded.set(identity, maps) }, () => {})
  load.catch(() => {
    const timer = setTimeout(() => { if (loads.get(identity) === load) loads.delete(identity) }, RETRY_AFTER_MS)
    timer?.unref?.()
  })
  return load
}

// The maps already loaded for the current other source, else null (not asked
// for yet, still loading, failed, or the source is off).
export function cachedOtherWordMaps() {
  return otherWordMapsEnabled() ? loaded.get(sourceIdentity('other')) ?? null : null
}

export function resetOtherWordMaps() { loads.clear(); loaded.clear() }
