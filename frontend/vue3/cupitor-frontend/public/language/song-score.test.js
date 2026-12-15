import { createSongScoreStore, songScoreToText, songScoreFromText, SONG_SCORE_DELAY_MS } from './song-score'

const score = { source: { kind: 'file', name: 'a.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }
function setup() {
  jest.useFakeTimers()
  const writes = []
  const read = jest.fn(async () => null)
  const write = jest.fn(async (link, n) => { writes.push([link, JSON.parse(JSON.stringify(n))]); return true })
  const status = []
  const store = createSongScoreStore({ read, write, onStatus: (k, t) => status.push([k, t]) })
  return { store, writes, read, write, status }
}
afterEach(() => jest.useRealTimers())

test('the file text round-trips and refuses things that are not scores', () => {
  expect(songScoreFromText(songScoreToText(score))).toEqual(score)
  expect(songScoreFromText('not json')).toBe(null)
  expect(songScoreFromText('{"xml":""}')).toBe(null)
  expect(songScoreFromText('[]')).toBe(null)
})

test('a song is read once', async () => {
  const { store, read } = setup()
  await store.load('a'); await store.load('a')
  expect(read).toHaveBeenCalledTimes(1)
})

test('a new score is written at once and replaces the pending timing', async () => {
  const { store, writes, status } = setup()
  store.queueTiming('a', { ...score, timing: { anchor: 2 } })
  await store.replace('a', score)
  expect(writes).toEqual([['a', score]])
  jest.advanceTimersByTime(SONG_SCORE_DELAY_MS * 2)
  await Promise.resolve()
  expect(writes).toHaveLength(1)
  expect(status).toEqual([['saved', 'Saved score']])
  expect(await store.load('a')).toBe(score)
})

test('timing changes wait 5 s after the last change, and only the last is written', async () => {
  const { store, writes } = setup()
  store.queueTiming('a', { ...score, timing: { anchor: 1 } })
  jest.advanceTimersByTime(4000)
  store.queueTiming('a', { ...score, timing: { anchor: 2 } })
  jest.advanceTimersByTime(4999)
  expect(writes).toHaveLength(0)
  jest.advanceTimersByTime(1)
  await store.flush()
  expect(writes.map(w => w[1].timing.anchor)).toEqual([2])
})

test('flush writes pending timing at once, and nothing when none is pending', async () => {
  const { store, writes } = setup()
  await store.flush()
  expect(writes).toHaveLength(0)
  store.queueTiming('a', score)
  await store.flush()
  expect(writes).toHaveLength(1)
  jest.advanceTimersByTime(10000)
  expect(writes).toHaveLength(1)
})

test('a change for another song flushes the first song first', async () => {
  const { store, writes } = setup()
  store.queueTiming('a', score)
  store.queueTiming('b', score)
  await store.flush()
  expect(writes.map(w => w[0])).toEqual(['a', 'b'])
})

test('a failed write is reported in plain words', async () => {
  const status = []
  const store = createSongScoreStore({ read: async () => null, write: async () => { throw new Error('Offline.') }, onStatus: (k, t) => status.push([k, t]) })
  await store.replace('a', score)
  expect(status).toEqual([['error', "Couldn't save the score. Offline."]])
  const none = createSongScoreStore({ read: async () => null, write: async () => false, onStatus: (k, t) => status.push([k, t]) })
  await none.replace('a', score)
  expect(status[1][0]).toBe('error')
})
