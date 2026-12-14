import { addMarks, countMarked, hasAnyMark, markedCategories, markedKeys, readReviewList, removeKeys, removeMarks, writeReviewList } from './ai-hints-review-list.js'

const empty = readReviewList({ getItem: () => null }, 'k')

test('adds marks once and keeps one entry per word and category', () => {
  let list = addMarks(empty, 'hi', [{ key: 'a', category: 'Food' }, { key: 'b', category: 'Food' }])
  list = addMarks(list, 'hi', [{ key: 'a', category: 'Food' }, { key: 'a', category: 'Verbs' }])
  expect(markedKeys(list, 'hi')).toEqual(['a', 'b'])
  expect(countMarked(list, 'hi')).toBe(2)
  expect(markedCategories(list, 'hi').get('a')).toEqual(['Food', 'Verbs'])
  expect(countMarked(list, 'bn')).toBe(0)
})

test('removes one mark, or every mark of some words, without touching the input', () => {
  const list = addMarks(empty, 'hi', [{ key: 'a', category: 'Food' }, { key: 'a', category: 'Verbs' }, { key: 'b', category: 'Food' }])
  expect(markedCategories(removeMarks(list, 'hi', [{ key: 'a', category: 'Food' }]), 'hi').get('a')).toEqual(['Verbs'])
  expect(markedKeys(removeKeys(list, 'hi', ['a']), 'hi')).toEqual(['b'])
  expect(removeKeys(removeKeys(list, 'hi', ['a']), 'hi', ['b']).byHintLanguage).toEqual({})
  expect(countMarked(list, 'hi')).toBe(2)
})

test('hasAnyMark is true while any mark of the line is on the list', () => {
  const list = addMarks(empty, 'hi', [{ key: 'a', category: 'Food', entryId: 'L1' }])
  expect(hasAnyMark(list, 'hi', [{ key: 'a', category: 'Food', entryId: 'L1' }, { key: 'b', category: 'Food', entryId: 'L1' }])).toBe(true)
  expect(hasAnyMark(list, 'hi', [{ key: 'a', category: 'Verbs', entryId: 'L1' }])).toBe(false)
  expect(hasAnyMark(list, 'hi', [{ key: 'a', category: 'Food', entryId: 'L2' }])).toBe(false)
  expect(hasAnyMark(list, 'hi', [])).toBe(false)
  expect(hasAnyMark(removeKeys(list, 'hi', ['a']), 'hi', [{ key: 'a', category: 'Food', entryId: 'L1' }])).toBe(false)
})

test('unmarking a line keeps the same word marked from another line in the same category', () => {
  const a = { key: 'hail', category: 'Weather', entryId: 'A' }, b = { key: 'hail', category: 'Weather', entryId: 'B' }
  const list = addMarks(empty, 'hi', [a, b])
  const afterA = removeMarks(list, 'hi', [a])
  expect(markedKeys(afterA, 'hi')).toEqual(['hail'])
  expect(markedCategories(afterA, 'hi').get('hail')).toEqual(['Weather'])
  expect(hasAnyMark(afterA, 'hi', [a])).toBe(false)
  expect(hasAnyMark(afterA, 'hi', [b])).toBe(true)
  expect(markedKeys(removeMarks(afterA, 'hi', [b]), 'hi')).toEqual([])
})

test('marks saved without a line id match any line of their category when unmarking', () => {
  const old = readReviewList({ getItem: () => '{"version":1,"byHintLanguage":{"hi":[{"key":"a","category":"Food"}]}}' }, 'k')
  expect(old.byHintLanguage.hi).toEqual([{ key: 'a', category: 'Food' }])
  expect(hasAnyMark(old, 'hi', [{ key: 'a', category: 'Food', entryId: 'L9' }])).toBe(true)
  expect(markedKeys(removeMarks(old, 'hi', [{ key: 'a', category: 'Food', entryId: 'L9' }]), 'hi')).toEqual([])
  expect(markedKeys(removeMarks(old, 'hi', [{ key: 'a', category: 'Verbs', entryId: 'L9' }]), 'hi')).toEqual(['a'])
})

test('reads what was written and ignores damaged data', () => {
  const data = new Map()
  const store = { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, v) }
  const list = addMarks(empty, 'hi', [{ key: 'a', category: 'Food' }])
  writeReviewList(store, 'k', list)
  expect(readReviewList(store, 'k')).toEqual(list)
  data.set('k', '{"version":1,"byHintLanguage":{"hi":[{"key":"a"},3,{"key":"b","category":"X","extra":1}],"bn":5}}')
  expect(readReviewList(store, 'k').byHintLanguage).toEqual({ hi: [{ key: 'b', category: 'X' }] })
  data.set('k', 'nope')
  expect(readReviewList(store, 'k')).toEqual(empty)
})
