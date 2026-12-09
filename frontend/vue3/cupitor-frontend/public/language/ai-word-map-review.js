// Edit with AI for word maps: sort the AI's changes-only answer into the
// groups the learner checks, field by field, against the saved copy of the
// download and the map as it is now. Pure functions; nothing here changes the
// map.
import { ExchangeError } from './ai-exchange.js'
import { materialMatch, readableForm } from './ai-word-map-parts.js'
import { LINE_STYLES, MAX_IMAGES, NODE_SHAPES, defaultNodeTextColor, imageLink, keepNodeOnCanvas, newId, nodeTextError, normalizeNodeColor,
  readMap } from './word-map-model.js'
import { placeNewWords } from './word-map-placement.js'
import { stripExpansionMarkers } from './vocab-search.js'

export const NODE_FIELDS = ['word', 'note', 'lookup', 'x', 'y', 'shape', 'color', 'textColor', 'images']
export const EDGE_FIELDS = ['relation', 'label', 'note', 'source', 'arrows', 'lineStyle', 'uncertain']
export const JOB_OF = {
  node: { word: 'fix', note: 'fix', lookup: 'images', images: 'images', x: 'tidy', y: 'tidy', shape: 'tidy', color: 'tidy', textColor: 'tidy' },
  edge: Object.fromEntries(EDGE_FIELDS.map(field => [field, 'fix'])),
}
const GROUP_ORDER = ['newWords', 'changedWords', 'removedWords', 'newLinks', 'changedLinks', 'removedLinks', 'layout', 'check', 'unusable']
const MAX_WORDS = 500
const MAX_LINKS = 2000

const CLASH = 'You changed this after downloading the file.'
const NO_COPY = "This answer came from another device or an older file, so the app can't tell whether you changed this since."
const UNASKED = "You didn't ask for this."
const NOT_AN_ITEM = "This isn't a word or a connection."
const NO_TEXT = 'A word needs text.'
const NOT_NUMBERS = 'Positions must be numbers.'
const NOT_HTTPS = 'Images must be https:// links.'
const REASON_ORDER = [CLASH, NO_COPY, UNASKED]

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const idOf = value => (value === undefined || value === null ? null : String(value))
const text = value => (typeof value === 'string' ? value.slice(0, 10000) : '')

// What readMap would store for this value.
export function normalizeField(kind, field, value, shape) {
  if (kind === 'node') {
    if (field === 'word') return typeof value === 'string' ? value : ''
    if (field === 'note' || field === 'lookup') return text(value)
    if (field === 'x' || field === 'y') return Number.isFinite(value) ? value : null
    if (field === 'shape') return NODE_SHAPES.some(([name]) => name === value) ? value : 'rectangle'
    if (field === 'color') return normalizeNodeColor(value, '#dc3636')
    if (field === 'textColor') return normalizeNodeColor(value, defaultNodeTextColor(shape))
    if (field === 'images') return [...new Set((Array.isArray(value) ? value : []).map(imageLink).filter(Boolean))].slice(0, MAX_IMAGES)
  } else {
    if (field === 'relation') return text(value) || 'association'
    if (field === 'arrows') return ['none', 'start', 'end', 'both'].includes(value) ? value : 'none'
    if (field === 'lineStyle') return LINE_STYLES.includes(value) ? value : ''
    if (field === 'uncertain') return !!value
    return text(value)
  }
  return value
}

const same = (kind, field, a, b, shape) =>
  JSON.stringify(normalizeField(kind, field, a, shape)) === JSON.stringify(normalizeField(kind, field, b, shape))

export const derivedId = (exportId, aiId) => (exportId ? `${exportId}-${aiId}` : '')

// No list at all means no images.
const httpsOnly = list => list === null || (Array.isArray(list) && list.every(item => typeof item === 'string' && /^https:\/\//i.test(item.trim()) && imageLink(item)))

// The fields the AI gave, sorted: fine ones, and the rest by reason. A field
// the AI left alone, or that the map already has, is dropped.
function sortFields({ kind, given, now, exported, hasCopy, allowed, shape }) {
  const fine = {}
  const held = new Map()
  for (const [field, value] of Object.entries(given)) {
    if (exported && same(kind, field, value, exported[field], shape)) continue
    if (same(kind, field, value, now[field], shape)) continue
    const reason = exported && !same(kind, field, exported[field], now[field], shape) ? CLASH
      : !hasCopy || !exported ? NO_COPY
        : !allowed(JOB_OF[kind][field]) ? UNASKED : ''
    if (!reason) fine[field] = value
    else {
      if (!held.has(reason)) held.set(reason, {})
      held.get(reason)[field] = value
    }
  }
  return { fine, held: REASON_ORDER.filter(reason => held.has(reason)).map(reason => [reason, held.get(reason)]) }
}

const pick = (object, fields) => Object.fromEntries(fields.map(field => [field, object[field]]))

// With [request], the learner wrote what they want in their own words, so a
// change no ticked job covers may still be what they asked for: it is not
// held back as unasked. Growing keeps its own rules for new words.
export function reviewWordMap({ answer, map, snapshot, exportId, jobs, maxNewWords, material, categoryName, request = false }) {
  const rows = []
  let serial = 0
  const add = row => { rows.push({ key: `${row.kind}${row.op}${serial++}`, ...row }) }
  const has = job => jobs.includes(job)
  const allowed = job => has(job) || !!request
  const nodes = new Map(map.nodes.map(item => [String(item.id), item]))
  const edges = new Map(map.edges.map(item => [String(item.id), item]))
  const exportedNode = id => snapshot?.get(`node:${id}`)
  const exportedEdge = id => snapshot?.get(`edge:${id}`)
  const hasCopy = !!snapshot

  for (const [list, name] of [[answer.nodes, 'word'], [answer.edges, 'connection']]) {
    const seen = new Set()
    for (const entry of list) {
      const id = plainObject(entry) ? idOf(entry.id) : null
      if (id === null || (name === 'connection' && !('remove' in entry) && !edges.has(id))) continue
      if (seen.has(id)) throw new ExchangeError(`The answer lists the ${name} "${id}" twice.`)
      seen.add(id)
    }
  }

  // Words
  const newWords = new Map() // AI id → its row, for words the answer adds
  const aliases = new Map() // AI id → id in the map, for words already applied
  const mapTexts = new Set(map.nodes.map(item => readableForm(String(item.word ?? '')).toLowerCase()))
  const moves = { fine: [], kept: 0, held: new Map() }
  let room = MAX_WORDS - map.nodes.length
  let counted = 0
  for (const entry of answer.nodes) {
    if (!plainObject(entry)) {
      add({ group: 'unusable', kind: 'node', op: 'change', ticked: false, reason: NOT_AN_ITEM, word: String(entry ?? '') })
      continue
    }
    const id = idOf(entry.id)
    const unusable = (reason, extra = {}) => add({ group: 'unusable', kind: 'node', op: 'change', ticked: false, target: id, reason,
      word: typeof entry.word === 'string' ? entry.word : nodes.get(id)?.word || '', ...extra })
    if (entry.remove) {
      const now = nodes.get(id)
      if (now) {
        const exported = exportedNode(id)
        const reason = exported && !NODE_FIELDS.every(field => same('node', field, exported[field], now[field], now.shape)) ? CLASH
          : !hasCopy || !exported ? NO_COPY : !allowed('fix') ? UNASKED : ''
        const connections = map.edges.filter(item => item.from === now.id || item.to === now.id).length
        add({ group: reason ? 'check' : 'removedWords', kind: 'node', op: 'remove', ticked: !reason, target: id, word: now.word, connections,
          ...(reason ? { reason } : {}) })
      } else if (!(id !== null && exportedNode(id))) unusable('There is no word with this id to remove.', { op: 'remove' })
      continue
    }
    const given = pick(entry, NODE_FIELDS.filter(field => field in entry))
    if ('word' in given) {
      const problem = typeof given.word !== 'string' || !given.word.trim() ? NO_TEXT : nodeTextError(given.word)
      if (problem) {
        delete given.word
        if (id !== null && nodes.has(id)) unusable(problem)
        else {
          unusable(problem, { op: 'add' })
          continue
        }
      }
    }
    const positioned = Number.isFinite(given.x) && Number.isFinite(given.y)
    if (id !== null && nodes.has(id)) {
      // A changed word
      const now = nodes.get(id)
      if (('x' in given && !Number.isFinite(given.x)) || ('y' in given && !Number.isFinite(given.y))) {
        unusable(NOT_NUMBERS)
        delete given.x
        delete given.y
      }
      if ('images' in given && !httpsOnly(given.images)) {
        unusable(NOT_HTTPS)
        delete given.images
      }
      const position = pick(given, ['x', 'y'].filter(field => field in given))
      delete given.x
      delete given.y
      const shape = 'shape' in given ? normalizeField('node', 'shape', given.shape) : now.shape
      const base = { kind: 'node', op: 'change', target: id, word: now.word }
      const sorted = sortFields({ kind: 'node', given, now, exported: exportedNode(id), hasCopy, allowed, shape })
      if (Object.keys(sorted.fine).length) {
        add({ ...base, group: 'changedWords', ticked: true, fields: sorted.fine, before: pick(now, Object.keys(sorted.fine)) })
      }
      for (const [reason, fields] of sorted.held) {
        add({ ...base, group: 'check', ticked: false, reason, fields, before: pick(now, Object.keys(fields)) })
      }
      if (Object.keys(position).length) {
        const where = sortFields({ kind: 'node', given: position, now, exported: exportedNode(id), hasCopy, allowed, shape })
        const move = { id, x: position.x ?? now.x, y: position.y ?? now.y }
        if (where.held.some(([reason]) => reason === CLASH)) moves.kept++
        else if (where.held.length) {
          const [reason] = where.held[0]
          if (!moves.held.has(reason)) moves.held.set(reason, [])
          moves.held.get(reason).push(move)
        } else if (Object.keys(where.fine).length) moves.fine.push(move)
      }
      continue
    }
    // A new word
    const derived = derivedId(exportId, id)
    if (derived && nodes.has(derived)) {
      aliases.set(id, derived)
      continue
    }
    if ('images' in given && !httpsOnly(given.images)) {
      unusable(NOT_HTTPS, { op: 'add' })
      continue
    }
    // A word copied from a vocabulary line may keep its expansion marker.
    if ('word' in given) given.word = stripExpansionMarkers(given.word).trim()
    if (!given.word) {
      unusable(NO_TEXT, { op: 'add' })
      continue
    }
    if (room-- <= 0) {
      unusable(`The map can't hold more than ${MAX_WORDS} words.`, { op: 'add' })
      continue
    }
    if (!positioned) {
      delete given.x
      delete given.y
    }
    const line = material ? materialMatch(material, { word: given.word, lookup: text(given.lookup) }) : null
    if (line && !text(given.lookup)) given.lookup = line.forms.join('|')
    const reason = !allowed('grow') ? UNASKED
      : mapTexts.has(readableForm(given.word).toLowerCase()) ? 'The map already has this word.'
        : material && !line ? `This word isn't from ${categoryName}.`
          : has('grow') && maxNewWords && ++counted > maxNewWords ? `More than the ${maxNewWords} new words you asked for.` : ''
    const row = { group: reason ? 'check' : 'newWords', kind: 'node', op: 'add', ticked: !reason, target: id, word: given.word, fields: given,
      ...(reason ? { reason } : {}) }
    add(row)
    if (id !== null) newWords.set(id, rows[rows.length - 1])
  }
  if (moves.fine.length) add({ group: 'layout', kind: 'layout', op: 'move', ticked: true, moves: moves.fine, kept: moves.kept })
  const heldMoves = [...moves.held]

  // Connections
  const resolve = ref => {
    const id = idOf(ref)
    if (id === null) return null
    if (nodes.has(id)) return { id, word: nodes.get(id).word }
    if (newWords.has(id)) return { id, word: newWords.get(id).word, row: newWords.get(id) }
    if (aliases.has(id)) return { id: aliases.get(id), word: nodes.get(aliases.get(id)).word }
    return null
  }
  const endText = id => nodes.get(id)?.word ?? ''
  const relationOf = value => normalizeField('edge', 'relation', value)
  let linkRoom = MAX_LINKS - map.edges.length
  for (const entry of answer.edges) {
    if (!plainObject(entry)) {
      add({ group: 'unusable', kind: 'edge', op: 'change', ticked: false, reason: NOT_AN_ITEM, ends: ['', ''] })
      continue
    }
    const id = idOf(entry.id)
    const unusable = (reason, op, ends = ['', '']) => add({ group: 'unusable', kind: 'edge', op, ticked: false, target: id, reason, ends })
    const now = id !== null ? edges.get(id) : undefined
    if (entry.remove) {
      if (now) {
        const exported = exportedEdge(id)
        const reason = exported && !EDGE_FIELDS.every(field => same('edge', field, exported[field], now[field])) ? CLASH
          : !hasCopy || !exported ? NO_COPY : !allowed('fix') ? UNASKED : ''
        add({ group: reason ? 'check' : 'removedLinks', kind: 'edge', op: 'remove', ticked: !reason, target: id, from: now.from, to: now.to,
          ends: [endText(now.from), endText(now.to)], before: now, ...(reason ? { reason } : {}) })
      } else if (!(id !== null && exportedEdge(id))) unusable('There is no connection with this id to remove.', 'remove')
      continue
    }
    const given = pick(entry, EDGE_FIELDS.filter(field => field in entry))
    if (now) {
      // A changed connection
      const ends = [endText(now.from), endText(now.to)]
      if (('from' in entry && idOf(entry.from) !== now.from) || ('to' in entry && idOf(entry.to) !== now.to)) {
        unusable('To move a connection, remove it and add a new one.', 'change', ends)
        continue
      }
      const base = { kind: 'edge', op: 'change', target: id, from: now.from, to: now.to, ends }
      const sorted = sortFields({ kind: 'edge', given, now, exported: exportedEdge(id), hasCopy, allowed })
      if (Object.keys(sorted.fine).length) {
        add({ ...base, group: 'changedLinks', ticked: true, fields: sorted.fine, before: pick(now, Object.keys(sorted.fine)) })
      }
      for (const [reason, fields] of sorted.held) {
        add({ ...base, group: 'check', ticked: false, reason, fields, before: pick(now, Object.keys(fields)) })
      }
      continue
    }
    // A new connection
    const from = resolve(entry.from)
    const to = resolve(entry.to)
    if (!from || !to) {
      unusable("This connects to a word that isn't in the map or the answer.", 'add', [from?.word ?? '', to?.word ?? ''])
      continue
    }
    const ends = [from.word, to.word]
    if (from.id === to.id) {
      unusable('A connection needs two different words.', 'add', ends)
      continue
    }
    const relation = relationOf(given.relation)
    if (!from.row && !to.row && map.edges.some(item => item.from === from.id && item.to === to.id && relationOf(item.relation) === relation)) continue
    if (linkRoom-- <= 0) {
      unusable(`The map can't hold more than ${MAX_LINKS.toLocaleString('en-US')} connections.`, 'add', ends)
      continue
    }
    const needs = [from.row, to.row].filter(Boolean).map(row => row.key)
    const existing = [from, to].filter(end => !end.row).map(end => end.id)
    const reason = needs.length || allowed('fix') ? '' : UNASKED
    add({ group: reason ? 'check' : 'newLinks', kind: 'edge', op: 'add', ticked: !reason, from: from.id, to: to.id, ends, fields: given, needs, existing,
      ...(reason ? { reason } : {}) })
  }
  for (const [reason, list] of heldMoves) add({ group: 'check', kind: 'layout', op: 'move', ticked: false, reason, moves: list, kept: 0 })

  rows.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
  settleTicks(rows)
  return rows
}

const isNewWord = row => row.kind === 'node' && row.op === 'add' && row.group !== 'unusable'
const isNewLink = row => row.kind === 'edge' && row.op === 'add' && row.group !== 'unusable'
const isRemoval = row => row.kind === 'node' && row.op === 'remove' && row.group !== 'unusable'

// A new connection goes with its new words, and can't stay next to the removal
// of a word it connects. `changed` is the row the learner just ticked or
// unticked; without it, only the rules that always hold run.
export function settleTicks(rows, changed) {
  const byKey = new Map(rows.map(row => [row.key, row]))
  const removalOf = id => rows.find(row => isRemoval(row) && row.target === id)
  if (changed && isNewLink(changed) && changed.ticked) {
    for (const key of changed.needs) byKey.get(key).ticked = true
    for (const id of changed.existing) {
      const removal = removalOf(id)
      if (removal) removal.ticked = false
    }
  }
  if (changed && isNewWord(changed) && changed.ticked) {
    for (const link of rows.filter(row => isNewLink(row) && row.needs.includes(changed.key))) {
      if (link.needs.every(key => byKey.get(key).ticked)) link.ticked = true
    }
  }
  for (const link of rows.filter(isNewLink)) {
    if (!link.needs.every(key => byKey.get(key).ticked)) link.ticked = false
    if (link.existing.some(id => removalOf(id)?.ticked)) link.ticked = false
  }
}

// The open map with the ticked rows applied, as a new map that always reads
// as a valid word map. Rows go by what they do, whatever group they sit in.
export function applyWordMapChanges(map, rows, { exportId } = {}) {
  const ticked = rows.filter(row => row.ticked && row.group !== 'unusable')
  const of = (kind, op) => ticked.filter(row => row.kind === kind && row.op === op)
  let nodes = map.nodes.map(node => ({ ...node }))
  let edges = map.edges.map(edge => ({ ...edge }))
  const findNode = id => nodes.find(node => String(node.id) === id)

  const goneLinks = new Set(of('edge', 'remove').map(row => row.target))
  edges = edges.filter(edge => !goneLinks.has(String(edge.id)))
  for (const row of of('edge', 'change')) {
    const edge = edges.find(item => String(item.id) === row.target)
    if (edge) Object.assign(edge, row.fields)
  }
  const goneWords = new Set(of('node', 'remove').map(row => row.target))
  nodes = nodes.filter(node => !goneWords.has(String(node.id)))
  edges = edges.filter(edge => !goneWords.has(String(edge.from)) && !goneWords.has(String(edge.to)))
  for (const row of of('node', 'change')) {
    const node = findNode(row.target)
    if (!node) continue
    const oldShape = node.shape
    Object.assign(node, row.fields)
    // A new shape brings its own default text colour, as in the word's
    // details, unless the colour was chosen.
    const wasDefault = normalizeNodeColor(node.textColor, defaultNodeTextColor(oldShape)) === defaultNodeTextColor(oldShape)
    if ('shape' in row.fields && !('textColor' in row.fields) && wasDefault) {
      node.textColor = defaultNodeTextColor(normalizeField('node', 'shape', node.shape))
    }
  }
  for (const row of ticked.filter(item => item.op === 'move')) {
    for (const move of row.moves) {
      const node = findNode(move.id)
      if (node) Object.assign(node, keepNodeOnCanvas({ ...node, x: move.x, y: move.y }))
    }
  }

  // New words get ids made from the download, so pasting the same answer
  // again finds them in the map.
  const idFor = new Map()
  const added = of('node', 'add').map(row => {
    const id = exportId && row.target !== null && row.target !== undefined ? derivedId(exportId, row.target) : newId()
    if (row.target !== null && row.target !== undefined) idFor.set(row.target, id)
    return { ...row.fields, id }
  })
  const links = of('edge', 'add').map(row => ({ ...row.fields, id: newId(), from: idFor.get(row.from) ?? row.from, to: idFor.get(row.to) ?? row.to }))
  nodes = [...nodes, ...placeNewWords(nodes, added, links)]
  const present = new Set(nodes.map(node => String(node.id)))
  const relationOf = value => normalizeField('edge', 'relation', value)
  for (const link of links) {
    if (!present.has(String(link.from)) || !present.has(String(link.to)) || link.from === link.to) continue
    const relation = relationOf(link.relation)
    if (edges.some(edge => edge.from === link.from && edge.to === link.to && relationOf(edge.relation) === relation)) continue
    edges.push(link)
  }
  const valid = readMap({ version: 1, id: map.id || 'map', name: map.name || 'Untitled map', nodes, edges })
  return { nodes: valid.nodes, edges: valid.edges }
}
