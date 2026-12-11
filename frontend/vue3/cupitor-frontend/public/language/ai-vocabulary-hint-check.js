// Ask AI to update vocabulary, the hint check: lines whose English hint the
// AI changed wait until their hints in other languages are checked. This
// writes them, with their old line and old hints, as one file for all
// languages, sorts the AI's answer into rows, and builds the hint record a
// checked line gets. Pure functions; the steps decide what to save.
import { exchangeFileText, newExportId, safeFileName } from './ai-exchange.js'
import { aiReplyLanguageLine } from './ai-reply-language.js'
import { cleanHints, sameHints } from './ai-hints-exchange.js'
import { HINTS_TYPE } from './ai-vocabulary-exchange.js'
import { CHANGED_SINCE, lineFinder, NOT_A_CHANGE, OTHER_DEVICE } from './ai-vocabulary-review.js'
import { reviseVocabularyGroup } from './vocabulary-hints.js'

export const HINT_GROUP_ORDER = ['changed', 'same', 'check', 'unusable']

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)

export function hintCheckInstructions({ language, scope, exportId, replyLanguage }) {
  const header = JSON.stringify({ cupitor: HINTS_TYPE, version: 1, language, scope, exportId })
  return [
    'These are lines from a learner\'s vocabulary in the Cupitor language app whose English hint changed. Their hints in other languages were written for the old English hint, shown in "before".',
    aiReplyLanguageLine(replyLanguage, 'the hints'),
    'For each line, give the hints that fit its new line in each language in "scope.languages": short words or phrases a learner would search for, written in that language.',
    `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ${header.slice(0, -1)},"checks":[…]}`,
    'Give every line in every language, also when its hints stay the same. A line or language you leave out stays waiting.',
    'Each item: {"id":"…","hints":{"<language code>":["…","…"]}}.',
  ]
}

export function hintCheckMessage({ copied }) {
  return `Please check the hints in my vocabulary by following the instructions in ${copied ? 'the text below' : 'the attached file'}. Reply with a file if you can.`
}

const only = (hints, languages) => Object.fromEntries(languages.filter(code => code in hints).map(code => [code, [...hints[code]]]))

export function exportHintCheck({ language, replyLanguage, languages, category, lines, shortIdOf }) {
  const exportId = newExportId()
  const scope = { languages: [...languages], category: category || '' }
  const shown = lines.map(line => ({ id: shortIdOf(line.id), category: line.category, before: line.before, line: line.line, hints: only(line.hints, languages) }))
  const envelope = { cupitor: HINTS_TYPE, version: 1, language, scope, exportId, lines: shown }
  return {
    exportId,
    fileName: safeFileName(`${category || 'Vocabulary'} - hint check`) + '.json',
    text: exchangeFileText(hintCheckInstructions({ language, scope, exportId, replyLanguage }), envelope),
    items: lines.map(line => [shortIdOf(line.id), { id: line.id, category: line.category, line: line.line, hints: only(line.hints, languages) }]),
  }
}

// One row per line and language.
// `waitsIn(id)`, when given, is the languages a line still waits in: hints
// checked there after the download wait for a tick.
export function reviewHintCheck({ checks, current, snapshot, ids, languages, nameOf, waitsIn }) {
  const rows = []
  const unusable = []
  const refuse = (text, reason, extra = {}) => unusable.push({ group: 'unusable', ticked: false, text, reason, ...extra })
  const find = lineFinder({ current, snapshot, ids })
  for (const raw of Array.isArray(checks) ? checks : []) {
    if (!plainObject(raw) || !('id' in raw) || !plainObject(raw.hints)) { refuse(typeof raw === 'string' ? raw : JSON.stringify(raw), NOT_A_CHANGE); continue }
    const found = find(raw.id)
    if (found.reason) { refuse(JSON.stringify(raw), found.reason); continue }
    const { id, saved } = found
    const line = current.get(id).line
    for (const [code, list] of Object.entries(raw.hints)) {
      const text = `${code}: ${JSON.stringify(list)}`
      if (!languages.includes(code)) { refuse(text, "This language wasn't in the file you gave the AI.", { id, code }); continue }
      const after = Array.isArray(list) && list.every(hint => typeof hint === 'string') ? cleanHints(list) : []
      if (!after.length) { refuse(text, 'Give at least one hint.', { id, code }); continue }
      const before = saved?.hints?.[code] || []
      const row = { id, code, language: nameOf(code), line, before, after, group: sameHints(before, after) ? 'same' : 'changed', ticked: true }
      const reason = !snapshot ? OTHER_DEVICE : saved.line !== line ? CHANGED_SINCE
        : waitsIn && !waitsIn(id).includes(code) ? "You checked this line's hints after downloading the file." : ''
      if (reason) Object.assign(row, { group: 'check', ticked: false, reason })
      rows.push(row)
    }
  }
  return [...rows, ...unusable]
}

// The vocabulary editor's save of one line's hints in one language, as a
// pure function: the hints become the line's own, and the line counts as
// checked in that language.
export function checkedHintRecord({ group, owned, entryId, category, line, code, hints, language }) {
  const current = (owned && !owned.storagePlaceholder ? owned : group || owned) || { language, category, line, forms: [], entryId }
  const updated = reviseVocabularyGroup({ ...current, entryId }, line, { category, line })
  if (owned && owned !== current) {
    if (owned.reviewRequired) updated.reviewRequired = true
    else delete updated.reviewRequired
    if (owned.reviewedHints) updated.reviewedHints = [...owned.reviewedHints]
    else delete updated.reviewedHints
  }
  updated.hintOverrides = { ...owned?.hintOverrides, [code]: [...hints] }
  if (updated.reviewRequired) updated.reviewedHints = [...new Set([...(updated.reviewedHints || []), code])]
  return updated
}
