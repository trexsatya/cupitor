import { materialItems } from './ai-word-map-parts.js'
import { applyWordMapChanges, reviewWordMap, settleTicks } from './ai-word-map-review.js'
import { readMap } from './word-map-model.js'
import { boxesOverlap } from './word-map-placement.js'

const node = (id, word, extra = {}) => ({ id, word, x: 400, y: 400, lookup: '', note: '', color: '#dc3636', textColor: '#ffffff',
  shape: 'rectangle', images: [], ...extra })
const edge = (id, from, to, extra = {}) => ({ id, from, to, relation: 'association', label: '', note: '', source: '', uncertain: false,
  dashed: false, lineStyle: '', marker: '', arrows: 'none', ...extra })
const MAP = {
  nodes: [node('n1', 'laga mat', { x: 1200, y: 800 }), node('n2', 'steka', { x: 760, y: 560, note: 'to fry' }), node('n3', 'koka', { x: 1640, y: 560 })],
  edges: [edge('e1', 'n1', 'n2'), edge('e2', 'n1', 'n3')],
}
const copyOf = map => new Map([...map.nodes.map(item => ['node:' + item.id, item]), ...map.edges.map(item => ['edge:' + item.id, item])])
const MATERIAL = materialItems(['(bake)|baka|bakade|', '(grill)|grilla|', '(roast)|rosta|'])
const ALL = ['grow', 'fix', 'images', 'tidy']
const review = (answer, over = {}) => reviewWordMap({ answer: { nodes: [], edges: [], ...answer }, map: MAP, snapshot: copyOf(MAP),
  exportId: 'x1', jobs: ALL, maxNewWords: 2, material: MATERIAL, categoryName: 'Food', ...over })
const shape = rows => rows.map(row => [row.group, row.kind, row.op, row.ticked])
const reasons = rows => rows.map(row => row.reason || '')
const CLASH = 'You changed this after downloading the file.'
const NO_COPY = "This answer came from another device or an older file, so the app can't tell whether you changed this since."
const UNASKED = "You didn't ask for this."

const FULL = {
  nodes: [{ id: 'new1', word: 'baka', x: 1200, y: 300 }, { id: 'n2', note: 'to fry in a pan' }, { id: 'n3', remove: true }, { id: 'n1', x: 1100 }],
  edges: [{ from: 'new1', to: 'n1', relation: 'made from' }, { from: 'n2', to: 'n1', relation: 'opposite of' }, { id: 'e1', label: 'fry' },
    { id: 'e2', remove: true }],
}

test('each kind of change gets its own group, in order, ticked', () => {
  const rows = review(FULL)
  expect(shape(rows)).toEqual([
    ['newWords', 'node', 'add', true], ['changedWords', 'node', 'change', true], ['removedWords', 'node', 'remove', true],
    ['newLinks', 'edge', 'add', true], ['newLinks', 'edge', 'add', true], ['changedLinks', 'edge', 'change', true],
    ['removedLinks', 'edge', 'remove', true], ['layout', 'layout', 'move', true],
  ])
  const [added, changed, removed, link] = rows
  expect(added).toMatchObject({ target: 'new1', word: 'baka', fields: { word: 'baka', x: 1200, y: 300, lookup: 'baka|bakade' } })
  expect(changed).toMatchObject({ target: 'n2', word: 'steka', fields: { note: 'to fry in a pan' }, before: { note: 'to fry' } })
  expect(removed).toMatchObject({ target: 'n3', word: 'koka', connections: 1 })
  expect(link).toMatchObject({ from: 'new1', to: 'n1', ends: ['baka', 'laga mat'], fields: { relation: 'made from' }, needs: [added.key], existing: ['n1'] })
  expect(rows[5]).toMatchObject({ target: 'e1', ends: ['laga mat', 'steka'], fields: { label: 'fry' }, before: { label: '' } })
  expect(rows[7]).toMatchObject({ moves: [{ id: 'n1', x: 1100, y: 800 }], kept: 0 })
  expect(new Set(rows.map(row => row.key)).size).toBe(rows.length)
})

test('words and connections the answer leaves out, or leaves as they are, make no rows', () => {
  expect(review({})).toEqual([])
  expect(review({ nodes: [{ id: 'n2', note: 'to fry' }], edges: [{ id: 'e1', relation: 'association' }] })).toEqual([])
})

test('an answer that repeats the whole map unchanged offers nothing', () => {
  expect(review({ nodes: JSON.parse(JSON.stringify(MAP.nodes)), edges: JSON.parse(JSON.stringify(MAP.edges)) })).toEqual([])
  expect(review({ nodes: JSON.parse(JSON.stringify(MAP.nodes)), edges: JSON.parse(JSON.stringify(MAP.edges)) }, { snapshot: null })).toEqual([])
})

test('values written the way the app would store them anyway are not changes', () => {
  const answer = { nodes: [{ id: 'n1', color: '#DC3636', shape: null, textColor: 'FFF', images: null }],
    edges: [{ id: 'e1', uncertain: 0, arrows: 'sideways', lineStyle: 'wavy', relation: '' }] }
  expect(review(answer)).toEqual([])
})

test('ids written as numbers match the words they name', () => {
  const map = { nodes: [node('3', 'tre'), node('n1', 'laga mat', { x: 1200 })], edges: [] }
  const rows = review({ nodes: [{ id: 3, note: 'three' }], edges: [{ from: 3, to: 'n1', relation: 'means' }] }, { map, snapshot: copyOf(map) })
  expect(shape(rows)).toEqual([['changedWords', 'node', 'change', true], ['newLinks', 'edge', 'add', true]])
  expect(rows[0].target).toBe('3')
  expect(rows[1]).toMatchObject({ from: '3', to: 'n1', needs: [], existing: ['3', 'n1'] })
})

test('a position written as text is placed by the app for a new word, and refused for a changed one', () => {
  const rows = review({ nodes: [{ id: 'new1', word: 'baka', x: '1200', y: 300 }, { id: 'n2', x: '5', note: 'to fry well' }] })
  expect(shape(rows)).toEqual([['newWords', 'node', 'add', true], ['changedWords', 'node', 'change', true], ['unusable', 'node', 'change', false]])
  expect('x' in rows[0].fields || 'y' in rows[0].fields).toBe(false)
  expect(rows[1].fields).toEqual({ note: 'to fry well' })
  expect(rows[2]).toMatchObject({ target: 'n2', reason: 'Positions must be numbers.' })
})

test('a field the learner also changed since the download needs a look, while the rest of the word goes through', () => {
  const now = { ...MAP, nodes: MAP.nodes.map(item => (item.id === 'n2' ? { ...item, note: 'mine' } : item)) }
  const rows = review({ nodes: [{ id: 'n2', note: 'AI note', lookup: 'steka|stekte' }] }, { map: now })
  expect(shape(rows)).toEqual([['changedWords', 'node', 'change', true], ['check', 'node', 'change', false]])
  expect(rows[0].fields).toEqual({ lookup: 'steka|stekte' })
  expect(rows[1]).toMatchObject({ fields: { note: 'AI note' }, before: { note: 'mine' }, reason: CLASH })
})

test('without a saved copy, changes, removals and moves need a look, and new words do not', () => {
  const rows = review(FULL, { snapshot: null })
  expect(shape(rows).map(([group, kind, op]) => [group, kind, op])).toEqual([
    ['newWords', 'node', 'add'], ['newLinks', 'edge', 'add'], ['newLinks', 'edge', 'add'],
    ['check', 'node', 'change'], ['check', 'node', 'remove'], ['check', 'edge', 'change'], ['check', 'edge', 'remove'], ['check', 'layout', 'move'],
  ])
  expect(reasons(rows).slice(3)).toEqual([NO_COPY, NO_COPY, NO_COPY, NO_COPY, NO_COPY])
})

test('moves become one row: a word the learner moved stays, and moves nobody asked for need a look', () => {
  const now = { ...MAP, nodes: MAP.nodes.map(item => (item.id === 'n2' ? { ...item, x: 700, y: 500 } : item)) }
  const moved = review({ nodes: [{ id: 'n1', x: 1000, y: 700 }, { id: 'n2', x: 800, y: 600 }] }, { map: now })
  expect(shape(moved)).toEqual([['layout', 'layout', 'move', true]])
  expect(moved[0]).toMatchObject({ moves: [{ id: 'n1', x: 1000, y: 700 }], kept: 1 })
  const unasked = review({ nodes: [{ id: 'n1', x: 1000, y: 700 }, { id: 'n3', y: 600 }] }, { jobs: ['grow', 'fix'] })
  expect(shape(unasked)).toEqual([['check', 'layout', 'move', false]])
  expect(unasked[0]).toMatchObject({ moves: [{ id: 'n1', x: 1000, y: 700 }, { id: 'n3', x: 1640, y: 600 }], reason: UNASKED })
})

test('changes no ticked job covers need a look', () => {
  const rows = review({ nodes: [{ id: 'new1', word: 'baka' }, { id: 'n2', note: 'x', images: ['https://example.com/a.png'], shape: 'ellipse' }],
    edges: [{ id: 'e2', remove: true }] }, { jobs: ['images'] })
  expect(shape(rows)).toEqual([['changedWords', 'node', 'change', true], ['check', 'node', 'add', false], ['check', 'node', 'change', false],
    ['check', 'edge', 'remove', false]])
  expect(rows[0].fields).toEqual({ images: ['https://example.com/a.png'] })
  expect(rows[2].fields).toEqual({ note: 'x', shape: 'ellipse' })
  expect(reasons(rows).slice(1)).toEqual([UNASKED, UNASKED, UNASKED])
})

test('given the learner wrote their own request, then changes no ticked job covers go through, since the request may ask for them', () => {
  const answer = { nodes: [{ id: 'new1', word: 'pizza' }, { id: 'n2', note: 'x', images: ['https://example.com/a.png'], shape: 'ellipse' }, { id: 'n3', remove: true }],
    edges: [{ id: 'e2', remove: true }, { from: 'n2', to: 'n1', relation: 'opposite of' }, { id: 'e1', label: 'fry' }] }
  const rows = review(answer, { jobs: [], request: true, material: null })
  expect(rows.filter(row => row.group === 'check')).toEqual([])
  expect(rows.every(row => row.ticked)).toBe(true)
  expect(rows.find(row => row.op === 'add' && row.kind === 'node')).toMatchObject({ group: 'newWords', word: 'pizza' })
  // Without the request, the same answer needs a look.
  expect(reasons(review(answer, { jobs: [], material: null })).filter(Boolean).length).toBeGreaterThan(0)
  // Growing keeps its own limits on new words.
  expect(review({ nodes: [{ id: 'b', word: 'pizza' }] }, { request: true })[0]).toMatchObject({ group: 'check', reason: "This word isn't from Food." })
})

test('new words are held back when not asked for, already there, not from the category, or past the limit', () => {
  const rows = review({ nodes: [{ id: 'a', word: 'baka' }, { id: 'b', word: 'pizza' }, { id: 'c', word: 'Steka' }, { id: 'd', word: 'grilla' },
    { id: 'e', word: 'rosta', lookup: 'rosta|rostade' }] })
  expect(rows.map(row => [row.group, row.target, row.reason || ''])).toEqual([
    ['newWords', 'a', ''], ['newWords', 'd', ''], ['check', 'b', "This word isn't from Food."], ['check', 'c', 'The map already has this word.'],
    ['check', 'e', 'More than the 2 new words you asked for.'],
  ])
  expect(rows[4].fields.lookup).toBe('rosta|rostade')
  expect(review({ nodes: [{ id: 'a', word: 'baka' }] }, { jobs: ['fix'] })[0]).toMatchObject({ group: 'check', reason: UNASKED })
  expect(review({ nodes: [{ id: 'b', word: 'pizza' }] }, { material: null })[0]).toMatchObject({ group: 'newWords' })
})

test('the same answer pasted again after applying it offers nothing', () => {
  const applied = { nodes: [...MAP.nodes, node('x1-new1', 'baka')], edges: [...MAP.edges, edge('z9', 'x1-new1', 'n1', { relation: 'made from' })] }
  const answer = { nodes: [{ id: 'new1', word: 'baka' }], edges: [{ from: 'new1', to: 'n1', relation: 'made from' }] }
  expect(review(answer, { map: applied })).toEqual([])
})

test('connections that cannot be made are refused with a reason', () => {
  const rows = review({ edges: [{ from: 'zzz', to: 'n1' }, { from: 'n1', to: 'n1' }, { id: 'e1', from: 'n3', label: 'x' }, { id: 'e9', remove: true }] })
  expect(rows.map(row => [row.group, row.reason])).toEqual([
    ['unusable', "This connects to a word that isn't in the map or the answer."], ['unusable', 'A connection needs two different words.'],
    ['unusable', 'To move a connection, remove it and add a new one.'], ['unusable', 'There is no connection with this id to remove.'],
  ])
  expect(review({ edges: [{ from: 'n1', to: 'n2', relation: 'association' }] })).toEqual([])
})

test('words that cannot be used are refused with a reason', () => {
  const rows = review({ nodes: [{ id: 'a', word: '  ' }, { id: 'b', word: 'x'.repeat(501) }, { id: 'c', word: 'baka', images: ['data:image/png;base64,AA'] },
    { id: 'n9', remove: true }, 'oops', { id: 'n2', word: '' }] })
  expect(rows.map(row => row.reason)).toEqual(['A word needs text.', 'Use at most 500 characters and 24 lines.', 'Images must be https:// links.',
    'There is no word with this id to remove.', "This isn't a word or a connection.", 'A word needs text.'])
  expect(rows.every(row => row.group === 'unusable' && !row.ticked)).toBe(true)
})

test('the map holds at most 500 words and 2,000 connections', () => {
  const nodes = Array.from({ length: 499 }, (_, i) => node('w' + i, 'w' + i))
  const words = review({ nodes: [{ id: 'a', word: 'baka' }, { id: 'b', word: 'grilla' }] }, { map: { nodes, edges: [] }, snapshot: null })
  expect(words.map(row => [row.group, row.reason || ''])).toEqual([['newWords', ''], ['unusable', "The map can't hold more than 500 words."]])
  const edges = Array.from({ length: 2000 }, (_, i) => edge('e' + i, 'n1', 'n2', { relation: 'r' + i }))
  const links = review({ edges: [{ from: 'n2', to: 'n1', relation: 'means' }] }, { map: { nodes: MAP.nodes, edges }, snapshot: null })
  expect(links.map(row => row.reason)).toEqual(["The map can't hold more than 2,000 connections."])
})

test('the answer listing a word or a connection twice is refused', () => {
  expect(() => review({ nodes: [{ id: 'n2', note: 'a' }, { id: 'n2', remove: true }] })).toThrow(expect.objectContaining({ name: 'ExchangeError' }))
  expect(() => review({ edges: [{ id: 'e1', label: 'a' }, { id: 'e1', label: 'b' }] })).toThrow(/twice/)
})

test('a connection follows its new word, and a removal and a connection to that word exclude each other', () => {
  const rows = review({ nodes: [{ id: 'new1', word: 'baka' }, { id: 'n3', remove: true }], edges: [{ from: 'new1', to: 'n3', relation: 'means' }] })
  const [word, removal, link] = rows
  expect(shape(rows)).toEqual([['newWords', 'node', 'add', true], ['removedWords', 'node', 'remove', true], ['newLinks', 'edge', 'add', false]])

  link.ticked = true
  settleTicks(rows, link)
  expect([word.ticked, removal.ticked, link.ticked]).toEqual([true, false, true])

  word.ticked = false
  settleTicks(rows, word)
  expect(link.ticked).toBe(false)

  link.ticked = true
  settleTicks(rows, link)
  expect(word.ticked).toBe(true)

  removal.ticked = true
  settleTicks(rows, removal)
  expect(link.ticked).toBe(false)

  removal.ticked = false
  settleTicks(rows, removal)
  word.ticked = false
  settleTicks(rows, word)
  word.ticked = true
  settleTicks(rows, word)
  expect(link.ticked).toBe(true)
})

const applyAll = (rows, map = MAP) => applyWordMapChanges(map, rows, { exportId: 'x1' })
const byId = (map, id) => map.nodes.find(item => item.id === id)

test('applying every row gives a valid map with the new word and the changes, and without the removals', () => {
  const before = JSON.stringify(MAP)
  const next = applyAll(review(FULL))
  expect(JSON.stringify(MAP)).toBe(before)
  expect(() => readMap({ version: 1, name: 'Cooking', ...next })).not.toThrow()
  expect(next.nodes.map(item => item.id)).toEqual(['n1', 'n2', 'x1-new1'])
  expect(byId(next, 'n2').note).toBe('to fry in a pan')
  expect([byId(next, 'n1').x, byId(next, 'n1').y]).toEqual([1100, 800])
  expect(byId(next, 'x1-new1')).toMatchObject({ word: 'baka', lookup: 'baka|bakade', x: 1200, y: 300 })
  expect(next.edges.map(item => [item.from, item.to, item.relation, item.label]))
    .toEqual([['n1', 'n2', 'association', 'fry'], ['x1-new1', 'n1', 'made from', ''], ['n2', 'n1', 'opposite of', '']])
  expect(new Set(next.edges.map(item => item.id)).size).toBe(3)
})

test('an unticked new word takes its connections with it', () => {
  const rows = review(FULL)
  rows.find(row => row.kind === 'node' && row.op === 'add').ticked = false
  const next = applyAll(rows)
  expect(byId(next, 'x1-new1')).toBeUndefined()
  expect(next.edges.some(item => item.relation === 'made from')).toBe(false)
})

test('a ticked row from Please check is applied like any other', () => {
  const now = { ...MAP, nodes: MAP.nodes.map(item => (item.id === 'n2' ? { ...item, note: 'mine' } : item)) }
  const rows = review({ nodes: [{ id: 'n2', note: 'AI note' }] }, { map: now })
  expect(applyAll(rows, now).nodes[1].note).toBe('mine')
  rows[0].ticked = true
  expect(applyAll(rows, now).nodes[1].note).toBe('AI note')
})

test('moves stay on the canvas, and a new word without a position lands clear of the others', () => {
  const next = applyAll(review({ nodes: [{ id: 'n1', x: 5000, y: 800 }, { id: 'new1', word: 'baka' }], edges: [{ from: 'new1', to: 'n2' }] }))
  expect(byId(next, 'n1').x).toBe(2320)
  const added = byId(next, 'x1-new1')
  expect(next.nodes.filter(item => item !== added).some(item => boxesOverlap(item, added))).toBe(false)
})

test('without a download to name them, new words get fresh ids', () => {
  const next = applyWordMapChanges(MAP, review({ nodes: [{ id: 'new1', word: 'baka' }] }), { exportId: undefined })
  const added = next.nodes[3]
  expect(added.word).toBe('baka')
  expect(added.id).not.toMatch(/new1/)
})

test('pasting the same answer again offers nothing after applying it, and the same changes again after Undo', () => {
  const first = review(FULL)
  const next = applyAll(first)
  expect(review(FULL, { map: next })).toEqual([])
  expect(review(FULL)).toEqual(review(FULL))
  expect(review(FULL).map(row => row.key)).toEqual(first.map(row => row.key))
})

test('a new word written with an expansion marker reads as learners read it', () => {
  const material = materialItems(['(do the trick)|<*göra susen|'])
  const [row] = review({ nodes: [{ id: 'a', word: '<*göra susen' }] }, { material })
  expect(row).toMatchObject({ group: 'newWords', word: 'göra susen', fields: { word: 'göra susen', lookup: 'göra susen' } })
})

test('a word that becomes plain text gets the plain text colour, unless its colour was chosen', () => {
  const map = { ...MAP, nodes: [MAP.nodes[0], { ...MAP.nodes[1], textColor: '#ff0000' }, MAP.nodes[2]] }
  const next = applyAll(review({ nodes: [{ id: 'n1', shape: 'text' }, { id: 'n2', shape: 'text' }, { id: 'n3', shape: 'text', textColor: '#00ff00' }] },
    { map, snapshot: copyOf(map) }), map)
  expect(next.nodes.map(item => [item.shape, item.textColor])).toEqual([['text', '#263343'], ['text', '#ff0000'], ['text', '#00ff00']])
})
