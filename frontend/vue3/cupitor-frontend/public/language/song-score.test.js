import { createSongScoreStore, songScoreToText, songScoreFromText, SONG_SCORE_DELAY_MS, SONG_SCORE_CHANGED } from './song-score'

const score = { source: { kind: 'file', name: 'a.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }
const other = { source: { kind: 'file', name: 'b.musicxml' }, xml: '<score-partwise>b</score-partwise>', timing: { anchor: 20, bpm: 90, marks: [] } }
const withAnchor = (n, anchor) => ({ ...n, timing: { ...n.timing, anchor } })
const text = songScoreToText

// A fake GitHub: one text per song, and the same compare-with-base rule the
// host applies inside the commit. While `held`, a write waits for release(),
// and the compare runs after it, on the file as it is then.
function github(files = {}) {
  const gates = []
  const gh = {
    files, held: false,
    read: jest.fn(async link => ({ text: link in files ? files[link] : null })),
    write: jest.fn(async (link, n, base) => {
      if (gh.held) await new Promise(r => gates.push(r))
      const cur = link in files ? files[link] : null, next = text(n)
      if (cur === next) return { status: 'same', text: next }
      if (cur !== (base == null ? null : base)) return { status: 'conflict', text: cur }
      files[link] = next
      return { status: 'saved', text: next }
    }),
    release() { gh.held = false; gates.splice(0).forEach(r => r()) },
  }
  return gh
}
function memory() {
  const m = new Map()
  return { m, get: l => m.get(l), set: (l, e) => m.set(l, JSON.parse(JSON.stringify(e))), remove: l => m.delete(l) }
}
function setup(files, storage = memory()) {
  jest.useFakeTimers()
  const gh = github(files), status = []
  const store = createSongScoreStore({ read: gh.read, write: gh.write, storage, onStatus: s => status.push(s) })
  return { store, gh, status, storage }
}
const settle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve() }
const wait = async ms => { jest.advanceTimersByTime(ms); await settle() }
afterEach(() => jest.useRealTimers())

test('the file text round-trips and refuses things that are not scores', () => {
  expect(songScoreFromText(songScoreToText(score))).toEqual(score)
  expect(songScoreFromText('not json')).toBe(null)
  expect(songScoreFromText('{"xml":""}')).toBe(null)
  expect(songScoreFromText('[]')).toBe(null)
})

test('a song is read once', async () => {
  jest.useFakeTimers()
  const read = jest.fn(async () => ({ text: null }))
  const store = createSongScoreStore({ read, write: jest.fn() })
  expect(await store.load('a')).toBe(null)
  expect(await store.open('a')).toEqual({ notation: null, gen: 0 })
  expect(read).toHaveBeenCalledTimes(1)
})

test('a song that fails to load is read again next time', async () => {
  let fail = true
  const read = jest.fn(async () => { if (fail) throw new Error('offline'); return { text: null } })
  const store = createSongScoreStore({ read, write: jest.fn() })
  await expect(store.load('a')).rejects.toThrow('offline')
  fail = false
  expect(await store.load('a')).toBe(null)
})

test('a new score is written at once; the first write of a song with no file creates it', async () => {
  const { store, gh, status } = setup({})
  const { gen } = await store.open('a')
  await store.replace('a', score, gen)
  expect(songScoreFromText(gh.files.a)).toEqual(score)
  expect(status).toEqual([{ kind: 'saved', text: 'Saved score', link: 'a', gen: 0 }])
})

test('timing changes wait 5 s after the last change and only the last is written', async () => {
  const { store, gh } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  store.queueTiming('a', withAnchor(score, 1), gen)
  jest.advanceTimersByTime(4000)
  store.queueTiming('a', withAnchor(score, 2), gen)
  jest.advanceTimersByTime(SONG_SCORE_DELAY_MS - 1)
  expect(gh.write).not.toHaveBeenCalled()
  await wait(1)
  expect(gh.write).toHaveBeenCalledTimes(1)
  expect(songScoreFromText(gh.files.a).timing.anchor).toBe(2)
})

test('the store keeps its own copy: the panel changing its object later is a new edit, not a silent one', async () => {
  const { store, gh } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  const live = withAnchor(score, 4)
  store.queueTiming('a', live, gen)
  live.timing.anchor = 99
  await store.flush()
  expect(songScoreFromText(gh.files.a).timing.anchor).toBe(4)
})

// 1
test('a refused save of song A that resolves after the learner moved to song B leaves B alone and reloads A', async () => {
  const files = { a: text(score), b: text(other) }
  const { store, gh, status } = setup(files)
  const a = await store.open('a'), b = await store.open('b')
  store.queueTiming('a', withAnchor(score, 33), a.gen)
  files.a = text(withAnchor(score, 77)) // another device
  gh.held = true
  store.flush() // the learner opens song B; A's save is in flight
  await settle()
  store.queueTiming('b', withAnchor(other, 44), b.gen)
  gh.release()
  await settle()
  const conflict = status.find(s => s.kind === 'conflict')
  expect(conflict).toEqual({ kind: 'conflict', text: SONG_SCORE_CHANGED, link: 'a', gen: 1, notation: withAnchor(score, 77) })
  expect(files.b).toBe(text(other))
  await wait(SONG_SCORE_DELAY_MS)
  expect(files.b).toBe(text(withAnchor(other, 44)))
  expect(files.a).toBe(text(withAnchor(score, 77)))
  expect(gh.write.mock.calls.filter(c => c[0] === 'b').map(c => c[2])).toEqual([text(other)])
  expect(await store.open('a')).toEqual({ notation: withAnchor(score, 77), gen: 1 })
  expect(await store.open('b')).toEqual({ notation: withAnchor(other, 44), gen: 0 })
})

// 2
test('a tap made while a save is in flight is dropped when that save is refused', async () => {
  const files = { a: text(score) }
  const { store, gh, status, storage } = setup(files)
  const { gen } = await store.open('a')
  store.queueTiming('a', withAnchor(score, 33), gen)
  files.a = text({ ...withAnchor(score, 77), source: { kind: 'file', name: 'other-device.musicxml' } })
  const newer = files.a
  gh.held = true
  await wait(SONG_SCORE_DELAY_MS) // the save starts and waits
  expect(gh.write).toHaveBeenCalledTimes(1)
  store.queueTiming('a', withAnchor(score, 40), gen) // tap during the save
  gh.release()
  await settle()
  await wait(SONG_SCORE_DELAY_MS * 3)
  await store.flush()
  expect(files.a).toBe(newer)
  expect(gh.write).toHaveBeenCalledTimes(1)
  expect(storage.m.size).toBe(0)
  expect(status.filter(s => s.kind === 'conflict').map(s => [s.link, s.gen])).toEqual([['a', 1]])
  // An edit still made from the refused state (old gen) is ignored too.
  await store.replace('a', withAnchor(score, 41), gen)
  expect(files.a).toBe(newer)
  expect(gh.write).toHaveBeenCalledTimes(1)
})

// 3
test('a tap made while a save is in flight that then succeeds is kept and saved next, on the new base', async () => {
  const files = { a: text(score) }
  const { store, gh, status, storage } = setup(files)
  const { gen } = await store.open('a')
  store.queueTiming('a', withAnchor(score, 33), gen)
  gh.held = true
  await wait(SONG_SCORE_DELAY_MS)
  store.queueTiming('a', withAnchor(score, 40), gen)
  gh.release()
  await settle()
  expect(files.a).toBe(text(withAnchor(score, 33)))
  expect(storage.m.get('a')).toMatchObject({ notation: withAnchor(score, 40), base: text(withAnchor(score, 33)) })
  await wait(SONG_SCORE_DELAY_MS)
  expect(files.a).toBe(text(withAnchor(score, 40)))
  expect(gh.write.mock.calls.map(c => c[2])).toEqual([text(score), text(withAnchor(score, 33))])
  expect(status.map(s => s.kind)).not.toContain('conflict')
  expect(storage.m.size).toBe(0)
})

// 4
test('a pending timing change of song A is written to A\'s own file with A\'s base when song B changes', async () => {
  const files = { a: text(score), b: text(other) }
  const { store, gh } = setup(files)
  const a = await store.open('a'), b = await store.open('b')
  store.queueTiming('a', withAnchor(score, 33), a.gen)
  await store.replace('b', withAnchor(other, 5), b.gen) // a new score on B before A's timer ran
  await wait(SONG_SCORE_DELAY_MS)
  expect(files.a).toBe(text(withAnchor(score, 33)))
  expect(files.b).toBe(text(withAnchor(other, 5)))
  expect(gh.write.mock.calls.map(c => [c[0], c[2]]).sort()).toEqual([['a', text(score)], ['b', text(other)]])
})

// 5
test('a kept change whose base is no longer the file is dropped with the notice for that song, and gen goes up', async () => {
  const files = { a: text(withAnchor(score, 2)) }
  const storage = memory()
  storage.set('a', { notation: withAnchor(score, 7), base: text(score) })
  const { store, gh, status } = setup(files, storage)
  const opened = await store.open('a')
  expect(opened).toEqual({ notation: withAnchor(score, 2), gen: 1 })
  expect(status).toEqual([{ kind: 'conflict', text: SONG_SCORE_CHANGED, link: 'a', gen: 1, notation: withAnchor(score, 2) }])
  expect(storage.m.size).toBe(0)
  await store.flush()
  expect(gh.write).not.toHaveBeenCalled()
})

test('a kept change whose base still matches GitHub is shown and saved when the song opens', async () => {
  const files = { a: text(score) }
  const storage = memory()
  storage.set('a', { notation: withAnchor(score, 7), base: files.a })
  const { store, status } = setup(files, storage)
  expect(await store.open('a')).toEqual({ notation: withAnchor(score, 7), gen: 0 })
  await settle()
  expect(songScoreFromText(files.a).timing.anchor).toBe(7)
  expect(status.map(s => s.kind)).toEqual(['restored'])
  expect(storage.m.size).toBe(0)
})

// 6
test('two devices from the same base: the second is refused, reloaded, and nothing is overwritten', async () => {
  const files = { a: text(score) }
  const one = setup(files), two = setup(files)
  const g1 = (await one.store.open('a')).gen, g2 = (await two.store.open('a')).gen
  await one.store.replace('a', { ...score, xml: '<score-partwise>new</score-partwise>' }, g1)
  const newer = files.a
  two.store.queueTiming('a', withAnchor(score, 9), g2)
  await two.store.flush()
  await settle()
  expect(files.a).toBe(newer)
  const last = two.status[two.status.length - 1]
  expect(last).toEqual({ kind: 'conflict', text: SONG_SCORE_CHANGED, link: 'a', gen: 1, notation: songScoreFromText(newer) })
  expect(await two.store.open('a')).toEqual({ notation: songScoreFromText(newer), gen: 1 })
  expect(two.storage.m.size).toBe(0)
  // A change still made on the old state is ignored; one made on the reloaded state goes through.
  await two.store.replace('a', withAnchor(score, 3), g2)
  expect(files.a).toBe(newer)
  await two.store.replace('a', withAnchor(songScoreFromText(newer), 3), last.gen)
  expect(songScoreFromText(files.a).timing.anchor).toBe(3)
})

test('a save that changes nothing is a success', async () => {
  const { store, gh, status } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  await store.replace('a', score, gen)
  expect(gh.write).toHaveBeenCalledTimes(1)
  expect(status.map(s => s.kind)).toEqual(['saved'])
})

test('a pending change is kept on the device until it is saved', async () => {
  const { store, storage } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  store.queueTiming('a', withAnchor(score, 5), gen)
  expect(storage.m.get('a').notation.timing.anchor).toBe(5)
  expect(storage.m.get('a').base).toBe(text(score))
  await store.flush()
  expect(storage.m.size).toBe(0)
})

// 7
test('a full or missing device store never stops saving', async () => {
  const quota = { get: () => undefined, set: () => { throw new Error('QuotaExceededError') }, remove: () => {} }
  const one = setup({ a: text(score) }, quota)
  const g1 = (await one.store.open('a')).gen
  one.store.queueTiming('a', withAnchor(score, 6), g1)
  await one.store.flush()
  expect(songScoreFromText(one.gh.files.a).timing.anchor).toBe(6)
  expect(one.status.map(s => s.kind)).toEqual(['saved'])
  const broken = { get: () => { throw new Error('SecurityError') }, set: () => { throw new Error('SecurityError') }, remove: () => { throw new Error('SecurityError') } }
  const two = setup({ a: text(score) }, broken)
  const g2 = (await two.store.open('a')).gen
  await two.store.replace('a', withAnchor(score, 8), g2)
  expect(songScoreFromText(two.gh.files.a).timing.anchor).toBe(8)
})

test('a failed write is reported in plain words and the change stays kept', async () => {
  const status = [], storage = memory()
  const store = createSongScoreStore({ read: async () => ({ text: null }), write: async () => { throw new Error('Offline.') }, storage, onStatus: s => status.push(s) })
  const { gen } = await store.open('a')
  await store.replace('a', score, gen)
  expect(status).toEqual([{ kind: 'error', text: "Couldn't save the score. Offline.", link: 'a', gen: 0 }])
  expect(storage.m.size).toBe(1)
})

test('discard drops a waiting change and its device copy', async () => {
  const { store, gh, storage } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  store.queueTiming('a', withAnchor(score, 5), gen)
  expect(storage.get('a')).toBeTruthy()
  await store.discard('a')
  expect(storage.get('a')).toBeUndefined()
  await wait(SONG_SCORE_DELAY_MS + 10)
  await store.flush()
  expect(gh.write).not.toHaveBeenCalled()
})

test('discard waits for a save in flight and keeps nothing after it', async () => {
  const { store, gh, storage } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  gh.held = true
  store.replace('a', withAnchor(score, 7), gen)
  await settle()
  let done = false
  const d = store.discard('a').then(() => { done = true })
  await settle()
  expect(done).toBe(false)
  expect(storage.get('a')).toBeUndefined() // already gone while the save is still in flight
  gh.release()
  await d
  expect(storage.get('a')).toBeUndefined()
  expect(gh.write).toHaveBeenCalledTimes(1)
  await wait(SONG_SCORE_DELAY_MS + 10)
  await store.flush()
  expect(gh.write).toHaveBeenCalledTimes(1)
})

test('discard of a song never opened clears its device copy', async () => {
  const { store, storage } = setup({})
  storage.set('a', { notation: score, base: null })
  await store.discard('a')
  expect(storage.get('a')).toBeUndefined()
})
