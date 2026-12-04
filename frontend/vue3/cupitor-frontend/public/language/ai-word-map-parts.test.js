import { openPart, planParts, setPartStatus, startRound } from './ai-hints-parts.js'
import { mapCategories, mapMaterial, materialItems, materialMatch, progressScope, readMapProgress, recordMapExport,
  findMapExport, restartMap, writeMapProgress, readableForm } from './ai-word-map-parts.js'

const VOC = {
  Food: ['(fry)|steka|stekte|', '(boil)|koka|', '(--kitchen--)|', '(care for)|ta hand om (någon)|', '(fry)|steka|stekte|', '(do the trick)|<*göra susen|'],
  Expansions: ['(x)|y|'],
  Empty: ['(--only a separator--)|'],
  __empty__: ['(lost)|borta|'],
}
const node = (id, word, lookup = '') => ({ id, word, lookup, x: 100, y: 100 })
const MAP = { id: 'm1', name: 'Cooking', nodes: [node('n1', 'Koka')], edges: [] }
const plan = (material, progress) => planParts(material, progress, { size: 2, mode: 'all', hasHints: () => false })

test('material is the category lines the map does not have yet, once each, in file order', () => {
  expect(mapMaterial(VOC, 'Food', MAP).map(item => item.line))
    .toEqual(['(fry)|steka|stekte|', '(care for)|ta hand om (någon)|', '(do the trick)|<*göra susen|'])
  expect(mapMaterial(VOC, 'Food', MAP)[0]).toEqual({ key: '(fry)|steka|stekte|', line: '(fry)|steka|stekte|', forms: ['steka', 'stekte'], hint: 'fry' })
  expect(mapMaterial(VOC, 'Missing', MAP)).toEqual([])
})

test('a form matches a word or any piece of its lookup, ignoring case', () => {
  const map = { ...MAP, nodes: [node('n2', 'x', 'Stekte|y'), node('n3', 'TA HAND OM')] }
  expect(mapMaterial(VOC, 'Food', map).map(item => item.hint)).toEqual(['boil', 'do the trick'])
})

test('forms read as learners read them, without bracket hints or expansion markers', () => {
  const items = materialItems(['(care for)|ta hand om (någon)|', '(do the trick)|<*göra susen|', 'hej|'])
  expect(items.map(item => item.forms)).toEqual([['ta hand om'], ['göra susen'], ['hej']])
  expect(items[2].hint).toBe('')
  expect(readableForm('  lägga  (sig)  ner ')).toBe('lägga ner')
  expect(materialMatch(items, node('n9', 'Göra susen'))).toBe(items[1])
  expect(materialMatch(items, node('n9', 'nothing', 'x|TA HAND OM'))).toBe(items[0])
  expect(materialMatch(items, node('n9', 'nothing'))).toBeNull()
})

test('categories skip Expansions and categories with nothing to offer', () => {
  expect(mapCategories(VOC)).toEqual(['Food'])
})

test('a part stays the same until it is applied, and skipped lines come back after the rest', () => {
  const material = materialItems(['(a)|a|', '(b)|b|', '(c)|c|', '(d)|d|'])
  let progress = { round: 0, parts: [] }
  const first = plan(material, progress).current
  expect(first).toEqual({ number: 1, keys: ['(a)|a|', '(b)|b|'], handedOut: false })
  progress = openPart(progress, first)
  expect(plan(material, progress).current).toEqual({ number: 1, keys: ['(a)|a|', '(b)|b|'], handedOut: true })
  progress = setPartStatus(progress, first, 'skipped')
  const second = plan(material, progress).current
  expect(second.keys).toEqual(['(c)|c|', '(d)|d|'])
  progress = setPartStatus(openPart(progress, second), second, 'saved')
  const done = plan(material, progress)
  expect([done.done, done.again, done.saved, done.total]).toEqual([true, ['(a)|a|', '(b)|b|'], 1, 2])
  expect(plan(material, startRound(progress, done.again)).current.keys).toEqual(['(a)|a|', '(b)|b|'])
})

test('each part keeps its last two downloads, and Start from the beginning drops only that map', () => {
  const entry = (exportId, mapId, category, part) => ({ exportId, mapId, mapName: 'Cooking', category, part, jobs: ['grow'], maxNewWords: 20,
    items: [['node:n1', node('n1', 'koka')]] })
  let data = readMapProgress({ getItem: () => null }, 'k')
  data.scopes[progressScope('m1', 'Food')] = openPart({ round: 0, parts: [] }, { number: 1, keys: ['(a)|a|'] })
  data.last.m1 = { jobs: ['grow'], category: 'Food', maxNewWords: 20 }
  for (const [id, mapId, category, part] of [['e1', 'm1', 'Food', 1], ['e2', 'm1', 'Food', 1], ['e3', 'm1', 'Food', 1],
    ['e4', 'm1', '', 0], ['e5', 'm2', 'Food', 1]]) data = recordMapExport(data, entry(id, mapId, category, part))
  expect(data.exports.map(item => item.exportId)).toEqual(['e2', 'e3', 'e4', 'e5'])

  const found = findMapExport(data, 'e3')
  expect(found.entry.exportId).toBe('e3')
  expect(found.scopeKey).toBe(progressScope('m1', 'Food'))
  expect(found.part).toEqual({ number: 1, keys: ['(a)|a|'], status: 'open', exports: [] })
  expect(found.snapshot.get('node:n1').word).toBe('koka')
  expect(findMapExport(data, 'e4')).toMatchObject({ scopeKey: null, part: null })
  expect(findMapExport(data, 'e1')).toBeNull()
  expect(findMapExport(data, undefined)).toBeNull()

  data = restartMap(data, 'm1')
  expect(data.exports.map(item => item.exportId)).toEqual(['e5'])
  expect(Object.keys(data.scopes)).toEqual([])
  expect(data.last.m1).toEqual({ jobs: ['grow'], category: 'Food', maxNewWords: 20 })
})

test('progress is written and read back, and anything but a version 1 record reads as empty', () => {
  const values = new Map()
  const store = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const empty = { version: 1, scopes: {}, exports: [], last: {} }
  for (const raw of ['[]', '{"version":2,"scopes":{},"exports":[],"last":{}}', 'oops', '{"version":1,"scopes":[],"exports":[],"last":{}}']) {
    values.set('k', raw)
    expect(readMapProgress(store, 'k')).toEqual(empty)
  }
  const data = { ...empty, last: { m1: { jobs: ['grow', 'fix'], category: 'Food', maxNewWords: 40 }, m2: { jobs: ['dance'], category: '', maxNewWords: 20 },
    m3: { jobs: ['fix'], category: '', maxNewWords: 7 } } }
  writeMapProgress(store, 'k', data)
  expect(readMapProgress(store, 'k').last).toEqual({ m1: { jobs: ['grow', 'fix'], category: 'Food', maxNewWords: 40 } })
})
