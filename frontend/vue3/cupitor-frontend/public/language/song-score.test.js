import { createSongScoreStore, songScoreToText, songScoreFromText, SONG_SCORE_DELAY_MS, SONG_SCORE_CHANGED } from './song-score'

const score = { source: { kind: 'file', name: 'a.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }
const withAnchor = (n, anchor) => ({ ...n, timing: { ...n.timing, anchor } })

// A fake GitHub: one text per song, and the same compare-with-base rule the
// host applies inside the commit.
function github(files = {}) {
  return {
    files,
    read: async link => ({ text: link in files ? files[link] : null }),
    write: jest.fn(async (link, n, base) => {
      const cur = link in files ? files[link] : null, next = songScoreToText(n)
      if (cur === next) return { status: 'same', text: next }
      if (cur !== (base == null ? null : base)) return { status: 'conflict', text: cur }
      files[link] = next
      return { status: 'saved', text: next }
    }),
  }
}
function memory() {
  const m = new Map()
  return { m, get: l => m.get(l), set: (l, e) => m.set(l, JSON.parse(JSON.stringify(e))), remove: l => m.delete(l) }
}
function setup(files, storage = memory()) {
  jest.useFakeTimers()
  const gh = github(files), status = []
  const store = createSongScoreStore({ read: gh.read, write: gh.write, storage, onStatus: (k, t, n) => status.push([k, t, n]) })
  return { store, gh, status, storage }
}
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
  expect(await store.load('a')).toBe(null)
  expect(read).toHaveBeenCalledTimes(1)
})

test('a new score is written at once; the first write of a song with no file creates it', async () => {
  const { store, gh, status } = setup({})
  await store.load('a')
  await store.replace('a', score)
  expect(songScoreFromText(gh.files.a)).toEqual(score)
  expect(status.map(s => s[0])).toEqual(['saved'])
})

test('timing changes wait 5 s after the last change and only the last is written', async () => {
  const { store, gh } = setup({ a: songScoreToText(score) })
  await store.load('a')
  store.queueTiming('a', withAnchor(score, 1))
  jest.advanceTimersByTime(4000)
  store.queueTiming('a', withAnchor(score, 2))
  jest.advanceTimersByTime(4999)
  expect(gh.write).not.toHaveBeenCalled()
  jest.advanceTimersByTime(1)
  await store.flush()
  expect(gh.write).toHaveBeenCalledTimes(1)
  expect(songScoreFromText(gh.files.a).timing.anchor).toBe(2)
})

test('two writers from the same base: the second is refused, the song is reloaded and nothing is overwritten', async () => {
  const files = { a: songScoreToText(score) }
  const one = setup(files), two = setup(files)
  await one.store.load('a'); await two.store.load('a')
  await one.store.replace('a', { ...score, xml: '<score-partwise>new</score-partwise>' })
  const newer = files.a
  two.store.queueTiming('a', withAnchor(score, 9))
  await two.store.flush()
  expect(files.a).toBe(newer)
  const last = two.status[two.status.length - 1]
  expect(last[0]).toBe('conflict')
  expect(last[1]).toBe(SONG_SCORE_CHANGED)
  expect(last[2].xml).toBe('<score-partwise>new</score-partwise>')
  expect(await two.store.load('a')).toEqual(songScoreFromText(newer))
  expect(two.storage.m.size).toBe(0)
  // After the reload the next change is based on the new file and goes through.
  await two.store.replace('a', withAnchor(songScoreFromText(newer), 3))
  expect(songScoreFromText(files.a).timing.anchor).toBe(3)
})

test('a save that changes nothing is a success', async () => {
  const { store, gh, status } = setup({ a: songScoreToText(score) })
  await store.load('a')
  await store.replace('a', score)
  expect(gh.write).toHaveBeenCalledTimes(1)
  expect(status.map(s => s[0])).toEqual(['saved'])
})

test('a pending change is kept on the device until it is saved', async () => {
  const { store, storage } = setup({ a: songScoreToText(score) })
  await store.load('a')
  store.queueTiming('a', withAnchor(score, 5))
  expect(storage.m.get('a').notation.timing.anchor).toBe(5)
  expect(storage.m.get('a').base).toBe(songScoreToText(score))
  await store.flush()
  expect(storage.m.size).toBe(0)
})

test('a kept change whose base still matches GitHub is saved when the song opens', async () => {
  const files = { a: songScoreToText(score) }
  const storage = memory()
  storage.set('a', { notation: withAnchor(score, 7), base: files.a })
  const { store, status } = setup(files, storage)
  const notation = await store.load('a')
  expect(notation.timing.anchor).toBe(7)
  await store.flush()
  await Promise.resolve()
  jest.useRealTimers(); await new Promise(r => setTimeout(r, 0))
  expect(songScoreFromText(files.a).timing.anchor).toBe(7)
  expect(status.map(s => s[0])).toContain('restored')
  expect(storage.m.size).toBe(0)
})

test('a kept change whose base is no longer the file is dropped with the notice', async () => {
  const files = { a: songScoreToText(withAnchor(score, 2)) }
  const storage = memory()
  storage.set('a', { notation: withAnchor(score, 7), base: songScoreToText(score) })
  const { store, status } = setup(files, storage)
  const notation = await store.load('a')
  expect(notation.timing.anchor).toBe(2)
  expect(files.a).toBe(songScoreToText(withAnchor(score, 2)))
  expect(status).toEqual([['conflict', SONG_SCORE_CHANGED, notation]])
  expect(storage.m.size).toBe(0)
})

test('a failed write is reported in plain words and the change stays kept', async () => {
  const status = [], storage = memory()
  const store = createSongScoreStore({ read: async () => ({ text: null }), write: async () => { throw new Error('Offline.') }, storage, onStatus: (k, t) => status.push([k, t]) })
  await store.load('a')
  await store.replace('a', score)
  expect(status).toEqual([['error', "Couldn't save the score. Offline."]])
  expect(storage.m.size).toBe(1)
})
