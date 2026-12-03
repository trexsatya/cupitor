// AI exchange core: content leaves the app as one JSON block for an AI chat,
// and the AI's reply comes back pasted, usually wrapped in prose and code
// fences. Pure functions only; adapters and the dialog build on these.

export const EXCHANGE_TYPES = ['vocabulary', 'playlist', 'hints', 'word-map']
export const MAX_EXCHANGE_CHARS = 2000000

export class ExchangeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ExchangeError'
  }
}

const typeName = type => type === 'word-map' ? 'word map' : type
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

// The first JSON object in the pasted text whose `cupitor` field names a
// content type. Prose, fences and example objects around it are ignored.
export function findExchange(text) {
  const value = String(text ?? '')
  if (value.length > MAX_EXCHANGE_CHARS) throw new ExchangeError('The pasted text is too long (over 2 MB).')
  for (let start = value.indexOf('{'); start >= 0; start = value.indexOf('{', start + 1)) {
    const end = objectEnd(value, start)
    if (end < 0) continue
    let parsed
    try { parsed = JSON.parse(value.slice(start, end + 1)) } catch (_) { continue }
    if (plainObject(parsed) && EXCHANGE_TYPES.includes(parsed.cupitor)) return parsed
  }
  throw new ExchangeError("No Cupitor block found. Paste the AI's whole reply, including the JSON block.")
}

export function readExchange(text, { type, language }) {
  const block = findExchange(text)
  if (block.cupitor !== type) {
    throw new ExchangeError(`This block is for a ${typeName(block.cupitor)}, not a ${typeName(type)}.`)
  }
  if (block.version !== 1) throw new ExchangeError(`This block uses version ${block.version}; this app reads version 1.`)
  if (block.language !== language) {
    throw new ExchangeError(`This block is for ${block.language}; open ${block.language} in the app first.`)
  }
  return block
}

export function exchangeCopyText(instruction, envelope) {
  return instruction + '\n\n```json\n' + JSON.stringify(envelope, null, 2) + '\n```\n'
}

// Compare a paste with the content in scope, by id. `snapshot` holds the
// values as they were copied for the AI; with it, an item the AI left alone
// is not offered (a newer edit in the app stays), and an item both sides
// changed is offered unticked. Nothing here changes any content.
export function reviewExchange({ current, pasted, snapshot, validate, equal,
  unknownIdsAreNew = false, missingMeansRemoved = true }) {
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
  if (missingMeansRemoved) {
    for (const [id, value] of current) {
      if (seen.has(id) || (snapshot && !snapshot.has(id))) continue
      entries.push({ kind: 'removed', id, before: value, ticked: false })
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
