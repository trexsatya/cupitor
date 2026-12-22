import { youtubeClipForItem, manualPlaybackPlan, clipFallbackSeconds, isLocalClip, fileClipType } from './card-playback.js'

const yt = (start, extra = {}, id = 'testVideo01') => ({ manual: true, id: 'card-' + start,
  mediaUrl: `https://youtu.be/${id}?t=${start}`, ...extra })

test('infers the earlier of the next same-video start and the configured length without mutating cards', () => {
  const queue = [yt(60), { manual: true, source: 'Text' }, yt(4, {}, 'testVideo02'), yt(72), yt(105)]
  const saved = JSON.stringify(queue)
  expect(youtubeClipForItem(queue[0], queue, 0)).toMatchObject({ timeStart: 60, timeEnd: 72, inferredEnd: true })
  expect(youtubeClipForItem(queue[0], queue, 0, 5).timeEnd).toBe(65)
  expect(youtubeClipForItem(queue[3], queue, 3).timeEnd).toBe(92)
  expect(youtubeClipForItem(queue[4], queue, 4).timeEnd).toBe(125)
  expect(JSON.stringify(queue)).toBe(saved)
})

test('keeps explicit ends/durations and ignores disabled, earlier and different-video starts', () => {
  const queue = [yt(60), yt(61, { enabled: false }), yt(40), yt(65, {}, 'testVideo02')]
  expect(youtubeClipForItem(queue[0], queue, 0).timeEnd).toBe(80)
  expect(youtubeClipForItem(yt(60, { endTimestamp: '1:47' }), queue).timeEnd).toBe(107)
  expect(youtubeClipForItem(yt(60, { duration: 9 })).timeEnd).toBe(69)
  expect(youtubeClipForItem(yt(60, { endTimestamp: 50 })).timeEnd).toBe(80)
  expect(youtubeClipForItem({ id: 'testVideo01', source: 'YouTube', timeStart: 5 }, [], -1, 12).timeEnd).toBe(17)
  expect(clipFallbackSeconds('')).toBe(20)
  expect(clipFallbackSeconds(-1)).toBe(20)
  expect(clipFallbackSeconds('12')).toBe(12)
})

test('chooses linked media, recordings, or both; single-source cards remain playable', () => {
  const both = yt(60, { sourceAudioUrl: 'file:///source.wav' })
  expect(manualPlaybackPlan(both, 'linked')).toEqual({ hasBoth: true, linked: true, recordings: false })
  expect(manualPlaybackPlan(both, 'recordings')).toEqual({ hasBoth: true, linked: false, recordings: true })
  expect(manualPlaybackPlan(both, 'both')).toEqual({ hasBoth: true, linked: true, recordings: true })
  expect(manualPlaybackPlan(yt(60), 'recordings').linked).toBe(true)
  expect(manualPlaybackPlan({ manual: true, sourceAudioUrl: 'file:///source.wav' }, 'linked').recordings).toBe(true)
  const spotify = { manual: true, mediaUrl: 'https://open.spotify.com/episode/317TI86OHwkAxLtwi1VnXN',
    captionUrl: 'https://open.spotify.com/episode/317TI86OHwkAxLtwi1VnXN', captionStarts: [10], captionEnds: [15], targetAudioUrl: 'file:///target.wav' }
  expect(manualPlaybackPlan(spotify, 'recordings')).toEqual({ hasBoth: true, linked: false, recordings: true })
})

test('a local clip is linked media but never a YouTube clip', () => {
  const local = { manual: true, mediaUrl: 'local:Moon River - practice', mediaKind: 'local',
    mediaVideoId: 'local:Moon River - practice', startTimestamp: 1, endTimestamp: 3 }
  expect(youtubeClipForItem(local, [local], 0)).toBeNull()
  expect(manualPlaybackPlan(local, 'both', { localClip: true })).toEqual({ hasBoth: false, linked: true, recordings: false })
  expect(manualPlaybackPlan({ ...local, sourceAudioUrl: 'file:///s.wav' }, 'recordings', { localClip: true })).toEqual({ hasBoth: true, linked: false, recordings: true })
  // A later YouTube clip of another song does not end at a local clip's start.
  const yt = { manual: true, mediaUrl: 'https://youtu.be/testVideo01', mediaKind: 'youtube', mediaVideoId: 'testVideo01', startTimestamp: 0 }
  expect(youtubeClipForItem(yt, [yt, local], 0, 20).timeEnd).toBe(20)
})

test('given music, isLocalClip reads only the stored kind', () => {
  expect(isLocalClip({ manual: true, mediaUrl: 'local:x', mediaKind: 'local', mediaVideoId: 'local:x' })).toBe(true)
  expect(isLocalClip({ manual: true, mediaUrl: 'local:x' })).toBe(false)
})

test('given a speech subject, a typed local: link card is neither a local clip nor linked', () => {
  const card = { manual: true, source: 'S', mediaUrl: 'local:lesson.wav', mediaKind: 'link' }
  expect(isLocalClip(card)).toBe(false)
  expect(manualPlaybackPlan(card, 'both')).toEqual({ hasBoth: false, linked: false, recordings: false })
})

test('manualPlaybackPlan takes the local clip answer from its caller', () => {
  const local = { manual: true, mediaUrl: 'local:x', mediaKind: 'local', mediaVideoId: 'local:x' }
  expect(manualPlaybackPlan(local, 'both').linked).toBe(false)
  expect(manualPlaybackPlan(local, 'both', { localClip: true }).linked).toBe(true)
})

describe('fileClipType', () => {
  const card = (over = {}) => ({ manual: true, mediaUrl: 'https://example.org/talk.wav', mediaKind: 'file', mediaFileType: 'audio', startTimestamp: 2, endTimestamp: 4, ...over })
  test('is the card media type when it has a media file link and clip times', () => {
    expect(fileClipType(card())).toBe('audio')
    expect(fileClipType(card({ mediaFileType: 'video' }))).toBe('video')
    expect(fileClipType(card({ mediaFileType: undefined, mediaUrl: 'https://example.org/a.webm' }))).toBe('video')
    expect(fileClipType(card({ mediaFileType: undefined, mediaUrl: 'https://example.org/stream' }))).toBe('audio')
  })
  test('is empty, so the card behaves as a link, without valid times, a media-file kind or a web link', () => {
    for (const over of [{ endTimestamp: undefined }, { startTimestamp: 5 }, { endTimestamp: 2 }, { startTimestamp: -1 }, { mediaKind: 'link' }, { mediaUrl: 'file:///a.wav' }]) {
      expect(fileClipType(card(over))).toBe('')
    }
    expect(fileClipType(null)).toBe('')
    expect(fileClipType(card({ startTimestamp: undefined }))).toBe('audio')
  })
})
