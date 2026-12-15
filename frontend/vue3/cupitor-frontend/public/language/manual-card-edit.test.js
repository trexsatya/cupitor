import { editManualCard } from './manual-card-edit.js'

test('a local song link keeps the card a local clip', () => {
  const it = { manual: true, source: 'C', mediaUrl: 'https://youtu.be/testVideo01', mediaKind: 'youtube', mediaVideoId: 'testVideo01' }
  editManualCard(it, { mediaUrl: 'local:Moon River - practice' })
  expect(it).toMatchObject({ mediaUrl: 'local:Moon River - practice', mediaKind: 'local', mediaVideoId: 'local:Moon River - practice' })
  editManualCard(it, { mediaUrl: 'https://example.com/page' })
  expect(it.mediaKind).toBe('link')
  expect(it.mediaVideoId).toBeUndefined()
})
