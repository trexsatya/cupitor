import { applyVocabularyEdits, stageVocabularyEdits, vocabularyEditsPatch, acknowledgeVocabularyEdits, parseVocabularyEdits } from './vocabulary-edit-batch.js'

const catalog = () => ({ version: 1, meanings: {}, groups: { reduce: {
  language: 'sv', category: 'Verbs', line: '(reduce)|reducera|', forms: [], hintOverrides: { hi: ['घटाना'] },
} }, sharedHints: {} })
const groupPatch = (base, hints) => ({ groups: { reduce: { ...base.groups.reduce, hintOverrides: { ...base.groups.reduce.hintOverrides, hi: hints } } } })

test('several saves form one durable batch and the last edit to a field wins', () => {
  const base = catalog()
  let pending = stageVocabularyEdits([], base, groupPatch(base, ['कम करना']))
  const shown = applyVocabularyEdits(base, pending)
  pending = stageVocabularyEdits(pending, shown, groupPatch(shown, ['कम करना', 'घटाना']))
  pending = stageVocabularyEdits(pending, applyVocabularyEdits(base, pending), { sharedHints: { hi: { reduce: ['कम करना'] } } })
  pending = parseVocabularyEdits(JSON.parse(JSON.stringify(pending)))
  expect(pending).toHaveLength(2)
  expect(vocabularyEditsPatch(base, pending).groups.reduce.hintOverrides.hi).toEqual(['कम करना', 'घटाना'])
  expect(applyVocabularyEdits(base, pending).sharedHints.hi.reduce).toEqual(['कम करना'])
  expect(base).toEqual(catalog())
})

test('loading another language keeps its hints outside the pending changes', () => {
  const base = catalog()
  const pending = stageVocabularyEdits([], base, groupPatch(base, ['कम करना']))
  const loaded = catalog()
  loaded.groups.reduce.hintOverrides.th = ['ลด']
  const patch = vocabularyEditsPatch(loaded, pending)
  expect(patch.groups.reduce.hintOverrides).toEqual({ hi: ['कम करना'], th: ['ลด'] })
  expect(pending).toHaveLength(1)
})

test('reverting a local edit removes it from the batch', () => {
  const base = catalog()
  const pending = stageVocabularyEdits([], base, groupPatch(base, []))
  expect(stageVocabularyEdits(pending, applyVocabularyEdits(base, pending), groupPatch(base, ['घटाना']))).toEqual([])
})

test('removing an override survives reload and preserves other languages', () => {
  const base = catalog()
  base.groups.reduce.hintOverrides.th = ['ลด']
  const pending = stageVocabularyEdits([], base, { groups: { reduce: { ...base.groups.reduce, hintOverrides: { th: ['ลด'] } } } })
  expect(applyVocabularyEdits(base, JSON.parse(JSON.stringify(pending))).groups.reduce.hintOverrides).toEqual({ th: ['ลด'] })
  const oneLanguage = catalog()
  const removed = { ...oneLanguage.groups.reduce }
  delete removed.hintOverrides
  const removals = stageVocabularyEdits([], oneLanguage, { groups: { reduce: removed } })
  const loadedLater = catalog()
  loadedLater.groups.reduce.hintOverrides.th = ['ลด']
  expect(applyVocabularyEdits(loadedLater, removals).groups.reduce.hintOverrides).toEqual({ th: ['ลด'] })
})

test('conflicting remote hints are detected while unrelated remote hints are retained', () => {
  const base = catalog()
  const pending = stageVocabularyEdits([], base, groupPatch(base, ['कम करना']))
  const remote = catalog()
  remote.groups.reduce.category = 'Updated category'
  expect(vocabularyEditsPatch(remote, pending).groups.reduce.category).toBe('Updated category')
  remote.groups.reduce.hintOverrides.hi = ['काटना']
  expect(() => vocabularyEditsPatch(remote, pending)).toThrow(/changed in the repository/)
  expect(applyVocabularyEdits(remote, pending).groups.reduce.hintOverrides.hi).toEqual(['कम करना'])
})

test('a further save during syncing stays queued against the uploaded value', () => {
  const base = catalog()
  const sent = stageVocabularyEdits([], base, groupPatch(base, ['कम करना']))
  const shown = applyVocabularyEdits(base, sent)
  const latest = stageVocabularyEdits(sent, shown, groupPatch(shown, ['छोटा करना']))
  const remaining = acknowledgeVocabularyEdits(latest, sent)
  expect(vocabularyEditsPatch(shown, remaining).groups.reduce.hintOverrides.hi).toEqual(['छोटा करना'])
  expect(acknowledgeVocabularyEdits(sent, sent)).toEqual([])
  const reverted = stageVocabularyEdits(sent, shown, groupPatch(base, ['घटाना']), sent)
  expect(vocabularyEditsPatch(shown, acknowledgeVocabularyEdits(reverted, sent)).groups.reduce.hintOverrides.hi).toEqual(['घटाना'])
})
