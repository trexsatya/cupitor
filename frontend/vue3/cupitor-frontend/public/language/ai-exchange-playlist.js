// AI exchange adapter for playlists: export a playlist for an AI, and review
// the AI's reply. Cards can be edited, added and removed; clips (captured
// video lines) can only have their phrase translation and enabled flag changed.
import { ExchangeError, newExportId, readExchange, reviewExchange } from './ai-exchange.js'
import { orderedRecordingEntries } from './recordings-order.js'

export const PLAYLIST_INSTRUCTION = 'Edit this Cupitor playlist following the Cupitor AI guide. ' +
  'Keep every "id" exactly as it is. Leave "id" out for new cards. ' +
  'For clips, change only "translation" and "enabled". ' +
  'Reply with the whole JSON block, including the cards you did not change: a missing card is removed.'

const isCard = item => !!(item && item.manual)

// Every item in playlist order, with an exchange id. Duplicate and Copy keep
// an item's id, so later copies of the same base id get #2, #3, …
export function playlistEntries(rec) {
  const counts = new Map()
  return orderedRecordingEntries(rec && rec.items).map(({ st, w, idx, item }) => {
    const base = isCard(item) ? String(item.id) : `clip:${item.id}:${item.lineIndex}`
    const n = (counts.get(base) || 0) + 1
    counts.set(base, n)
    return { id: n > 1 ? `${base}#${n}` : base, st, w, idx, item }
  })
}

export function isEditablePlaylist(rec) {
  return !!rec && !rec.virtual && !rec.external && !rec.readOnly
}

function exportValue(id, item, lineText) {
  if (isCard(item)) {
    return { id, type: 'card', source: item.source || '', target: item.target || '', enabled: item.enabled !== false }
  }
  const value = { id, type: 'clip', phrase: item.searchText || '' }
  const line = lineText ? lineText(item) : ''
  if (line) value.line = line
  Object.assign(value, { translation: item.target || '', enabled: item.enabled !== false, video: item.id })
  if (Number.isFinite(item.timeStart)) value.start = item.timeStart
  if (Number.isFinite(item.timeEnd)) value.end = item.timeEnd
  return value
}

export function exportPlaylist(name, rec, { language, lineText } = {}) {
  const items = new Map(playlistEntries(rec).map(({ id, item }) => [id, exportValue(id, item, lineText)]))
  const envelope = {
    cupitor: 'playlist', version: 1, language,
    scope: { playlist: name }, exportId: newExportId(),
    cards: [...items.values()],
  }
  return { envelope, items }
}

const enabledOf = value => value.enabled !== false
function equalPlaylistValues(a, b) {
  if (!a || !b || a.type !== b.type) return false
  if (enabledOf(a) !== enabledOf(b)) return false
  if (a.type === 'card') return (a.source || '') === (b.source || '') && (a.target || '') === (b.target || '')
  return (a.translation || '') === (b.translation || '')
}

function playlistValidator(current) {
  return ({ id, value }) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'Each card must be an object.'
    const { type } = value
    if (type !== 'card' && type !== 'clip') return `Unknown type "${type}".`
    const existing = id == null ? undefined : current.get(id)
    if (type === 'clip' && !existing) return "New clips can't be added; add a card instead."
    if (existing && existing.type !== type) return `This item is a ${existing.type}; its type can't change.`
    for (const field of type === 'card' ? ['source', 'target'] : ['translation']) {
      if (value[field] != null && typeof value[field] !== 'string') return `${field} must be text.`
    }
    if (value.enabled != null && typeof value.enabled !== 'boolean') return 'enabled must be true or false.'
    if (type === 'card' && !String(value.source || '').trim() && !String(value.target || '').trim()) {
      return 'A card needs Source or Target text.'
    }
    return null
  }
}

export function reviewPlaylistPaste(text, { name, rec, language, snapshot }) {
  const envelope = readExchange(text, { type: 'playlist', language })
  if (!Array.isArray(envelope.cards)) throw new ExchangeError('The block has no "cards" list.')
  const current = exportPlaylist(name, rec, { language }).items
  const pasted = envelope.cards.map(value => {
    const id = value && typeof value === 'object' && value.id != null ? String(value.id) : undefined
    return id == null ? { value } : { id, value }
  })
  const review = reviewExchange({ current, pasted, snapshot, validate: playlistValidator(current), equal: equalPlaylistValues })
  const from = envelope.scope && envelope.scope.playlist
  const warnings = from != null && from !== name ? [`This block came from "${from}". It will be applied to "${name}".`] : []
  return { review, envelope, warnings }
}
