import { mediaFileType, probeMediaFile } from './media-file.js'

test('a link is an audio or video file by its extension, whatever its query', () => {
  for (const ext of ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac']) expect(mediaFileType(`https://example.org/a/talk.${ext}`)).toBe('audio')
  for (const ext of ['mp4', 'm4v', 'webm', 'mov']) expect(mediaFileType(`https://example.org/a/talk.${ext}`)).toBe('video')
  expect(mediaFileType('https://example.org/a/Talk.MP3?token=1#t=5')).toBe('audio')
  expect(mediaFileType('http://example.org/talk.webm')).toBe('video')
})

test('other links, other schemes and an extension only in the query are not media files', () => {
  for (const link of ['https://example.org/talk', 'https://example.org/page.html', 'https://example.org/?file=a.mp3', 'file:///a.mp3',
    'javascript:alert(1)', 'a.mp3', '', null, 'https://example.org/mp3', 'https://example.org/a.mp3/']) expect(mediaFileType(link)).toBe('')
})

describe('probeMediaFile', () => {
  const events = {}
  beforeEach(() => {
    jest.useFakeTimers()
    document.body.innerHTML = ''
    for (const key of Object.keys(events)) delete events[key]
    jest.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  })
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks() })
  const element = () => document.querySelector('video')
  test('says video when the file has a picture, audio when it has none', async () => {
    const video = probeMediaFile('https://example.org/stream')
    Object.defineProperty(element(), 'videoWidth', { value: 320 })
    element().dispatchEvent(new Event('loadedmetadata'))
    expect(await video).toBe('video')
    const audio = probeMediaFile('https://example.org/stream')
    element().dispatchEvent(new Event('loadedmetadata'))
    expect(await audio).toBe('audio')
    expect(document.querySelector('video')).toBeNull()
  })
  test('says nothing when it fails to load or takes too long', async () => {
    const failed = probeMediaFile('https://example.org/page')
    element().dispatchEvent(new Event('error'))
    expect(await failed).toBe('')
    const slow = probeMediaFile('https://example.org/page', { timeoutMs: 1000 })
    jest.advanceTimersByTime(1000)
    expect(await slow).toBe('')
    expect(await probeMediaFile('file:///a')).toBe('')
  })
})
