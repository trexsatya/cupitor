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

export function newExportId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12))
  return [...bytes].map(byte => (byte % 36).toString(36)).join('')
}
