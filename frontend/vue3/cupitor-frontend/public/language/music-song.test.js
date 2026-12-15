import { songFromOembed, chordCaptureDetail } from './music-song.js'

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
  test('builds a music-only capture', () => {
    const d = chordCaptureDetail(song, lines)
    expect(d).toEqual({ videoId: 'abcdefghijk', videoTitle: 'Song', channel: 'Band',
      videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk', source: 'youtube', sourceLang: 'music', lines })
    expect('targetLang' in d).toBe(false)
  })
  test('throws when there are no lines', () => {
    expect(() => chordCaptureDetail(song, [])).toThrow()
    expect(() => chordCaptureDetail(song, null)).toThrow()
  })
})
