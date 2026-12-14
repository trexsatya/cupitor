import { normalizeHint, vocabularyLineParts } from './vocabulary-hints.js'

export const PART_SIZES = [50, 100, 150, 300]
export const DEFAULT_PART_SIZE = 150

export const SKIPPED_CATEGORIES = new Set(['expansions', 'Expansions', '_expansions', '__empty__'])
export const MODES = ['missing', 'all', 'review']
const LINES_PER_WORD = 2
const EXPORTS_KEPT = 2

// The English hint words of one vocabulary line: [{ cue, key }].
export function lineCueWords(line) {
  const words = []
  for (const cue of vocabularyLineParts(line).hints) {
    // Separator lines look like "(--kitchen--)".
    if (cue.startsWith('--')) continue
    const key = normalizeHint(cue, 'en')
    if (key) words.push({ cue, key })
  }
  return words
}

export function hintWords(vocabulary, { category = '' } = {}) {
  const byKey = new Map()
  for (const [name, lines] of Object.entries(vocabulary || {})) {
    if (SKIPPED_CATEGORIES.has(name) || (category && name !== category)) continue
    for (const line of lines) {
      for (const { cue, key } of lineCueWords(line)) {
        const word = byKey.get(key) || { key, cue, category: name, lines: [] }
        byKey.set(key, word)
        if (word.lines.length < LINES_PER_WORD && !word.lines.includes(line)) word.lines.push(line)
      }
    }
  }
  return [...byKey.values()]
}

export function hintCategories(vocabulary) {
  return Object.keys(vocabulary || {}).filter(name => hintWords(vocabulary, { category: name }).length > 0)
}

export function progressScope({ hintLanguage, category, mode }) {
  return JSON.stringify([hintLanguage, category || '', mode])
}

export function planParts(words, progress, { size, mode, hasHints }) {
  const inParts = new Set(progress.parts.flatMap(part => part.keys))
  const only = progress.only && new Set(progress.only)
  const eligible = words.map(word => word.key)
    .filter(key => (!only || only.has(key)) && (mode !== 'missing' || !hasHints(key)) && !inParts.has(key))
  const open = progress.parts.find(part => part.status === 'open')
  let current = null
  if (open) current = { number: open.number, keys: open.keys, handedOut: true }
  else if (eligible.length) current = { number: progress.parts.length + 1, keys: eligible.slice(0, size), handedOut: false }
  const done = current === null
  let again = []
  if (done && mode === 'missing') again = words.map(word => word.key).filter(key => !hasHints(key))
  else if (done) {
    // Skipped parts, plus words the learner unticked or that could not be used in saved parts.
    const back = new Set(progress.parts.flatMap(part => (part.status === 'skipped' ? part.keys : part.status === 'saved' ? part.retry || [] : [])))
    again = words.map(word => word.key).filter(key => back.has(key))
  }
  return {
    current,
    total: progress.parts.length + Math.ceil(eligible.length / size),
    saved: progress.parts.filter(part => part.status === 'saved').length,
    done,
    again
  }
}

// Replace the part with this number, or add it when it is new.
function withPart(progress, { number, keys }, change) {
  const existing = progress.parts.find(part => part.number === number)
  const next = change(existing || { number, keys: [...keys], status: 'open', exports: [] })
  const parts = existing ? progress.parts.map(part => (part === existing ? next : part)) : [...progress.parts, next]
  return { ...progress, parts }
}

// Hand out a part without storing anything with it.
export function openPart(progress, part) {
  return withPart(progress, part, found => found)
}

export function recordExport(progress, part, exportId, items) {
  const entry = { exportId, items: [...items].map(([key, hints]) => [key, [...hints]]) }
  return withPart(progress, part, found => ({ ...found, exports: [...found.exports, entry].slice(-EXPORTS_KEPT) }))
}

export function setPartStatus(progress, part, status, { retry = [] } = {}) {
  return withPart(progress, part, found => {
    const { retry: _old, ...rest } = found
    return status === 'saved' ? { ...rest, status, exports: [], retry: [...retry] } : { ...rest, status }
  })
}

export function startRound(progress, keys) {
  return { ...progress, round: progress.round + 1, only: [...keys], parts: [] }
}

// Progress for the marked words follows the list: when the marked words change,
// the old parts no longer fit, so the work starts again from the list as it is.
export function reviewProgress(progress, keys) {
  const list = JSON.stringify([...keys].sort())
  return progress.list === list ? progress : { round: 0, parts: [], list }
}

export function findPartExport(data, exportId) {
  for (const [scope, progress] of Object.entries(data.scopes)) {
    for (const part of progress.parts) {
      const found = part.exports.find(entry => entry.exportId === exportId)
      if (found) return { scope, part, snapshot: new Map(found.items) }
    }
  }
  return null
}

const emptyProgress = () => ({ version: 1, size: DEFAULT_PART_SIZE, scopes: {} })

export function readHintsProgress(store, key) {
  try {
    const data = JSON.parse(store.getItem(key))
    const valid = data && data.version === 1 && data.scopes && typeof data.scopes === 'object' && !Array.isArray(data.scopes)
    if (!valid) return emptyProgress()
    const record = { version: 1, size: PART_SIZES.includes(data.size) ? data.size : DEFAULT_PART_SIZE, scopes: data.scopes }
    // The last category and choice, so the window opens where the learner left off.
    const last = data.last
    if (last && typeof last.category === 'string' && MODES.includes(last.mode)) {
      record.last = { category: last.category, mode: last.mode }
    }
    return record
  } catch {
    return emptyProgress()
  }
}

export function writeHintsProgress(store, key, data) {
  store.setItem(key, JSON.stringify(data))
}
