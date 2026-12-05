import { addWaiting, DEFAULT_PART_SIZE, EXPORTS_PER_PART, findUpdateExport, HINT_PART_SIZE, JOBS, offeredLines, PART_SIZES, progressScope, pruneWaiting,
  readUpdateProgress, recordUpdateExport, relatedLines, resolveId, restartCategory, SHORT_ID_LENGTH, shortIds, updateCategories,
  writeUpdateProgress } from './ai-vocabulary-parts.js'
import { setVocabularyEntryId } from './vocabulary-entries.js'

let counter = 0
// A vocabulary whose lines all carry entry ids, as the app's own vocabulary does.
function vocab(categories) {
  const v = {}
  for (const [name, lines] of Object.entries(categories)) {
    v[name] = [...lines]
    const seen = new Map()
    for (const line of lines) {
      const occurrence = seen.get(line) || 0
      seen.set(line, occurrence + 1)
      counter++
      setVocabularyEntryId(v, name, line, `entry-${String(counter).padStart(8, '0')}ab`, occurrence)
    }
  }
  return v
}

const memoryStore = () => {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('the values are the ones the plan fixes', () => {
  expect(JOBS).toEqual(['spelling', 'forms', 'merge', 'split', 'move'])
  expect(PART_SIZES).toEqual([50, 100, 150])
  expect(DEFAULT_PART_SIZE).toBe(100)
  expect(HINT_PART_SIZE).toBe(50)
  expect(EXPORTS_PER_PART).toBe(2)
  expect(SHORT_ID_LENGTH).toBe(8)
})

test('offered lines leave out separators, lines without a hint or form, and skipped categories', () => {
  const v = vocab({ Sleep: ['(--night--)', '()|redig|', '(wake up)|vakna|', '(nap)|'], Expansions: ['(x)|yy|'] })
  const lines = offeredLines(v, 'Sleep')
  expect(lines.map(l => l.line)).toEqual(['(wake up)|vakna|'])
  expect(lines[0]).toEqual({ key: lines[0].id, id: lines[0].id, category: 'Sleep', line: '(wake up)|vakna|' })
  expect(lines[0].id).toMatch(/^entry-/)
  expect(offeredLines(v, 'Expansions')).toEqual([])
  expect(offeredLines(v, 'Nowhere')).toEqual([])
  expect(updateCategories(v)).toEqual(['Sleep'])
})

test('a line without an entry id is not offered', () => {
  const v = { Sleep: ['(wake up)|vakna|'] }
  expect(offeredLines(v, 'Sleep')).toEqual([])
})

test('related lines repeat a form, ignoring case, bracket hints and <* marks, from any category or another part', () => {
  const v = vocab({
    Sleep: ['(wake up)|vakna|', '(sleep)|sova|', '(doze)|Slumra|', '(wake again)|vakna|', '(provide)|för<*se|'],
    Life: ['(wake)|Vakna|morna( sig)|', '(nap)|slumra|', '(supply)|förse|'],
  })
  const sleep = offeredLines(v, 'Sleep')
  expect(relatedLines(v, sleep.slice(0, 2)).map(l => l.line)).toEqual(['(wake again)|vakna|', '(wake)|Vakna|morna( sig)|'])
  expect(relatedLines(v, sleep).map(l => l.line)).toEqual(['(wake)|Vakna|morna( sig)|', '(nap)|slumra|', '(supply)|förse|'])
  const [related] = relatedLines(v, sleep.slice(0, 1))
  expect(Object.keys(related).sort()).toEqual(['category', 'id', 'line'])
})

test('short ids are 8 characters, longer only when two ids start the same way', () => {
  const ids = ['entry-3f9a01c2aa', 'entry-3f9a01c2bb', 'entry-0c5d9e3a11', 'legacy-1']
  expect([...shortIds(ids).entries()]).toEqual([
    ['entry-3f9a01c2aa', '3f9a01c2a'], ['entry-3f9a01c2bb', '3f9a01c2b'], ['entry-0c5d9e3a11', '0c5d9e3a'], ['legacy-1', 'legacy-1'],
  ])
})

test('an answer may name a line by its full id, its short id or a number', () => {
  const ids = ['entry-3f9a01c2aa', 'entry-12345678ff']
  expect(resolveId('entry-3f9a01c2aa', ids)).toBe('entry-3f9a01c2aa')
  expect(resolveId('3f9a01c2', ids)).toBe('entry-3f9a01c2aa')
  expect(resolveId(' 12345678 ', ids)).toBe('entry-12345678ff')
  expect(resolveId(12345678, ids)).toBe('entry-12345678ff')
  expect(resolveId('entry-12345678', ids)).toBe('entry-12345678ff')
  expect(resolveId('3f9a01c2', ['entry-3f9a01c2aa', 'entry-3f9a01c2bb'])).toBeNull()
  expect(resolveId('3f9a', ids)).toBeNull()
  expect(resolveId('nothere1', ids)).toBeNull()
  expect(resolveId('', ids)).toBeNull()
  expect(resolveId(null, ids)).toBeNull()
})

test('the record keeps two downloads per part and restarts one category', () => {
  let data = readUpdateProgress(memoryStore(), 'k')
  for (const exportId of ['e1', 'e2', 'e3']) data = recordUpdateExport(data, { exportId, kind: 'lines', category: 'Sleep', part: 1, jobs: ['forms'], items: [['aa', {}]] })
  data = recordUpdateExport(data, { exportId: 'h1', kind: 'hints', category: '', part: 0, languages: ['fr'], items: [] })
  data = recordUpdateExport(data, { exportId: 'l1', kind: 'lines', category: 'Life', part: 1, jobs: ['forms'], items: [] })
  expect(data.exports.map(e => e.exportId)).toEqual(['e2', 'e3', 'h1', 'l1'])
  data.scopes[progressScope('lines', 'Sleep')] = { round: 0, parts: [{ number: 1, keys: ['a'], status: 'open', exports: [] }] }
  data.scopes[progressScope('lines', 'Life')] = { round: 0, parts: [] }
  data.last = { mode: 'update', kind: 'lines', category: 'Sleep', jobs: ['forms'], size: 100 }
  data = addWaiting(data, [{ id: 'x', category: 'Sleep', before: '(a)|bb|', line: '(c)|bb|', hints: {} }])
  const found = findUpdateExport(data, 'e3')
  expect(found.snapshot.get('aa')).toEqual({})
  expect(found.scopeKey).toBe(progressScope('lines', 'Sleep'))
  expect(found.part.number).toBe(1)
  expect(findUpdateExport(data, 'h1')).toMatchObject({ scopeKey: null, part: null })
  expect(findUpdateExport(data, 'nope')).toBeNull()
  expect(findUpdateExport(data, '')).toBeNull()
  const restarted = restartCategory(data, 'Sleep')
  expect(Object.keys(restarted.scopes)).toEqual([progressScope('lines', 'Life')])
  expect(restarted.exports.map(e => e.exportId)).toEqual(['h1', 'l1'])
  expect(restarted.last).toEqual(data.last)
  expect(restarted.waiting).toEqual(data.waiting)
})

test('the record round-trips through the store', () => {
  const store = memoryStore()
  const data = addWaiting(readUpdateProgress(store, 'k'), [{ id: 'x', category: 'Sleep', before: '(a)|bb|', line: '(c)|bb|', hints: { fr: ['b'] } }])
  writeUpdateProgress(store, 'k', { ...data, last: { mode: 'new' } })
  expect(readUpdateProgress(store, 'k')).toEqual({ ...data, last: { mode: 'new' } })
})

test('an unreadable or wrongly shaped record reads as empty, and bad choices and waiting lines are dropped', () => {
  const empty = { version: 1, scopes: {}, exports: [], last: {}, waiting: [] }
  for (const raw of [null, 'not json', '[]', '{"version":2,"scopes":{}}', '{"version":1}']) {
    const store = memoryStore()
    if (raw !== null) store.setItem('k', raw)
    expect(readUpdateProgress(store, 'k')).toEqual(empty)
  }
  const store = memoryStore()
  store.setItem('k', JSON.stringify({ version: 1, scopes: {}, exports: [{ exportId: 'e', kind: 'odd', items: [] }, { exportId: 'f', kind: 'lines', items: [] }],
    last: { mode: 'sideways', kind: 'hints', category: 3, jobs: ['fly'], size: 75 },
    waiting: [{ id: 'a', category: 'S', before: 'x', line: 'y' }, { id: 'b', category: 'S', before: 'x', line: 'y', hints: {} }] }))
  const data = readUpdateProgress(store, 'k')
  expect(data.last).toEqual({ kind: 'hints' })
  expect(data.exports.map(e => e.exportId)).toEqual(['f'])
  expect(data.waiting.map(w => w.id)).toEqual(['b'])
})

test('waiting lines are replaced by id and pruned by the check', () => {
  const item = (id, line) => ({ id, category: 'Sleep', before: '(a)|bb|', line, hints: { fr: ['x'] } })
  let data = readUpdateProgress(memoryStore(), 'k')
  data = addWaiting(data, [item('a', '(one)|bb|'), item('b', '(two)|bb|')])
  data = addWaiting(data, [item('a', '(three)|bb|')])
  expect(data.waiting.map(w => [w.id, w.line])).toEqual([['a', '(three)|bb|'], ['b', '(two)|bb|']])
  expect(pruneWaiting(data, w => w.id !== 'a').waiting.map(w => w.id)).toEqual(['b'])
})
