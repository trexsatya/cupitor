// AI exchange adapter for playlists: export a playlist for an AI, and review
// the AI's reply. Cards can be edited, added and removed; clips (captured
// video lines) can only have their phrase translation and enabled flag changed.
import {
  ExchangeError, exchangeCopyText, findExchange, findExportSnapshot, newExportId, readExchange, rememberExport, reviewExchange,
} from './ai-exchange.js'
import { insertRecordingItem, orderedRecordingEntries } from './recordings-order.js'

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

// New cards have the same shape Add card creates.
const MANUAL_ST = 'Manual'
const MANUAL_W = 'Card'

function applyChange(item, after) {
  if (after.enabled != null) item.enabled = after.enabled
  if (isCard(item)) {
    if (after.source != null) item.source = String(after.source)
    if (after.target != null) item.target = String(after.target)
    return
  }
  if (after.translation == null) return
  // An AI translation is kept like a typed one, so Translate phrases
  // (which only refreshes automatic placeholders) never overwrites it.
  const translation = String(after.translation).trim()
  if (translation) item.target = translation
  else delete item.target
  delete item.targetAuto
  delete item.targetLanguage
}

// Apply the ticked review entries. Ids are resolved once, before anything
// moves, so removals and additions cannot shift what an id points at.
export function applyPlaylistChanges(rec, entries, { newManualId }) {
  if (!rec.items) rec.items = {}
  const byId = new Map(playlistEntries(rec).map(entry => [entry.id, entry]))
  const ticked = entries.filter(entry => entry.ticked)
  const counts = { added: 0, changed: 0, removed: 0 }
  for (const entry of ticked.filter(e => e.kind === 'changed')) {
    const target = byId.get(entry.id)
    if (!target) continue
    applyChange(target.item, entry.after || {})
    counts.changed++
  }
  const removals = ticked.filter(e => e.kind === 'removed').map(e => byId.get(e.id)).filter(Boolean)
    .sort((a, b) => b.idx - a.idx)
  for (const { st, w, idx } of removals) {
    rec.items[st][w].splice(idx, 1)
    counts.removed++
  }
  for (const entry of ticked.filter(e => e.kind === 'added')) {
    const after = entry.after || {}
    const card = { manual: true, id: newManualId(), source: String(after.source || ''), target: String(after.target || ''),
      enabled: after.enabled !== false }
    if (insertRecordingItem(rec.items, MANUAL_ST, MANUAL_W, card)) counts.added++
  }
  if (counts.added || counts.changed || counts.removed) rec.updatedAt = Date.now()
  return counts
}

// The AI exchange dialog's view of playlists. `app` supplies the app state
// and actions: { language, playlists, createPlaylist, save, lineText,
// newManualId, store, snapshotKey }.
export function playlistProvider(app) {
  const editableNames = () => Object.entries(app.playlists() || {})
    .filter(([, rec]) => isEditablePlaylist(rec))
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b))
  const editable = name => {
    const rec = (app.playlists() || {})[name]
    if (!isEditablePlaylist(rec)) throw new ExchangeError(`"${name}" can't be changed here. Choose one of your own playlists.`)
    return rec
  }
  return {
    type: 'playlist',
    label: 'Playlist',
    scopes: () => editableNames().map(name => ({ value: name, label: name })),
    newScope() {
      const name = String(window.prompt('Name for the new playlist:') ?? '').trim()
      return name && app.createPlaylist(name) ? name : null
    },
    copy(name) {
      const { envelope, items } = exportPlaylist(name, editable(name), { language: app.language(), lineText: app.lineText })
      rememberExport(app.store, app.snapshotKey, { exportId: envelope.exportId, type: 'playlist', items })
      return exchangeCopyText(PLAYLIST_INSTRUCTION, envelope)
    },
    review(name, text) {
      const rec = editable(name)
      // A copy made from another playlist is no baseline for this one.
      const block = findExchange(text)
      const fromHere = block.scope && block.scope.playlist === name
      const snapshot = fromHere ? findExportSnapshot(app.store, app.snapshotKey, block.exportId) : null
      return reviewPlaylistPaste(text, { name, rec, language: app.language(), snapshot })
    },
    apply(name, entries) {
      const { added, changed, removed } = applyPlaylistChanges(editable(name), entries, { newManualId: app.newManualId })
      app.save(name)
      return `Added ${added}, changed ${changed} and removed ${removed} cards in "${name}". Press Sync to save them to GitHub.`
    },
  }
}
