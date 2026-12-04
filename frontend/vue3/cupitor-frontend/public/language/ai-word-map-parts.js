// Edit with AI for word maps: the vocabulary lines a map doesn't have yet,
// handed to the AI in parts, and what this device remembers about each map:
// its parts, the saved copy of each download, and the last choices made.
// Pure functions; the window reads and writes the record.
import { SKIPPED_CATEGORIES } from './ai-hints-parts.js'
import { vocabularyLineParts } from './vocabulary-hints.js'
import { stripBracketHints, stripExpansionMarkers } from './vocab-search.js'

export const JOBS = ['grow', 'fix', 'images', 'tidy']
export const NEW_WORD_LIMITS = [10, 20, 40]
export const DEFAULT_NEW_WORDS = 20
export const MAP_PART_SIZE = 150
export const EXPORTS_PER_PART = 2

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)

// A form as learners read it, without bracket hints or expansion markers.
export function readableForm(form) {
  return stripExpansionMarkers(stripBracketHints(form)).replace(/\s+/g, ' ').trim()
}

// Raw vocabulary lines as material for the AI, each line once. Separator
// lines ("(--kitchen--)") and lines without forms have nothing to offer.
export function materialItems(lines) {
  const items = []
  const seen = new Set()
  for (const line of Array.isArray(lines) ? lines : []) {
    if (typeof line !== 'string' || seen.has(line)) continue
    seen.add(line)
    const parts = vocabularyLineParts(line)
    const hint = parts.hints[0] || ''
    if (hint.startsWith('--')) continue
    const forms = [...new Set(parts.forms.map(readableForm).filter(Boolean))]
    if (forms.length) items.push({ key: line, line, forms, hint })
  }
  return items
}

// What a word answers to: its text and each piece of its lookup.
function namesOf(node) {
  const pieces = [node.word, ...String(node.lookup || '').split('|')]
  return pieces.map(piece => readableForm(String(piece ?? '')).toLowerCase()).filter(Boolean)
}

const matches = (item, names) => item.forms.some(form => names.has(form.toLowerCase()))

export function mapMaterial(vocabulary, category, map) {
  if (SKIPPED_CATEGORIES.has(category)) return []
  const names = new Set(map.nodes.flatMap(namesOf))
  return materialItems(vocabulary?.[category]).filter(item => !matches(item, names))
}

export function materialMatch(material, node) {
  const names = new Set(namesOf(node))
  return material.find(item => matches(item, names)) || null
}

export function mapCategories(vocabulary) {
  return Object.keys(vocabulary || {}).filter(name => !SKIPPED_CATEGORIES.has(name) && materialItems(vocabulary[name]).length > 0)
}

export const progressScope = (mapId, category) => JSON.stringify([mapId, category || ''])

const emptyProgress = () => ({ version: 1, scopes: {}, exports: [], last: {} })

const validLast = last => plainObject(last) && Array.isArray(last.jobs) && last.jobs.length > 0
  && last.jobs.every(job => JOBS.includes(job)) && typeof last.category === 'string' && NEW_WORD_LIMITS.includes(last.maxNewWords)

const validExport = entry => plainObject(entry) && typeof entry.exportId === 'string' && typeof entry.mapId === 'string'
  && Array.isArray(entry.items)

export function readMapProgress(store, key) {
  try {
    const data = JSON.parse(store.getItem(key))
    if (!plainObject(data) || data.version !== 1 || !plainObject(data.scopes)) return emptyProgress()
    const last = {}
    if (plainObject(data.last)) {
      for (const [mapId, choice] of Object.entries(data.last)) {
        if (validLast(choice)) last[mapId] = { jobs: [...choice.jobs], category: choice.category, maxNewWords: choice.maxNewWords }
      }
    }
    const exports = Array.isArray(data.exports) ? data.exports.filter(validExport) : []
    return { version: 1, scopes: data.scopes, exports, last }
  } catch {
    return emptyProgress()
  }
}

export function writeMapProgress(store, key, data) {
  store.setItem(key, JSON.stringify(data))
}

const exportGroup = entry => JSON.stringify([entry.mapId, entry.category || '', entry.part || 0])

// The saved copy of a download. Each part (or, without growing, each map)
// keeps its newest two, done or not, so an answer can be pasted again after
// Undo.
export function recordMapExport(data, entry) {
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

export function findMapExport(data, exportId) {
  if (!exportId) return null
  const entry = data.exports.find(item => item.exportId === exportId)
  if (!entry) return null
  const scopeKey = entry.part ? progressScope(entry.mapId, entry.category) : null
  const part = scopeKey ? data.scopes[scopeKey]?.parts?.find(item => item.number === entry.part) || null : null
  return { entry, snapshot: new Map(entry.items), scopeKey, part }
}

function scopeMapId(key) {
  try {
    return JSON.parse(key)[0]
  } catch {
    return null
  }
}

// Start from the beginning: the map's parts and saved copies go; the last
// choices stay.
export function restartMap(data, mapId) {
  const scopes = Object.fromEntries(Object.entries(data.scopes).filter(([key]) => scopeMapId(key) !== mapId))
  return { ...data, scopes, exports: data.exports.filter(entry => entry.mapId !== mapId) }
}
