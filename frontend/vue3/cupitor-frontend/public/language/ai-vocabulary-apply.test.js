import { webcrypto } from 'crypto'
import { applyVocabularyUpdate, keptHintRecord } from './ai-vocabulary-apply.js'
import { setVocabularyEntryId, vocabularyEntries } from './vocabulary-entries.js'
import { createVocabularyMatcher } from './vocabulary-matcher.js'
import { createVocabularyHintIndex, synchronizeVocabularyGroups } from './vocabulary-hints.js'

// categories: { name: [[line, id], …] }
function withIds(categories) {
  const vocab = {}
  for (const [name, lines] of Object.entries(categories)) {
    vocab[name] = lines.map(([line]) => line)
    const seen = new Map()
    for (const [line, id] of lines) {
      const occurrence = seen.get(line) || 0
      seen.set(line, occurrence + 1)
      setVocabularyEntryId(vocab, name, line, id, occurrence)
    }
  }
  return vocab
}
const entries = vocab => vocabularyEntries(vocab).map(entry => [entry.category, entry.line, entry.id])
const ticked = row => ({ group: 'changed', ticked: true, ...row })
const ID = 'entry-0123456789abcdef0123456789abcdef'

// New lines get random ids, which the browser makes with crypto.
beforeAll(() => { Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true }) })

const own = () => withIds({
  Sleep: [['(wake)|vakna|', 'entry-a'], ['(wake)|vakna|', 'entry-b'], ['(wake)|vaknar|', 'entry-c'], ['(kind, type)|snäll|sort|', 'entry-d']],
  Life: [['(get up)|stiga upp|', 'entry-e']],
})

test('a changed line keeps its id, and the copy given in is untouched', () => {
  const before = own()
  const { vocab, touched, saved, added, removed } = applyVocabularyUpdate(before, [ticked({ kind: 'change', id: 'entry-e', category: 'Life',
    before: '(get up)|stiga upp|', after: '(get up)|stiga upp|steg upp|' })])
  expect(entries(vocab).find(entry => entry[2] === 'entry-e')).toEqual(['Life', '(get up)|stiga upp|steg upp|', 'entry-e'])
  expect(entries(before)).toEqual(entries(own()))
  expect(touched).toEqual(['Life'])
  expect(saved).toEqual([{ id: 'entry-e', category: 'Life', before: '(get up)|stiga upp|', after: '(get up)|stiga upp|steg upp|', hintChanged: false }])
  expect([added, removed]).toEqual([1, 0])
})

test('a moved line keeps its id at the end of its new category, which is created when new', () => {
  const { vocab, touched, saved } = applyVocabularyUpdate(own(), [
    ticked({ kind: 'move', group: 'moved', id: 'entry-c', from: 'Sleep', to: 'Life', before: '(wake)|vaknar|', after: '(wake)|vaknar|' }),
    ticked({ kind: 'move', group: 'moved', id: 'entry-d', from: 'Sleep', to: 'Words', before: '(kind, type)|snäll|sort|', after: '(kind)|snäll|' }),
  ])
  expect(vocab.Life).toEqual(['(get up)|stiga upp|', '(wake)|vaknar|'])
  expect(vocab.Words).toEqual(['(kind)|snäll|'])
  expect(entries(vocab).filter(entry => entry[0] !== 'Sleep')).toEqual([
    ['Life', '(get up)|stiga upp|', 'entry-e'], ['Life', '(wake)|vaknar|', 'entry-c'], ['Words', '(kind)|snäll|', 'entry-d']])
  expect(touched.sort()).toEqual(['Life', 'Sleep', 'Words'])
  expect(saved.map(line => [line.id, line.category, line.hintChanged])).toEqual([['entry-c', 'Life', false], ['entry-d', 'Words', true]])
})

test("a merge keeps the kept line's id and removes the others; the same text twice is told apart by id", () => {
  const { vocab, removed, saved } = applyVocabularyUpdate(own(), [{ kind: 'merge', group: 'merged', ticked: true,
    keep: { id: 'entry-c', category: 'Sleep', before: '(wake)|vaknar|', after: '(wake)|vakna|vaknar|' },
    gone: [{ id: 'entry-a', category: 'Sleep', line: '(wake)|vakna|' }] }])
  expect(entries(vocab).filter(entry => entry[0] === 'Sleep')).toEqual([
    ['Sleep', '(wake)|vakna|', 'entry-b'], ['Sleep', '(wake)|vakna|vaknar|', 'entry-c'], ['Sleep', '(kind, type)|snäll|sort|', 'entry-d']])
  expect(removed).toBe(1)
  expect(saved.map(line => line.id)).toEqual(['entry-c'])
})

test("a merge's kept line can move with it", () => {
  const { vocab } = applyVocabularyUpdate(own(), [{ kind: 'merge', group: 'merged', ticked: true,
    keep: { id: 'entry-e', category: 'Life', before: '(get up)|stiga upp|', after: '(get up)|stiga upp|', to: 'Sleep' },
    gone: [{ id: 'entry-b', category: 'Sleep', line: '(wake)|vakna|' }] }])
  expect(entries(vocab)).toEqual([['Sleep', '(wake)|vakna|', 'entry-a'], ['Sleep', '(wake)|vaknar|', 'entry-c'],
    ['Sleep', '(kind, type)|snäll|sort|', 'entry-d'], ['Sleep', '(get up)|stiga upp|', 'entry-e']])
})

test('a split keeps the source id and puts new lines after it, or at the end of another category', () => {
  const { vocab, added, saved } = applyVocabularyUpdate(own(), [{ kind: 'split', group: 'split', ticked: true,
    source: { id: 'entry-a', category: 'Sleep', before: '(wake)|vakna|', after: '(wake up)|vakna|' },
    added: [{ category: 'Sleep', line: '(come to)|vakna till|' }, { category: 'Night', line: '(awake)|vaken|' }] }])
  expect(vocab.Sleep.slice(0, 3)).toEqual(['(wake up)|vakna|', '(come to)|vakna till|', '(wake)|vakna|'])
  expect(vocab.Night).toEqual(['(awake)|vaken|'])
  const ids = Object.fromEntries(vocabularyEntries(vocab).map(entry => [entry.line, entry.id]))
  expect(ids['(wake up)|vakna|']).toBe('entry-a')
  expect(ids['(come to)|vakna till|']).toMatch(/^entry-[0-9a-f]{32}$/)
  expect(ids['(awake)|vaken|']).toMatch(/^entry-[0-9a-f]{32}$/)
  expect(added).toBe(3)
  expect(saved).toEqual([{ id: 'entry-a', category: 'Sleep', before: '(wake)|vakna|', after: '(wake up)|vakna|', hintChanged: true }])
})

test('only ticked, usable rows are applied', () => {
  const rows = [
    { kind: 'change', group: 'check', ticked: false, id: 'entry-e', category: 'Life', before: '(get up)|stiga upp|', after: '(get up)|resa sig|' },
    { kind: 'unusable', group: 'unusable', ticked: true, text: 'x', reason: 'y' },
  ]
  const { vocab, touched, saved } = applyVocabularyUpdate(own(), rows)
  expect(entries(vocab)).toEqual(entries(own()))
  expect([touched, saved]).toEqual([[], []])
})

test('a line with the same English hint keeps its hints in other languages; a new English hint makes it wait', () => {
  const group = { language: 'sv', category: 'Sleep', line: '(wake up)|vakna|', forms: [], hintOverrides: { hi: ['जागना'] } }
  const kept = keptHintRecord(group, { entryId: ID, category: 'Sleep', before: '(wake up)|vakna|', after: '(wake up)|vakna|vaknar|' })
  expect(kept).toMatchObject({ entryId: ID, line: '(wake up)|vakna|vaknar|' })
  expect(kept.reviewRequired).toBeUndefined()
  const vocab = withIds({ Sleep: [['(wake up)|vakna|vaknar|', ID]] })
  const rows = createVocabularyMatcher(vocab).rows
  const index = createVocabularyHintIndex(rows, 'sv', { groups: { g: kept }, meanings: {} }, 'hi')
  expect(index.hintsFor(rows[0].line, rows[0].index)).toEqual(['जागना'])
  const reworded = keptHintRecord(group, { entryId: ID, category: 'Sleep', before: '(wake up)|vakna|', after: '(wake early)|vakna|' })
  expect(reworded).toMatchObject({ reviewRequired: true, reviewedHints: [], entryId: ID, line: '(wake early)|vakna|' })
})

test('a line already waiting keeps waiting in the same languages', () => {
  const group = { language: 'sv', category: 'Sleep', line: '(wake up)|vakna|', entryId: ID, forms: [], reviewRequired: true, reviewedHints: ['fr'] }
  const kept = keptHintRecord(group, { entryId: ID, category: 'Sleep', before: '(wake up)|vakna|', after: '(wake up)|vakna|vaknar|' })
  expect(kept).toMatchObject({ reviewRequired: true, reviewedHints: ['fr'] })
})

test('a line the app shows as waiting keeps waiting after a change with the same English hint', () => {
  // The line's English hint was edited before Sync, so its record still has the old one.
  const record = { language: 'sv', category: 'Sleep', line: '(nap)|tupplur|', entryId: ID, forms: [], hintOverrides: { fr: ['sieste'] } }
  const before = withIds({ Sleep: [['(short nap)|tupplur|', ID]] })
  const rows = createVocabularyMatcher(before).rows
  const shown = createVocabularyHintIndex(rows, 'sv', { groups: { g: record }, meanings: {} }, 'fr').groupFor(rows[0].index)
  expect(shown.reviewRequired).toBe(true)
  const kept = keptHintRecord(record, { entryId: ID, category: 'Sleep', before: '(short nap)|tupplur|', after: '(short nap)|tupplur|tupplurer|' }, shown)
  expect(kept).toMatchObject({ reviewRequired: true, reviewedHints: [], line: '(short nap)|tupplur|tupplurer|' })
  const after = createVocabularyMatcher(withIds({ Sleep: [['(short nap)|tupplur|tupplurer|', ID]] })).rows
  expect(createVocabularyHintIndex(after, 'sv', { groups: { g: kept }, meanings: {} }, 'fr').hintsFor(after[0].line, after[0].index)).toEqual([])
})

test('Sync does not make a kept line wait, but does make a reworded one wait', () => {
  const group = { language: 'sv', category: 'Sleep', line: '(wake up)|vakna|', forms: [], hintOverrides: { hi: ['जागना'] } }
  const previous = withIds({ Sleep: [['(wake up)|vakna|', ID]] })
  const next = withIds({ Sleep: [['(wake up)|vakna|vaknar|', ID]] })
  const kept = keptHintRecord(group, { entryId: ID, category: 'Sleep', before: '(wake up)|vakna|', after: '(wake up)|vakna|vaknar|' })
  const synced = synchronizeVocabularyGroups({ groups: { g: kept }, meanings: {} }, 'sv', previous, next)
  expect(synced.g?.reviewRequired).toBeUndefined()
  const untouched = synchronizeVocabularyGroups({ groups: { g: { ...group, entryId: ID } }, meanings: {} }, 'sv', previous, next)
  expect(untouched.g.reviewRequired).toBe(true)
})
