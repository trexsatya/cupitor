import { DEFAULT_PART_SIZE, PART_SIZES, findPartExport, hintCategories, hintWords, lineCueWords, planParts, readHintsProgress, recordExport,
  reviewProgress, setPartStatus, startRound } from './ai-hints-parts.js'

const fresh = () => ({ round: 1, only: null, parts: [] })
const words = keys => keys.map(key => ({ key, cue: key, category: 'C', lines: [`(${key})|x|`] }))
const none = () => false

test('words are the distinct English hints in vocabulary order, with up to two lines each', () => {
  const vocabulary = { Food: ['(cook, make food)|laga mat|', '(Cook)|koka|', '(stove)|spis|', '(--kitchen--)', '(cook)|tillaga|'],
    Expansions: ['laga=lagar'], Verbs: ['(make  food)|göra mat|', '(run)|springa|'], __empty__: ['(lost)|borta|'] }
  const found = hintWords(vocabulary)
  expect(found.map(w => w.key)).toEqual(['cook', 'make food', 'stove', 'run'])
  expect(found[0]).toEqual({ key: 'cook', cue: 'cook', category: 'Food', lines: ['(cook, make food)|laga mat|', '(Cook)|koka|'] })
  expect(hintWords(vocabulary, { category: 'Verbs' }).map(w => w.key)).toEqual(['make food', 'run'])
  expect(hintCategories(vocabulary)).toEqual(['Food', 'Verbs'])
})

test('missing mode hands out the next words that still have no hints', () => {
  const plan = planParts(words(['a', 'b', 'c', 'd', 'e']), fresh(), { size: 2, mode: 'missing', hasHints: key => key === 'b' })
  expect(plan).toEqual({ current: { number: 1, keys: ['a', 'c'], handedOut: false }, total: 2, saved: 0, done: false, again: [] })
  expect([PART_SIZES, DEFAULT_PART_SIZE]).toEqual([[50, 100, 150, 300], 150])
})

test('downloading again gives the same part until it is saved or skipped', () => {
  const all = words(['a', 'b', 'c', 'd'])
  let progress = recordExport(fresh(), { number: 1, keys: ['a', 'b'] }, 'e1', new Map([['a', []], ['b', []]]))
  expect(planParts(all, progress, { size: 2, mode: 'missing', hasHints: none }).current).toEqual({ number: 1, keys: ['a', 'b'], handedOut: true })
  progress = setPartStatus(progress, { number: 1, keys: ['a', 'b'] }, 'saved')
  expect(planParts(all, progress, { size: 2, mode: 'missing', hasHints: key => key < 'c' }).current).toEqual({ number: 2, keys: ['c', 'd'], handedOut: false })
})

test('skipped words come back only after every other word, through another round', () => {
  const all = words(['a', 'b', 'c', 'd'])
  let progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'skipped')
  progress = setPartStatus(progress, { number: 2, keys: ['c', 'd'] }, 'saved')
  const hasHints = key => key === 'c' || key === 'd'
  const plan = planParts(all, progress, { size: 2, mode: 'missing', hasHints })
  expect([plan.done, plan.again, plan.saved, plan.total]).toEqual([true, ['a', 'b'], 1, 2])
  expect(planParts(all, startRound(progress, plan.again), { size: 2, mode: 'missing', hasHints }).current.keys).toEqual(['a', 'b'])
})

test('all mode offers skipped parts again, not words the AI left alone', () => {
  let progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'skipped')
  progress = setPartStatus(progress, { number: 2, keys: ['c', 'd'] }, 'saved')
  expect(planParts(words(['a', 'b', 'c', 'd']), progress, { size: 2, mode: 'all', hasHints: () => true }).again).toEqual(['a', 'b'])
})

test('a line added between parts comes in at its place and nothing repeats', () => {
  const progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'saved')
  expect(planParts(words(['a', 'b', 'b2', 'c', 'd']), progress, { size: 2, mode: 'all', hasHints: none }).current.keys).toEqual(['b2', 'c'])
})

test('an answer for any downloaded part finds its saved copy, and only the last two downloads are kept', () => {
  let progress = fresh()
  for (const id of ['e1', 'e2', 'e3']) progress = recordExport(progress, { number: 1, keys: ['a'] }, id, new Map([['a', [id]]]))
  const data = { version: 1, size: 150, scopes: { s: progress } }
  expect(findPartExport(data, 'e1')).toBeNull()
  expect(findPartExport(data, 'e3')).toMatchObject({ scope: 's', part: { number: 1 }, snapshot: new Map([['a', ['e3']]]) })
  data.scopes.s = setPartStatus(progress, { number: 1, keys: ['a'] }, 'saved')
  expect(findPartExport(data, 'e3')).toBeNull()
})

test('a stored progress that is not valid starts afresh', () => {
  for (const raw of [null, '{bad', '[]', '{"version":2}']) {
    expect(readHintsProgress({ getItem: () => raw }, 'k')).toEqual({ version: 1, size: 150, scopes: {} })
  }
})

test('all mode also offers words the learner unticked or that could not be used', () => {
  let progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'saved', { retry: ['b'] })
  progress = setPartStatus(progress, { number: 2, keys: ['c', 'd'] }, 'skipped')
  expect(planParts(words(['a', 'b', 'c', 'd']), progress, { size: 2, mode: 'all', hasHints: () => true }).again).toEqual(['b', 'c', 'd'])
})

test('the last category and choice are kept when valid and dropped when not', () => {
  const store = (value) => ({ getItem: () => JSON.stringify(value) })
  const base = { version: 1, size: 100, scopes: {} }
  expect(readHintsProgress(store({ ...base, last: { category: 'Food', mode: 'all' } }), 'k').last).toEqual({ category: 'Food', mode: 'all' })
  expect(readHintsProgress(store({ ...base, last: { category: 3, mode: 'all' } }), 'k')).toEqual(base)
  expect(readHintsProgress(store({ ...base, last: { category: 'Food', mode: 'x' } }), 'k')).toEqual(base)
})

test('a line gives its hint words without separators or empty cues', () => {
  expect(lineCueWords('(Cook, make food)|laga mat|')).toEqual([{ cue: 'Cook', key: 'cook' }, { cue: 'make food', key: 'make food' }])
  expect(lineCueWords('(--kitchen--)')).toEqual([])
})

test('review mode plans parts for the given words like all mode', () => {
  const plan = planParts(words(['a', 'b', 'c']), fresh(), { size: 2, mode: 'review', hasHints: () => true })
  expect(plan.current.keys).toEqual(['a', 'b'])
  expect(plan.total).toBe(2)
})

test('the last choice may be the review mode', () => {
  const store = value => ({ getItem: () => JSON.stringify(value) })
  const base = { version: 1, size: DEFAULT_PART_SIZE, scopes: {} }
  expect(readHintsProgress(store({ ...base, last: { category: 'Food', mode: 'review' } }), 'k').last).toEqual({ category: 'Food', mode: 'review' })
})

test('progress for marked words starts again only when the marked words change', () => {
  const progress = reviewProgress({ round: 0, parts: [] }, ['b', 'a'])
  const worked = setPartStatus(progress, { number: 1, keys: ['a'] }, 'skipped')
  expect(reviewProgress(worked, ['a', 'b'])).toBe(worked)
  expect(reviewProgress(worked, ['a'])).toEqual({ round: 0, parts: [], list: JSON.stringify(['a']) })
  expect(startRound(worked, ['a']).list).toBe(worked.list)
})
