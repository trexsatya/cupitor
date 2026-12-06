import { mergeVocabulary, parseVocabularyFile, vocabularyToText } from './vocab-merge.js'
import { identifyNewVocabularyEntries, vocabularyEntries } from './vocabulary-entries.js'
import { changeVocabularyCatalog, mergeVocabularyCatalogs, synchronizeVocabularyGroups, VOCABULARY_CATALOG_PATH } from './vocabulary-hints.js'
import { catalogJSON, createVocabularyCatalogReader, packVocabularyCatalog, packVocabularyStream,
  parseVocabularyStorageIndex, readVocabularyStream, vocabularyCatalogRecords, VOCABULARY_STORAGE_INDEX, VOCABULARY_STORAGE_PATH } from './vocabulary-catalog-storage.js'

const shared = 'db/language/shared/'
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const valueAt = (records, key) => Object.hasOwn(records || {}, key) ? records[key] : undefined
const keysOf = (...values) => [...new Set(values.flatMap(value => value && typeof value === 'object' ? Object.keys(value) : []))]

// The storage records each pending edit names, by stream. Only these records
// are written to a stream this device never loaded: anything else in it is
// unknown here and stays as the repository has it.
// A meaning-hints record holds a language's hints and examples together; an
// edit to one keeps the other as the repository has it.
function meaningHintParts(live, desired, parts) {
  const value = { ...live }
  for (const part of parts) {
    if (desired?.[part] === undefined) delete value[part]
    else value[part] = desired[part]
  }
  return Object.keys(value).length ? value : undefined
}

export function editedVocabularyRecords(edits, target) {
  const result = new Map()
  // part: the field of a meaning-hints record the edit changed (h: hints,
  // e: examples); none means the whole record.
  const add = (stream, key, part) => {
    if (!result.has(stream)) result.set(stream, new Map())
    const parts = result.get(stream)
    if (!part) parts.set(key, null)
    else if (parts.get(key) !== null) parts.set(key, new Set([...(parts.get(key) || []), part]))
  }
  for (const { path, before, after } of edits || []) {
    const [kind, id, field, language] = path
    if (kind === 'sharedHints') { if (field !== undefined) add('shared-hints/' + id, field); continue }
    if (kind === 'groups' && (field === undefined || field === 'hintOverrides')) {
      const codes = language !== undefined ? [language]
        : field ? keysOf(before, after) : keysOf(before?.hintOverrides, after?.hintOverrides)
      for (const code of codes) add('hints/' + target + '/' + code, id)
    }
    if (kind === 'meanings') {
      for (const [name, part] of [['hints', 'h'], ['examples', 'e']]) {
        if (field !== undefined && field !== name) continue
        const codes = language !== undefined ? [language] : field ? keysOf(before, after) : keysOf(before?.[name], after?.[name])
        for (const code of codes) add('meaning-hints/' + code, id, part)
      }
    }
  }
  return result
}

// A dynamic plan is recomputed against a pinned commit on every retry. The
// vocabulary, changed chunks and their index are published in one Git commit.
export function vocabularyCommitFiles({ path, baselineText, local, language, catalog, catalogBaseline,
  storageSnapshot, patch = {}, edits = [], assertCurrent = () => {} }) {
  let result
  identifyNewVocabularyEntries(local)
  return {
    files: [{ path, getContent: () => { throw new Error('Prepare the vocabulary storage transaction before writing.') } }],
    async prepareFiles(snapshot) {
      assertCurrent()
      const remoteText = await snapshot.read(path)
      const next = mergeVocabulary(baselineText, local, remoteText || '')
      identifyNewVocabularyEntries(next)
      const text = vocabularyToText(next)
      const byId = new Map(vocabularyEntries(next).filter(entry => entry.id).map(entry => [entry.id, entry]))
      for (const group of Object.values(patch.groups || {})) {
        if (!group.entryId) continue
        const entry = byId.get(group.entryId)
        if (!entry || entry.category !== group.category || entry.line !== group.line) {
          throw new Error('This vocabulary entry changed in the repository. Reload before editing its hints.')
        }
      }
      const groups = synchronizeVocabularyGroups(catalog, language, parseVocabularyFile(baselineText), next)
      const changes = { ...patch, groups: { ...groups, ...patch.groups } }
      const liveIndex = parseVocabularyStorageIndex(await snapshot.read(VOCABULARY_STORAGE_PATH))
      if (!!liveIndex !== !!storageSnapshot?.index && storageSnapshot) throw new Error('Vocabulary storage changed. Reload before saving.')
      const writes = new Map()
      let index
      const immutable = new Map(storageSnapshot?.files)
      const read = async relative => {
        if (writes.has(relative)) return writes.get(relative)
        if (immutable.has(relative)) return immutable.get(relative)
        return snapshot.read(shared + relative)
      }
      if (!liveIndex) {
        const raw = await snapshot.read(VOCABULARY_CATALOG_PATH)
        const live = changeVocabularyCatalog(raw, catalogBaseline, changes)
        // Keep every language and meaning, including legacy Hindi and seeds.
        const updated = { ...live, ...mergeVocabularyCatalogs(catalog, live) }
        if (live.attribution) updated.attribution = live.attribution
        const packed = await packVocabularyCatalog(updated)
        index = packed.index
        for (const entry of packed.files) writes.set(...entry)
      } else {
        if (!storageSnapshot?.index) throw new Error('Reload the vocabulary catalog before saving.')
        const updated = changeVocabularyCatalog(JSON.stringify(catalog), catalog, changes)
        const edited = editedVocabularyRecords(edits, language)
        const editedLanguages = [...edited.keys()].flatMap(name => name.startsWith('hints/' + language + '/')
          ? [name.slice(('hints/' + language + '/').length)] : /^(meaning|shared)-hints\//.test(name) ? [name.split('/')[1]] : [])
        const patchLanguages = [...Object.keys(patch.sharedHints || {}),
          ...Object.values(patch.groups || {}).flatMap(group => Object.keys(group.hintOverrides || {})), ...editedLanguages]
        const hintLanguages = [...new Set([...storageSnapshot.loadedLanguages, ...patchLanguages])]
        const desired = await vocabularyCatalogRecords(updated, { targets: [language], hintLanguages })
        const names = new Set([...desired.keys(), ...storageSnapshot.records.keys()])
        index = { ...liveIndex, streams: { ...liveIndex.streams },
          hintLanguages: [...new Set([...(liveIndex.hintLanguages || []), ...patchLanguages])].sort() }
        for (const name of names) {
          // Reader snapshots contain only the hint languages this device loaded.
          // A stream it never loaded has no known starting point: only the
          // records its pending edits name are written there, as edited.
          const loaded = storageSnapshot.records.has(name)
          const before = storageSnapshot.records.get(name) || {}, after = desired.get(name) || {}
          const touched = loaded
            ? [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => !same(valueAt(before, key), valueAt(after, key)))
            : [...(edited.get(name)?.keys() || [])]
          if (!touched.length) continue
          const current = await readVocabularyStream(liveIndex, name, read)
          for (const entry of current.files) immutable.set(...entry)
          const records = { ...current.records }
          for (const key of touched) {
            const expected = valueAt(before, key), live = valueAt(records, key), desired = valueAt(after, key)
            if (loaded && !same(live, expected) && !same(live, desired)) {
              throw new Error('This vocabulary hint or source revision changed in the repository. Reload before editing it.')
            }
            const parts = loaded ? null : edited.get(name).get(key)
            const value = parts ? meaningHintParts(live, desired, parts) : desired
            if (value === undefined) delete records[key]
            else records[key] = value
          }
          const packed = await packVocabularyStream(name, records)
          index.streams[name] = packed.root
          for (const [file, text] of packed.files) if (!immutable.has(file)) writes.set(file, text)
        }
        writes.set(VOCABULARY_STORAGE_INDEX, catalogJSON(index))
      }
      const reader = createVocabularyCatalogReader({ read, target: language, vocabulary: () => next })
      await reader.initialize()
      for (const code of storageSnapshot?.loadedLanguages || ['en']) await reader.loadLanguage(code)
      const nextCatalog = await reader.catalog()
      const state = reader.snapshot()
      result = { text, catalog: nextCatalog, storage: state, storageWrites: writes }
      assertCurrent()
      return [{ path, getContent: () => { assertCurrent(); return text } }, ...[...writes].map(([relative, value]) => ({
        path: shared + relative, getContent: () => { assertCurrent(); return value },
      }))]
    },
    result: () => result,
  }
}
