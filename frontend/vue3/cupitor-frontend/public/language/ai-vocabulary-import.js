// Vocabulary an AI wrote, from its file or its pasted reply: lines grouped
// under "# Category" lines, often in code blocks with prose and markdown
// around them. Pure: the caller stages the groups into the vocabulary.
import { isProperlyBracketed } from './vocab-merge.js'
import { MAX_EXCHANGE_CHARS } from './ai-exchange.js'

const FENCE = /^\s*```/
const LIST_MARKER = /^(?:[-*•]|\d+[.)])\s+/
// A vocabulary line starts with its cue in round brackets (a separator line
// such as "(--kitchen words--)" too). An expansions line is "word=forms".
const isVocabularyLine = line => line.startsWith('(')
const isExpansionLine = line => /^[^\s=|()#]+=\S/.test(line)
// The guide's own format example, which an AI sometimes repeats.
const isPlaceholder = line => /^\((english )?cue\)/i.test(line)
// parseVocabularyFile's bucket for lines above every header, never saved.
const RESERVED = '__empty__'
const EXPANSIONS = 'expansions'

const tidy = name => String(name || '').replace(/\s+/g, ' ').trim()

// `category`: where lines above any header go (the one chosen in Add to
// Vocabulary). `categories`: the learner's category names; a header matches
// one of them whatever its case, so "# expansions" fills "Expansions" rather
// than starting a second category that would hide it. `existing(category)`:
// the learner's own lines there, which are not added again.
export function readAiVocabulary(text, { category = '', categories = [], existing = () => [] } = {}) {
  const value = String(text ?? '')
  if (value.length > MAX_EXCHANGE_CHARS) throw new Error('The text is too long (over 2 MB).')
  const known = new Map(categories.map(name => [tidy(name).toLowerCase(), name]))
  const resolve = name => known.get(tidy(name).toLowerCase()) || tidy(name)
  // In a reply with code blocks, only lines inside them are vocabulary; a
  // header outside them still names the blocks that follow.
  const rows = value.split('\n')
  const fenced = rows.some(row => FENCE.test(row))
  const groups = new Map()
  let current = tidy(category) ? resolve(category) : ''
  let inBlock = false, notLines = 0, already = 0, withoutCategory = 0
  for (const row of rows) {
    if (FENCE.test(row)) {
      inBlock = !inBlock
      continue
    }
    const line = row.trim().replace(LIST_MARKER, '')
    if (!line) continue
    if (line.startsWith('#')) {
      const name = tidy(line.replace(/^#+/, ''))
      if (name && name !== RESERVED) current = resolve(name)
      continue
    }
    if (fenced && !inBlock) continue
    const expansion = isExpansionLine(line)
    if ((!expansion && !isVocabularyLine(line)) || isPlaceholder(line)) {
      notLines++
      continue
    }
    if (!isProperlyBracketed(line)) {
      throw new Error(`Invalid line — brackets must be balanced within each pipe-separated word: ${line}`)
    }
    // An expansions line works only in the expansions category.
    const target = expansion ? resolve(EXPANSIONS) : current
    if (!target) {
      withoutCategory++
      continue
    }
    const list = groups.get(target) || []
    if (list.includes(line) || existing(target).includes(line)) {
      already++
      continue
    }
    list.push(line)
    groups.set(target, list)
  }
  if (withoutCategory) {
    throw new Error('Choose a category in Add to Vocabulary first, or ask the AI to put a "# Category" line above its lines.')
  }
  if (!groups.size) {
    throw new Error(already ? 'All of these lines are already in your vocabulary.'
      : "No vocabulary lines found. Import the AI's file, or paste its whole reply.")
  }
  return { groups: [...groups].map(([name, lines]) => ({ category: name, lines })), notLines, already }
}
