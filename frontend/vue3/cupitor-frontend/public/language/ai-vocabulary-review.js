// Ask AI to update vocabulary: the AI's changes-only answer sorted into rows
// the learner ticks. Each line is in at most one row; a merge or a split is
// one row holding every line it touches. Pure functions; nothing is saved
// here.
import { isProperlyBracketed } from './vocab-merge.js'
import { normalizeHint, vocabularyLineParts } from './vocabulary-hints.js'
import { resolveId } from './ai-vocabulary-parts.js'
import { SKIPPED_CATEGORIES } from './ai-hints-parts.js'

export const GROUP_ORDER = ['changed', 'moved', 'merged', 'split', 'check', 'unusable']

export const NOT_A_CHANGE = "This isn't a change to a line."
const NOT_IN_FILE = "This line isn't in the file you gave the AI."
const REMOVED = 'You removed this line after downloading the file.'
const MERGED = 'This line is merged into another one.'
const IN_A_MERGE = 'This line is already in a merge.'
const NOT_A_NAME = 'A category must be a name.'
export const OTHER_DEVICE = "This answer came from another device or an older file, so the app can't tell whether you changed this since."
export const CHANGED_SINCE = 'You changed this line after downloading the file.'
const ACROSS = 'This merges lines from different categories.'
const NOT_ASKED = "You didn't ask for this."

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
// Line breaks and tabs would break the vocabulary file's lines and ids.
const CONTROL = /[\u0000-\u001f\u007f]/

// Spaces next to | change how a form is searched, so they go.
export function tidyLine(line) {
  return String(line ?? '').trim().split('|').map(part => part.trim()).join('|')
}

export function lineProblem(line) {
  if (CONTROL.test(line)) return "A line can't contain line breaks or tabs."
  if (line.startsWith('#')) return "A line can't start with #."
  const { hints, forms } = vocabularyLineParts(line)
  if (!line.startsWith('(') || !hints.length || !hints.some(hint => hint.trim())) return 'A line needs an English hint in brackets first.'
  if (!isProperlyBracketed(line)) return 'Brackets must be balanced in each part of the line.'
  if (line.includes('=')) return "A line can't contain =."
  if (!forms.length) return 'A line needs at least one form.'
  if (forms.some(form => form.trim().length < 2)) return 'Each form needs at least two letters.'
  return ''
}

const hintKey = line => JSON.stringify(vocabularyLineParts(line).hints.map(hint => normalizeHint(hint, 'en')).sort())

export function englishHintChanged(before, after) {
  return hintKey(before) !== hintKey(after)
}

// "French", "French and Hindi", "French, Hindi and Thai", then
// "French, Hindi and 7 more languages".
export function languageList(names) {
  if (names.length <= 1) return names.join('')
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more languages`
}

// Which jobs a change needs. Forms compare as written, so dropping a "<*"
// mark changes a form.
export function changeJobs(before, after) {
  const was = vocabularyLineParts(before).forms
  const now = vocabularyLineParts(after).forms
  const left = [...now]
  const removed = []
  for (const form of was) {
    const at = left.indexOf(form)
    if (at >= 0) left.splice(at, 1)
    else removed.push(form)
  }
  const added = left.length
  const jobs = []
  if (englishHintChanged(before, after) || removed.length || !added) jobs.push('spelling')
  if (added > removed.length) jobs.push('forms')
  return jobs
}

// Finds the line an answer names, with its saved copy when there is one:
// `{ id, saved }`, or `{ reason }` when it can't be used.
export function lineFinder({ current, snapshot, ids }) {
  const savedIds = snapshot ? [...snapshot.values()].map(item => item.id) : null
  const shortOf = snapshot ? new Map([...snapshot].map(([short, item]) => [item.id, short])) : null
  return written => {
    let id
    let item = null
    if (snapshot) {
      const key = written === null || written === undefined ? '' : String(written).trim()
      item = snapshot.get(key) || null
      if (!item) {
        const full = resolveId(written, savedIds)
        item = full ? snapshot.get(shortOf.get(full)) : null
      }
      if (!item) return { reason: NOT_IN_FILE }
      id = item.id
    } else {
      id = resolveId(written, ids)
      if (!id) return { reason: NOT_IN_FILE }
    }
    return current.has(id) ? { id, saved: item } : { reason: REMOVED }
  }
}

export function reviewVocabularyUpdate({ answer, current, snapshot, ids, category, jobs, categories, notes }) {
  const rows = []
  const unusable = []
  const refuse = (text, reason) => unusable.push({ kind: 'unusable', group: 'unusable', ticked: false, text, reason })
  const textOf = raw => (typeof raw === 'string' ? raw : JSON.stringify(raw))
  const saved = new Map()
  const lookup = lineFinder({ current, snapshot, ids })
  function find(written) {
    const found = lookup(written)
    if (found.saved) saved.set(found.id, found.saved)
    return found
  }

  const edits = new Map()
  const merges = []
  const splits = []
  for (const raw of Array.isArray(answer?.changes) ? answer.changes : []) {
    if (!plainObject(raw)) { refuse(textOf(raw), NOT_A_CHANGE); continue }
    if ('category' in raw && (typeof raw.category !== 'string' || !raw.category.trim() || CONTROL.test(raw.category.trim()))) { refuse(textOf(raw), NOT_A_NAME); continue }
    if ('category' in raw && SKIPPED_CATEGORIES.has(raw.category.trim())) { refuse(textOf(raw), `Lines can't go into ${raw.category.trim()}.`); continue }
    if ('line' in raw && typeof raw.line !== 'string') { refuse(textOf(raw), NOT_A_CHANGE); continue }
    if ('splitFrom' in raw) {
      const source = find(raw.splitFrom)
      if (source.reason) refuse(textOf(raw), source.reason)
      else if (typeof raw.line !== 'string') refuse(textOf(raw), NOT_A_CHANGE)
      else splits.push({ from: source.id, line: raw.line, category: raw.category?.trim(), raw })
      continue
    }
    if (!('id' in raw)) { refuse(textOf(raw), NOT_A_CHANGE); continue }
    const target = find(raw.id)
    if (target.reason) { refuse(textOf(raw), target.reason); continue }
    if ('mergeInto' in raw) {
      const into = find(raw.mergeInto)
      if (into.reason) refuse(textOf(raw), into.reason)
      else if (into.id === target.id) refuse(textOf(raw), "A line can't be merged into itself.")
      else merges.push({ id: target.id, into: into.id, raw })
      continue
    }
    if (raw.remove) { refuse(textOf(raw), 'To remove a line, merge it into the line that stays.'); continue }
    const edit = edits.get(target.id) || {}
    if (typeof raw.line === 'string') edit.line = raw.line
    if (typeof raw.category === 'string') edit.category = raw.category.trim()
    edits.set(target.id, edit)
  }

  // A merge into a line that is merged away itself, or a second merge of the
  // same line, can't be used.
  const mergedAway = new Set(merges.map(merge => merge.id))
  const kept = new Map()
  const gone = new Set()
  for (const merge of merges) {
    if (mergedAway.has(merge.into) || gone.has(merge.id)) { refuse(textOf(merge.raw), MERGED); continue }
    gone.add(merge.id)
    if (!kept.has(merge.into)) kept.set(merge.into, [])
    kept.get(merge.into).push(merge.id)
  }
  for (const [id, edit] of edits) {
    if (!gone.has(id)) continue
    refuse(JSON.stringify({ id, ...edit }), MERGED)
    edits.delete(id)
  }

  // The line after the AI's change: undefined when it is the line as it is
  // now or as it was downloaded.
  function changedLine(raw, id) {
    const tidy = tidyLine(raw)
    if ([current.get(id).line, saved.get(id)?.line].some(text => text !== undefined && (text === raw.trim() || text === tidy))) return {}
    const reason = lineProblem(tidy)
    return reason ? { reason } : { after: tidy }
  }

  const isRelated = id => (snapshot ? !!saved.get(id)?.related : current.get(id).category !== category)
  function checkReason({ members, needs, relatedId, fresh, across }) {
    if (!snapshot) return OTHER_DEVICE
    if (members.some(id => saved.get(id)?.line !== current.get(id).line || saved.get(id)?.category !== current.get(id).category)) return CHANGED_SINCE
    if (across) return ACROSS
    if (needs.some(job => !jobs.includes(job))) return NOT_ASKED
    if (relatedId && isRelated(relatedId)) {
      const where = current.get(relatedId).category
      return where === category ? `This line is in another part of ${where}.` : `This line is in ${where}.`
    }
    const made = fresh.find(name => !categories.includes(name))
    return made ? `This makes a new category, ${made}.` : ''
  }
  function finish(row, { members, needs, relatedId = null, fresh = [], across = false, checking = [], goes = [] }) {
    const reason = checkReason({ members, needs, relatedId, fresh, across })
    if (reason) Object.assign(row, { group: 'check', ticked: false, reason })
    const note = [...checking.map(id => notes(id, 'checking')), ...goes.map(id => notes(id, 'goes'))].filter(Boolean).join(' ')
    if (note) row.note = note
    rows.push(row)
  }
  const moveOf = (id, edit) => (edit?.category !== undefined && edit.category !== current.get(id).category ? edit.category : null)

  for (const [keepId, goneIds] of kept) {
    const edit = edits.get(keepId)
    edits.delete(keepId)
    const now = current.get(keepId)
    const keep = { id: keepId, category: now.category, before: now.line, after: now.line }
    if (edit?.line !== undefined) {
      const change = changedLine(edit.line, keepId)
      if (change.reason) { refuse(edit.line, change.reason); continue }
      if (change.after) keep.after = change.after
    }
    const to = moveOf(keepId, edit)
    if (to) keep.to = to
    const lines = goneIds.map(id => ({ id, category: current.get(id).category, line: current.get(id).line }))
    finish({ kind: 'merge', group: 'merged', ticked: true, keep, gone: lines }, {
      members: [keepId, ...goneIds], needs: ['merge', ...(to ? ['move'] : [])], fresh: to ? [to] : [],
      across: lines.some(line => line.category !== now.category),
      checking: englishHintChanged(keep.before, keep.after) ? [keepId] : [], goes: goneIds,
    })
  }

  const bySource = new Map()
  for (const split of splits) {
    if (gone.has(split.from)) { refuse(textOf(split.raw), MERGED); continue }
    if (kept.has(split.from)) { refuse(textOf(split.raw), IN_A_MERGE); continue }
    if (!bySource.has(split.from)) bySource.set(split.from, [])
    bySource.get(split.from).push(split)
  }
  for (const [sourceId, list] of bySource) {
    const edit = edits.get(sourceId)
    edits.delete(sourceId)
    const now = current.get(sourceId)
    const source = { id: sourceId, category: now.category, before: now.line, after: now.line }
    let problem = null
    if (edit?.line !== undefined) {
      const change = changedLine(edit.line, sourceId)
      if (change.reason) problem = [edit.line, change.reason]
      else if (change.after) source.after = change.after
    }
    const to = moveOf(sourceId, edit)
    if (to) source.to = to
    const added = []
    for (const split of list) {
      const line = tidyLine(split.line)
      const reason = lineProblem(line)
      if (reason && !problem) problem = [split.line, reason]
      added.push({ category: split.category || now.category, line })
    }
    if (problem) { refuse(...problem); continue }
    finish({ kind: 'split', group: 'split', ticked: true, source, added }, {
      members: [sourceId], needs: ['split', ...(to ? ['move'] : [])], relatedId: sourceId,
      fresh: [...(to ? [to] : []), ...added.map(line => line.category)],
      checking: englishHintChanged(source.before, source.after) ? [sourceId] : [],
    })
  }

  for (const [id, edit] of edits) {
    const now = current.get(id)
    let after = now.line
    if (edit.line !== undefined) {
      const change = changedLine(edit.line, id)
      if (change.reason) { refuse(edit.line, change.reason); continue }
      if (change.after) after = change.after
    }
    const to = moveOf(id, edit)
    if (!to && after === now.line) continue
    const row = to
      ? { kind: 'move', group: 'moved', ticked: true, id, from: now.category, to, before: now.line, after }
      : { kind: 'change', group: 'changed', ticked: true, id, category: now.category, before: now.line, after }
    finish(row, {
      members: [id], needs: [...(after !== now.line ? changeJobs(now.line, after) : []), ...(to ? ['move'] : [])],
      relatedId: id, fresh: to ? [to] : [], checking: englishHintChanged(now.line, after) ? [id] : [],
    })
  }
  return [...rows, ...unusable]
}
