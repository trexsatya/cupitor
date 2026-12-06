const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const object = value => value != null && typeof value === 'object' && !Array.isArray(value)
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
const at = (value, path) => path.reduce((item, key) => item && Object.hasOwn(item, key) ? item[key] : undefined, value)
const keyOf = change => JSON.stringify(change.path)

export function parseVocabularyEdits(value) {
  if (!Array.isArray(value)) return []
  return value.filter(change => Array.isArray(change?.path) && change.path.length >= 2 &&
    ['groups', 'meanings', 'sharedHints'].includes(change.path[0]) &&
    change.path.every(key => typeof key === 'string' && !['__proto__', 'prototype', 'constructor'].includes(key)))
    .map(copy)
}

// Keep field-level intent: loading another hint language must not turn its
// previously-unloaded fields into deletions, or replace an earlier edit.
export function stageVocabularyEdits(pending, catalog, patch, inFlight = []) {
  const changes = new Map(parseVocabularyEdits(pending).map(change => [keyOf(change), change]))
  const uploading = new Set(inFlight.map(keyOf))
  const visit = (before, after, path) => {
    if (same(before, after)) return
    if ((object(before) || before === undefined) && (object(after) || after === undefined)) {
      for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
        visit(before?.[key], after?.[key], [...path, key])
      }
      return
    }
    const key = JSON.stringify(path), previous = changes.get(key)
    const original = previous ? previous.before : before
    if (same(original, after) && !uploading.has(key)) changes.delete(key)
    else changes.set(key, copy({ path, before: original, after }))
  }
  for (const kind of ['groups', 'meanings', 'sharedHints']) {
    // A patch contains complete group/meaning records; shared hints contain
    // only the cues actually edited in each language.
    for (const [id, value] of Object.entries(patch[kind] || {})) {
      if (kind === 'sharedHints') {
        for (const [cue, hints] of Object.entries(value)) visit(catalog[kind]?.[id]?.[cue], hints, [kind, id, cue])
      } else visit(catalog[kind]?.[id], value, [kind, id])
    }
  }
  return [...changes.values()]
}

// The hint language a change is in, or undefined for one that is not.
function changeLanguage([kind, id, field, language]) {
  if (kind === 'sharedHints') return id
  if (kind === 'groups' && field === 'hintOverrides') return language
  if (kind === 'meanings' && (field === 'hints' || field === 'examples')) return language
}

// loadedLanguages: the hint languages the catalog holds. A change in another
// language can't be checked here, as the catalog doesn't hold that language;
// the save writes it as edited.
export function applyVocabularyEdits(catalog, pending, { checkConflicts = false, loadedLanguages } = {}) {
  if (!pending.length) return catalog
  const result = copy(catalog)
  for (const change of parseVocabularyEdits(pending)) {
    const live = at(result, change.path)
    const language = changeLanguage(change.path)
    const checkable = !loadedLanguages || language === undefined || loadedLanguages.includes(language)
    if (checkConflicts && checkable && !same(live, change.before) && !same(live, change.after)) {
      throw new Error('A vocabulary hint changed in the repository. Your edits are kept on this device; resolve the conflict before syncing.')
    }
    let parent = result
    for (const key of change.path.slice(0, -1)) {
      if (!object(parent[key])) parent[key] = {}
      parent = parent[key]
    }
    const key = change.path.at(-1)
    if (change.after === undefined) delete parent[key]
    else parent[key] = copy(change.after)
  }
  return result
}

export function vocabularyEditsPatch(catalog, pending, { loadedLanguages } = {}) {
  const updated = applyVocabularyEdits(catalog, pending, { checkConflicts: true, loadedLanguages })
  const patch = {}
  for (const { path: [kind, id, cue] } of parseVocabularyEdits(pending)) {
    patch[kind] ||= {}
    if (kind === 'sharedHints') {
      patch[kind][id] ||= {}
      patch[kind][id][cue] = updated[kind][id][cue]
    } else patch[kind][id] = updated[kind][id]
  }
  return patch
}

// A save during an upload remains queued against the value just uploaded.
export function acknowledgeVocabularyEdits(pending, sent) {
  const uploaded = new Map(sent.map(change => [keyOf(change), change]))
  return pending.flatMap(change => {
    const previous = uploaded.get(keyOf(change))
    if (!previous) return [change]
    return same(change.after, previous.after) ? [] : [copy({ ...change, before: previous.after })]
  })
}

export function vocabularyEditCount(pending) {
  return new Set(pending.map(({ path }) => JSON.stringify(path.slice(0, path[0] === 'sharedHints' ? 3 : 2)))).size
}
