import { findExchange, readExchange, exchangeCopyText, ExchangeError, MAX_EXCHANGE_CHARS } from './ai-exchange.js'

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
