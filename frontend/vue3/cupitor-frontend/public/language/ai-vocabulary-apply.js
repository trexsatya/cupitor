// Ask AI to update vocabulary: the ticked rows applied to a copy of the
// learner's own vocabulary, finding every line by its id so the same text
// twice is never mixed up, and keeping ids wherever a line survives. Also the
// hint record a saved line carries, so its hints in other languages follow
// its English hint. Pure functions; the page stores the result.
import { copyVocabularyEntryIds, setVocabularyEntryId, spliceVocabularyEntries, vocabularyEntries } from './vocabulary-entries.js'
import { reviseVocabularyGroup } from './vocabulary-hints.js'
import { englishHintChanged } from './ai-vocabulary-review.js'

function locate(vocab, id) {
  const entry = vocabularyEntries(vocab).find(item => item.id === id)
  if (!entry) throw new Error('A line changed while it was being saved. Check the answer again.')
  let seen = -1
  const index = vocab[entry.category].findIndex(line => line === entry.line && ++seen === entry.occurrence)
  return { category: entry.category, index, line: entry.line }
}

function setLine(vocab, id, after) {
  const { category, index, line } = locate(vocab, id)
  if (line !== after) spliceVocabularyEntries(vocab, category, index, 1, [after])
}

function append(vocab, category, lines) {
  if (!Array.isArray(vocab[category])) vocab[category] = []
  spliceVocabularyEntries(vocab, category, vocab[category].length, 0, lines)
}

// Out of its category and onto the end of another, with its id.
function moveLine(vocab, id, to) {
  const { category, index, line } = locate(vocab, id)
  spliceVocabularyEntries(vocab, category, index, 1, [])
  append(vocab, to, [line])
  setVocabularyEntryId(vocab, to, line, id, vocab[to].filter(text => text === line).length - 1)
}

function removeLine(vocab, id) {
  const { category, index } = locate(vocab, id)
  spliceVocabularyEntries(vocab, category, index, 1, [])
}

export function applyVocabularyUpdate(own, rows) {
  const vocab = copyVocabularyEntryIds(own, Object.fromEntries(Object.entries(own).map(([name, lines]) => [name, [...lines]])))
  const touched = new Set()
  const saved = []
  let added = 0
  let removed = 0
  // A line that survives: its new text, then its new category.
  const keep = ({ id, category, before, after, to }) => {
    if (after !== before) setLine(vocab, id, after)
    if (to) moveLine(vocab, id, to)
    if (after === before && !to) return
    touched.add(category)
    if (to) touched.add(to)
    saved.push({ id, category: to || category, before, after, hintChanged: englishHintChanged(before, after) })
    added++
  }
  for (const row of rows) {
    if (!row.ticked || row.group === 'unusable') continue
    if (row.kind === 'change') keep(row)
    else if (row.kind === 'move') keep({ ...row, category: row.from })
    else if (row.kind === 'merge') {
      for (const line of row.gone) {
        removeLine(vocab, line.id)
        touched.add(line.category)
        removed++
      }
      keep(row.keep)
    } else if (row.kind === 'split') {
      const { source } = row
      keep(source)
      const here = source.to || source.category
      const after = row.added.filter(line => line.category === here).map(line => line.line)
      if (after.length) {
        const { category, index } = locate(vocab, source.id)
        spliceVocabularyEntries(vocab, category, index + 1, 0, after)
      }
      for (const line of row.added.filter(item => item.category !== here)) append(vocab, line.category, [line.line])
      for (const line of row.added) touched.add(line.category)
      added += row.added.length
    }
  }
  return { vocab, touched: [...touched], saved, added, removed }
}

// The saved line's hint record: its hints keep working while its English hint
// stays the same, and wait for a check when it changes. `shown` is the record
// as the app shows it now, which says whether the line already waits.
export function keptHintRecord(group, { entryId, category, before, after }, shown = group) {
  const next = reviseVocabularyGroup({ ...group, entryId }, before, { category, line: after })
  if (englishHintChanged(before, after)) {
    next.reviewRequired = true
    next.reviewedHints = []
  } else if (shown?.reviewRequired) {
    next.reviewRequired = true
    next.reviewedHints = [...(shown.reviewedHints || [])]
  } else {
    delete next.reviewRequired
    delete next.reviewedHints
  }
  return next
}
