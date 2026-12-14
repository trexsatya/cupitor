import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { legacyUserDataKeys, backupRecordCheck } from './user-data.js'
import { openUserDataStore } from './user-data-store.js'
import { loadAccount, storageOwner } from './account-state.js'

const emptyStorage = () => ({ getItem: () => null, key: () => null, length: 0 })
const folderCatalog = JSON.stringify({ Resa: { updatedAt: 1764800000000, deleted: false } })

for (const account of [{ login: 'alice', repo: 'data', branch: 'main' }, { login: null, repo: null, branch: null }]) {
  test(`a device backup exported with playlist folders restores (${storageOwner(account)})`, async () => {
    const storage = emptyStorage(), suffix = '@' + storageOwner(account)
    const store = await openUserDataStore({ scope: JSON.stringify([storageOwner(account), 'swedish']),
      indexedDB: new IDBFactory(), legacyStorage: storage, legacyKeys: legacyUserDataKeys(account, 'swedish', storage) })
    // Names exactly as the playlist page writes them.
    store.setItem('cupitor:playlistFolders:swedish' + suffix, folderCatalog)
    store.setItem('cupitor:playlistFolders:swedish' + suffix + ':base', folderCatalog)
    store.setItem('cupitor:recordings' + suffix, JSON.stringify({ Default: { items: {} } }))
    await store.flush()
    const backup = JSON.parse(JSON.stringify(store.exportData()))
    store.setItem('cupitor:playlistFolders:swedish' + suffix + ':base', '{}')
    await store.importData(backup, backupRecordCheck(backup, account, 'swedish', storage))
    assert.equal(store.getItem('cupitor:playlistFolders:swedish' + suffix + ':base'), folderCatalog)
    const foreign = { ...backup, values: { ...backup.values, 'cupitor:account': '{}' } }
    await assert.rejects(store.importData(foreign, backupRecordCheck(foreign, account, 'swedish', storage)),
      /unsupported record/)
    store.close()
  })
}

test('playlist folders and their last-synced copy migrate from localStorage for a signed-in learner', async () => {
  const account = { login: 'alice', repo: 'data', branch: 'main' }
  const values = new Map([
    ['cupitor:playlistFolders:swedish@alice', folderCatalog],
    ['cupitor:playlistFolders:swedish@alice:base', folderCatalog],
  ])
  const storage = { getItem: key => values.get(key) ?? null, key: i => [...values.keys()][i], get length() { return values.size } }
  const store = await openUserDataStore({ scope: JSON.stringify(['alice', 'swedish']), indexedDB: new IDBFactory(),
    legacyStorage: storage, legacyKeys: legacyUserDataKeys(account, 'swedish', storage) })
  assert.equal(store.getItem('cupitor:playlistFolders:swedish@alice'), folderCatalog)
  assert.equal(store.getItem('cupitor:playlistFolders:swedish@alice:base'), folderCatalog)
  store.close()
})

test('mixed-language pending edits and captures migrate independently without duplicating them into another repository',async()=>{
  const account={login:'alice',repo:'data',branch:'main'},indexedDB=new IDBFactory()
  const values=new Map(Object.entries({
    'cupitor:pendingVocab@alice':JSON.stringify({lang:'spanish',categories:{Words:['hola']}}),
    'cupitor:pendingSrtEdits@alice':JSON.stringify({
      'db/language/swedish/srts/a.sv.srt':{1:{newText:'Hej'}},
      'db/language/spanish/srts/b.es.srt':{1:{newText:'Hola'}},
    }),
    'cupitor:capturedSubtitles@alice':JSON.stringify([
      {id:'swedish',detail:{sourceLang:'sv'}},{id:'spanish',detail:{sourceLang:'es'}},
    ]),
    'cupitor:wordMaps:swedish@alice:base:["alice","data","main","swedish"]':'[]',
    'cupitor:wordMaps:swedish@alice:base:["alice","another","main","swedish"]':'[]',
  }))
  const storage={getItem:key=>values.get(key)??null,key:i=>[...values.keys()][i],get length(){return values.size}}
  const open=(language,repo='data')=>openUserDataStore({scope:JSON.stringify([language,repo]),indexedDB,legacyStorage:storage,
    legacyKeys:legacyUserDataKeys({...account,repo},language,storage)})
  const swedish=await open('swedish'),spanish=await open('spanish')
  assert.equal(swedish.getItem('cupitor:pendingVocab@alice'),null)
  assert.equal(JSON.parse(spanish.getItem('cupitor:pendingVocab@alice')).lang,'spanish')
  for (const [language,store,id] of [['swedish',swedish,'swedish'],['spanish',spanish,'spanish']]) {
    assert.ok(Object.keys(JSON.parse(store.getItem('cupitor:pendingSrtEdits@alice'))).every(path=>path.includes('/'+language+'/')))
    assert.deepEqual(JSON.parse(store.getItem('cupitor:capturedSubtitles@alice')).map(item=>item.id),[id])
    store.close()
  }
  const other=await open('swedish','another')
  assert.equal(other.getItem('cupitor:pendingSrtEdits@alice'),null)
  assert.equal(other.getItem('cupitor:wordMaps:swedish@alice:base:["alice","another","main","swedish"]'),'[]')
  other.close()
  assert.equal(JSON.parse(values.get('cupitor:capturedSubtitles@alice')).length,2)
})

test('anonymous migration does not claim or copy an owner log; a confirmed owner can still recover it', async () => {
  const indexedDB = new IDBFactory(), key = 'cupitor:practiceLog:swedish'
  const original = JSON.stringify({ weeks: { '2026-W48': { Reading: { goal: 'Owner private goal' } } } })
  const values = new Map([[key, original]])
  const storage = { getItem: key => values.get(key) ?? null, key: i => [...values.keys()][i], get length() { return values.size } }
  const anonymous = loadAccount(storage)
  const owner = { login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null }
  const open = account => openUserDataStore({ scope: storageOwner(account), indexedDB, legacyStorage: storage,
    legacyKeys: legacyUserDataKeys(account, 'swedish', storage) })
  const visitor = await open(anonymous)
  assert.equal(visitor.getItem(key), null)
  visitor.setItem(key + '@~guest', JSON.stringify({ weeks: {} }))
  await visitor.flush(); visitor.close()
  const confirmed = await open(owner)
  assert.equal(confirmed.getItem(key), original)
  assert.equal(confirmed.getItem(key + '@~guest'), null)
  confirmed.close()
  assert.equal(values.get(key), original)
})

test('AI exchange snapshots are a known device record, so a backup holding them can be restored', () => {
  const storage = { getItem: () => null, key: () => null, length: 0 }
  const spec = legacyUserDataKeys({ login: 'alice', repo: 'data', branch: 'main' }, 'swedish', storage)
    .find(item => item.key === 'cupitor:aiExchange:snapshots@alice')
  assert.ok(spec, 'snapshot key is listed')
  spec.validate('[]')
  assert.throws(() => spec.validate('{}'))
})

test('AI hints progress is a known device record, so a backup holding it can be restored', () => {
  const storage = { getItem: () => null, key: () => null, length: 0 }
  const spec = legacyUserDataKeys({ login: 'alice', repo: 'data', branch: 'main' }, 'swedish', storage)
    .find(item => item.key === 'cupitor:aiHints:progress:swedish@alice')
  assert.ok(spec, 'progress key is listed')
  spec.validate('{"version":1,"size":150,"scopes":{}}')
  assert.throws(() => spec.validate('[]'))
})

test('Edit with AI progress for word maps is a known device record, so a backup holding it can be restored', () => {
  const storage = { getItem: () => null, key: () => null, length: 0 }
  const spec = legacyUserDataKeys({ login: 'alice', repo: 'data', branch: 'main' }, 'swedish', storage)
    .find(item => item.key === 'cupitor:aiWordMap:progress:swedish@alice')
  assert.ok(spec, 'progress key is listed')
  spec.validate('{"version":1,"scopes":{},"exports":[],"last":{}}')
  assert.throws(() => spec.validate('[]'))
})

test('Ask AI to update vocabulary progress is a known device record, so a backup holding it can be restored', () => {
  const storage = { getItem: () => null, key: () => null, length: 0 }
  const spec = legacyUserDataKeys({ login: 'alice', repo: 'data', branch: 'main' }, 'swedish', storage)
    .find(item => item.key === 'cupitor:aiVocabulary:progress:swedish@alice')
  assert.ok(spec, 'progress key is listed')
  spec.validate('{"version":1,"scopes":{},"exports":[],"last":{},"waiting":[]}')
  assert.throws(() => spec.validate('[]'))
})

test('AI hints review list is a known device record, so a backup holding it can be restored', () => {
  const storage = { getItem: () => null, key: () => null, length: 0 }
  const spec = legacyUserDataKeys({ login: 'alice', repo: 'data', branch: 'main' }, 'swedish', storage)
    .find(item => item.key === 'cupitor:aiHints:review:swedish@alice')
  assert.ok(spec, 'review list key is listed')
  spec.validate('{"version":1,"byHintLanguage":{"hi":[{"key":"cook","category":"Food","entryId":"a"}]}}')
  assert.throws(() => spec.validate('[]'))
})
