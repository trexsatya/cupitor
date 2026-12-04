import { findExchange, readExchange, exchangeFileText, exchangeFileName, ExchangeError, MAX_EXCHANGE_CHARS,
  reviewExchange, rememberExport, findExportSnapshot, findJsonObjects } from './ai-exchange.js'

const block = { cupitor: 'playlist', version: 1, language: 'swedish', scope: { playlist: 'P' }, exportId: 'abc', cards: [] }

test('finds a fenced block after prose that contains braces and a quoted example', () => {
  const text = 'Sure! Format is like {"id": "..."}.\n\n```json\n' + JSON.stringify(block) + '\n```\nDone.'
  expect(findExchange(text)).toEqual(block)
})
test('finds a bare block and ignores braces inside strings', () => {
  const withBrace = { ...block, cards: [{ type: 'card', source: 'a } b {', target: '"x"' }] }
  expect(findExchange('here ' + JSON.stringify(withBrace) + ' end')).toEqual(withBrace)
})
test('reports a missing block and an oversized paste', () => {
  expect(() => findExchange('no json here')).toThrow(ExchangeError)
  expect(() => findExchange('x'.repeat(MAX_EXCHANGE_CHARS + 1))).toThrow(/2 MB|too long/i)
})
test('checks type, version and language', () => {
  const text = JSON.stringify(block)
  expect(readExchange(text, { type: 'playlist', language: 'swedish' })).toEqual(block)
  expect(() => readExchange(text, { type: 'vocabulary', language: 'swedish' })).toThrow(/playlist/)
  expect(() => readExchange(JSON.stringify({ ...block, version: 2 }), { type: 'playlist', language: 'swedish' })).toThrow(/version/)
  expect(() => readExchange(text, { type: 'playlist', language: 'spanish' })).toThrow(/swedish/)
})
test('the file is JSON with the instructions first, and reads back as the block', () => {
  const text = exchangeFileText(['Do this.', 'Then that.'], block)
  const parsed = JSON.parse(text)
  expect(Object.keys(parsed)[0]).toBe('instructions')
  expect(parsed.instructions).toEqual(['Do this.', 'Then that.'])
  expect(readExchange(text, { type: 'playlist', language: 'swedish' })).toMatchObject(block)
})
test('file names keep the content name and drop characters files cannot hold', () => {
  expect(exchangeFileName('Restaurant', 'playlist')).toBe('Restaurant - Cupitor playlist.json')
  expect(exchangeFileName(' a/b:c*?"<>|\\d \n', 'word-map')).toBe('a-b-c-d - Cupitor word map.json')
  expect(exchangeFileName('', 'playlist')).toBe('untitled - Cupitor playlist.json')
  expect(exchangeFileName('x'.repeat(200), 'playlist')).toBe('x'.repeat(60) + ' - Cupitor playlist.json')
})

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ok = () => null
const kinds = r => r.entries.map(e => [e.kind, e.id, e.ticked])

test('no snapshot: changed ticked, new ticked, unknown id unticked, items left out are kept', () => {
  const current = new Map([['a', 'A'], ['b', 'B'], ['c', 'C']])
  const pasted = [{ id: 'a', value: 'A' }, { id: 'b', value: 'B2' }, { id: 'zz', value: 'Z' }, { value: 'N' }]
  expect(kinds(reviewExchange({ current, pasted, snapshot: null, validate: ok, equal: eq }))).toEqual([
    ['changed', 'b', true], ['added', 'zz', false], ['added', undefined, true]])
})
test('an item the reply asks to remove is offered ticked; one changed in the app since copying is a clash, unticked', () => {
  const current = new Map([['a', 'A'], ['b', 'B-app']])
  const snapshot = new Map([['a', 'A'], ['b', 'B']])
  const pasted = [{ id: 'a', value: { id: 'a', remove: true }, remove: true }, { id: 'b', value: { id: 'b', remove: true }, remove: true }]
  expect(reviewExchange({ current, pasted, snapshot, validate: ok, equal: eq }).entries).toEqual([
    { kind: 'removed', id: 'a', before: 'A', ticked: true },
    { kind: 'removed', id: 'b', before: 'B-app', conflict: true, ticked: false }])
})
test('removing an item already gone is skipped; an unknown or missing id is not usable', () => {
  const r = reviewExchange({ current: new Map(), snapshot: new Map([['gone', 'G']]), validate: () => 'never called', equal: eq,
    pasted: [{ id: 'gone', value: {}, remove: true }, { id: 'nope', value: {}, remove: true }, { value: { remove: true }, remove: true }] })
  expect(r.entries.map(e => [e.kind, e.id, e.reason, e.ticked])).toEqual([
    ['invalid', 'nope', 'There is no item with this id to remove.', false],
    ['invalid', undefined, 'A removal needs the id of the item to remove.', false]])
})
test('snapshot: an item the AI left alone is skipped even if the app changed it; both changed is a conflict', () => {
  const snapshot = new Map([['a', 'A'], ['b', 'B']])
  const current = new Map([['a', 'A-app'], ['b', 'B-app']])
  const pasted = [{ id: 'a', value: 'A' }, { id: 'b', value: 'B-ai' }]
  const r = reviewExchange({ current, pasted, snapshot, validate: ok, equal: eq })
  expect(r.usedSnapshot).toBe(true)
  expect(r.entries).toEqual([{ kind: 'changed', id: 'b', before: 'B', after: 'B-ai', now: 'B-app', conflict: true, ticked: false }])
})
test('snapshot: an item the app already holds as the AI wrote it is not offered', () => {
  const r = reviewExchange({ current: new Map([['a', 'A-ai']]), pasted: [{ id: 'a', value: 'A-ai' }],
    snapshot: new Map([['a', 'A']]), validate: ok, equal: eq })
  expect(r.entries).toEqual([])
})
test('hints-style option: unknown ids are new and ticked', () => {
  const r = reviewExchange({ current: new Map([['a', 1]]), pasted: [{ id: 'x', value: 2 }], snapshot: null,
    validate: ok, equal: eq, unknownIdsAreNew: true })
  expect(kinds(r)).toEqual([['added', 'x', true]])
})
test('invalid items carry a reason and no tick; duplicate ids throw', () => {
  const r = reviewExchange({ current: new Map(), pasted: [{ value: '' }], snapshot: null, validate: e => e.value ? null : 'Empty', equal: eq })
  expect(r.entries).toEqual([{ kind: 'invalid', after: '', reason: 'Empty', ticked: false }])
  expect(() => reviewExchange({ current: new Map(), pasted: [{ id: 'a', value: 1 }, { id: 'a', value: 2 }],
    snapshot: null, validate: ok, equal: eq })).toThrow(/"a" twice/)
})
test('snapshots keep the newest 10 exports', () => {
  const values = new Map(); const store = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }
  for (let i = 0; i < 12; i++) rememberExport(store, 'k', { exportId: 'e' + i, type: 'playlist', items: new Map([['a', i]]) })
  expect(findExportSnapshot(store, 'k', 'e0')).toBe(null)
  expect(findExportSnapshot(store, 'k', 'e11')).toEqual(new Map([['a', 11]]))
})

test('finds the JSON objects a test accepts, skipping the ones inside them and examples around them', () => {
  const map = { version: 1, name: 'Mat', nodes: [{ id: 'a', text: '{x}' }], edges: [] }
  const text = 'Format: {"nodes": "…"}\n```json\n' + JSON.stringify(map, null, 2) + '\n```\nAlso {"name": "other", "nodes": []}'
  expect(findJsonObjects(text, value => Array.isArray(value.nodes))).toEqual([map, { name: 'other', nodes: [] }])
  expect(findJsonObjects('nothing here', () => true)).toEqual([])
})

test('a block whose language is capitalised or whose version is written as text still reads', () => {
  expect(readExchange(JSON.stringify({ ...block, language: ' Swedish ', version: '1' }), { type: 'playlist', language: 'swedish' }))
    .toMatchObject({ cupitor: 'playlist' })
})
