// AI exchange adapter for hints: write one part of the learner's English hints
// as a file for an AI, read the answer, and sort its rows into review groups.
// Pure functions; the dialog decides what to save.
import { ExchangeError, exchangeFileText, findJsonObjects, newExportId, reviewExchange, safeFileName } from './ai-exchange.js'
import { aiReplyLanguageLine } from './ai-reply-language.js'
import { canonicalHintLanguage, normalizeHint, vocabularyLineParts } from './vocabulary-hints.js'

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`
const title = text => String(text ?? '').replace(/^./u, c => c.toLocaleUpperCase())
const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const keyOf = cue => normalizeHint(cue, 'en')

// Trimmed, NFC, no empty or repeated hints.
export function cleanHints(list) {
  return [...new Set(list.map(hint => hint.normalize('NFC').trim()).filter(Boolean))]
}

export function sameHints(a, b) {
  const x = cleanHints(a).sort(), y = cleanHints(b).sort()
  return x.length === y.length && x.every((hint, i) => hint === y[i])
}

// The rules travel inside the file, so any AI chat can follow them. The
// template's "[…]" is not valid JSON, so an AI quoting it is never read as
// its reply.
export function hintsInstructions({ language, hintLanguage, languageName, scope, exportId, replyLanguage }) {
  const header = JSON.stringify({ cupitor: 'hints', version: 1, language, hintLanguage, scope, exportId })
  return [
    `This is part of a learner's vocabulary from the Cupitor language app. Write ${languageName} hints for its English cues, following these rules.`,
    aiReplyLanguageLine(replyLanguage, 'the hints'),
    `Hints are ${languageName} words a learner might type to find the vocabulary line. Write them in ${languageName}'s own script, plus a Latin-letter spelling when ${languageName} is not written in Latin letters.`,
    '"lines" shows the vocabulary lines that use each cue, so you can tell which meaning is meant. Don\'t change them.',
    ...(scope?.cues === 'review'
      ? ['"categories" names the vocabulary categories the learner marked each cue in. The learner asked you to check these cues\' current hints and fix the wrong ones. Don\'t change "categories". Leave out the cues whose hints are already right; they count as checked.']
      : []),
    `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ${header.slice(0, -1)},"cues":[…]}`,
    'In "cues", list only the cues you add hints to or change, as {"cue":"…","hints":["…"]}. "hints" is the cue\'s complete new list, so keep the hints that are right. Cues you leave out keep their hints.',
    'To clear a cue\'s wrong hints without new ones, write "hints": [].',
    "Copy each cue exactly as it is in the file, and don't add cues that aren't in the file.",
    "A hint can't contain | or =.",
  ]
}

export function hintsMessage({ languageName, copied }) {
  return `Please add ${languageName} hints by following the instructions in ${copied ? 'the text below' : 'the attached file'}. Reply with a file if you can.`
}

export function exportHintsPart({ language, hintLanguage, languageName, replyLanguage, category, mode, number, total, words, hintsOf }) {
  const exportId = newExportId()
  const scope = { category: category || null, cues: mode, part: number, parts: total }
  const items = new Map(words.map(w => [w.key, cleanHints(hintsOf(w.key))]))
  const envelope = {
    cupitor: 'hints', version: 1, language, hintLanguage, scope, exportId,
    cues: words.map(w => ({ cue: w.cue, hints: hintsOf(w.key), lines: w.lines, ...(mode === 'review' ? { categories: w.categories } : {}) })),
  }
  const instructions = hintsInstructions({ language, hintLanguage, languageName, scope, exportId, replyLanguage })
  return {
    exportId,
    fileName: safeFileName(`${mode === 'review' ? 'Marked for review' : category || 'All categories'} - ${languageName} hints ${number} of ${total}`) + '.json',
    text: exchangeFileText(instructions, envelope),
    items,
  }
}

const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

export function readHintsAnswer(text, { language, hintLanguage, nameOf }) {
  const found = findJsonObjects(text, v => v.cupitor === 'hints' && Number(v.version) === 1 && Array.isArray(v.cues))
  // The downloaded file (alone or after the copied message) carries the rules; the AI's reply never does.
  const blocks = found.filter(block => !('instructions' in block))
  if (!found.length) {
    throw new ExchangeError("This doesn't look like hints from the AI. Import the file it made, or paste its whole answer.")
  }
  if (!blocks.length) {
    throw new ExchangeError("This is the part you gave the AI, not its answer. Paste the AI's answer, or import the file it made.")
  }
  const wanted = canonicalHintLanguage(hintLanguage)
  // Only a valid code can be named: the app's name lookup throws on anything else.
  const name = code => nameOf(code) || code
  for (const block of blocks) {
    if (typeof block.language !== 'string' || !block.language.trim()) {
      throw new ExchangeError("This doesn't look like hints from the AI. Import the file it made, or paste its whole answer.")
    }
    if (!sameText(block.language, language)) {
      throw new ExchangeError(`This answer is for your ${title(block.language)} vocabulary, but you're learning ${title(language)}.`)
    }
    const written = canonicalHintLanguage(block.hintLanguage)
    if (!written) {
      throw new ExchangeError(`This answer doesn't say which language its hints are in. Give the AI the ${name(wanted)} part again.`)
    }
    if (written !== wanted) {
      throw new ExchangeError(`This answer has ${name(written)} hints, but you're working on ${name(wanted)} hints. Choose ${name(written)} in step 1, or give the AI the ${name(wanted)} part again.`)
    }
  }
  if (new Set(blocks.map(block => block.exportId ?? '')).size > 1) {
    throw new ExchangeError('This answer mixes two parts. Paste the answer for one part at a time.')
  }
  return { exportId: blocks[0].exportId, part: blocks[0].scope?.part, rows: blocks.flatMap(block => block.cues) }
}

const NO_CUE = 'This row has no English hint.'
const hasForbidden = hint => /[|=]/u.test(hint)

// One merged item per English hint, in order of first appearance.
function mergeRows(rows) {
  const merged = new Map()
  const loose = []
  for (const row of rows) {
    if (!plainObject(row) || typeof row.cue !== 'string' || !keyOf(row.cue)) {
      loose.push({ order: merged.size + loose.length, reason: NO_CUE })
      continue
    }
    const key = keyOf(row.cue)
    const item = merged.get(key) || { key, cue: row.cue.trim(), hints: [], remove: false, reason: '' }
    merged.set(key, item)
    if (Array.isArray(row.hints) && row.hints.every(hint => typeof hint === 'string')) {
      if (row.hints.some(hasForbidden)) item.reason ||= "A hint can't contain | or =."
      else item.hints.push(...row.hints)
    } else if (row.remove === true && row.hints === undefined) item.remove = true
    else item.reason ||= "This isn't text."
  }
  return [...merged.values()]
    .map(item => ({ ...item, remove: item.remove && !item.reason && !cleanHints(item.hints).length }))
    .concat(loose.map(l => ({ key: null, reason: l.reason })))
}

export function reviewHints({ rows, words, current, partKeys, snapshot, overrides, languageName }) {
  const items = mergeRows(rows)
  const reasons = new Map(items.map(item => [item.key, item.reason]))
  const cues = new Map(items.map(item => [item.key, item.cue]))
  const pasted = items.map(item => item.key == null ? { value: [], reason: item.reason }
    : item.remove ? { id: item.key, remove: true } : { id: item.key, value: cleanHints(item.hints) })
  const result = reviewExchange({
    current, pasted, snapshot, equal: sameHints, unknownIdsAreNew: false,
    validate: entry => (entry.id == null ? entry.reason : reasons.get(entry.id)) || '',
  })
  const entries = []
  for (const e of result.entries) {
    const key = e.id ?? null
    const base = { key, cue: words.get(key)?.cue ?? cues.get(key) ?? '', forms: '', before: e.before ?? [], after: e.after ?? [] }
    const first = words.get(key)?.lines?.[0]
    if (first) base.forms = vocabularyLineParts(first).forms[0] || ''
    const unusable = reason => entries.push({ ...base, group: 'unusable', reason, ticked: false })
    const check = (reason, extra) => entries.push({ ...base, ...extra, group: 'check', reason, ticked: false })
    if (e.kind === 'invalid' || (e.kind === 'added' && e.unknownId)) {
      unusable(key != null && !current.has(key) ? 'Not in your vocabulary.' : e.reason || 'Not in your vocabulary.')
      continue
    }
    if (e.kind === 'removed') {
      if (!e.before.length) continue
      base.after = []
    }
    if (e.conflict) check('You changed this after downloading the file.', { now: e.now ?? e.before })
    else if (partKeys && !partKeys.has(key)) check("This word wasn't in the file you gave the AI.")
    else if (!snapshot && base.before.length > 0) {
      check("This answer came from another device or an older file, so the app can't tell whether you changed this since.")
    } else {
      const group = e.kind === 'removed' || !base.after.length ? 'removed' : !base.before.length ? 'added' : 'changed'
      entries.push({ ...base, group, ticked: true })
    }
  }
  for (const entry of entries) {
    const count = entry.key == null ? 0 : overrides(entry.key)
    if (count > 0) {
      entry.note = count === 1 ? `1 line uses its own ${languageName} hints and won't change.`
        : `${count} lines use their own ${languageName} hints and won't change.`
    }
  }
  return { entries }
}

export function hintsPatch(hintLanguage, entries) {
  const hints = {}
  for (const entry of entries) {
    if (entry.ticked && entry.group !== 'unusable') hints[entry.key] = entry.group === 'removed' ? [] : entry.after
  }
  return { sharedHints: { [hintLanguage]: hints } }
}

export function saveMessage(languageName, count) {
  return `Saved ${languageName} hints for ${plural(count, 'word', 'words')} on this device. Press Sync to send them to GitHub.`
}
