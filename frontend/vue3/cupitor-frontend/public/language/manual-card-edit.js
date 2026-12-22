// Editing one manual card in place: its text, media link, caption provenance
// and Spotify ranges. The card editor and AI exchange both edit cards through
// this, so a card keeps the same invariants whichever way it was changed.
import { spotifyClipSegments } from './spotify-clips.js'
import { parseMediaUrl } from './recordings-merge.js'
import { hasClipTimes } from './card-playback.js'
import { mediaFileType } from './media-file.js'
import { captionFieldOf } from './caption-capture.js'

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)

// `patch` holds only the fields to change: source, target, mediaUrl and
// captionField. Text is trimmed. `localSongs` says whether the subject has
// local songs; only then does a `local:` link make the card a local clip.
export function editManualCard(it, patch, { localSongs = false } = {}) {
  // Keep linked playback independent of caption-to-text row attribution.
  // Correcting text or swapping faces must not turn a Spotify clip into a
  // text-only card when the provenance below is invalidated.
  const spotifyBefore = spotifyClipSegments(it)
  // Caption provenance pairs `captionStarts` with the rows of ONE face by
  // position. Editing that face breaks the pairing, and stale starts would
  // make the caption de-dupe skip lines the card no longer holds — so drop
  // them and let a future capture re-add rather than silently lose.
  const capField = captionFieldOf(it)
  ;['source', 'target'].forEach(k => {
    if (!has(patch, k)) return
    const next = String(patch[k] || '').trim()
    if (k === capField && next !== it[k]) {
      delete it.captionStarts
      delete it.captionEnds
      delete it.captionRows
    }
    if (next !== it[k] && Array.isArray(it.captionBlocks)) {
      it.captionBlocks = it.captionBlocks.filter(b => b && b.field !== k)
    }
    it[k] = next
  })
  if (has(patch, 'mediaUrl')) {
    // An AI-made card plays its link as a media file: it stays one while the link is a direct media file and the card has its clip times.
    const urlBefore = it.mediaUrl
    const fileBefore = it.mediaKind === 'file' ? { url: it.mediaUrl, type: it.mediaFileType } : null
    const m = parseMediaUrl(patch.mediaUrl, { localSongs })
    if (m) { it.mediaUrl = m.url; it.mediaKind = m.kind; if (m.kind === 'youtube') it.mediaVideoId = m.id; else if (m.kind === 'local') it.mediaVideoId = m.link; else delete it.mediaVideoId }
    else   { delete it.mediaUrl; delete it.mediaKind; delete it.mediaVideoId }
    delete it.mediaFileType
    // The stored subtitle lines belong to the media of the link they came from.
    if (it.mediaUrl !== urlBefore) { delete it.clipLines; delete it.clipLinesLanguage }
    if (fileBefore && m && m.kind === 'link' && hasClipTimes(it)) {
      const type = m.url === fileBefore.url && fileBefore.type ? fileBefore.type : mediaFileType(m.url)
      if (type) { it.mediaKind = 'file'; it.mediaFileType = type }
    }
  }
  if (spotifyBefore.length || Array.isArray(it.spotifyClipRanges)) {
    const media = parseMediaUrl(has(patch, 'mediaUrl') ? patch.mediaUrl : (it.mediaUrl || it.captionUrl))
    const ranges = media?.kind === 'spotify' ? spotifyBefore.filter(segment => segment.id === media.id) : []
    if (ranges.length) it.spotifyClipRanges = ranges.map(({url, start, end}) => ({url, start, end}))
    else delete it.spotifyClipRanges
  }
  // Which face the caption rows live in. Only a swap sends this, and it is
  // applied after the text edits above so their drop-detection still reads
  // the face the rows were in when the edit started.
  if (has(patch, 'captionField')) {
    it.captionField = patch.captionField === 'target' ? 'target' : 'source'
  }
}
