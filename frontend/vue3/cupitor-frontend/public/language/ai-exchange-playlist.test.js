import { playlistEntries, exportPlaylist, reviewPlaylistPaste, isEditablePlaylist, applyPlaylistChanges, playlistProvider } from './ai-exchange-playlist.js'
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

test('applies only ticked entries and keeps everything else', () => {
  const r = rec(); let n = 0
  const entries = [
    { kind: 'changed', id: 'mc-a#2', after: { id: 'mc-a#2', type: 'card', source: 'Hola!', target: 'Hi', enabled: false }, ticked: true },
    { kind: 'changed', id: 'clip:vid1:12', after: { id: 'clip:vid1:12', type: 'clip', translation: 'the train station', enabled: true }, ticked: true },
    { kind: 'removed', id: 'mc-b', ticked: false },
    { kind: 'added', after: { type: 'card', source: 'Gira.', target: 'Turn.' }, ticked: true },
    { kind: 'added', after: { type: 'card', source: 'Not me' }, ticked: false },
  ]
  expect(applyPlaylistChanges(r, entries, { newManualId: () => 'mc-new' + ++n })).toEqual({ added: 1, changed: 2, removed: 0 })
  const cards = r.items.Manual.Card
  expect(cards.map(c => [c.id, c.source, c.target, c.enabled])).toEqual([
    ['mc-a', 'Hola', '', true], ['mc-a', 'Hola!', 'Hi', false], ['mc-b', 'Adiós', 'Bye', true], ['mc-new1', 'Gira.', 'Turn.', true]])
  expect(cards[3]).toMatchObject({ manual: true })
  const c = r.items['la estación'].estación[0]
  expect([c.target, 'targetAuto' in c, 'targetLanguage' in c, c.source]).toEqual(['the train station', false, false, 'YouTube'])
})
test('removes a ticked item and an emptied translation removes the target', () => {
  const r = rec()
  applyPlaylistChanges(r, [{ kind: 'removed', id: 'mc-a', ticked: true },
    { kind: 'changed', id: 'clip:vid1:12', after: { type: 'clip', translation: '', enabled: true }, ticked: true }], { newManualId: () => 'x' })
  expect(r.items.Manual.Card.map(c => c.id)).toEqual(['mc-a', 'mc-b'])
  expect('target' in r.items['la estación'].estación[0]).toBe(false)
})

test('provider copies with a snapshot, reviews against it and saves after apply', () => {
  const values = new Map(); const saved = []
  const recs = { P: rec(), Shared: { readOnly: true, items: {} } }
  const app = { language: () => 'spanish', playlists: () => recs, createPlaylist: () => false, save: n => saved.push(n),
    lineText: () => '', newManualId: () => 'mc-n', store: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }, snapshotKey: 'k' }
  const p = playlistProvider(app)
  expect(p.scopes().map(s => s.value)).toEqual(['P'])
  const text = p.copy('P')
  const block = findExchange(text); block.cards.push({ type: 'card', source: 'Nuevo' })
  const { review } = p.review('P', JSON.stringify(block))
  expect(review.usedSnapshot).toBe(true)
  expect(p.apply('P', review.entries)).toBe('Added 1, changed 0 and removed 0 cards in "P". Press Sync to save them to GitHub.')
  expect(saved).toEqual(['P'])
})
