import { vocabularyEntryId } from './vocabulary-entries.js'
// One vocabulary pipeline for ordinary findings and automatic/manual prefix
// search. Confidence controls ordering; an exact hit never suppresses families.
import { createWordFormMatcher, normalizeWord } from './word-forms.js'
import {
  stripBracketHints, stripExpansionMarkers, VOCAB_OVERLAP_STOP_WORDS,
  vocabPrefixOverlapDetail, isVocabularyStopWord, VOCAB_COMPOUND_SUFFIXES
} from './vocab-search.js'
import { COMMON_PREFIXES } from './different-prefix.js'
import { isVocabularySearchStopWord, vocabularyFallbackWords } from './vocabulary-stop-words.js'

const RANK = { exact: 4, token: 3, family: 2, compound: 1, prefix: 0 }
const termsOf = text => normalizeWord(stripExpansionMarkers(stripBracketHints(String(text || ''))))
  .split('|').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean)
const wordsOf = text => normalizeWord(text).match(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu) || []
const containsPhrase = (phrase, query) => {
  const whole = wordsOf(phrase), wanted = wordsOf(query)
  return wanted.length > 0 && whole.some((_, i) => wanted.every((word, j) => whole[i + j] === word))
}

// Phrase matches win. Empty results or weak prefix-only suggestions retry
// each literal word; callers retain the original query for subtitles/history.
export function searchVocabularyWithFallback(query, search, lang = 'sv') {
  const primary = query.includes('|') ? query.split('|').filter(term => !isVocabularySearchStopWord(term, lang)).join('|') : query
  const matches = primary.trim() ? search(primary) : []
  const words = vocabularyFallbackWords(query, lang)
  if (matches.some(match => match.kind !== 'prefix') || words.length < 2 || query.includes('|')) return matches
  const terms = words.filter(word => !isVocabularySearchStopWord(word, lang))
  if (!terms.length) return []
  const fallback = search(terms.join('|'))
  return fallback.length ? fallback : matches
}

export function createVocabularyMatcher(vocabulary, {
  lang = 'sv', expandLine = line => line, expansions = {},
  hiddenCategories = new Set(['expansions', 'Expansions', '_expansions'])
} = {}) {
  const stopWords = lang === 'sv' ? VOCAB_OVERLAP_STOP_WORDS : new Set()
  const forms = createWordFormMatcher(lang, expansions)
  const prepared = new Map()
  const prepare = raw => {
    if (!prepared.has(raw)) {
      const phrases = termsOf(expandLine(raw))
      prepared.set(raw, { phrases, words: [...new Set(phrases.flatMap(wordsOf))] })
    }
    return prepared.get(raw)
  }
  const rows = []
  for (const [category, lines] of Object.entries(vocabulary || {})) {
    if (hiddenCategories.has(category) || !Array.isArray(lines)) continue
    const occurrences = new Map()
    for (const line of lines) {
      if (typeof line !== 'string') continue
      const occurrence = occurrences.get(line) || 0
      occurrences.set(line, occurrence + 1)
      const entryId = vocabularyEntryId(vocabulary, category, line, occurrence)
      rows.push({ line, category, index: rows.length, ...prepare(line), ...(entryId ? { entryId } : {}) })
    }
  }
  const known = new Set(rows.flatMap(row => row.words).filter(w => w.length >= 3 && !stopWords.has(w)))
  const knownByForm = new Map()
  for (const word of known) {
    for (const form of forms.forms(word)) {
      if (form.length < 3) continue
      if (!knownByForm.has(form)) knownByForm.set(form, new Set())
      knownByForm.get(form).add(word)
    }
  }
  const derivationalPrefixes = new Set(COMMON_PREFIXES.sv)
  const recognized = word => !isVocabularyStopWord(word, lang) && [...forms.forms(word)].some(form => knownByForm.has(form))
  const compoundCache = new Map()
  const coverageCache = new Map()
  const supportedCoverage = parts => parts.reduce((n, part) => {
    if (!coverageCache.has(part)) {
      // A whole vocabulary word or its normalized form is stronger evidence
      // than merely sharing an inferred root with a longer vocabulary word.
      coverageCache.set(part, [...forms.forms(part)].some(form => known.has(form)) ? part.length : 0)
    }
    return n + coverageCache.get(part)
  }, 0)
  const bestSplit = candidates => candidates.sort((a, b) => supportedCoverage(b) - supportedCoverage(a) || a.length - b.length)[0] || []
  // Unlike the old greedy fragment scan, every character must be accounted
  // for by known constituents. A known/inflected right half is allowed, but
  // a derivational prefix such as över- is not a compound word by itself.
  function compoundParts(word) {
    if (word.length < 6 || word.length > 64) return []
    if (compoundCache.has(word)) return compoundCache.get(word)
    const candidates = []
    for (let i = 3; i <= word.length - 3; i++) {
      const left = word.slice(0, i)
      if (!recognized(left) || [...forms.forms(left)].some(f => derivationalPrefixes.has(f))) continue
      for (const right of [word.slice(i), word[i] === 's' ? word.slice(i + 1) : '']) {
        if (right.length < 3) continue
        if (recognized(right)) candidates.push([left, right])
        const rest = compoundParts(right)
        if (rest.length) candidates.push([left, ...rest])
      }
    }
    // Compare complete segmentations by how much vocabulary-backed text they
    // preserve, then prefer fewer pieces when the evidence is tied. Choosing
    // the first split, or always choosing two pieces, can promote inferred
    // root fragments over complete words. Memoizing each suffix bounds the
    // search without imposing an arbitrary limit on the number of parts.
    const result = bestSplit(candidates)
    compoundCache.set(word, result)
    return result
  }
  function constituents(word, modifiers) {
    const normalizedBases = [...forms.forms(word)].filter(form => form !== word && known.has(form))
    // A recognized ending belongs to its base word before it can be mistaken
    // for a separate constituent (sprakande -> spraka, not sprak + ande).
    if (normalizedBases.length && !normalizedBases.some(base => compoundParts(base).length)) return []
    // Inflected/derived words already recognized as a whole must not be
    // reinterpreted as unrelated fragments (översittarens -> rensa, ens).
    if (!known.has(word) && recognized(word)) {
      const bases = new Set([...forms.forms(word)].flatMap(form => [...(knownByForm.get(form) || [])]))
      // Inflecting a known compound must not hide the same constituents that
      // are shown for its base. An ordinary word family still blocks the
      // unrelated suffix-fragment fallback below.
      if (![...bases].some(base => compoundParts(base).length)) return []
    }
    const complete = compoundParts(word)
    if (complete.length) return complete
    if (known.has(word)) return []
    // When only one part is known, keep the longer known part: either a
    // known last part after an unfamiliar first part (ränn + sten), or a
    // known first part before an unfamiliar last part (kost + fiber).
    // Keep the longest complete head, never a nested two-letter suffix.
    let head = null, headAt = 0
    for (let i = 3; i <= word.length - 3; i++) {
      if (recognized(word.slice(i))) { head = word.slice(i); headAt = i; break }
    }
    // The first part must leave a word of at least four letters, not just an
    // ending (spring + ande).
    let lead = null
    for (let i = word.length - 4; i >= 3; i--) {
      const left = word.slice(0, i)
      if (!recognized(left) || [...forms.forms(left)].some(f => derivationalPrefixes.has(f))) continue
      if (VOCAB_COMPOUND_SUFFIXES.includes(word.slice(i))) continue
      lead = left
      break
    }
    if (lead && (!head || lead.length > head.length)) return [lead]
    if (head) {
      const left = word.slice(0, headAt)
      const modifier = left.endsWith('s') ? left.slice(0, -1) : left
      if (modifier.length >= 3 && !derivationalPrefixes.has(modifier) && !isVocabularyStopWord(modifier, lang)) {
        modifiers.add(modifier)
      }
      return [head]
    }
    return []
  }

  function matchPrepared(row, queryTerms, compounds) {
    for (const term of queryTerms) {
      if (row.phrases.includes(term) || (/\s/.test(term) && row.phrases.some(p => containsPhrase(p, term)))) {
        return { kind: 'exact', matched: term }
      }
    }
    // Inflect the leading word of a phrase while keeping its particles and
    // remaining words literal: a partial tail must not become a new phrase.
    for (const term of queryTerms.filter(t => /\s/.test(t))) {
      const wanted = wordsOf(term)
      for (const phrase of row.phrases) {
        const words = wordsOf(phrase)
        if (wanted.length > 1 && words.some((_, i) =>
          wanted.every((word, j) => j === 0
            ? words[i] && forms.related(words[i], word) : words[i + j] === word))) {
          return { kind: 'family', matched: phrase }
        }
      }
    }
    const singles = queryTerms.filter(t => t.length >= 3 && !/\s/.test(t) && !stopWords.has(t))
    for (const term of singles) if (row.words.includes(term)) return { kind: 'token', matched: term }
    for (const term of singles) {
      const word = row.words.find(w => !stopWords.has(w) && forms.related(w, term))
      if (word) return { kind: 'family', matched: word }
    }
    for (const term of compounds) {
      const word = row.words.find(w => !stopWords.has(w) && forms.related(w, term))
      if (word) return { kind: 'compound', matched: word, constituent: term }
    }
    return null
  }
  // Filter alternatives before the exact branch too. A useful alternative
  // does not give a common-word-only alternative permission to match.
  const queryTerms = query => termsOf(query).filter(term => !isVocabularyStopWord(term, lang))
  const matchLine = (line, query) => matchPrepared(prepare(line), queryTerms(query), [])
  const search = (query, { includePrefix = false } = {}) => {
    const terms = queryTerms(query)
    if (!terms.length) return []
    const modifiers = new Set()
    const compounds = lang === 'sv'
      ? [...new Set(terms.filter(t => !/\s/.test(t)).flatMap(t => constituents(t, modifiers)))]
        .filter(t => !terms.includes(t))
      : []
    const matches = []
    for (const row of rows) {
      let detail = matchPrepared(row, terms, compounds)
      if (!detail) {
        for (const modifier of modifiers) {
          const word = row.words.find(w => w.startsWith(modifier))
          if (!word) continue
          detail = { kind: 'compound', matched: word, constituent: modifier }
          break
        }
      }
      if (!detail && includePrefix) {
        const overlap = vocabPrefixOverlapDetail(row.line, terms.join('|'), lang)
        if (overlap.len >= 3) detail = { ...overlap, kind: 'prefix' }
      }
      if (detail) matches.push({ ...row, ...detail, rank: RANK[detail.kind] })
    }
    return matches.sort((a, b) => b.rank - a.rank || (b.len || 0) - (a.len || 0) || a.index - b.index)
  }
  return { rows, search, matchLine }
}
