// A local song is a music-subject song whose media is a file on this device.
// Pure helpers: identity (link, match key, base name) and the session file list.
import { nfc } from './net.js'
import { sanitizeFilenameSegment } from './subtitle-naming.js'

const PREFIX = 'local:'
const EXT = /\.(mp3|wav|mp4)$/i
export const LOCAL_SONG_TAG = 'On this device'

export const isLocalSongLink = link => typeof link === 'string' && link.startsWith(PREFIX)

// File name without .mp3/.wav/.mp4, in NFC.
export const localSongStem = fileName => nfc(String(fileName == null ? '' : fileName).replace(EXT, ''))

// Same song from a differently cased or differently extended file.
export const localSongStemKey = stem => nfc(String(stem == null ? '' : stem)).toLowerCase()

// Match key of a file name: its extension is stripped once.
export const localSongKey = fileName => localSongStemKey(localSongStem(fileName))

export const localSongLink = fileName => PREFIX + localSongStem(fileName)

async function hex8(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest).slice(0, 4), b => b.toString(16).padStart(2, '0')).join('')
}

// "On this device || <stem> || local-<hex8>": the hash keeps two songs whose
// stems sanitize alike apart, and is the same for any case of the stem.
export async function localSongBaseName(stem) {
  const key = localSongStemKey(stem)
  const safe = sanitizeFilenameSegment(nfc(stem), 60)
  return nfc([LOCAL_SONG_TAG, safe, 'local-' + (await hex8(key))].filter(Boolean).join(' || '))
}

const songOfStem = stem => ({ videoId: PREFIX + stem, videoTitle: stem, channel: LOCAL_SONG_TAG, local: true })

// From a real file name: its extension is stripped once.
export const songFromLocalFile = fileName => songOfStem(localSongStem(fileName))

// From a link: the link already holds the stem, which is never stripped again
// (a file Intro.wav.mp3 has the stem Intro.wav).
export const songFromLocalLink = link => songOfStem(nfc(String(link).slice(PREFIX.length)))

function findByStemKey(srts, key) {
  const hits = (srts || []).filter(e => e && isLocalSongLink(e.link) && localSongStemKey(e.link.slice(PREFIX.length)) === key)
  return hits.find(e => !e.readOnly) || hits[0] || null
}

// The index entry for a file, any case or extension. Own library wins.
export const findLocalSong = (srts, fileName) => findByStemKey(srts, localSongKey(fileName))

// The index entry for a song link, any case of its stem. Own library wins.
// The link holds the stem, which is never stripped like a file name.
export const findLocalSongByLink = (srts, link) =>
  isLocalSongLink(link) ? findByStemKey(srts, localSongStemKey(link.slice(PREFIX.length))) : null

// Files picked this session, by match key. A reload empties it.
export function createLocalFileList() {
  const files = new Map()
  return {
    add(list) {
      for (const f of list || []) if (f && EXT.test(f.name)) files.set(localSongKey(f.name), f)
    },
    fileFor(link) {
      return (isLocalSongLink(link) && files.get(localSongStemKey(link.slice(PREFIX.length)))) || null
    },
    clear() { files.clear() },
  }
}
