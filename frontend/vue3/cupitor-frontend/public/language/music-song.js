// A song in the music subject is a YouTube video whose study subtitle file
// (`<base>.music.srt`) holds its chord lines.

import { localSongBaseName, isLocalSongLink, localSongStemKey } from './local-song.js'

const _text = v => (v == null ? '' : String(v)).trim()

// Song details from a YouTube oEmbed reply; the video id stands in for
// anything the reply does not give.
export function songFromOembed(videoId, oembed) {
  const j = oembed || {}
  return {
    videoId,
    videoTitle: _text(j.title) || videoId,
    channel: _text(j.author_name) || videoId,
  }
}

// The capture a first save of chord lines pushes. No target language, so no
// translation file is written.
// `allowEmpty` makes the capture of a new song's empty chord track.
export async function chordCaptureDetail(song, lines, { allowEmpty = false } = {}) {
  if (!Array.isArray(lines) || (!lines.length && !allowEmpty)) throw new Error('No chord lines to save.')
  if (song.local) {
    return {
      videoId: song.videoId,
      videoTitle: song.videoTitle,
      channel: song.channel,
      source: 'local',
      sourceLang: 'music',
      baseName: await localSongBaseName(song.videoTitle),
      lines,
    }
  }
  return {
    videoId: song.videoId,
    videoTitle: song.videoTitle,
    channel: song.channel,
    videoUrl: 'https://www.youtube.com/watch?v=' + song.videoId,
    source: 'youtube',
    sourceLang: 'music',
    lines,
  }
}

// Songs in the library, for the Songs dialog and the main search box. A title
// matches when the query is anywhere in it, ignoring case and accents.
const fold = v => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// An index name is "channel || title || id"; the title is what people read.
export function songTitle(entry) {
  const name = String((entry && entry.name) || '')
  const parts = name.split('||').map(p => p.trim())
  return (parts.length >= 3 ? parts.slice(1, -1).join(' || ') : name) || (entry && entry.link) || ''
}

export function songMatches(title, query) {
  const q = fold(query).trim()
  return !q || fold(title).includes(q)
}

// The songs whose title matches, newest (last added) first.
export function filterSongs(entries, query) {
  return (entries || []).filter(e => e && e.link).slice().reverse().filter(e => songMatches(songTitle(e), query))
}

// Local links match by stem key (any letter case); other links exactly.
export function sameSongLink(a, b) {
  if (isLocalSongLink(a) && isLocalSongLink(b)) return localSongStemKey(a.slice('local:'.length)) === localSongStemKey(b.slice('local:'.length))
  return a === b
}

// The index without the user's own entry for this song; the other library's entries stay.
export function songIndexWithout(list, link) {
  // An entry that is not an object is kept as it is, not matched.
  return (list || []).filter(entry => !(entry && typeof entry === 'object' && !entry.readOnly && sameSongLink(entry.link, link)))
}
