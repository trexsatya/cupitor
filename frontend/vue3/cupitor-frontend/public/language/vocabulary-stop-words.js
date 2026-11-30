import { languageDefinition } from './language-config.js'
import { isVocabularyStopWord } from './vocab-search.js'
import { vocabularyStopWordsData } from './vocabulary-stop-words-data.js'

const languageCode = language => languageDefinition(language)?.code || String(language || '').toLowerCase().split(/[-_]/)[0]
const normalize = word => word.normalize('NFC').toLowerCase().replace(/’/g, "'")
const lists = new Map(Object.entries(vocabularyStopWordsData).map(([code, words]) => [code, new Set(words.map(normalize))]))
// Romanized Hindi is also used in Cupitor's familiar-language hint aliases.
for (const word of 'aur ya par mein main me se ko ka ki ke ne tak liye hai hain tha thi the ho hoon hum tum aap vah woh yah yeh ye jo bhi hi toh ek is us nahi nahin lekin magar agar jab tab'.split(' ')) lists.get('hi').add(word)
const segmenters = new Map()

// This is for fallback/alternative searches only. Keep the older Swedish
// morphology rules separate and preserve deliberate standalone/phrase hits.
export function isVocabularySearchStopWord(text, language = 'sv') {
  const code = languageCode(language)
  if (code === 'sv') return isVocabularyStopWord(text, code)
  const words = normalize(String(text || '')).match(/[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*/gu) || []
  return words.length === 1 && lists.get(code)?.has(words[0]) === true
}

export function vocabularyFallbackWords(query, language = 'sv') {
  const code = languageCode(language)
  if ((code === 'zh' || code === 'th') && typeof Intl.Segmenter === 'function') {
    if (!segmenters.has(code)) segmenters.set(code, new Intl.Segmenter(code, { granularity: 'word' }))
    return [...segmenters.get(code).segment(query)].filter(part => part.isWordLike).map(part => part.segment)
  }
  return String(query || '').trim().split(/\s+/u).filter(Boolean)
}
