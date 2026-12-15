// A song in the music subject is a YouTube video whose study subtitle file
// (`<base>.music.srt`) holds its chord lines.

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
export function chordCaptureDetail(song, lines) {
  if (!Array.isArray(lines) || !lines.length) throw new Error('No chord lines to save.')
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
