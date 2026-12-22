import { parseMediaUrl, youtubeStartSeconds } from './recordings-merge.js'
import { spotifyClipSegments } from './spotify-clips.js'
import { mediaFileType } from './media-file.js'

export function clipFallbackSeconds(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.min(600, n) : 20
}

function seconds(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  const text = String(value).trim()
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text)
  if (/^\d+(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(text)) {
    return text.split(':').reduce((n, part) => n * 60 + Number(part), 0)
  }
  return null
}

// A start and an end (seconds) that make a clip.
export function hasClipTimes(item) {
  const start = Number(item && item.startTimestamp != null ? item.startTimestamp : 0), end = Number(item && item.endTimestamp)
  return Number.isFinite(start) && start >= 0 && Number.isFinite(end) && end > start
}

// 'audio' or 'video' for a card that plays a media file on the web as a clip
// (an AI-made card: kind "file", an http(s) link and a start and end); '' for
// any other card, so a file link without times behaves like any web link.
export function fileClipType(item) {
  if (!item || item.mediaKind !== 'file' || !/^https?:\/\//i.test(item.mediaUrl || '') || !hasClipTimes(item)) return ''
  return item.mediaFileType === 'video' ? 'video' : item.mediaFileType === 'audio' ? 'audio' : (mediaFileType(item.mediaUrl) || 'audio')
}

// A clip of a local song: it plays from the session's file, never on YouTube.
// Only the stored kind counts; the card's writer decided it from the subject.
export function isLocalClip(item) {
  return !!item && item.mediaKind === 'local'
}

function youtubeStart(item) {
  if (!item || isLocalClip(item)) return null
  const media = parseMediaUrl(item.mediaUrl)
  const manualId = item.mediaVideoId || (media?.kind === 'youtube' ? media.id : null)
  const id = manualId || (!item.manual && String(item.source || 'youtube').toLowerCase() === 'youtube' ? item.id : null)
  if (!id) return null
  const start = seconds(item.startTimestamp ?? item.timeStart) ?? youtubeStartSeconds(item.mediaUrl)
  return { id, timeStart: start }
}

// No inferred values are written back to the card. Timestamps in a different
// video (or before this clip) cannot be used as an end in this video's clock.
export function youtubeClipForItem(item, queue = [], index = queue.indexOf(item), fallback = 20) {
  const video = youtubeStart(item)
  if (!video) return null
  let urlEnd = null
  try { urlEnd = new URL(item.mediaUrl).searchParams.get('end') } catch (_) {}
  let end = seconds(item.endTimestamp ?? item.timeEnd ?? urlEnd)
  const duration = seconds(item.duration ?? item.durationSeconds)
  if (!(end > video.timeStart) && duration > 0) end = video.timeStart + duration
  if (!(end > video.timeStart) && Array.isArray(item.captionEnds)) {
    const ends = item.captionEnds.map(seconds).filter(n => n > video.timeStart)
    if (ends.length) end = Math.max(...ends)
  }
  if (end > video.timeStart) return { ...video, timeEnd: end, inferredEnd: false }
  end = video.timeStart + clipFallbackSeconds(fallback)
  if (index >= 0) {
    for (let i = index + 1; i < queue.length; i++) {
      if (queue[i]?.enabled === false) continue
      const next = youtubeStart(queue[i])
      if (next?.id === video.id && next.timeStart > video.timeStart) {
        end = Math.min(end, next.timeStart)
        break
      }
    }
  }
  return { ...video, timeEnd: end, inferredEnd: true }
}

// A preference chooses between sources only when both are present. A card
// with just one source keeps playing that source under every preference.
// `localClip` is the caller's answer: whether this card is a local song's clip here.
export function manualPlaybackPlan(item, preference = 'both', { localClip = false } = {}) {
  const hasLinked = !!youtubeStart(item) || spotifyClipSegments(item).length > 0 || localClip
  const hasRecordings = [item?.sourceAudioUrl, item?.targetAudioUrl, item?.mediaUrl]
    .some(url => typeof url === 'string' && url.startsWith('file://'))
  const hasBoth = hasLinked && hasRecordings
  return { hasBoth,
    linked: hasLinked && (!hasBoth || preference !== 'recordings'),
    recordings: hasRecordings && (!hasBoth || preference !== 'linked') }
}
