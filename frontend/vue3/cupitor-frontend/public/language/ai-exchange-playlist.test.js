import { playlistEntries, exportPlaylist, reviewPlaylistPaste, isEditablePlaylist, applyPlaylistChanges, playlistProvider,
  playlistInstructions } from './ai-exchange-playlist.js'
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
test('a reply with only edits, a new card and a removal leaves every other card alone', () => {
  const cards = [{ id: 'mc-a', target: 'Hello' }, { id: 'clip:vid1:12', translation: 'the train station' },
    { type: 'card', source: 'Gira a la izquierda.', target: 'Turn left.' }, { id: 'mc-b', remove: true }]
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.ticked])).toEqual([
    ['changed', 'mc-a', true], ['changed', 'clip:vid1:12', true], ['added', undefined, true], ['removed', 'mc-b', true]])
  expect(review.entries[0].after).toMatchObject({ type: 'card', source: 'Hola', target: 'Hello', enabled: true })
  expect(review.entries[3].before).toMatchObject({ source: 'Adiós', target: 'Bye' })
})
test('a removal written another way is not usable, so it is never skipped quietly', () => {
  const cards = [{ id: 'mc-b', remove: 'true' }, { id: 'mc-a', remove: 1 }, { id: 'mc-a#2', removed: true },
    { id: 'clip:vid1:12', delete: true }, { id: 'mc-b#9', deleted: 'yes' }, { id: 'mc-a', remove: false, target: 'Hi' }]
  const { review } = reviewPlaylistPaste(paste(cards.slice(0, 5)), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.reason])).toEqual(['mc-b', 'mc-a', 'mc-a#2', 'clip:vid1:12', 'mc-b#9']
    .map(id => ['invalid', id, 'To remove an item, write "remove": true.']))
  const kept = reviewPlaylistPaste(paste(cards.slice(5)), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(kept.review.entries.map(e => [e.kind, e.id, e.after.target])).toEqual([['changed', 'mc-a', 'Hi']])
})
test('a card the AI writes with image data instead of an image link is not usable', () => {
  const r = rec(); r.items.Manual.Card[2].source = 'Adiós <img src="data:image/png;base64,QUJD">'
  const cards = [
    { type: 'card', source: '<img src="data:image/png;base64,QUJD">', target: 'Dog' },
    { id: 'mc-a', target: "<IMG alt='x' SRC = 'DATA:image/jpeg;base64,QUJD'>" },
    { type: 'card', source: '<img src="https://upload.wikimedia.org/dog.png" alt="Dog">', target: 'Dog' },
    { id: 'mc-b', target: 'Goodbye' },
  ]
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: r, language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.reason])).toEqual([
    ['invalid', undefined, 'Images must be links (https://…), not image data.'],
    ['invalid', 'mc-a', 'Images must be links (https://…), not image data.'],
    ['added', undefined, undefined],
    ['changed', 'mc-b', undefined]])
})
test('a photo the card already holds can come back with an edit; only new image data is refused', () => {
  const photo = '<img src="data:image/jpeg;base64,UEhPVE8=" alt="dog">'
  const r = rec(); r.items.Manual.Card[2].source = photo + ' Hund'
  const cards = [
    { id: 'mc-b', source: photo + ' Perro', target: 'Dog' },
    { id: 'mc-a', source: 'Hola <img src="data:image/jpeg;base64,UEhPVE8=">' },
    { id: 'mc-a#2', source: '<img data-src="data:x" src="https://upload.wikimedia.org/dog.png">' },
  ]
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: r, language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.reason])).toEqual([
    ['changed', 'mc-b', undefined],
    ['invalid', 'mc-a', 'Images must be links (https://…), not image data.'],
    ['changed', 'mc-a#2', undefined]])
})
test('a reply split into several blocks is reviewed as one; blocks from different exports are refused', () => {
  const first = paste([{ id: 'mc-a', target: 'Hello' }]), second = paste([{ type: 'card', source: 'Nuevo' }, { id: 'mc-b', remove: true }])
  const text = 'Part 1:\n```json\n' + first + '\n```\nPart 2:\n```json\n' + second + '\n```'
  const { review } = reviewPlaylistPaste(text, { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id])).toEqual([['changed', 'mc-a'], ['added', undefined], ['removed', 'mc-b']])
  const mixed = first + '\n' + paste([], { exportId: 'other' })
  expect(() => reviewPlaylistPaste(mixed, { name: 'P', rec: rec(), language: 'spanish', snapshot: null }))
    .toThrow('These blocks come from different downloads. Paste one reply at a time.')
})
test('the rules in the file name this export, and their reply template is not mistaken for a reply', () => {
  const rules = playlistInstructions({ language: 'spanish', name: 'P', exportId: 'e1' })
  const template = rules.find(rule => rule.includes('"exportId"'))
  expect(template).toContain('{"cupitor":"playlist","version":1,"language":"spanish","scope":{"playlist":"P"},"exportId":"e1","cards":[…]}')
  expect(() => findExchange(template)).toThrow()
  for (const rule of ['Cards you leave out stay as they are.', '{"id":"…","remove":true}', 'Keep every "id" exactly as it is.']) {
    expect(rules.join(' ')).toContain(rule)
  }
})
test('the playlist rules tell the AI what language to talk in, and not to translate the cards', () => {
  const talk = replyLanguage => playlistInstructions({ language: 'spanish', name: 'P', exportId: 'e1', replyLanguage })[1]
  expect(talk({ name: 'Hindi', source: 'setting' })).toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first. The language we talk in doesn't change the language or form of the cards; follow the rules for those. Only your messages to me are in Hindi.")
  expect(talk(undefined)).toMatch(/^Ask me first which language I prefer/)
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
  expect(applyPlaylistChanges(r, entries, { newManualId: () => 'mc-new' + ++n })).toEqual({ added: 1, changed: 2, removed: 0, removedItems: [] })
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

test('provider hands out a file with a snapshot, reviews a changes-only reply against it and saves after apply', () => {
  const values = new Map(); const saved = []
  const recs = { P: rec(), Shared: { readOnly: true, items: {} } }
  const app = { language: () => 'spanish', playlists: () => recs, createPlaylist: () => false, save: n => saved.push(n),
    lineText: () => '', newManualId: () => 'mc-n', store: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }, snapshotKey: 'k' }
  const p = playlistProvider(app)
  expect(p.scopes().map(s => s.value)).toEqual(['P'])
  const { fileName, text } = p.exportFile('P')
  expect(fileName).toBe('P - Cupitor playlist.json')
  const file = JSON.parse(text)
  expect(Object.keys(file)[0]).toBe('instructions')
  expect(file.instructions.join(' ')).toContain(`"exportId":"${file.exportId}"`)
  const block = findExchange(text); block.cards = [{ type: 'card', source: 'Nuevo' }]
  const { review } = p.review('P', JSON.stringify(block))
  expect(review.usedSnapshot).toBe(true)
  expect(review.entries.map(e => e.kind)).toEqual(['added'])
  expect(p.apply('P', review.entries)).toBe('Added 1, changed 0 and removed 0 cards in "P". Press Sync to save them to GitHub.')
  expect(saved).toEqual(['P'])
})

test('a field the AI leaves out keeps its value, so review and apply agree', () => {
  const r = { items: { Manual: { Card: [{ manual: true, id: 'mc-a', source: 'Hola', target: 'Hi', enabled: false }, card('mc-b', 'Adiós', 'Bye')] },
    'la estación': { estación: [{ ...clip }] } } }
  const cards = [{ id: 'mc-a', type: 'card', source: 'Hola', target: 'Hi' }, { id: 'mc-b', type: 'card', source: 'Adiós!' },
    { id: 'clip:vid1:12', type: 'clip', translation: ' the station ' }]
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: r, language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.after.source, e.after.target, e.after.enabled])).toEqual([['changed', 'mc-b', 'Adiós!', 'Bye', true]])
  expect(applyPlaylistChanges(r, review.entries, { newManualId: () => 'x' })).toMatchObject({ changed: 1 })
  expect(r.items.Manual.Card.map(c => [c.source, c.target, c.enabled])).toEqual([['Hola', 'Hi', false], ['Adiós!', 'Bye', true]])
})
test('apply counts only items it actually changes', () => {
  const r = rec()
  const same = { kind: 'changed', id: 'mc-b', after: { type: 'card', source: 'Adiós', target: 'Bye', enabled: true }, ticked: true }
  expect(applyPlaylistChanges(r, [same], { newManualId: () => 'x' })).toMatchObject({ changed: 0 })
  expect('updatedAt' in r).toBe(false)
})
test('editing a captured card trims its text and drops caption timing, as the card editor does', () => {
  const captured = { manual: true, id: 'mc-c', source: 'Hej då', target: 'Bye', enabled: true, captionUrl: 'https://youtu.be/x',
    captionStarts: [1, 2], captionEnds: [2, 3], captionRows: [1, 1],
    captionBlocks: [{ field: 'source', offset: 0, length: 3 }, { field: 'target', offset: 0, length: 3 }] }
  const r = { items: { Manual: { Card: [captured] } } }
  applyPlaylistChanges(r, [{ kind: 'changed', id: 'mc-c', after: { type: 'card', source: ' Hej! ', target: 'Bye', enabled: true }, ticked: true }],
    { newManualId: () => 'x' })
  const c = r.items.Manual.Card[0]
  expect([c.source, 'captionStarts' in c, 'captionEnds' in c, 'captionRows' in c, c.captionBlocks])
    .toEqual(['Hej!', false, false, false, [{ field: 'target', offset: 0, length: 3 }]])
})
test('new cards are trimmed like typed ones', () => {
  const r = { items: {} }
  applyPlaylistChanges(r, [{ kind: 'added', after: { type: 'card', source: ' Hola ', target: ' Hi ' }, ticked: true }], { newManualId: () => 'mc-n' })
  expect(r.items.Manual.Card.map(c => [c.source, c.target])).toEqual([['Hola', 'Hi']])
})
test('removing every item leaves no empty groups and hands back what was removed', () => {
  const r = rec()
  const entries = playlistEntries(r).map(({ id }) => ({ kind: 'removed', id, ticked: true }))
  const result = applyPlaylistChanges(r, entries, { newManualId: () => 'x' })
  expect(r.items).toEqual({})
  expect([result.removed, result.removedItems.map(item => item.id).sort()]).toEqual([4, ['mc-a', 'mc-a', 'mc-b', 'vid1']])
})

describe('importing a playlist the AI made', () => {
  const setup = (recs = {}) => {
    const saved = []
    const app = { language: () => 'spanish', playlists: () => recs, lineText: () => '', store: { getItem: () => null, setItem() {} }, snapshotKey: 'k',
      createPlaylist: (name, { folder } = {}) => { if (recs[name]) return false; recs[name] = { items: {}, ...(folder === undefined ? {} : { folder }) }; return true },
      save: (name, info) => saved.push([name, info]), newManualId: (n => () => 'mc-new' + ++n)(0) }
    return { recs, saved, provider: playlistProvider(app) }
  }
  const block = (cards, playlist = 'Restaurant') => 'Here it is:\n```json\n' + JSON.stringify(
    { cupitor: 'playlist', version: 1, language: 'spanish', scope: { playlist }, cards }) + '\n```'
  const cards = [{ type: 'card', source: ' La cuenta. ', target: 'The bill.' }, { id: 'made-up', type: 'card', source: 'Hola', target: 'Hi' }]

  test('creates a new playlist named as in the block, with every card, and saves it', () => {
    const { recs, saved, provider } = setup()
    expect(provider.importNew(block(cards))).toBe('Created "Restaurant" with 2 cards. Press Sync to save it to GitHub.')
    expect(recs.Restaurant.items.Manual.Card.map(c => [c.id, c.source, c.target])).toEqual([
      ['mc-new1', 'La cuenta.', 'The bill.'], ['mc-new2', 'Hola', 'Hi']])
    expect(saved).toEqual([['Restaurant', { added: 2 }]])
  })
  test("a new playlist's cards keep the languages the AI set as their read-aloud languages", () => {
    const { recs, provider } = setup()
    provider.importNew(block([{ type: 'card', source: 'Hola', target: 'Hi', sourceLanguage: 'es-ES', targetLanguage: 'english' }]))
    expect(recs.Restaurant.items.Manual.Card.map(c => [c.sourceTtsLocale, c.targetTtsLocale])).toEqual([['es-ES', 'en-US']])
  })
  test('a new playlist goes into the folder chosen before importing, and says so', () => {
    const { recs, provider } = setup()
    expect(provider.importNew(block(cards), { folder: 'Spanish/Food' })).toBe(
      'Created "Restaurant" in "Spanish/Food" with 2 cards. Press Sync to save it to GitHub.')
    expect(recs.Restaurant.folder).toBe('Spanish/Food')
    provider.importNew(block(cards), { folder: '' })
    expect(recs['Restaurant (2)'].folder).toBe('')
  })
  test('a new playlist split into blocks with different names becomes one playlist', () => {
    const { recs, provider } = setup()
    const text = block([cards[0]], 'Food (part 1)') + '\n' + block([cards[1]], 'Food (part 2)')
    expect(provider.importNew(text)).toBe('Created "Food (part 1)" with 2 cards. Press Sync to save it to GitHub.')
    expect(Object.keys(recs)).toEqual(['Food (part 1)'])
  })
  test('a taken or missing name gets a free one', () => {
    const { recs, provider } = setup({ Restaurant: { items: {} }, 'Restaurant (2)': { items: {} } })
    provider.importNew(block(cards))
    provider.importNew(block(cards, '  '))
    expect(Object.keys(recs)).toEqual(['Restaurant', 'Restaurant (2)', 'Restaurant (3)', 'AI playlist'])
  })
  test('cards the app cannot use are counted with their reasons; with none usable nothing is created', () => {
    const { recs, provider } = setup()
    const mixed = [cards[0], { type: 'clip', translation: 'x' }, { type: 'card', source: '<img src="data:image/png;base64,QQ==">' }]
    expect(provider.importNew(block(mixed))).toBe('Created "Restaurant" with 1 card. 2 couldn\'t be used: ' +
      'New clips can\'t be added; add a card instead. Images must be links (https://…), not image data. Press Sync to save it to GitHub.')
    expect(() => provider.importNew(block(mixed.slice(1), 'Empty'))).toThrow(
      "None of the AI's cards can be used: New clips can't be added; add a card instead. Images must be links (https://…), not image data.")
    expect('Empty' in recs).toBe(false)
    expect(() => provider.importNew('no block')).toThrow(/No Cupitor block found/)
  })
})

test('a card exports its languages, and the AI can set them on new and changed cards', () => {
  const r = { items: { Manual: { Card: [{ ...card('mc-a', 'Hola', 'Hi'), sourceTtsLocale: 'es-ES' }] } } }
  expect([...exportPlaylist('P', r, opts).items.values()][0]).toEqual(
    { id: 'mc-a', type: 'card', source: 'Hola', target: 'Hi', sourceLanguage: 'es-ES', targetLanguage: '', enabled: true })
  const { review } = reviewPlaylistPaste(paste([
    { id: 'mc-a', targetLanguage: 'english' },
    { type: 'card', source: 'Adiós', target: 'Bye', sourceLanguage: 'es-ES', targetLanguage: 'en-GB' },
  ]), { name: 'P', rec: r, language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.ticked])).toEqual([['changed', true], ['added', true]])
  applyPlaylistChanges(r, review.entries, { newManualId: () => 'mc-n' })
  expect(r.items.Manual.Card.map(c => [c.id, c.sourceTtsLocale, c.targetTtsLocale])).toEqual([
    ['mc-a', 'es-ES', 'en-US'], ['mc-n', 'es-ES', 'en-GB']])
})
test('an unknown language, or a language on a clip, is not usable; "" sets Automatic', () => {
  const r = { items: { Manual: { Card: [{ ...card('mc-a', 'Hola'), sourceTtsLocale: 'es-ES' }] }, 'la estación': { estación: [{ ...clip }] } } }
  const { review } = reviewPlaylistPaste(paste([
    { type: 'card', source: 'X', sourceLanguage: 'klingon tongue' },
    { id: 'clip:vid1:12', targetLanguage: 'en-GB' },
    { id: 'mc-a', sourceLanguage: '' },
  ]), { name: 'P', rec: r, language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.reason || ''])).toEqual([
    ['invalid', 'sourceLanguage must be a language such as "sv-SE" or "swedish".'],
    ['invalid', "Clips take their language from the video; targetLanguage can't be set."],
    ['changed', '']])
  applyPlaylistChanges(r, review.entries.filter(e => e.kind === 'changed'), { newManualId: () => 'x' })
  expect('sourceTtsLocale' in r.items.Manual.Card[0]).toBe(false)
})
