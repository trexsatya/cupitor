/** @jest-environment node */
import { webcrypto } from 'crypto'
import {
  isLocalSongLink, localSongStem, localSongKey, localSongLink, localSongBaseName,
  songFromLocalFile, songFromLocalLink, findLocalSong, findLocalSongByLink, createLocalFileList, localSongStemKey,
} from './local-song.js'

beforeAll(() => { Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true }) })

describe('local song identity', () => {
  test('key ignores case and extension', () => {
    expect(localSongKey('Moon River.MP3')).toBe(localSongKey('moon river.wav'))
  })
  test('link is local: plus the stem', () => {
    expect(localSongLink('Moon River.mp3')).toBe('local:Moon River')
    expect(isLocalSongLink('local:x')).toBe(true)
    expect(isLocalSongLink('abcdefghijk')).toBe(false)
    expect(isLocalSongLink(null)).toBe(false)
  })
  test('stem is NFC and only known extensions are stripped', () => {
    expect(localSongKey('Höns.mp3')).toBe(localSongKey('Höns.mp4'))
    expect(localSongStem('Höns.mp3')).toBe('Höns')
    expect(localSongStem('a.b.mp3')).toBe('a.b')
    expect(localSongStem('a.txt')).toBe('a.txt')
  })
  test('base name is tag || stem || hash and case-independent in its hash', async () => {
    const a = await localSongBaseName('Moon River')
    expect(a).toMatch(/^On this device \|\| Moon River \|\| local-[0-9a-f]{8}$/)
    const b = await localSongBaseName('moon river')
    expect(b.split(' || ')[2]).toBe(a.split(' || ')[2])
  })
  test('base name has no reserved characters in the stem', async () => {
    const base = await localSongBaseName('a/b:c*d?e"f<g>h|i')
    expect(base.split(' || ')[1]).not.toMatch(/[/:*?"<>|]/)
  })
  test('empty stem falls back to the hash only', async () => {
    expect(await localSongBaseName('???')).toMatch(/^On this device \|\| _ \|\| local-[0-9a-f]{8}$|^On this device \|\| local-[0-9a-f]{8}$/)
  })
  test('songFromLocalFile', () => {
    expect(songFromLocalFile('Moon River.mp3')).toEqual({
      videoId: 'local:Moon River', videoTitle: 'Moon River', channel: 'On this device', local: true })
  })
})

describe('findLocalSong', () => {
  test('own library wins over the other library', () => {
    const srts = [{ link: 'local:Moon River', name: 'x', readOnly: true }, { link: 'local:moon river', name: 'y' }]
    expect(findLocalSong(srts, 'MOON RIVER.wav').name).toBe('y')
  })
  test('falls back to the other library, ignores youtube and misses', () => {
    const srts = [{ link: 'abcdefghijk', name: 'z' }, { link: 'local:A', name: 'r', readOnly: true }]
    expect(findLocalSong(srts, 'a.mp3').name).toBe('r')
    expect(findLocalSong(srts, 'b.mp3')).toBeNull()
    expect(findLocalSong(null, 'b.mp3')).toBeNull()
  })
})

describe('findLocalSongByLink', () => {
  test('matches a link by its stem key, own library first', () => {
    const srts = [{ link: 'local:Moon River', name: 'x', readOnly: true }, { link: 'local:MOON RIVER', name: 'y' }, { link: 'moonriver01', name: 'yt' }]
    expect(findLocalSongByLink(srts, 'local:moon river').name).toBe('y')
    expect(findLocalSongByLink([srts[0]], 'local:moon river').name).toBe('x')
  })
  test('a link stem is never stripped like a file name', () => {
    const srts = [{ link: 'local:Intro', name: 'intro' }, { link: 'local:intro.WAV', name: 'intro-wav' }]
    expect(findLocalSongByLink(srts, 'local:Intro.wav').name).toBe('intro-wav')
    expect(findLocalSongByLink([srts[0]], 'local:Intro.wav')).toBeNull()
  })
  test('misses, non-local links and empty lists give null', () => {
    expect(findLocalSongByLink([{ link: 'local:A', name: 'a' }], 'local:B')).toBeNull()
    expect(findLocalSongByLink([{ link: 'abcdefghijk', name: 'z' }], 'abcdefghijk')).toBeNull()
    expect(findLocalSongByLink(null, 'local:A')).toBeNull()
  })
})

describe('createLocalFileList', () => {
  const f = name => ({ name })
  test('keeps media files only and replaces by key', () => {
    const list = createLocalFileList()
    const mp3 = f('a.mp3')
    list.add([mp3, f('a.srt')])
    expect(list.fileFor('local:A')).toBe(mp3)
    expect(list.fileFor('local:other')).toBeNull()
    const wav = f('A.wav')
    list.add([wav])
    expect(list.fileFor('local:A')).toBe(wav)
    list.clear()
    expect(list.fileFor('local:A')).toBeNull()
  })
})

describe('a stem that ends like an extension', () => {
  test('Song.wav.mp3 matches its own link, entry and base name', async () => {
    const link = localSongLink('Song.wav.mp3')
    expect(link).toBe('local:Song.wav')
    const list = createLocalFileList()
    const file = { name: 'Song.wav.mp3' }
    const other = { name: 'Song.wav' }
    list.add([file])
    expect(list.fileFor(link)).toBe(file)
    list.add([other])
    expect(list.fileFor(link)).toBe(file)
    expect(list.fileFor('local:Song')).toBe(other)
    expect(findLocalSong([{ link, name: 'own' }, { link: 'local:Song', name: 'plain' }], 'Song.wav.mp3').name).toBe('own')
    const base = await localSongBaseName('Song.wav')
    expect(base).toMatch(/^On this device \|\| Song\.wav \|\| local-[0-9a-f]{8}$/)
    expect(base).not.toBe(await localSongBaseName('Song'))
    expect(localSongStemKey('Song.WAV')).toBe('song.wav')
  })
})

describe('a song rebuilt from its link keeps the stem', () => {
  test('a file named Intro.wav.mp3 has the stem Intro.wav; a link is never stripped again', () => {
    const song = songFromLocalFile('Intro.wav.mp3')
    expect(song.videoId).toBe('local:Intro.wav')
    expect(songFromLocalLink(song.videoId)).toEqual(song)
    expect(songFromLocalLink('local:Intro.wav')).toEqual({ videoId: 'local:Intro.wav', videoTitle: 'Intro.wav', channel: 'On this device', local: true })
  })
})
