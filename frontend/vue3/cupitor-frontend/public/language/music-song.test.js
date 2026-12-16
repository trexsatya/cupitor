/** @jest-environment node */
import { webcrypto } from 'crypto'
import { songFromOembed, chordCaptureDetail, songIndexWithout, sameSongLink } from './music-song.js'
import { songFromLocalFile, localSongBaseName } from './local-song.js'

beforeAll(() => { Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true }) })

describe('songFromOembed', () => {
  test('reads title and channel', () => {
    expect(songFromOembed('abcdefghijk', { title: ' Song ', author_name: ' Band ' }))
      .toEqual({ videoId: 'abcdefghijk', videoTitle: 'Song', channel: 'Band' })
  })
  test('falls back to the video id for missing fields', () => {
    expect(songFromOembed('abcdefghijk', null)).toEqual({ videoId: 'abcdefghijk', videoTitle: 'abcdefghijk', channel: 'abcdefghijk' })
    expect(songFromOembed('abcdefghijk', { title: '', author_name: 5 }))
      .toEqual({ videoId: 'abcdefghijk', videoTitle: 'abcdefghijk', channel: '5' })
  })
})

describe('chordCaptureDetail', () => {
  const song = { videoId: 'abcdefghijk', videoTitle: 'Song', channel: 'Band' }
  const lines = [{ start: 1, end: 2, text: 'Am' }]
  test('builds a music-only capture', async () => {
    const d = await chordCaptureDetail(song, lines)
    expect(d).toEqual({ videoId: 'abcdefghijk', videoTitle: 'Song', channel: 'Band',
      videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk', source: 'youtube', sourceLang: 'music', lines })
    expect('targetLang' in d).toBe(false)
  })
  test('throws when there are no lines', async () => {
    await expect(chordCaptureDetail(song, [])).rejects.toThrow()
    await expect(chordCaptureDetail(song, null)).rejects.toThrow()
    expect((await chordCaptureDetail(song, [], { allowEmpty: true })).lines).toEqual([])
  })
  test('a local song has source local, no videoUrl and its own base name', async () => {
    const local = songFromLocalFile('Moon River.mp3')
    const d = await chordCaptureDetail(local, lines)
    expect(d.source).toBe('local')
    expect('videoUrl' in d).toBe(false)
    expect(d.videoId).toBe('local:Moon River')
    expect(d.sourceLang).toBe('music')
    expect(d.baseName).toBe(await localSongBaseName('Moon River'))
  })
  test('a YouTube song has no baseName', async () => {
    expect('baseName' in (await chordCaptureDetail(song, lines))).toBe(false)
  })
})

describe('songIndexWithout', () => {
  test('removes the YouTube song and keeps the rest', () => {
    const list = [{ link: 'a', name: 'A' }, { link: 'b', name: 'B' }]
    expect(songIndexWithout(list, 'a')).toEqual([{ link: 'b', name: 'B' }])
    expect(list).toHaveLength(2)
  })
  test('skips entries that are not objects instead of failing', () => {
    const list = [null, 'x', { link: 'a' }, { link: 'b' }]
    expect(songIndexWithout(list, 'a')).toEqual([null, 'x', { link: 'b' }])
  })
  test("keeps the other library's entry with the same link", () => {
    const list = [{ link: 'a', readOnly: true }, { link: 'a', readOnly: false }]
    expect(songIndexWithout(list, 'a')).toEqual([{ link: 'a', readOnly: true }])
  })
  test('a local song matches its entry in any letter case', () => {
    expect(songIndexWithout([{ link: 'local:Moon River' }], 'local:moon river')).toEqual([])
  })
})
test('sameSongLink', () => {
  expect(sameSongLink('local:Moon River', 'local:MOON RIVER')).toBe(true)
  expect(sameSongLink('abc', 'ABC')).toBe(false)
  expect(sameSongLink('local:x', 'x')).toBe(false)
})
