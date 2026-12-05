// Ask AI to update vocabulary: which lines the AI gets, the lines elsewhere
// that repeat their forms, the short ids the file uses, and what this device
// remembers: parts, the saved copy of each download, the last choices and
// the lines whose hints wait for a check. Pure functions; the steps read and
// write the record.
import { SKIPPED_CATEGORIES } from './ai-hints-parts.js'
import { readableForm } from './ai-word-map-parts.js'
import { vocabularyLineParts } from './vocabulary-hints.js'
import { vocabularyEntryId } from './vocabulary-entries.js'

export const JOBS = ['spelling', 'forms', 'merge', 'split', 'move']
export const PART_SIZES = [50, 100, 150]
export const DEFAULT_PART_SIZE = 100
export const HINT_PART_SIZE = 50
export const EXPORTS_PER_PART = 2
export const SHORT_ID_LENGTH = 8

const ENTRY = 'entry-'
const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)

// A line the AI can work on: an English hint (not a "(--kitchen--)"
// separator), at least one form, and an entry id.
function offered(line) {
  const { hints, forms } = vocabularyLineParts(line)
  return hints.length > 0 && !hints[0].startsWith('--') && forms.length > 0
}

export function offeredLines(vocabulary, category) {
  if (SKIPPED_CATEGORIES.has(category) || !Array.isArray(vocabulary?.[category])) return []
  const seen = new Map()
  const lines = []
  for (const line of vocabulary[category]) {
    const occurrence = seen.get(line) || 0
    seen.set(line, occurrence + 1)
    const id = vocabularyEntryId(vocabulary, category, line, occurrence)
    if (id && offered(line)) lines.push({ key: id, id, category, line })
  }
  return lines
}

export function updateCategories(vocabulary) {
  return Object.keys(vocabulary || {}).filter(name => offeredLines(vocabulary, name).length > 0)
}

const formsOf = line => vocabularyLineParts(line).forms.map(form => readableForm(form).toLowerCase()).filter(Boolean)

// Every offered line outside the part that shares a form with one of its
// lines, in any category, in vocabulary order.
export function relatedLines(vocabulary, part) {
  const inPart = new Set(part.map(line => line.id))
  const forms = new Set(part.flatMap(line => formsOf(line.line)))
  const related = []
  for (const category of updateCategories(vocabulary)) {
    for (const line of offeredLines(vocabulary, category)) {
      if (inPart.has(line.id) || !formsOf(line.line).some(form => forms.has(form))) continue
      related.push({ id: line.id, category, line: line.line })
    }
  }
  return related
}

// The start of each id, long enough that no other id starts the same way.
export function shortIds(ids) {
  const hexes = [...new Set(ids.filter(id => id.startsWith(ENTRY)).map(id => id.slice(ENTRY.length)))].sort()
  const common = (a, b) => {
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i++
    return i
  }
  const lengths = new Map(hexes.map((hex, i) => [hex, Math.min(hex.length, Math.max(SHORT_ID_LENGTH,
    1 + Math.max(i > 0 ? common(hex, hexes[i - 1]) : 0, i < hexes.length - 1 ? common(hex, hexes[i + 1]) : 0)))]))
  return new Map(ids.map(id => {
    if (!id.startsWith(ENTRY)) return [id, id]
    const hex = id.slice(ENTRY.length)
    return [id, hex.slice(0, lengths.get(hex))]
  }))
}

// The line an answer names: its full id, or the start of one (at least the
// short id's length), as text or a number.
export function resolveId(written, ids) {
  if (written === null || written === undefined) return null
  const text = String(written).trim()
  if (!text) return null
  if (ids.includes(text)) return text
  const start = text.startsWith(ENTRY) ? text.slice(ENTRY.length) : text
  if (start.length < SHORT_ID_LENGTH) return null
  const matches = ids.filter(id => id.startsWith(ENTRY + start))
  return matches.length === 1 ? matches[0] : null
}

export const progressScope = (kind, category) => JSON.stringify([kind, category || ''])

const emptyProgress = () => ({ version: 1, scopes: {}, exports: [], last: {}, waiting: [] })

function validLast(last) {
  if (!plainObject(last)) return {}
  const kept = {}
  if (last.mode === 'new' || last.mode === 'update') kept.mode = last.mode
  if (last.kind === 'lines' || last.kind === 'hints') kept.kind = last.kind
  if (typeof last.category === 'string') kept.category = last.category
  if (Array.isArray(last.jobs) && last.jobs.length > 0 && last.jobs.every(job => JOBS.includes(job))) kept.jobs = [...last.jobs]
  if (PART_SIZES.includes(last.size)) kept.size = last.size
  return kept
}

const validExport = entry => plainObject(entry) && typeof entry.exportId === 'string' && (entry.kind === 'lines' || entry.kind === 'hints')
  && Array.isArray(entry.items)

const validWaiting = item => plainObject(item) && typeof item.id === 'string' && typeof item.category === 'string'
  && typeof item.before === 'string' && typeof item.line === 'string' && plainObject(item.hints)

export function readUpdateProgress(store, key) {
  try {
    const data = JSON.parse(store.getItem(key))
    if (!plainObject(data) || data.version !== 1 || !plainObject(data.scopes)) return emptyProgress()
    return {
      version: 1,
      scopes: data.scopes,
      exports: Array.isArray(data.exports) ? data.exports.filter(validExport) : [],
      last: validLast(data.last),
      waiting: Array.isArray(data.waiting) ? data.waiting.filter(validWaiting) : [],
    }
  } catch {
    return emptyProgress()
  }
}

export function writeUpdateProgress(store, key, data) {
  store.setItem(key, JSON.stringify(data))
}

const exportGroup = entry => JSON.stringify([entry.kind, entry.category || '', entry.part || 0])

// The saved copy of a download. Each part keeps its newest two, so an answer
// can still be checked after the part was downloaded again.
export function recordUpdateExport(data, entry) {
  const list = [...data.exports.filter(item => item.exportId !== entry.exportId), { ...entry, items: [...entry.items] }]
  const counts = new Map()
  const kept = []
  for (let i = list.length - 1; i >= 0; i--) {
    const group = exportGroup(list[i])
    const count = (counts.get(group) || 0) + 1
    counts.set(group, count)
    if (count <= EXPORTS_PER_PART) kept.unshift(list[i])
  }
  return { ...data, exports: kept }
}

export function findUpdateExport(data, exportId) {
  if (!exportId) return null
  const entry = data.exports.find(item => item.exportId === exportId)
  if (!entry) return null
  const scopeKey = entry.kind === 'lines' ? progressScope('lines', entry.category) : null
  const part = scopeKey ? data.scopes[scopeKey]?.parts?.find(item => item.number === entry.part) || null : null
  return { entry, snapshot: new Map(entry.items), scopeKey, part }
}

// Start a category from the beginning: its line parts and saved copies go;
// the last choices and the waiting lines stay.
export function restartCategory(data, category) {
  const key = progressScope('lines', category)
  const scopes = Object.fromEntries(Object.entries(data.scopes).filter(([name]) => name !== key))
  return { ...data, scopes, exports: data.exports.filter(entry => !(entry.kind === 'lines' && entry.category === category)) }
}

export function addWaiting(data, items) {
  const byId = new Map(data.waiting.map(item => [item.id, item]))
  for (const item of items) byId.set(item.id, item)
  return { ...data, waiting: [...byId.values()] }
}

export function pruneWaiting(data, stillWaits) {
  return { ...data, waiting: data.waiting.filter(item => stillWaits(item)) }
}
