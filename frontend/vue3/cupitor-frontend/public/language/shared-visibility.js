import { folderPath } from './playlist-folders.js'

// What the owner of a language shares with other learners. A playlist, a
// folder or a word map is hidden from readers when it has `shared: false`.
// Without the flag it is shared. A playlist inside a hidden folder is hidden
// too, even when the playlist itself is shared; the same goes for every
// ancestor folder. `catalog` is the folder catalog of the library
// ({ path: { updatedAt, deleted, shared? } }).

// A folder path counts as hidden when it or an ancestor is a live catalog
// entry with shared:false.
export function isFolderHidden(path, catalog = {}) {
  const clean = folderPath(path)
  if (!clean) return false
  const pieces = clean.split('/')
  return pieces.some((_, i) => {
    const entry = catalog?.[pieces.slice(0, i + 1).join('/')]
    return !!entry && !entry.deleted && entry.shared === false
  })
}

export const isSharedFlagOff = item => !!item && typeof item === 'object' && item.shared === false

// Whether an item (playlist or word map) must not be shown to readers.
export function isHiddenForReaders(item, catalog = {}) {
  return isSharedFlagOff(item) || isFolderHidden(item?.folder, catalog)
}

// A collection ({ name: item }) or a list of items, without what readers must
// not see. A new object or array; the input is not changed.
export function visibleToReaders(items, catalog = {}) {
  if (Array.isArray(items)) return items.filter(item => !isHiddenForReaders(item, catalog))
  const out = Object.create(null)
  for (const [name, item] of Object.entries(items || {})) {
    if (!isHiddenForReaders(item, catalog)) out[name] = item
  }
  return out
}

// The sharing state to give something new: owners start it as not shared.
export const newSharedFlag = isOwner => (isOwner ? { shared: false } : {})

// A copy of the catalog with the folder's flag set at `now`, or just after the
// folder's newest entry, so that the change wins when catalogs are merged.
export function setFolderShared(catalog, path, shared, now = Date.now()) {
  const old = catalog[path]
  return { ...catalog, [path]: { updatedAt: Math.max(now, (old?.updatedAt || 0) + 1), deleted: false, shared: !!shared } }
}
