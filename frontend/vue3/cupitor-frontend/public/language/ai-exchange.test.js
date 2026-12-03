import { findExchange, readExchange, exchangeCopyText, ExchangeError, MAX_EXCHANGE_CHARS,
  reviewExchange, rememberExport, findExportSnapshot } from './ai-exchange.js'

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
test('copy text is the instruction then a fenced JSON block that reads back', () => {
  const text = exchangeCopyText('Do this.', block)
  expect(text.startsWith('Do this.\n\n```json\n')).toBe(true)
  expect(findExchange(text)).toEqual(block)
})

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ok = () => null
const kinds = r => r.entries.map(e => [e.kind, e.id, e.ticked])

test('no snapshot: changed ticked, new ticked, unknown id unticked, missing removed unticked', () => {
  const current = new Map([['a', 'A'], ['b', 'B'], ['c', 'C']])
  const pasted = [{ id: 'a', value: 'A' }, { id: 'b', value: 'B2' }, { id: 'zz', value: 'Z' }, { value: 'N' }]
  expect(kinds(reviewExchange({ current, pasted, snapshot: null, validate: ok, equal: eq }))).toEqual([
    ['changed', 'b', true], ['added', 'zz', false], ['added', undefined, true], ['removed', 'c', false]])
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
test('snapshot: items added in the app after copying are not proposed for removal', () => {
  const r = reviewExchange({ current: new Map([['a', 'A'], ['new', 'N']]), pasted: [{ id: 'a', value: 'A' }],
    snapshot: new Map([['a', 'A']]), validate: ok, equal: eq })
  expect(r.entries).toEqual([])
})
test('hints-style options: unknown ids new and ticked, missing items unchanged', () => {
  const r = reviewExchange({ current: new Map([['a', 1]]), pasted: [{ id: 'x', value: 2 }], snapshot: null,
    validate: ok, equal: eq, unknownIdsAreNew: true, missingMeansRemoved: false })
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
