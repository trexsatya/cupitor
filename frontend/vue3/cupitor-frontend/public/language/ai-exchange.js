// AI exchange core: content leaves the app as one JSON block for an AI chat,
// and the AI's reply comes back pasted, usually wrapped in prose and code
// fences. Pure functions only; adapters and the dialog build on these.

export const EXCHANGE_TYPES = ['vocabulary', 'playlist', 'hints', 'word-map', 'media-playlist']
export const MAX_EXCHANGE_CHARS = 2000000
// The version of a block's format, where it is not 1.
const EXCHANGE_VERSIONS = { 'media-playlist': 2 }

export class ExchangeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ExchangeError'
  }
}

const typeName = type => type.replace('-', ' ')
const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)

// End index (inclusive) of the JSON object starting at `start`, or -1.
// Braces inside strings do not count.
function objectEnd(text, start) {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') i++
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return -1
}

// Every JSON object in the text that `accept` takes, in order. Prose, fences
// and example objects around them are skipped; objects inside an accepted
// one are part of it.
export function findJsonObjects(text, accept) {
  const value = String(text ?? '')
  if (value.length > MAX_EXCHANGE_CHARS) throw new ExchangeError('The pasted text is too long (over 2 MB).')
  const found = []
  for (let start = value.indexOf('{'); start >= 0;) {
    const end = objectEnd(value, start)
    let parsed
    if (end >= 0) try { parsed = JSON.parse(value.slice(start, end + 1)) } catch (_) { parsed = undefined }
    if (plainObject(parsed) && accept(parsed)) {
      found.push(parsed)
      start = value.indexOf('{', end + 1)
    } else start = value.indexOf('{', start + 1)
  }
  return found
}

// Every Cupitor block in a reply, in order: an AI may split a long reply into
// several blocks.
export function findExchanges(text) {
  const blocks = findJsonObjects(text, value => EXCHANGE_TYPES.includes(value.cupitor))
  if (!blocks.length) throw new ExchangeError("No Cupitor block found. Paste the AI's whole reply, including the JSON block.")
  return blocks
}

export const findExchange = text => findExchanges(text)[0]

// An AI may write "Swedish" for "swedish", or the version as "1".
const sameLanguage = (written, language) => String(written ?? '').trim().toLowerCase() === String(language).toLowerCase()

export function readExchanges(text, { type, language }) {
  const blocks = findExchanges(text)
  for (const block of blocks) {
    if (block.cupitor !== type) {
      throw new ExchangeError(`This block is for a ${typeName(block.cupitor)}, not a ${typeName(type)}.`)
    }
    const expected = EXCHANGE_VERSIONS[type] || 1
    if (Number(block.version) !== expected) throw new ExchangeError(`This block uses version ${block.version}; this app reads version ${expected}.`)
    if (!sameLanguage(block.language, language)) {
      throw new ExchangeError(`This block is for ${block.language}; open ${block.language} in the app first.`)
    }
  }
  return blocks
}

export const readExchange = (text, options) => readExchanges(text, options)[0]

// The file handed to an AI: the content with its rules first, so the file
// alone tells the AI what it may change and how to reply.
export function exchangeFileText(instructions, envelope) {
  return JSON.stringify({ instructions, ...envelope }, null, 2) + '\n'
}

const UNSAFE_FILE_CHARS = /[\u0000-\u001f\u007f/\\:*?"<>|]+/g
export function safeFileName(name) {
  const base = String(name ?? '').replace(/\s+/g, ' ').replace(UNSAFE_FILE_CHARS, '-').trim().slice(0, 60).trim()
  return base || 'untitled'
}

export const exchangeFileName = (name, type) => `${safeFileName(name)} - Cupitor ${typeName(type)}.json`

// Compare a reply with the content in scope, by id. The reply lists only
// what to add, change or remove (`remove: true`); items it leaves out stay.
// `snapshot` holds the values as they were handed to the AI; with it, an
// item the AI left alone is not offered (a newer edit in the app stays), and
// an item both sides changed is offered unticked. Nothing here changes any
// content.
export function reviewExchange({ current, pasted, snapshot, validate, equal, unknownIdsAreNew = false }) {
  const seen = new Set()
  for (const { id } of pasted) {
    if (id == null) continue
    if (seen.has(id)) throw new ExchangeError(`The pasted block lists the id "${id}" twice.`)
    seen.add(id)
  }
  const entries = []
  for (const entry of pasted) {
    const { id, value } = entry
    const withId = id == null ? {} : { id }
    if (entry.remove) {
      if (id == null) {
        entries.push({ kind: 'invalid', after: value, reason: 'A removal needs the id of the item to remove.', ticked: false })
      } else if (current.has(id)) {
        const now = current.get(id)
        if (snapshot && snapshot.has(id) && !equal(snapshot.get(id), now)) {
          entries.push({ kind: 'removed', id, before: now, conflict: true, ticked: false })
        } else entries.push({ kind: 'removed', id, before: now, ticked: true })
      } else if (!(snapshot && snapshot.has(id))) {
        entries.push({ kind: 'invalid', id, after: value, reason: 'There is no item with this id to remove.', ticked: false })
      } // else it was removed in the app after copying: nothing to do.
      continue
    }
    const reason = validate(entry)
    if (reason) {
      entries.push({ kind: 'invalid', ...withId, after: value, reason, ticked: false })
    } else if (id == null) {
      entries.push({ kind: 'added', after: value, ticked: true })
    } else if (!current.has(id)) {
      entries.push({ kind: 'added', id, after: value, unknownId: true, ticked: unknownIdsAreNew })
    } else if (snapshot && snapshot.has(id)) {
      const exported = snapshot.get(id), now = current.get(id)
      // Nothing to do when the AI left it alone or the app already has it.
      if (equal(exported, value) || equal(now, value)) continue
      if (equal(exported, now)) entries.push({ kind: 'changed', id, before: exported, after: value, ticked: true })
      else entries.push({ kind: 'changed', id, before: exported, after: value, now, conflict: true, ticked: false })
    } else if (!equal(current.get(id), value)) {
      entries.push({ kind: 'changed', id, before: current.get(id), after: value, ticked: true })
    }
  }
  return { entries, usedSnapshot: !!snapshot }
}

const SNAPSHOT_LIMIT = 10

function readSnapshots(store, key) {
  try {
    const list = JSON.parse(store.getItem(key) || '[]')
    return Array.isArray(list) ? list : []
  } catch (_) {
    return []
  }
}

export function rememberExport(store, key, { exportId, type, items }) {
  const list = readSnapshots(store, key).filter(item => item && item.exportId !== exportId)
  list.push({ exportId, type, items: [...items] })
  store.setItem(key, JSON.stringify(list.slice(-SNAPSHOT_LIMIT)))
}

export function findExportSnapshot(store, key, exportId) {
  if (!exportId) return null
  const found = readSnapshots(store, key).find(item => item && item.exportId === exportId)
  return found && Array.isArray(found.items) ? new Map(found.items) : null
}

// Only identifies an export on this device, so it needs no cryptographic
// randomness (and works in older in-app web views without `crypto`).
export function newExportId(random = Math.random) {
  return Array.from({ length: 12 }, () => Math.floor(random() * 36).toString(36)).join('')
}
