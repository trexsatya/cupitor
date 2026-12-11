// AI exchange adapter for Ask AI to update vocabulary: write one part of a
// category (with the lines elsewhere that repeat its forms) as a file for an
// AI, and read the AI's changes-only answer. The hint check's answer is read
// here too, so either answer pasted in the wrong place can be named. Pure
// functions; the steps decide what to save.
import { aiReplyLanguageLine } from './ai-reply-language.js'
import { ExchangeError, exchangeFileText, findJsonObjects, newExportId, safeFileName } from './ai-exchange.js'

export const LINES_TYPE = 'vocabulary'
export const HINTS_TYPE = 'vocabulary-hint-check'

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const title = text => String(text ?? '').replace(/^./u, c => c.toLocaleUpperCase())
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

// The rules travel inside the file, so any AI chat can follow them. The
// header's "…" is not valid JSON, so an AI quoting it is never read as its
// answer.
export function vocabularyUpdateInstructions({ language, scope, exportId, replyLanguage }) {
  const header = JSON.stringify({ cupitor: LINES_TYPE, version: 1, language, scope, exportId })
  return [
    'This is part of a learner\'s vocabulary from the Cupitor language app. Improve it as "scope" asks, following these rules.',
    aiReplyLanguageLine(replyLanguage, 'the vocabulary lines'),
    '"scope.jobs" says what the learner asked for: "spelling" fixes the spelling of forms and English hints, "forms" adds missing forms, "merge" merges lines that repeat each other, "split" splits a line that holds two meanings, and "move" moves a line to a better category. Change nothing else, unless "scope.request" asks for it.',
    `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ${header.slice(0, -1)},"changes":[…]}`,
    'List only changes. Lines you leave out stay as they are.',
    '"lines" are the lines to work on. "related" are lines elsewhere that repeat one of their forms: use them only in merges.',
    'Each line is "(English hint)|form|form|" as section 1 of the Cupitor guide says: no spaces next to |, no =, never a # at the start, balanced brackets, and at least two letters in each form.',
    'Some forms contain "<*", for example "för<*se". Keep it exactly where it is.',
    'A changed line: {"id":"…","line":"…"}, with the whole new line.',
    'A moved line: {"id":"…","category":"…"}, with "line" too if it also changes. "category" is one of "categories".',
    'A merge: {"id":"…","mergeInto":"…"} removes the first line and keeps the second. If the kept line gains forms, list it as a changed line too.',
    'A split: list the line as a changed line holding its first meaning, and add each other meaning as {"splitFrom":"…","line":"…"}, with "category" if it belongs elsewhere.',
    'Never remove a line except by merging it, and never add new words.',
  ]
}

export function vocabularyUpdateMessage({ category, copied }) {
  return `Please improve my vocabulary in "${category}" by following the instructions in ${copied ? 'the text below' : 'the attached file'}. Reply with a file if you can.`
}

export function exportVocabularyUpdate({ language, replyLanguage, category, jobs, request, part, parts, lines, related, categories, shortIdOf }) {
  const exportId = newExportId()
  const scope = { category, jobs: [...jobs], part, parts }
  const wanted = String(request ?? '').trim()
  if (wanted) scope.request = wanted
  // Lines go exactly as they are: the answer's line replaces the whole line.
  const shown = line => ({ id: shortIdOf(line.id), category: line.category, line: line.line })
  const envelope = { cupitor: LINES_TYPE, version: 1, language, scope, exportId, categories: [...categories], lines: lines.map(shown), related: related.map(shown) }
  const items = [
    ...lines.map(line => [shortIdOf(line.id), { id: line.id, category: line.category, line: line.line, related: false }]),
    ...related.map(line => [shortIdOf(line.id), { id: line.id, category: line.category, line: line.line, related: true }]),
  ]
  return {
    exportId,
    fileName: safeFileName(`${category} - vocabulary edit ${part} of ${parts}`) + '.json',
    text: exchangeFileText(vocabularyUpdateInstructions({ language, scope, exportId, replyLanguage }), envelope),
    items,
  }
}

const NOT_AN_ANSWER = "This doesn't look like a vocabulary answer from the AI. Import the file it made, or paste its whole answer."

export function readVocabularyAnswer(text, { language }) {
  const found = findJsonObjects(text, value => (value.cupitor === LINES_TYPE || value.cupitor === HINTS_TYPE) && Number(value.version) === 1)
  // The downloaded file (alone or after the copied message) carries the
  // rules; the AI's answer doesn't.
  const blocks = found.filter(block => !('instructions' in block))
  if (!found.length) throw new ExchangeError(NOT_AN_ANSWER)
  if (!blocks.length) {
    throw new ExchangeError("This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made.")
  }
  for (const block of blocks) {
    if (typeof block.language !== 'string' || !block.language.trim()) throw new ExchangeError(NOT_AN_ANSWER)
    if (!sameText(block.language, language)) {
      throw new ExchangeError(`This answer is for your ${title(block.language.trim())} vocabulary, but you're learning ${title(language)}.`)
    }
  }
  if (new Set(blocks.map(block => `${block.cupitor} ${block.exportId ?? ''}`)).size > 1) {
    throw new ExchangeError('This answer mixes two files. Paste the answer for one file at a time.')
  }
  const list = name => blocks.flatMap(block => (Array.isArray(block[name]) ? block[name] : []))
  return {
    kind: blocks[0].cupitor === HINTS_TYPE ? 'hints' : 'lines',
    exportId: blocks[0].exportId,
    scope: plainObject(blocks[0].scope) ? blocks[0].scope : {},
    changes: list('changes'),
    checks: list('checks'),
  }
}
