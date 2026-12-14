import { isFolderHidden, isHiddenForReaders, visibleToReaders, newSharedFlag, setFolderShared } from './shared-visibility.js'
import { mergeFolderCatalog, folderChange } from './playlist-folders.js'

const catalog = {
  Hidden: { updatedAt: 1, deleted: false, shared: false },
  'Hidden/Child': { updatedAt: 1, deleted: false, shared: true },
  Open: { updatedAt: 1, deleted: false, shared: true },
  Gone: { updatedAt: 1, deleted: true, shared: false },
}

describe('what readers may see', () => {
  test('given an item without the flag, then it is shared', () => {
    expect(isHiddenForReaders({ items: {} }, catalog)).toBe(false)
    expect(isHiddenForReaders({ shared: true }, catalog)).toBe(false)
  })

  test('given shared false, then the item is hidden', () => {
    expect(isHiddenForReaders({ shared: false }, catalog)).toBe(true)
  })

  test('given a hidden folder, then a shared item in it is hidden, also in subfolders', () => {
    expect(isHiddenForReaders({ shared: true, folder: 'Hidden' }, catalog)).toBe(true)
    expect(isHiddenForReaders({ folder: 'Hidden/Child' }, catalog)).toBe(true)
    expect(isHiddenForReaders({ folder: 'Hidden/Child/Deeper' }, catalog)).toBe(true)
  })

  test('given a shared folder or no catalog entry, then its items are shown', () => {
    expect(isHiddenForReaders({ folder: 'Open' }, catalog)).toBe(false)
    expect(isHiddenForReaders({ folder: 'Unlisted/Sub' }, catalog)).toBe(false)
    expect(isHiddenForReaders({ folder: 'Hidden' }, undefined)).toBe(false)
  })

  test('given a deleted folder entry, then it hides nothing', () => {
    expect(isFolderHidden('Gone', catalog)).toBe(false)
  })

  test('given a collection, then visibleToReaders returns a new one without hidden playlists', () => {
    const all = { a: { shared: false }, b: {}, c: { folder: 'Hidden' }, d: { folder: 'Open', shared: true } }
    expect(Object.keys(visibleToReaders(all, catalog))).toEqual(['b', 'd'])
    expect(Object.keys(all)).toEqual(['a', 'b', 'c', 'd'])
    expect(visibleToReaders([{ shared: false }, { id: 1 }], catalog)).toEqual([{ id: 1 }])
  })

  test('given an owner, then new things start as not shared; otherwise no flag', () => {
    expect(newSharedFlag(true)).toEqual({ shared: false })
    expect(newSharedFlag(false)).toEqual({})
  })
})

describe('folder sharing in the catalog', () => {
  test('given a shared flag, then merging catalogs keeps it, true as well as false', () => {
    const merged = mergeFolderCatalog({ A: { updatedAt: 1, shared: false }, B: { updatedAt: 1, shared: true }, C: { updatedAt: 1 } })
    expect(merged).toEqual({
      A: { updatedAt: 1, deleted: false, shared: false },
      B: { updatedAt: 1, deleted: false, shared: true },
      C: { updatedAt: 1, deleted: false },
    })
  })

  test('given not shared then shared again later, then the later change wins the merge', () => {
    const off = setFolderShared({ A: { updatedAt: 5, deleted: false } }, 'A', false, 10)
    const on = setFolderShared(off, 'A', true, 12)
    expect(mergeFolderCatalog(off, on).A.shared).toBe(true)
    expect(mergeFolderCatalog(on, off).A.shared).toBe(true)
  })

  test('given a clock behind the entry, then the change is still newer', () => {
    const next = setFolderShared({ A: { updatedAt: 50, deleted: false } }, 'A', false, 10)
    expect(next.A.updatedAt).toBe(51)
  })

  test('given a new folder with shared false, then the catalog says so; a moved folder keeps its flag', () => {
    let result = folderChange({}, {}, { name: 'Draft', shared: false }, 1)
    expect(result.catalog.Draft).toEqual({ updatedAt: 1, deleted: false, shared: false })
    result = folderChange(result.playlists, result.catalog, { from: 'Draft', name: 'Renamed' }, 2)
    expect(result.catalog.Renamed.shared).toBe(false)
    expect(result.catalog.Draft.deleted).toBe(true)
  })

  test('given a folder without an owner flag, then a new folder has no flag', () => {
    expect(folderChange({}, {}, { name: 'Plain' }, 1).catalog.Plain).toEqual({ updatedAt: 1, deleted: false })
  })
})
