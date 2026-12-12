import { vocabularyEntries } from './vocabulary-entries.js'
import { stripBracketHints, stripExpansionMarkers } from './vocab-search.js'
import { isProperlyBracketed, ownLines, parseVocabularyFile } from './vocab-merge.js'

export const VOCABULARY_CATALOG_FILE = 'vocabulary-meanings.json'
export const GENERATED_HINDI_HINTS_FILE = 'vocabulary-hints-hi.json'
export const SHARED_HINTS_DIRECTORY = 'vocabulary-hints'
export const VOCABULARY_CATALOG_PATH = 'db/language/shared/' + VOCABULARY_CATALOG_FILE

export function normalizeHint(value, language) {
  const text = value.normalize('NFC').trim().replace(/\s+/gu, ' ')
  return language ? text.toLocaleLowerCase(language) : text.toLowerCase()
}

// Split a cue list while keeping any qualifiers with their phrase.
export function splitVocabularyHints(value) {
  let depth = 0
  let start = 0
  const hints = []
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++
    else if (value[i] === ')') depth--
    else if ((value[i] === ',' || value[i] === ';') && depth === 0) {
      hints.push(value.slice(start, i).trim())
      start = i + 1
    }
  }
  hints.push(value.slice(start).trim())
  return [...new Set(hints.filter(Boolean))]
}

const leadingHint = /^\(((?:[^()]|\([^()]*\))+?)\)$/u
const trailingHint = /^([^()]+?)\s+\(([^()]+)\)$/u

export function vocabularyLineParts(line) {
  const segments = line.split('|').map(part => part.trim()).filter(Boolean)
  const leading = segments[0]?.match(leadingHint)
  if (leading && isProperlyBracketed(segments[0])) {
    return { hints: splitVocabularyHints(leading[1]), forms: segments.slice(1) }
  }
  // Some single-form lines use the legacy "hacer (do,make)" format.
  const trailing = segments.length === 1 && segments[0].match(trailingHint)
  if (trailing && isProperlyBracketed(segments[0])) {
    return { hints: splitVocabularyHints(trailing[2]), forms: [trailing[1].trim()] }
  }
  return { hints: [], forms: segments }
}

export function replaceEnglishVocabularyHints(line, hints) {
  const cue = hints.length ? '(' + hints.join(', ') + ')' : ''
  if (cue && (!leadingHint.test(cue) || /[|\r\n]/u.test(cue) || !isProperlyBracketed(cue))) {
    throw new Error('Use commas between English hints and balance parentheses and brackets.')
  }

  const segments = line.split('|')
  const first = segments.findIndex(part => part.trim())
  const part = segments[first].trim()
  if (leadingHint.test(part) && isProperlyBracketed(part)) {
    if (cue) segments[first] = segments[first].replace(part, () => cue)
    else segments.splice(first, 1)
  } else {
    const legacy = segments.filter(segment => segment.trim()).length === 1 && part.match(trailingHint)
    if (legacy && isProperlyBracketed(part)) {
      segments[first] = segments[first].replace(part, () => legacy[1].trimEnd())
    }
    if (cue) segments.unshift(cue)
  }
  return segments.join('|')
}

const rowKey = (category, line) => JSON.stringify([category, vocabularyLineParts(line)])
const formKey = text => normalizeHint(stripExpansionMarkers(stripBracketHints(text)))
const idPattern = /^[a-z0-9-]{1,80}$/u
const languagePattern = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u
const record = value => !!value && typeof value === 'object' && !Array.isArray(value)
const validId = value => typeof value === 'string' && idPattern.test(value)
const validLanguage = value => typeof value === 'string' && languagePattern.test(value)
  && Intl.getCanonicalLocales(value).length === 1
const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string' && !!item.trim())
const entriesAre = (value, predicate) => record(value) && Object.entries(value).every(([key, item]) => predicate(key, item))

// A hint language as typed or written by an AI ("PT_br", " th "), or null.
export function canonicalHintLanguage(value) {
  if (typeof value !== 'string') return null
  try {
    const tag = Intl.getCanonicalLocales(value.trim().replace(/_/gu, '-'))[0]
    return validLanguage(tag) ? tag : null
  } catch (_) {
    return null
  }
}

export function parseVocabularyHintLanguages(text = '') {
  const languages = new Set()
  for (const line of text.split(/\r?\n/u)) {
    const value = line.trim()
    try {
      if (validLanguage(value)) languages.add(Intl.getCanonicalLocales(value)[0])
    } catch (_) { /* Ignore malformed language tags. */ }
  }
  return [...languages]
}

// Each line contains an English cue, =, and one or more pipe-separated hints.
export function parseVocabularyHintTranslations(text = '', language) {
  const byEnglish = new Map()
  for (const line of text.split(/\r?\n/u)) {
    const equals = line.indexOf('=')
    if (equals < 1 || line.trimStart().startsWith('#')) continue
    const english = normalizeHint(line.slice(0, equals), 'en')
    const aliases = byEnglish.get(english) || new Map()
    for (const part of line.slice(equals + 1).split('|')) {
      const key = normalizeHint(part, language)
      if (key && !aliases.has(key)) aliases.set(key, part.trim())
    }
    if (english && aliases.size) byEnglish.set(english, aliases)
  }
  return new Map([...byEnglish].map(([english, aliases]) => [english, [...aliases.values()]]))
}

export function parseVocabularyCatalog(raw) {
  if (raw == null) return { version: 1, meanings: {}, groups: {} }
  const value = JSON.parse(raw)
  const validMeaning = (id, item) => validId(id) && record(item) &&
    typeof item.label === 'string' && !!item.label.trim() &&
    entriesAre(item.hints, (language, hints) => validLanguage(language) && strings(hints)) &&
    (item.examples === undefined || entriesAre(item.examples, (language, text) =>
      validLanguage(language) && typeof text === 'string'))
  const validGroup = (id, item) => validId(id) && record(item) &&
    validLanguage(item.language) && typeof item.category === 'string' && typeof item.line === 'string' &&
    (item.entryId === undefined || validId(item.entryId)) &&
    (item.deleted === undefined || typeof item.deleted === 'boolean') &&
    (item.reviewRequired === undefined || typeof item.reviewRequired === 'boolean') &&
    (item.reviewedHints === undefined || (Array.isArray(item.reviewedHints) && item.reviewedHints.every(validLanguage))) &&
    (item.hintOverrides === undefined || entriesAre(item.hintOverrides, (language, hints) =>
      validLanguage(language) && strings(hints))) &&
    (item.meanings === undefined || (Array.isArray(item.meanings) && item.meanings.every(validId))) &&
    Array.isArray(item.forms) && new Set(item.forms.map(form => form?.id)).size === item.forms.length &&
    item.forms.every(form => record(form) && validId(form.id) && typeof form.text === 'string' &&
      Array.isArray(form.meanings) && form.meanings.every(validId))
  if (value?.version !== 1 || !entriesAre(value.meanings, validMeaning) || !entriesAre(value.groups, validGroup) ||
      (value.sharedHints !== undefined && !entriesAre(value.sharedHints, (language, entries) =>
        validLanguage(language) && entriesAre(entries, (cue, hints) =>
          !!cue && normalizeHint(cue, 'en') === cue && strings(hints))))) {
    throw new Error('The vocabulary meanings file has an unsupported format.')
  }
  return value
}

export function mergeVocabularyCatalogs(...catalogs) {
  const meanings = Object.create(null)
  for (const catalog of catalogs) {
    for (const [id, meaning] of Object.entries(catalog.meanings || {})) {
      const previous = meanings[id]
      meanings[id] = previous?.label === meaning.label ? { ...meaning,
        hints: { ...previous.hints, ...meaning.hints },
        ...((previous.examples || meaning.examples) ? { examples: { ...previous.examples, ...meaning.examples } } : {}),
      } : meaning
    }
  }
  const sharedHints = Object.create(null)
  for (const catalog of catalogs) {
    for (const [language, entries] of Object.entries(catalog.sharedHints || {})) {
      sharedHints[language] ||= Object.create(null)
      Object.assign(sharedHints[language], entries)
    }
  }
  return {
    version: 1,
    meanings,
    groups: Object.assign(Object.create(null), ...catalogs.map(catalog => catalog.groups)),
    sharedHints,
  }
}

// Merge only records touched by the editor. The repository write retries on
// branch updates, so concurrent edits to another record can go through.
export function changeVocabularyCatalog(raw, baseline, patch) {
  const live = parseVocabularyCatalog(raw)
  for (const kind of ['meanings', 'groups']) {
    for (const [id, value] of Object.entries(patch[kind] || {})) {
      if (JSON.stringify(Object.hasOwn(live[kind], id) ? live[kind][id] : undefined) !==
          JSON.stringify(Object.hasOwn(baseline[kind], id) ? baseline[kind][id] : undefined)) {
        throw new Error('This meaning or vocabulary group changed in the repository. Reload before editing it.')
      }
      live[kind][id] = value
    }
  }
  for (const [language, changes] of Object.entries(patch.sharedHints || {})) {
    live.sharedHints ||= {}
    const entries = Object.assign(Object.create(null), live.sharedHints[language])
    const previous = baseline.sharedHints?.[language]
    for (const [cue, hints] of Object.entries(changes)) {
      if (JSON.stringify(entries[cue]) !== JSON.stringify(previous && Object.hasOwn(previous, cue) ? previous[cue] : undefined)) {
        throw new Error('This shared hint changed in the repository. Reload before editing it.')
      }
      entries[cue] = hints
    }
    live.sharedHints[language] = entries
  }
  return live
}

export function sharedVocabularyHints(catalog, language, translations, cue) {
  const key = normalizeHint(cue, 'en')
  const entries = catalog.sharedHints?.[language]
  return entries && Object.hasOwn(entries, key) ? entries[key] : translations?.get(key) || []
}

export function assertVocabularyRow(raw, baselineRaw, category, line) {
  const baseline = ownLines(parseVocabularyFile(baselineRaw), category)
  const remote = ownLines(parseVocabularyFile(raw), category)
  if (baseline.includes(line) && !remote.includes(line)) {
    throw new Error('This vocabulary line changed in the repository. Reload before editing it.')
  }
}

// Preserve the older form links when ordinary text edits move or correct a row.
export function reviseVocabularyGroup(group, previousLine, { category, line }) {
  const previous = vocabularyLineParts(previousLine).forms.map(text => normalizeHint(text))
  const updated = vocabularyLineParts(line).forms
  const byName = new Map(updated.map(text => [normalizeHint(text), text]))
  const previousNames = new Set(previous)
  const changed = previous.length === updated.length
    ? updated.map((text, index) => ({ text, oldName: previous[index] }))
      .filter(({ text, oldName }) => normalizeHint(text) !== oldName)
    : []
  const correction = changed.length === 1 && !byName.has(changed[0].oldName) &&
      !previousNames.has(normalizeHint(changed[0].text)) ? changed[0] : null

  const forms = group.forms.flatMap(form => {
    const name = normalizeHint(form.text)
    if (!previousNames.has(name)) return []
    const text = byName.get(name) ?? (correction?.oldName === name ? correction.text : undefined)
    return text === undefined ? [] : [{ ...form, text }]
  })
  const next = { ...group, category, line, forms }
  delete next.id
  delete next.row
  delete next.deleted
  if (group.entryId && vocabularyHintContentChanged(previousLine, line)) {
    next.reviewRequired = true
    next.reviewedHints = []
  }
  if (group.meanings) next.meanings = group.meanings
  if (group.hintOverrides) next.hintOverrides = group.hintOverrides
  return next
}

// A text change cannot be classified reliably as a spelling correction or a
// new meaning. Keep the translation, but require review before using it again.
export function vocabularyContentSignature(line) {
  const { hints, forms } = vocabularyLineParts(line)
  return JSON.stringify([hints.map(h => normalizeHint(h, 'en')).sort(), forms.map(formKey).sort()])
}
export function vocabularyHintContentChanged(before, after) {
  return vocabularyContentSignature(before) !== vocabularyContentSignature(after)
}

export function vocabularyGroupLinks(rows, language, catalog) {
  const exact = new Map(), byId = new Map(), byCategory = new Map()
  const put = (map, key, item) => {
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(item)
  }
  for (const row of rows) {
    put(exact, rowKey(row.category, row.line), row)
    put(byCategory, row.category, row)
    if (row.entryId) put(byId, row.entryId, row)
  }
  const signature = texts => JSON.stringify(texts.map(formKey).sort())
  const cues = texts => JSON.stringify(texts.map(h => normalizeHint(h, 'en')).sort())
  return Object.entries(catalog.groups || {}).filter(([, group]) => group.language === language).map(([id, group]) => {
    if (group.deleted) return [id, group, undefined]
    // Once bound, never fall back to text: a deleted ID must not find a new row.
    let candidates = group.entryId ? byId.get(group.entryId) : exact.get(rowKey(group.category, group.line))
    if (!group.entryId && !candidates?.length) {
      const { hints, forms } = vocabularyLineParts(group.line)
      const linked = new Set((group.meanings?.length || group.hintOverrides
        ? forms : group.forms.filter(form => form.meanings.length).map(form => form.text)).map(formKey))
      candidates = (byCategory.get(group.category) || []).filter(row => {
        const parts = vocabularyLineParts(row.line)
        return signature(parts.forms) === signature(forms) ||
          (hints.length && cues(parts.hints) === cues(hints) && parts.forms.some(form => linked.has(formKey(form))))
      })
    }
    return [id, group, candidates?.length === 1 ? candidates[0] : undefined]
  })
}

// Migrate existing packs without changing their IDs, overrides or attribution.
// The file markers provide identity; category/line are readable snapshots only.
export function synchronizeVocabularyGroups(catalog, language, previous, next) {
  const rows = vocab => vocabularyEntries(vocab).filter(entry => entry.line.trim()).map((entry, index) =>
    ({ ...entry, entryId: entry.id, index }))
  const nextById = new Map(rows(next).filter(row => row.entryId).map(row => [row.entryId, row]))
  const groups = {}
  const covered = new Set()
  for (const [id, group, row] of vocabularyGroupLinks(rows(previous), language, catalog)) {
    if (group.deleted) continue
    const entryId = group.entryId || row?.entryId
    if (!entryId) continue // Ambiguous legacy rows need explicit reconciliation.
    const updatedRow = nextById.get(entryId)
    if (!updatedRow && !row) continue // An unloaded/other vocabulary is not a deletion.
    const bound = { ...group, entryId }
    // First adoption preserves already-curated legacy hints. Review is for
    // changes to the live row, not old spelling differences in a seed pack.
    const previousLine = group.entryId ? group.line : row.line
    const updated = updatedRow ? reviseVocabularyGroup(bound, previousLine, updatedRow) : { ...bound, deleted: true }
    if (updatedRow) covered.add(entryId)
    if (JSON.stringify(group) !== JSON.stringify(updated)) groups[id] = updated
  }
  for (const row of rows(next)) {
    if (!row.entryId || covered.has(row.entryId) || !vocabularyLineParts(row.line).hints.length) continue
    groups[row.entryId] = { language, category: row.category, line: row.line, forms: [], entryId: row.entryId }
  }
  return groups
}

export async function vocabularyHintGroupId(language, row) {
  const encoded = new TextEncoder().encode(JSON.stringify([language, rowKey(row.category, row.line)]))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded)
  return 'hints-' + [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createVocabularyHintIndex(rows, target, catalog, source, translations = new Map()) {
  const byEnglish = new Map()
  const byPhrase = new Map()
  const byMeaning = new Map()
  const byRow = new Map()
  const sharedEdits = new Map(Object.entries(catalog.sharedHints?.[source] || {}))
  const sharedForLine = hints => {
    if (!sharedEdits.size) return undefined
    const cues = hints.map(hint => normalizeHint(hint, 'en'))
    if (!cues.some(cue => sharedEdits.has(cue))) return undefined
    return [...new Set(cues.flatMap(cue => sharedEdits.get(cue) ?? translations.get(cue) ?? []))]
  }
  const editedRows = new Map()
  const put = (map, key, value) => {
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(value)
  }
  for (const row of rows) {
    const { hints, forms } = vocabularyLineParts(row.line)
    if (!forms.length) continue
    const edited = sharedForLine(hints)
    if (edited) editedRows.set(row.index, edited)
    for (const hint of hints) put(byEnglish, normalizeHint(hint, 'en'), row)
  }
  for (const [id, group, row] of vocabularyGroupLinks(rows, target, catalog)) {
    const previous = row && byRow.get(row.index)
    const preferred = !previous || (!!group.entryId !== !!previous.entryId
      ? !!group.entryId : !!group.storagePlaceholder !== !!previous.storagePlaceholder
        ? !group.storagePlaceholder : group.hintOverrides || !previous.hintOverrides)
    if (row && preferred) {
      const current = group.entryId ? reviseVocabularyGroup(group, group.line, row) : group
      byRow.set(row.index, { id, ...current, row })
    }
  }
  const usable = group => group && (!group.reviewRequired || group.reviewedHints?.includes(source))
  const overrides = new Map()
  if (source !== 'en') {
    for (const row of rows) {
      const group = byRow.get(row.index)
      if (group && !usable(group)) {
        overrides.set(row.index, { aliases: [], keys: new Set() })
        continue
      }
      const aliases = group?.hintOverrides?.[source] ?? editedRows.get(row.index)
      if (!aliases) continue
      const keys = new Set(aliases.map(alias => normalizeHint(alias, source)))
      overrides.set(row.index, { aliases, keys })
      for (const key of keys) put(byPhrase, key, { row, aliases })
    }
  }
  for (const [english, matchingRows] of byEnglish) {
    if (source === 'en') {
      for (const row of matchingRows) put(byPhrase, english, { row })
      continue
    }
    const aliases = translations.get(english)
    if (!aliases) continue
    for (const row of matchingRows) {
      if (overrides.has(row.index)) continue
      const group = byRow.get(row.index)
      const local = usable(group) ? group.meanings : undefined
      // An explicit group hint can give this row a narrower meaning.
      if (local?.some(id => catalog.meanings[id]?.hints[source] !== undefined)) continue
      for (const alias of aliases) put(byPhrase, normalizeHint(alias, source), { row, sharedAliases: aliases })
    }
  }
  for (const group of byRow.values()) {
    if (!usable(group)) continue
    for (const meaning of group.meanings || []) put(byMeaning, meaning, { row: group.row })
    const available = new Set(vocabularyLineParts(group.row.line).forms.map(text => normalizeHint(text)))
    for (const form of group.forms) {
      const key = normalizeHint(form.text)
      if (!key || !available.has(key)) continue
      for (const meaning of form.meanings) put(byMeaning, meaning, { row: group.row, form: key })
    }
  }
  for (const [id, meaning] of Object.entries(catalog.meanings || {})) {
    const links = byMeaning.get(id)
    if (!links) continue
    const aliases = meaning.hints[source] || []
    for (const hint of aliases) {
      const key = normalizeHint(hint, source)
      if (!key) continue
      for (const link of links) {
        const override = overrides.get(link.row.index)
        if (override && !override.keys.has(key)) continue
        put(byPhrase, key, { ...link, meaning: id, aliases: override?.aliases || aliases })
      }
    }
  }
  const indexedRows = new Map(rows.map(row => [row.index, row.line]))
  const groupsByLine = new Map()
  for (const group of byRow.values()) put(groupsByLine, group.row.line, group)
  const linkedHints = ids => (ids || []).flatMap(id => catalog.meanings[id]?.hints[source] || [])
  function hintsFor(line, index) {
    if (source === 'en') return []
    const groups = groupsByLine.get(line)
    if (indexedRows.get(index) !== line && groups?.some(group => !usable(group))) return []
    const candidate = indexedRows.get(index) === line ? byRow.get(index) : groups?.length === 1 ? groups[0] : undefined
    if (candidate && !usable(candidate)) return []
    const group = candidate
    if (group?.hintOverrides?.[source]) return group.hintOverrides[source]
    const own = linkedHints(group?.meanings)
    const { hints, forms } = vocabularyLineParts(line)
    const edited = sharedForLine(hints)
    if (edited) return edited
    const shared = hints.flatMap(hint => translations.get(normalizeHint(hint, 'en')) || [])
    const names = new Set(forms.map(form => normalizeHint(form)))
    const linked = group?.forms.filter(form => names.has(normalizeHint(form.text))).flatMap(form => linkedHints(form.meanings))
    return [...new Set(own.length ? own : shared.length ? shared : linked || [])]
  }
  return {
    groupFor: index => byRow.get(index),
    hintsFor,
    search(query) {
      const results = new Map()
      for (const term of query.split('|')) {
        const key = normalizeHint(term, source)
        if (!key) continue
        for (const hit of byPhrase.get(key) || []) {
          const rowKeyValue = rowKey(hit.row.category, hit.row.line)
          if (!results.has(rowKeyValue)) {
            results.set(rowKeyValue, { ...hit.row, kind: 'hint', forms: new Set(), meanings: new Set(),
              aliases: new Map(), sharedAliases: new Map(), matchedAliases: new Set() })
          }
          const result = results.get(rowKeyValue)
          if (hit.form) result.forms.add(hit.form)
          if (hit.meaning) result.meanings.add(hit.meaning)
          if (source !== 'en') {
            const spellingMap = hit.sharedAliases ? result.sharedAliases : result.aliases
            for (const alias of hit.sharedAliases || hit.aliases || []) {
              const aliasKey = normalizeHint(alias, source)
              if (!spellingMap.has(aliasKey)) spellingMap.set(aliasKey, alias)
              if (aliasKey === key) result.matchedAliases.add(aliasKey)
            }
          }
        }
      }
      return [...results.values()].map(({ aliases, sharedAliases, matchedAliases, ...result }) => {
        const spellings = sharedAliases.size ? sharedAliases : aliases
        const localizedHints = [...matchedAliases].filter(key => spellings.has(key)).map(key => spellings.get(key))
        for (const [key, alias] of spellings) if (!matchedAliases.has(key)) localizedHints.push(alias)
        return { ...result, localizedHints }
      })
    },
  }
}

export function vocabularyFormKey(form) { return formKey(form) }

// Source overlays are evaluated for the requested hint language. A compact
// source-only placeholder must not mask a linked library's actual hint, and
// an edit in one locale must not hide another locale's fallback translation.
export function vocabularyCatalogForLanguage(language, ...catalogs) {
  const result = mergeVocabularyCatalogs(...catalogs)
  const groups = Object.create(null), meanings = Object.create(null)
  const hasHint = group => Object.hasOwn(group.hintOverrides || {}, language)
  for (const catalog of catalogs) {
    const lowerMeanings = { ...meanings }
    for (const [id, meaning] of Object.entries(catalog.meanings || {})) {
      const previous = meanings[id]
      meanings[id] = previous?.label === meaning.label ? { ...meaning,
        hints: { ...previous.hints, ...meaning.hints },
        ...((previous.examples || meaning.examples) ? { examples: { ...previous.examples, ...meaning.examples } } : {}),
      } : meaning
    }
    const lowerByEntry = new Map()
    for (const previous of Object.values(groups)) {
      if (!previous.entryId || previous.deleted || !hasHint(previous)) continue
      if (!lowerByEntry.has(previous.entryId)) lowerByEntry.set(previous.entryId, [])
      lowerByEntry.get(previous.entryId).push(previous)
    }
    for (const [id, group] of Object.entries(catalog.groups || {})) {
      const previous = groups[id]
      if (previous && !previous.deleted && !group.deleted && group.storagePlaceholder && !previous.storagePlaceholder) continue
      if (group.entryId && !group.deleted && !hasHint(group)) {
        const references = [...(group.meanings || []), ...group.forms.flatMap(form => form.meanings)]
        const labelsAgree = references.every(id => !catalog.meanings[id] || !lowerMeanings[id] || catalog.meanings[id].label === lowerMeanings[id].label)
        const fallback = labelsAgree && (lowerByEntry.get(group.entryId) || []).find(previous =>
          JSON.stringify(group.forms) === JSON.stringify(previous.forms) && JSON.stringify(group.meanings || []) === JSON.stringify(previous.meanings || []))
        if (fallback) {
          if (previous !== fallback) delete groups[id]
          continue
        }
      }
      groups[id] = group
    }
  }
  const orderedMeanings = Object.values(meanings).some(meaning => meaning.storageOrder !== undefined)
    ? Object.fromEntries(Object.entries(meanings).sort(([, a], [, b]) => (a.storageOrder ?? Infinity) - (b.storageOrder ?? Infinity))) : meanings
  if (Object.values(groups).some(group => group.storageOrder !== undefined)) {
    const entries = Object.entries(groups).map(([id, group], order) => {
      let layer = 0
      for (let i = 0; i < catalogs.length; i++) if (catalogs[i].groups[id] === group) layer = i
      return { id, group, layer, order: group.storageOrder ?? order }
    })
    entries.sort((a, b) => Number(!!a.group.storagePlaceholder) - Number(!!b.group.storagePlaceholder) || a.layer - b.layer || a.order - b.order)
    return { ...result, groups: Object.fromEntries(entries.map(({ id, group }) => [id, group])), meanings: orderedMeanings }
  }
  return { ...result, groups, meanings: orderedMeanings }
}

// Fields the catalog storage adds to a group while reading it; a group copied
// into the user's own catalog is written fresh, so they don't go with it.
const STORAGE_ONLY_GROUP_FIELDS = ['sourceRevision', 'storageOrder', 'storageHasOverrides', 'storagePlaceholder', 'id', 'row']

// The other user's hints that go with their lines the user copies, as a
// patch for the user's own catalog ({ groups, meanings, sharedHints }), or
// null when there are none. `entries` are the copied lines as
// { category, line, id }; they keep the other user's entry ids. A group goes
// with a line when it is bound to the line's id (same category and line
// text) or, unbound, has the same category and line. The meanings those
// groups use come too, and the other user's translations of the English cues
// on the copied lines, in `hintLanguage` only: both catalogs must hold that
// language, as catalogs load one hint language at a time. What `own` already
// has is left out (a record it deleted does not count): the user's own win.
export function otherVocabularyHintsToCopy(other, own, language, entries, { hintLanguage } = {}) {
  const byId = new Map(entries.filter(entry => entry.id).map(entry => [entry.id, entry]))
  const byText = new Set(entries.map(entry => entry.category + '\n' + entry.line))
  const has = (records, id) => !!records && Object.hasOwn(records, id)
  const groups = Object.create(null)
  for (const [id, group] of Object.entries(other?.groups || {})) {
    if (group.deleted || group.language !== language) continue
    if (has(own?.groups, id) && !own.groups[id].deleted) continue
    const entry = group.entryId ? byId.get(group.entryId) : null
    const matches = group.entryId
      ? !!entry && entry.category === group.category && entry.line === group.line
      : byText.has(group.category + '\n' + group.line)
    if (!matches) continue
    const copy = Object.fromEntries(Object.entries(group).filter(([key]) => !STORAGE_ONLY_GROUP_FIELDS.includes(key)))
    const empty = !copy.forms?.length && !copy.meanings?.length && !Object.keys(copy.hintOverrides || {}).length
    if (empty) continue
    groups[id] = JSON.parse(JSON.stringify(copy))
  }
  const references = new Set(Object.values(groups).flatMap(group =>
    [...(group.meanings || []), ...(group.forms || []).flatMap(form => form.meanings || [])]))
  const meanings = Object.create(null)
  for (const id of references) {
    if (!has(own?.meanings, id) && has(other?.meanings, id)) meanings[id] = JSON.parse(JSON.stringify(other.meanings[id]))
  }
  const sharedHints = Object.create(null)
  const cues = new Set(entries.flatMap(entry => vocabularyLineParts(entry.line).hints.map(cue => normalizeHint(cue, 'en'))))
  const theirs = hintLanguage ? other?.sharedHints?.[hintLanguage] || {} : {}
  for (const [cue, hints] of Object.entries(theirs)) {
    if (!cues.has(cue) || has(own?.sharedHints?.[hintLanguage], cue)) continue
    sharedHints[hintLanguage] ||= Object.create(null)
    sharedHints[hintLanguage][cue] = [...hints]
  }
  const patch = {}
  if (Object.keys(groups).length) patch.groups = groups
  if (Object.keys(meanings).length) patch.meanings = meanings
  if (Object.keys(sharedHints).length) patch.sharedHints = sharedHints
  return Object.keys(patch).length ? patch : null
}

// Two copy patches as one: a later patch adds the hint languages it was
// read in to the groups and meanings an earlier one has.
export function combineVocabularyCopyPatches(first, second) {
  if (!first) return second
  if (!second) return first
  const out = JSON.parse(JSON.stringify(first))
  for (const [id, group] of Object.entries(second.groups || {})) {
    out.groups ||= {}
    const before = out.groups[id]
    out.groups[id] = before ? { ...before, hintOverrides: { ...before.hintOverrides, ...group.hintOverrides } } : group
    if (!Object.keys(out.groups[id].hintOverrides || {}).length) delete out.groups[id].hintOverrides
  }
  for (const [id, meaning] of Object.entries(second.meanings || {})) {
    out.meanings ||= {}
    const before = out.meanings[id]
    out.meanings[id] = before ? { ...before, hints: { ...before.hints, ...meaning.hints },
      ...((before.examples || meaning.examples) ? { examples: { ...before.examples, ...meaning.examples } } : {}) } : meaning
  }
  for (const [hintLanguage, cues] of Object.entries(second.sharedHints || {})) {
    out.sharedHints ||= {}
    out.sharedHints[hintLanguage] = { ...out.sharedHints[hintLanguage], ...cues }
  }
  return out
}
