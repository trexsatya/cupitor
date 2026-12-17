import { createSongChangesStore, SONG_CHANGED } from './song-changes.js'
import { songScoreToText } from './song-score.js'

const LINK = 'https://youtu.be/abc'
const score = xml => ({ source: null, xml, timing: null })

function setup({ files = { chords: 'A', score: songScoreToText(score('<a/>')) }, storage: useStorage = true } = {}) {
  const state = { files: { ...files }, reads: 0, writes: [], failWrite: null, hold: null }
  const read = jest.fn(async () => { state.reads++; return { ...state.files } })
  const write = jest.fn(async (link, change, base) => {
    state.writes.push({ link, change, base })
    if (state.hold) await state.hold
    if (state.failWrite) throw state.failWrite
    if (state.files.chords !== base.chords || state.files.score !== base.score) return { status: 'conflict' }
    if (change.chords !== undefined) state.files.chords = change.chords
    if (change.score !== undefined) state.files.score = change.score === null ? null : songScoreToText(change.score)
    return { status: 'saved', text: { ...state.files } }
  })
  const map = new Map()
  const storage = { get: l => map.get(l) || null, set: (l, e) => { map.set(l, JSON.parse(JSON.stringify(e))) }, remove: l => { map.delete(l) }, links: () => [...map.keys()] }
  const make = () => createSongChangesStore({ read, write, storage: useStorage ? storage : null })
  return { state, read, write, map, storage, make, store: make() }
}

test('SONG_CHANGED text', () => {
  expect(SONG_CHANGED).toBe('This song changed on another device.')
})

test('open reads GitHub once and shows its files when nothing waits', async () => {
  const { store, read, state } = setup()
  expect(store.shown(LINK)).toBeNull()
  const a = await store.open(LINK)
  await store.open(LINK)
  expect(read).toHaveBeenCalledTimes(1)
  expect(a.chords).toBe(state.files.chords)
  expect(a.notation.xml).toBe('<a/>')
  expect(a.count).toBe(0)
  expect(store.shown(LINK).chords).toBe('A')
})

test('edits stay on the device and nothing is written until save', async () => {
  const { store, write, storage } = setup()
  await store.open(LINK)
  expect(store.editChords(LINK, 'B', 1)).toBe(1)
  expect(store.editScore(LINK, score('<b/>'))).toBe(2)
  expect(write).not.toHaveBeenCalled()
  const kept = storage.get(LINK)
  expect(kept.base.chords).toBe('A')
  expect(kept.chords).toBe('B')
  expect(kept.count).toBe(2)
  expect(store.count(LINK)).toBe(2)
  expect(store.shown(LINK).chords).toBe('B')
  expect(store.shown(LINK).notation.xml).toBe('<b/>')
})

test('editing a song that is not open throws', () => {
  const { store } = setup()
  expect(() => store.editChords(LINK, 'B')).toThrow('Open the song first.')
  expect(() => store.editScore(LINK, score('x'))).toThrow('Open the song first.')
})

test('a kept change is shown after a reload, with the base it was made on', async () => {
  const s = setup()
  await s.store.open(LINK)
  s.store.editChords(LINK, 'B', 2)
  s.state.files.chords = 'THEIRS'
  const store2 = s.make()
  s.read.mockClear()
  const o = await store2.open(LINK)
  expect(o.chords).toBe('B')
  expect(o.count).toBe(2)
  expect(s.read).not.toHaveBeenCalled()
  await store2.save(LINK)
  expect(s.write.mock.calls[0][2].chords).toBe('A')
})

test('save writes chords and score in one write with their base', async () => {
  const { store, write, state } = setup()
  await store.open(LINK)
  const base = { ...state.files }
  const sc = score('<b/>')
  store.editChords(LINK, 'B')
  store.editScore(LINK, sc)
  expect(await store.save(LINK)).toEqual({ status: 'saved' })
  expect(write).toHaveBeenCalledTimes(1)
  expect(write).toHaveBeenCalledWith(LINK, { chords: 'B', score: sc, entry: null }, base)
})

test('after a save nothing waits and the written text is the base', async () => {
  const { store, storage, state, write } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  await store.save(LINK)
  expect(store.count(LINK)).toBe(0)
  expect(storage.get(LINK)).toBeNull()
  expect(store.shown(LINK).chords).toBe('B')
  expect(state.files.chords).toBe('B')
  store.editChords(LINK, 'C')
  await store.save(LINK)
  expect(write.mock.calls[1][2].chords).toBe('B')
})

test('an edit made while a save runs is kept and saved next', async () => {
  const { store, state, storage, write } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  let release
  state.hold = new Promise(r => { release = r })
  const p = store.save(LINK)
  store.editChords(LINK, 'C')
  release()
  expect(await p).toEqual({ status: 'saved' })
  expect(store.count(LINK)).toBe(1)
  expect(store.shown(LINK).chords).toBe('C')
  const kept = storage.get(LINK)
  expect(kept.base.chords).toBe('B')
  expect(kept.chords).toBe('C')
  expect(kept.count).toBe(1)
  state.hold = null
  await store.save(LINK)
  expect(write.mock.calls[1][2].chords).toBe('B')
  expect(state.files.chords).toBe('C')
  expect(store.count(LINK)).toBe(0)
})

test('a second save while one runs returns the running promise', async () => {
  const { store, state, write } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  let release
  state.hold = new Promise(r => { release = r })
  const p1 = store.save(LINK)
  const p2 = store.save(LINK)
  expect(p2).toBe(p1)
  release()
  await p1
  expect(write).toHaveBeenCalledTimes(1)
})

test('a conflict writes nothing and keeps the changes', async () => {
  const { store, state, storage } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  const before = JSON.stringify(storage.get(LINK))
  state.files.chords = 'THEIRS'
  expect(await store.save(LINK)).toEqual({ status: 'conflict' })
  expect(state.files.chords).toBe('THEIRS')
  expect(store.count(LINK)).toBe(1)
  expect(JSON.stringify(storage.get(LINK))).toBe(before)
})

test('Reload theirs drops the changes and shows GitHub\'s files', async () => {
  const { store, state, storage } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  state.files.chords = 'THEIRS'
  await store.save(LINK)
  const r = await store.reloadTheirs(LINK)
  expect(r.count).toBe(0)
  expect(r.chords).toBe('THEIRS')
  expect(store.count(LINK)).toBe(0)
  expect(storage.get(LINK)).toBeNull()
  expect(store.shown(LINK).chords).toBe('THEIRS')
  store.editChords(LINK, 'C')
  expect(await store.save(LINK)).toEqual({ status: 'saved' })
})

test('Reload theirs shows GitHub as it is now, not as the refused save saw it', async () => {
  const { store, state } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  state.files.chords = 'THEIRS'
  expect((await store.save(LINK)).status).toBe('conflict')
  state.files.chords = 'NEWER'
  expect((await store.reloadTheirs(LINK)).chords).toBe('NEWER')
})

test('Keep mine writes the device version over the text just seen', async () => {
  const { store, state, write } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  state.files.chords = 'THEIRS'
  await store.save(LINK)
  expect(await store.keepMine(LINK)).toEqual({ status: 'saved' })
  expect(write.mock.calls[1][2].chords).toBe('THEIRS')
  expect(state.files.chords).toBe('B')
  expect(store.count(LINK)).toBe(0)
})

test('Keep mine is refused again when GitHub changed again', async () => {
  const { store, state } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  state.files.chords = 'THEIRS'
  await store.save(LINK)
  state.files.chords = 'THEIRS 2'
  expect(await store.keepMine(LINK)).toEqual({ status: 'conflict' })
  expect(state.files.chords).toBe('THEIRS 2')
  expect(store.count(LINK)).toBe(1)
})

test('discard drops a song\'s waiting changes', async () => {
  const { store, read, storage } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  store.discard(LINK)
  expect(store.count(LINK)).toBe(0)
  expect(store.pending().map(p => p.link)).not.toContain(LINK)
  expect(storage.get(LINK)).toBeNull()
  expect(store.shown(LINK)).toBeNull()
  read.mockClear()
  await store.open(LINK)
  expect(read).toHaveBeenCalledTimes(1)
})

test('pending lists songs with waiting changes and a new song\'s entry', async () => {
  const s = setup()
  await s.store.open(LINK)
  s.store.editChords(LINK, 'B', 1, { name: 'N', source: 'local' })
  s.store.editChords(LINK, 'C', 1, { name: 'Other', source: 'x' })
  const fresh = s.make()
  expect(fresh.pending()).toEqual([{ link: LINK, count: 2, entry: { name: 'N', source: 'local' } }])
  expect(fresh.count(LINK)).toBe(2)
})

test('a full or missing device store never stops editing or saving', async () => {
  const s = setup()
  s.storage.set = () => { throw new Error('full') }
  s.storage.get = () => { throw new Error('bad') }
  s.storage.remove = () => { throw new Error('bad') }
  s.storage.links = () => { throw new Error('bad') }
  await s.store.open(LINK)
  expect(s.store.editChords(LINK, 'B')).toBe(1)
  expect(s.store.pending()).toEqual([{ link: LINK, count: 1, entry: null }])
  expect(await s.store.save(LINK)).toEqual({ status: 'saved' })
  const n = setup({ storage: false })
  await n.store.open(LINK)
  n.store.editChords(LINK, 'B')
  expect(await n.store.save(LINK)).toEqual({ status: 'saved' })
})

test('a failed write keeps the changes and rejects with the reason', async () => {
  const { store, state, storage } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  state.failWrite = new Error('offline')
  await expect(store.save(LINK)).rejects.toThrow(/offline/)
  expect(store.count(LINK)).toBe(1)
  expect(storage.get(LINK).chords).toBe('B')
  state.failWrite = null
  expect(await store.save(LINK)).toEqual({ status: 'saved' })
})

test('save with nothing waiting writes nothing', async () => {
  const { store, write } = setup()
  await store.open(LINK)
  expect(await store.save(LINK)).toEqual({ status: 'nothing' })
  expect(write).not.toHaveBeenCalled()
})

test('a score changed in place during a save is still pending after it', async () => {
  const { store, state } = setup()
  await store.open(LINK)
  const sc = score('<b/>')
  store.editScore(LINK, sc)
  let release
  state.hold = new Promise(r => { release = r })
  const p = store.save(LINK)
  sc.timing = { shifted: true }
  store.shown(LINK).notation.timing = { shifted: true }
  store.editScore(LINK, sc)
  release()
  await p
  expect(store.count(LINK)).toBe(1)
  expect(store.shown(LINK).notation.timing).toEqual({ shifted: true })
  const n = store.shown(LINK).notation
  n.xml = 'changed outside'
  expect(store.shown(LINK).notation.xml).toBe('<b/>')
})

test('a device copy that cannot be written is reported', async () => {
  const s = setup()
  const errors = []
  s.storage.set = () => { throw new Error('full') }
  const store = createSongChangesStore({ read: s.read, write: s.write, storage: s.storage, onStorageError: e => errors.push(e.message) })
  await store.open(LINK)
  expect(store.editChords(LINK, 'B')).toBe(1)
  expect(errors).toEqual(['full'])
})

test('edits during a save that all equal what was sent leave no device copy', async () => {
  const { store, state, storage, make, read } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  let release
  state.hold = new Promise(r => { release = r })
  const p = store.save(LINK)
  store.editChords(LINK, 'B')
  release()
  await p
  expect(store.count(LINK)).toBe(0)
  expect(storage.get(LINK)).toBeNull()
  storage.set(LINK, { base: { chords: 'old', score: null }, count: 0, at: 1 })
  read.mockClear()
  const o = await make().open(LINK)
  expect(read).toHaveBeenCalledTimes(1)
  expect(o.chords).toBe('B')
})

test('a conflict that returns after discard is still reported as a conflict', async () => {
  const { store, state } = setup()
  await store.open(LINK)
  store.editChords(LINK, 'B')
  state.files.chords = 'THEIRS'
  let release
  state.hold = new Promise(r => { release = r })
  const p = store.save(LINK)
  store.discard(LINK)
  release()
  expect(await p).toEqual({ status: 'conflict' })
})

test('a discard while open reads keeps the song closed', async () => {
  const { store } = setup()
  const p = store.open(LINK)
  store.discard(LINK)
  await p
  expect(store.shown(LINK)).toBeNull()
})

test('a save that returns no file text is an error and keeps the changes', async () => {
  const s = setup()
  s.write.mockImplementationOnce(async () => ({ status: 'saved' }))
  await s.store.open(LINK)
  s.store.editChords(LINK, 'B')
  await expect(s.store.save(LINK)).rejects.toThrow(/no file text/)
  expect(s.store.count(LINK)).toBe(1)
})

test('a record opened in one repo is dropped when the scope changes; its device copy stays', async () => {
  const s = setup()
  let where = 'repoA'
  const store = createSongChangesStore({ read: s.read, write: s.write, storage: s.storage, scope: () => where })
  await store.open(LINK)
  store.editChords(LINK, 'B', 1)
  where = 'repoB'
  expect(store.shown(LINK)).toBeNull()
  expect(() => store.editChords(LINK, 'C')).toThrow('Open the song first.')
  await expect(Promise.resolve().then(() => store.save(LINK))).rejects.toThrow('Open the song first.')
  expect(s.write).not.toHaveBeenCalled()
  expect(s.map.has(LINK)).toBe(true)
})

test('the storage error names the song', async () => {
  const s = setup(), seen = []
  s.storage.set = () => { throw new Error('full') }
  const store = createSongChangesStore({ read: s.read, write: s.write, storage: s.storage, onStorageError: (e, link) => seen.push(link) })
  await store.open(LINK)
  store.editChords(LINK, 'B', 1)
  expect(seen).toEqual([LINK])
})

test('a removed score waits as null, survives a reload, and a save leaves the song without one', async () => {
  const { store, make, write, state } = setup()
  await store.open(LINK)
  expect(store.editScore(LINK, null)).toBe(1)
  expect(store.shown(LINK).notation).toBeNull()
  const later = make()
  expect((await later.open(LINK)).notation).toBeNull()
  expect((await later.save(LINK)).status).toBe('saved')
  expect(write.mock.calls[0][1].score).toBeNull()
  expect(state.files.score).toBeNull()
  expect(later.shown(LINK)).toEqual({ chords: 'A', notation: null, count: 0 })
})
