// The words a learner marked for the AI to check, per hint language. Each mark
// is a word key (as hintWords makes it) with the category and the id of the line
// it was marked from, so a word marked in two categories keeps both and a line
// can take back only its own marks. Marks saved without a line id match any line.
// Shape: { version: 1, byHintLanguage: { <code>: [{ key, category, entryId }] } }

const emptyList = () => ({ version: 1, byHintLanguage: {} })
const entriesOf = (list, language) => list.byHintLanguage[language] || []
const same = (a, b) => a.key === b.key && a.category === b.category && a.entryId === b.entryId
// Whether a stored mark belongs to this line's mark.
const ofLine = (entry, mark) => entry.key === mark.key && entry.category === mark.category && (entry.entryId === undefined || entry.entryId === mark.entryId)

function withEntries(list, language, entries) {
  const byHintLanguage = { ...list.byHintLanguage, [language]: entries }
  if (!entries.length) delete byHintLanguage[language]
  return { version: 1, byHintLanguage }
}

// marks: [{ key, category, entryId }]
export function addMarks(list, language, marks) {
  const entries = [...entriesOf(list, language)]
  for (const { key, category, entryId } of marks) {
    if (key && !entries.some(entry => same(entry, { key, category, entryId }))) entries.push({ key, category, entryId })
  }
  return withEntries(list, language, entries)
}

export function removeMarks(list, language, marks) {
  return withEntries(list, language, entriesOf(list, language).filter(entry => !marks.some(mark => ofLine(entry, mark))))
}

// Removes every mark of these word keys, whatever category it came from.
export function removeKeys(list, language, keys) {
  const gone = new Set(keys)
  return withEntries(list, language, entriesOf(list, language).filter(entry => !gone.has(entry.key)))
}

// Whether any of these marks (one line's) is still on the list.
export function hasAnyMark(list, language, marks) {
  return entriesOf(list, language).some(entry => marks.some(mark => ofLine(entry, mark)))
}

// Word key -> categories it was marked in, in the order they were marked.
export function markedCategories(list, language) {
  const byKey = new Map()
  for (const { key, category } of entriesOf(list, language)) {
    const seen = byKey.get(key) || []
    byKey.set(key, seen.includes(category) ? seen : [...seen, category])
  }
  return byKey
}

export const markedKeys = (list, language) => [...markedCategories(list, language).keys()]
export const countMarked = (list, language) => markedCategories(list, language).size

export function readReviewList(store, key) {
  try {
    const data = JSON.parse(store.getItem(key))
    if (!data || data.version !== 1 || !data.byHintLanguage || typeof data.byHintLanguage !== 'object' || Array.isArray(data.byHintLanguage)) {
      return emptyList()
    }
    const byHintLanguage = {}
    for (const [language, entries] of Object.entries(data.byHintLanguage)) {
      const valid = Array.isArray(entries) ? entries.filter(e => e && typeof e.key === 'string' && typeof e.category === 'string') : []
      if (valid.length) byHintLanguage[language] = valid.map(({ key, category, entryId }) => (typeof entryId === 'string' ? { key, category, entryId } : { key, category }))
    }
    return { version: 1, byHintLanguage }
  } catch {
    return emptyList()
  }
}

export function writeReviewList(store, key, list) {
  store.setItem(key, JSON.stringify(list))
}
