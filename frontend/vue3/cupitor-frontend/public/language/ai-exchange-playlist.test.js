import { playlistEntries, exportPlaylist, reviewPlaylistPaste, isEditablePlaylist } from './ai-exchange-playlist.js'
import { findExchange } from './ai-exchange.js'

const card = (id, source, target = '') => ({ manual: true, id, source, target, enabled: true })
const clip = { id: 'vid1', searchText: 'la estación', word: 'estación', lineIndex: 12, timeStart: 61, timeEnd: 64, source: 'YouTube', target: 'the station', targetAuto: true, enabled: true }
const rec = () => ({ items: { Manual: { Card: [card('mc-a', 'Hola'), card('mc-a', 'Hola'), card('mc-b', 'Adiós', 'Bye')] }, 'la estación': { estación: [{ ...clip }] } } })
const opts = { language: 'spanish', lineText: () => '¿Dónde está la estación?' }
const paste = (cards, extra = {}) => JSON.stringify({ cupitor: 'playlist', version: 1, language: 'spanish', scope: { playlist: 'P' }, exportId: 'x', cards, ...extra })

test('ids are unique even for duplicated cards; clips get context fields', () => {
  expect(playlistEntries(rec()).map(e => e.id)).toEqual(['mc-a', 'mc-a#2', 'mc-b', 'clip:vid1:12'])
  const { envelope } = exportPlaylist('P', rec(), opts)
  expect(envelope.cards[3]).toEqual({ id: 'clip:vid1:12', type: 'clip', phrase: 'la estación', line: '¿Dónde está la estación?',
    translation: 'the station', enabled: true, video: 'vid1', start: 61, end: 64 })
  expect(envelope).toMatchObject({ cupitor: 'playlist', version: 1, language: 'spanish', scope: { playlist: 'P' } })
})
test('an unchanged round trip proposes nothing', () => {
  const { envelope, items } = exportPlaylist('P', rec(), opts)
  const { review } = reviewPlaylistPaste(JSON.stringify(envelope), { name: 'P', rec: rec(), language: 'spanish', snapshot: items })
  expect(review.entries).toEqual([])
})
test('edits, new cards and a dropped card become changed, added and removed', () => {
  const { envelope } = exportPlaylist('P', rec(), opts)
  const cards = envelope.cards.filter(c => c.id !== 'mc-b')
  cards[0] = { ...cards[0], target: 'Hello' }
  cards[2] = { ...cards[2], translation: 'the train station' }
  cards.push({ type: 'card', source: 'Gira a la izquierda.', target: 'Turn left.' })
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.ticked])).toEqual([
    ['changed', 'mc-a', true], ['changed', 'clip:vid1:12', true], ['added', undefined, true], ['removed', 'mc-b', false]])
})
test('invented clips and changed types are not usable', () => {
  const { envelope } = exportPlaylist('P', rec(), opts)
  const cards = [...envelope.cards, { type: 'clip', translation: 'x' }]
  cards[0] = { ...cards[0], type: 'clip' }
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.filter(e => e.kind === 'invalid').map(e => e.reason)).toEqual([
    "This item is a card; its type can't change.", "New clips can't be added; add a card instead."])
})
test('a block from another playlist warns but still reviews', () => {
  const { warnings } = reviewPlaylistPaste(paste([], { scope: { playlist: 'Other' } }), { name: 'P', rec: { items: {} }, language: 'spanish', snapshot: null })
  expect(warnings).toEqual(['This block came from "Other". It will be applied to "P".'])
})
test('only own, real playlists are editable', () => {
  expect([{ items: {} }, { virtual: true }, { external: true, items: {} }, { readOnly: true, items: {} }].map(isEditablePlaylist))
    .toEqual([true, false, false, false])
})
