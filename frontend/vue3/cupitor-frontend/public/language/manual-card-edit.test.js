import { editManualCard } from './manual-card-edit.js'

test('given music, a local song link keeps the card a local clip', () => {
  const it = { manual: true, source: 'C', mediaUrl: 'https://youtu.be/testVideo01', mediaKind: 'youtube', mediaVideoId: 'testVideo01' }
  editManualCard(it, { mediaUrl: 'local:Moon River - practice' }, { localSongs: true })
  expect(it).toMatchObject({ mediaUrl: 'local:Moon River - practice', mediaKind: 'local', mediaVideoId: 'local:Moon River - practice' })
  editManualCard(it, { mediaUrl: 'https://example.com/page' })
  expect(it.mediaKind).toBe('link')
  expect(it.mediaVideoId).toBeUndefined()
})

test('given a speech subject, a local: link is stored as a plain link', () => {
  const it = { manual: true, source: 'S', mediaUrl: 'https://youtu.be/testVideo01', mediaKind: 'youtube', mediaVideoId: 'testVideo01' }
  editManualCard(it, { mediaUrl: 'local:lesson.wav' })
  expect(it).toMatchObject({ mediaUrl: 'local:lesson.wav', mediaKind: 'link' })
  expect(it.mediaVideoId).toBeUndefined()
  editManualCard(it, { mediaUrl: 'local:lesson.wav' }, { localSongs: false })
  expect(it.mediaKind).toBe('link')
})

describe('a card that plays a media file on the web', () => {
  const file = (over = {}) => ({ manual: true, source: 'Q', mediaUrl: 'https://example.org/talk.mp3', mediaKind: 'file', mediaFileType: 'audio',
    startTimestamp: 2, endTimestamp: 4, ...over })
  test('keeps its kind and type when the same link is saved again', () => {
    const it = file()
    editManualCard(it, { mediaUrl: 'https://example.org/talk.mp3' })
    expect(it).toMatchObject({ mediaKind: 'file', mediaFileType: 'audio', mediaUrl: 'https://example.org/talk.mp3' })
    const probed = file({ mediaUrl: 'https://example.org/stream', mediaFileType: 'video' })
    editManualCard(probed, { mediaUrl: 'https://example.org/stream' })
    expect(probed).toMatchObject({ mediaKind: 'file', mediaFileType: 'video' })
  })
  test('is re-detected by extension when the link changes to another media file, and is a plain link otherwise', () => {
    const it = file()
    editManualCard(it, { mediaUrl: 'https://example.org/clip.mp4' })
    expect(it).toMatchObject({ mediaKind: 'file', mediaFileType: 'video', mediaUrl: 'https://example.org/clip.mp4' })
    editManualCard(it, { mediaUrl: 'https://example.org/page' })
    expect(it.mediaKind).toBe('link')
    expect(it).not.toHaveProperty('mediaFileType')
    const another = file()
    editManualCard(another, { mediaUrl: 'https://youtu.be/testVideo01' })
    expect(another).toMatchObject({ mediaKind: 'youtube' })
    expect(another).not.toHaveProperty('mediaFileType')
  })
  test('without its clip times becomes a plain link when edited', () => {
    const it = file({ startTimestamp: undefined, endTimestamp: undefined })
    editManualCard(it, { mediaUrl: 'https://example.org/talk.mp3' })
    expect(it.mediaKind).toBe('link')
  })
  test('a hand-made card with an audio link stays a plain link through an edit', () => {
    const it = { manual: true, source: 'Q', mediaUrl: 'https://example.org/talk.mp3', mediaKind: 'link' }
    editManualCard(it, { mediaUrl: 'https://example.org/talk.mp3' })
    expect(it).toMatchObject({ mediaKind: 'link' })
    expect(it).not.toHaveProperty('mediaFileType')
  })
})

describe('the subtitle lines stored on a card', () => {
  const lined = () => ({ manual: true, source: 'Q', mediaUrl: 'https://youtu.be/testVideo01', mediaKind: 'youtube', mediaVideoId: 'testVideo01',
    clipLines: [{ start: 1, end: 2, text: 'Hej' }], clipLinesLanguage: 'sv-SE' })
  test('given a new media link, when the card is saved, then its lines go', () => {
    const it = lined()
    editManualCard(it, { mediaUrl: 'https://youtu.be/otherVideo2' })
    expect(it).not.toHaveProperty('clipLines')
    expect(it).not.toHaveProperty('clipLinesLanguage')
  })
  test('given the same link or only text changes, then the lines stay', () => {
    const it = lined()
    editManualCard(it, { mediaUrl: 'https://youtu.be/testVideo01', source: 'New' })
    editManualCard(it, { target: 'Answer' })
    expect(it.clipLines).toEqual([{ start: 1, end: 2, text: 'Hej' }])
  })
})
