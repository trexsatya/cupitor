// AI exchange adapter for playlists: export a playlist for an AI, and review
// the AI's reply. Cards can be edited, added and removed; clips (captured
// video lines) can only have their phrase translation and enabled flag changed.
import {
  ExchangeError, exchangeFileName, exchangeFileText, findExchange, findExportSnapshot, newExportId, readExchanges, rememberExport,
  reviewExchange,
} from './ai-exchange.js'
import { aiReplyLanguageLine } from './ai-reply-language.js'
import { insertRecordingItem, orderedRecordingEntries, removeRecordingItem } from './recordings-order.js'
import { editManualCard } from './manual-card-edit.js'
import { speechLocale } from './language-config.js'

// A card's languages travel as "sourceLanguage" / "targetLanguage" and are
// kept as the card's read-aloud locales, the ones the card editor sets. The
// AI may write a language name ("swedish") or a tag ("sv-SE"); "" means
// Automatic.
const LANGUAGE_FIELDS = [['sourceLanguage', 'sourceTtsLocale'], ['targetLanguage', 'targetTtsLocale']]
const localeOf = value => speechLocale(value, '')

// The rules travel inside the file, so any AI chat can follow them without
// another document. The reply lists only what changes, so it stays short
// however long the playlist is. The template's "[…]" is not valid JSON, so
// an AI quoting it is never read as its reply.
export function playlistInstructions({ language, name, exportId, replyLanguage }) {
  const header = JSON.stringify({ cupitor: 'playlist', version: 1, language, scope: { playlist: name }, exportId })
  return [
    'This is a playlist from the Cupitor language app. Change it as the user asks, following these rules.',
    aiReplyLanguageLine(replyLanguage, 'the cards'),
    `Reply with one JSON code block: ${header.slice(0, -1)},"cards":[…]}`,
    'In "cards", list only the cards you add, change or remove. Cards you leave out stay as they are.',
    'To add a card: {"type":"card","source":"…","target":"…","sourceLanguage":"…","targetLanguage":"…"}, with no "id". "source" is the prompt side and "target" the answer side.',
    '"sourceLanguage" and "targetLanguage" name the language each side is written in, as a language tag such as "sv-SE" or "en-GB". Set both on every card you add, and on any card whose side changes language. "" means Automatic: set it to the real language.',
    'To change a card: its "id" plus only the fields you change. Keep every "id" exactly as it is.',
    'To remove a card: {"id":"…","remove":true}.',
    '"enabled": false leaves a card out of Play All; true puts it back.',
    'Clips ("type": "clip") are lines from videos. Change only their "translation" and "enabled"; clips cannot be added.',
    'Card text may contain HTML, such as images. Keep any HTML you are not asked to change.',
  ]
}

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
    const card = { id, type: 'card', source: item.source || '', target: item.target || '' }
    // Always present, so the AI sees where each side's language goes; "" is Automatic.
    for (const [field, key] of LANGUAGE_FIELDS) card[field] = item[key] || ''
    card.enabled = item.enabled !== false
    return card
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
  if (a.type === 'card') {
    return textOf(a.source) === textOf(b.source) && textOf(a.target) === textOf(b.target) &&
      LANGUAGE_FIELDS.every(([field]) => localeOf(a[field]) === localeOf(b[field]))
  }
  return textOf(a.translation) === textOf(b.translation)
}

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
function trimmedText(value) {
  if (!plainObject(value)) return value
  const out = { ...value }
  for (const field of ['source', 'target', 'translation']) if (typeof out[field] === 'string') out[field] = out[field].trim()
  return out
}

// Only `"remove": true` removes. Any other way of asking is shown as not
// usable rather than read as an edit that changes nothing.
const OTHER_REMOVAL_FIELDS = ['removed', 'delete', 'deleted']
const asksToRemoveAnotherWay = value => (value.remove !== undefined && typeof value.remove !== 'boolean') ||
  OTHER_REMOVAL_FIELDS.some(field => value[field] != null && value[field] !== false)

// Card images from an AI must be links. Image data passes only where the card
// already holds that same picture (a learner's own photo, which the app keeps
// as a data: URL), so the AI can keep it while it edits the text around it.
const IMAGE_DATA_SRC = /<img\b[^>]*?\ssrc\s*=\s*["']?\s*(data:[^"'\s>]*)/gi
const imageDataIn = text => typeof text === 'string' ? [...text.matchAll(IMAGE_DATA_SRC)].map(match => match[1]) : []
function sendsNewImageData(sent, base) {
  if (!plainObject(sent)) return false
  const held = new Set(plainObject(base) ? [...imageDataIn(base.source), ...imageDataIn(base.target)] : [])
  return ['source', 'target'].some(field => imageDataIn(sent[field]).some(src => !held.has(src)))
}

function languageProblem(type, value) {
  for (const [field] of LANGUAGE_FIELDS) {
    if (value[field] == null) continue
    if (type === 'clip') return `Clips take their language from the video; ${field} can't be set.`
    if (typeof value[field] !== 'string' || (value[field].trim() && !localeOf(value[field]))) {
      return `${field} must be a language such as "sv-SE" or "swedish".`
    }
  }
  return null
}

function playlistValidator(current) {
  return ({ id, value, sent, base }) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'Each card must be an object.'
    if (asksToRemoveAnotherWay(value)) return 'To remove an item, write "remove": true.'
    if (sendsNewImageData(sent, base)) return 'Images must be links (https://…), not image data.'
    const { type } = value
    if (type !== 'card' && type !== 'clip') return `Unknown type "${type}".`
    const existing = id == null ? undefined : current.get(id)
    if (type === 'clip' && !existing) return "New clips can't be added; add a card instead."
    if (existing && existing.type !== type) return `This item is a ${existing.type}; its type can't change.`
    for (const field of type === 'card' ? ['source', 'target'] : ['translation']) {
      if (value[field] != null && typeof value[field] !== 'string') return `${field} must be text.`
    }
    if (value.enabled != null && typeof value.enabled !== 'boolean') return 'enabled must be true or false.'
    const languageError = languageProblem(type, value)
    if (languageError) return languageError
    if (type === 'card' && !String(value.source || '').trim() && !String(value.target || '').trim()) {
      return 'A card needs Source or Target text.'
    }
    return null
  }
}

export function reviewPlaylistPaste(text, { name, rec, language, snapshot }) {
  // A reply split into several blocks is one set of changes, as long as every
  // block answers the same download (a new playlist has none).
  const blocks = readExchanges(text, { type: 'playlist', language })
  if (blocks.some(block => !Array.isArray(block.cards))) throw new ExchangeError('The block has no "cards" list.')
  if (!blocks.every(block => block.exportId === blocks[0].exportId)) {
    throw new ExchangeError('These blocks come from different downloads. Paste one reply at a time.')
  }
  const envelope = { ...blocks[0], cards: blocks.flatMap(block => block.cards) }
  const current = exportPlaylist(name, rec, { language }).items
  // A field the AI leaves out keeps its value: it is filled in from what was
  // copied (or, without a copy, from the app), so the review shows, and
  // Apply writes, the whole item.
  const known = id => (snapshot && snapshot.get(id)) || current.get(id)
  const pasted = envelope.cards.map(raw => {
    const id = plainObject(raw) && raw.id != null ? String(raw.id) : undefined
    if (plainObject(raw) && raw.remove === true) return id == null ? { value: raw, remove: true } : { id, value: raw, remove: true }
    const value = trimmedText(raw)
    if (id == null) return { value, sent: raw }
    const base = known(id)
    return { id, value: base && plainObject(value) ? { ...base, ...value, id } : value, sent: raw, base }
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
  ? [item.source, item.target, item.sourceTtsLocale, item.targetTtsLocale, enabledOf(item)] : [item.target, enabledOf(item)])

// A language the AI sent becomes the card's read-aloud locale; "" clears it.
function applyLanguages(card, after) {
  for (const [field, key] of LANGUAGE_FIELDS) {
    if (typeof after[field] !== 'string') continue
    const locale = localeOf(after[field])
    if (locale) card[key] = locale
    else delete card[key]
  }
}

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
    applyLanguages(item, after)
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
    applyLanguages(card, after)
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
    exportFile(name) {
      const language = app.language()
      const { envelope, items } = exportPlaylist(name, editable(name), { language, lineText: app.lineText })
      rememberExport(app.store, app.snapshotKey, { exportId: envelope.exportId, type: 'playlist', items })
      const rules = playlistInstructions({ language, name, exportId: envelope.exportId, replyLanguage: app.replyLanguage?.() })
      return { fileName: exchangeFileName(name, 'playlist'), text: exchangeFileText(rules, envelope) }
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
    // A whole new playlist the AI made, from its file or pasted reply. Its
    // cards pass the same checks as in a review; the playlist takes the
    // block's name, or the next free one, and goes into `folder` ("" is
    // Unfiled; left out, the app decides).
    importNew(text, { folder } = {}) {
      const language = app.language()
      const [first] = readExchanges(text, { type: 'playlist', language })
      const name = freePlaylistName(textOf(first.scope && first.scope.playlist) || 'AI playlist', app.playlists() || {})
      const { review } = reviewPlaylistPaste(text, { name, rec: { items: {} }, language, snapshot: null })
      const usable = review.entries.filter(entry => entry.kind === 'added').map(entry => ({ ...entry, ticked: true }))
      const reasons = [...new Set(review.entries.filter(entry => entry.kind === 'invalid').map(entry => entry.reason))].join(' ')
      if (!usable.length) throw new ExchangeError(`None of the AI's cards can be used${reasons ? `: ${reasons}` : '.'}`)
      if (!app.createPlaylist(name, { folder })) throw new ExchangeError(`Could not create the playlist "${name}".`)
      const { added } = applyPlaylistChanges(app.playlists()[name], usable, { newManualId: app.newManualId })
      app.save(name, { added })
      const skipped = review.entries.length - usable.length
      const place = folder ? ` in "${folder}"` : ''
      return `Created "${name}"${place} with ${added} card${added === 1 ? '' : 's'}.` +
        (skipped ? ` ${skipped} couldn't be used: ${reasons}` : '') + ' Press Sync to save it to GitHub.'
    },
  }
}

function freePlaylistName(name, playlists) {
  const taken = candidate => Object.prototype.hasOwnProperty.call(playlists, candidate)
  if (!taken(name)) return name
  let n = 2
  while (taken(`${name} (${n})`)) n++
  return `${name} (${n})`
}
