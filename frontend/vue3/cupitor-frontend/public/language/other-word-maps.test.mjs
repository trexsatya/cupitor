import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { configure } from './data-source.js'
import { emptyMap, readMap } from './word-map-model.js'
import { splitWordMaps, OTHER_MAP_PREFIX } from './word-maps-store.js'
import { loadOtherWordMaps, cachedOtherWordMaps, resetOtherWordMaps } from './other-word-maps.js'
import { setOwners } from './account-state.js'

const other = { login: 'bob', name: 'Bob', repo: 'bob-data', branch: 'main' }
const account = (extra = {}) => ({ login: 'alice', repo: 'cupitor-data', branch: 'main', other, ...extra })
const BASE = 'https://raw.githubusercontent.com/bob/bob-data/main/db/language/swedish/'
const map = (id, name = id) => readMap({ ...emptyMap(name), id })

// Serves `files` (path under the language root -> text) and counts requests.
function server(files) {
  const urls = []
  const fetchFn = async url => {
    urls.push(url)
    const text = files[url.startsWith(BASE) ? decodeURIComponent(url.slice(BASE.length)) : null]
    return text == null ? { ok: false, status: 404 } : { ok: true, status: 200, text: async () => text }
  }
  return { fetchFn, urls }
}
async function splitFiles(maps) {
  const { root, files } = await splitWordMaps(maps)
  return { 'word-maps.json': JSON.stringify(root), ...Object.fromEntries(files) }
}

beforeEach(() => {
  globalThis.window = { location: { href: 'https://cupitor.test/language.html?lang=swedish' } }
  globalThis.location = { search: '?lang=swedish' }
  resetOtherWordMaps()
  configure(account())
})

test('a missing root file means they have no maps', async () => {
  const s = server({})
  assert.deepEqual(await loadOtherWordMaps({ fetchFn: s.fetchFn }), [])
  assert.deepEqual(s.urls, [BASE + 'word-maps.json'])
})

test('the split format is read from the root and each part, with prefixed ids', async () => {
  const s = server(await splitFiles([map('a', 'Alpha'), map('b', 'Beta')]))
  const maps = await loadOtherWordMaps({ fetchFn: s.fetchFn })
  assert.deepEqual(maps.map(m => [m.id, m.name]), [[OTHER_MAP_PREFIX + 'a', 'Alpha'], [OTHER_MAP_PREFIX + 'b', 'Beta']])
  assert.equal(s.urls.length, 3)
})

test('a legacy root array is read without part files', async () => {
  const s = server({ 'word-maps.json': JSON.stringify([map('a', 'Alpha')]) })
  const maps = await loadOtherWordMaps({ fetchFn: s.fetchFn })
  assert.deepEqual(maps.map(m => m.id), [OTHER_MAP_PREFIX + 'a'])
  assert.equal(s.urls.length, 1)
})

test('a listed part that is missing is an error, kept for a minute, then tried again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const files = await splitFiles([map('a'), map('b')])
  const path = Object.keys(files).find(p => p.startsWith('word-maps/'))
  const part = files[path]
  delete files[path]
  const s = server(files)
  await assert.rejects(loadOtherWordMaps({ fetchFn: s.fetchFn }), /Missing word map file/)
  assert.equal(cachedOtherWordMaps(), null)
  files[path] = part
  const requests = s.urls.length
  // Searching again within the minute does not fetch everything again.
  await assert.rejects(loadOtherWordMaps({ fetchFn: s.fetchFn }), /Missing word map file/)
  assert.equal(s.urls.length, requests)
  t.mock.timers.tick(60 * 1000)
  assert.equal((await loadOtherWordMaps({ fetchFn: s.fetchFn })).length, 2)
})

test('with Word maps unticked, nothing is requested', async () => {
  configure(account({ otherData: { wordMaps: false } }))
  const s = server(await splitFiles([map('a')]))
  assert.deepEqual(await loadOtherWordMaps({ fetchFn: s.fetchFn }), [])
  assert.equal(s.urls.length, 0)
  assert.equal(cachedOtherWordMaps(), null)
})

test('without another learner, nothing is requested', async () => {
  configure(account({ other: null }))
  const s = server({})
  assert.deepEqual(await loadOtherWordMaps({ fetchFn: s.fetchFn }), [])
  assert.equal(s.urls.length, 0)
})

test('the result is kept per other learner for the page session', async () => {
  const s = server(await splitFiles([map('a')]))
  const first = await loadOtherWordMaps({ fetchFn: s.fetchFn })
  const requests = s.urls.length
  assert.equal(await loadOtherWordMaps({ fetchFn: s.fetchFn }), first)
  assert.equal(cachedOtherWordMaps(), first)
  assert.equal(s.urls.length, requests)
  configure(account({ other: { ...other, login: 'carol', repo: 'carol-data' } }))
  assert.equal(cachedOtherWordMaps(), null)
})

test('a switch of account while loading rejects the old load', async () => {
  let release
  const gate = new Promise(r => { release = r })
  const files = await splitFiles([map('a')])
  const fetchFn = async url => { await gate; return server(files).fetchFn(url) }
  const pending = loadOtherWordMaps({ fetchFn })
  configure(account({ other: { ...other, login: 'carol', repo: 'carol-data' } }))
  release()
  await assert.rejects(pending, e => e.code === 'stale-data-source')
})

test('maps the owner of the language marked as not shared are left out', async () => {
  setOwners({ swedish: other })
  try {
    const hidden = readMap({ ...emptyMap('Hidden'), id: 'h', shared: false })
    const shown = readMap({ ...emptyMap('Shown'), id: 's', shared: true })
    const plain = map('p', 'Plain')
    const s = server(await splitFiles([hidden, shown, plain]))
    const maps = await loadOtherWordMaps({ fetchFn: s.fetchFn })
    assert.deepEqual(maps.map(m => m.id), [OTHER_MAP_PREFIX + 's', OTHER_MAP_PREFIX + 'p'])
  } finally { setOwners(null) }
})

test('a not shared mark from someone who does not own the language is ignored', async () => {
  const hidden = readMap({ ...emptyMap('Hidden'), id: 'h', shared: false })
  const s = server(await splitFiles([hidden]))
  const maps = await loadOtherWordMaps({ fetchFn: s.fetchFn })
  assert.deepEqual(maps.map(m => m.id), [OTHER_MAP_PREFIX + 'h'])
})
