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

test('given a patch with gapAfter, the card stores, clears or keeps it', () => {
  const it = { manual: true, source: 'A' }
  editManualCard(it, { gapAfter: 7 })
  expect(it.gapAfter).toBe(7)
  editManualCard(it, { gapAfter: 900 })
  expect(it.gapAfter).toBe(600)
  editManualCard(it, { gapAfter: 0 })
  expect(it.gapAfter).toBe(0)
  editManualCard(it, { source: 'B' })
  expect(it.gapAfter).toBe(0)
  editManualCard(it, { gapAfter: null })
  expect('gapAfter' in it).toBe(false)
})
