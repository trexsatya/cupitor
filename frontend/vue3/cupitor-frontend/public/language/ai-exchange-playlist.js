// AI exchange adapter for playlists: export a playlist for an AI, and review
// the AI's reply. Cards can be edited, added and removed; clips (captured
// video lines) can only have their phrase translation and enabled flag changed.
import {
  ExchangeError, exchangeCopyText, findExchange, findExportSnapshot, newExportId, readExchange, rememberExport, reviewExchange,
} from './ai-exchange.js'
import { insertRecordingItem, orderedRecordingEntries, removeRecordingItem } from './recordings-order.js'
import { editManualCard } from './manual-card-edit.js'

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
const textOf = value => String(value ?? '').trim()
// Text is compared and stored trimmed, as the card editor stores it.
function equalPlaylistValues(a, b) {
  if (!a || !b || a.type !== b.type) return false
  if (enabledOf(a) !== enabledOf(b)) return false
  if (a.type === 'card') return textOf(a.source) === textOf(b.source) && textOf(a.target) === textOf(b.target)
  return textOf(a.translation) === textOf(b.translation)
}

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
function trimmedText(value) {
  if (!plainObject(value)) return value
  const out = { ...value }
  for (const field of ['source', 'target', 'translation']) if (typeof out[field] === 'string') out[field] = out[field].trim()
  return out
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
  // A field the AI leaves out keeps its value: it is filled in from what was
  // copied (or, without a copy, from the app), so the review shows, and
  // Apply writes, the whole item.
  const known = id => (snapshot && snapshot.get(id)) || current.get(id)
  const pasted = envelope.cards.map(raw => {
    const id = plainObject(raw) && raw.id != null ? String(raw.id) : undefined
    const value = trimmedText(raw)
    if (id == null) return { value }
    const base = known(id)
    return { id, value: base && plainObject(value) ? { ...base, ...value, id } : value }
  })
  const review = reviewExchange({ current, pasted, snapshot, validate: playlistValidator(current), equal: equalPlaylistValues })
  const from = envelope.scope && envelope.scope.playlist
  const warnings = from != null && from !== name ? [`This block came from "${from}". It will be applied to "${name}".`] : []
  return { review, envelope, warnings }
}

// New cards have the same shape Add card creates.
const MANUAL_ST = 'Manual'
const MANUAL_W = 'Card'

const itemState = item => JSON.stringify(isCard(item)
  ? [item.source, item.target, enabledOf(item)] : [item.target, enabledOf(item)])

// Change one item to the reviewed value; true when anything changed. Only
// fields that differ are touched, so an edit never disturbs the rest.
function applyChange(item, after) {
  const before = itemState(item)
  if (typeof after.enabled === 'boolean' && after.enabled !== enabledOf(item)) item.enabled = after.enabled
  if (isCard(item)) {
    const patch = {}
    for (const field of ['source', 'target']) {
      if (typeof after[field] === 'string' && textOf(after[field]) !== textOf(item[field])) patch[field] = after[field]
    }
    // The card editor's own rules: trimmed text, stale caption timing dropped.
    editManualCard(item, patch)
  } else if (typeof after.translation === 'string' && textOf(after.translation) !== textOf(item.target)) {
    // An AI translation is kept like a typed one, so Translate phrases
    // (which only refreshes automatic placeholders) never overwrites it.
    const translation = textOf(after.translation)
    if (translation) item.target = translation
    else delete item.target
    delete item.targetAuto
    delete item.targetLanguage
  }
  return itemState(item) !== before
}

// Apply the ticked review entries. Ids are resolved once, before anything
// moves, so removals and additions cannot shift what an id points at.
export function applyPlaylistChanges(rec, entries, { newManualId }) {
  if (!rec.items) rec.items = {}
  const byId = new Map(playlistEntries(rec).map(entry => [entry.id, entry]))
  const ticked = entries.filter(entry => entry.ticked)
  const counts = { added: 0, changed: 0, removed: 0, removedItems: [] }
  for (const entry of ticked.filter(e => e.kind === 'changed')) {
    const target = byId.get(entry.id)
    if (target && applyChange(target.item, entry.after || {})) counts.changed++
  }
  // Highest position first, so earlier positions in a group stay valid.
  const removals = ticked.filter(e => e.kind === 'removed').map(e => byId.get(e.id)).filter(Boolean)
    .sort((a, b) => b.idx - a.idx)
  for (const { st, w, idx } of removals) {
    const gone = removeRecordingItem(rec.items, st, w, idx)
    if (gone) counts.removedItems.push(gone)
  }
  counts.removed = counts.removedItems.length
  for (const entry of ticked.filter(e => e.kind === 'added')) {
    const after = entry.after || {}
    const card = { manual: true, id: newManualId(), source: textOf(after.source), target: textOf(after.target),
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
      const { added, changed, removed, removedItems } = applyPlaylistChanges(editable(name), entries, { newManualId: app.newManualId })
      app.save(name, { added, removedItems })
      return `Added ${added}, changed ${changed} and removed ${removed} cards in "${name}". Press Sync to save them to GitHub.`
    },
  }
}
