import { LANGUAGES } from './language-config.js'
import { createVocabularyMatcher, searchVocabularyWithFallback } from './vocabulary-matcher.js'
import { isVocabularySearchStopWord, vocabularyFallbackWords } from './vocabulary-stop-words.js'
import { vocabularyStopWordsData } from './vocabulary-stop-words-data.js'

const examples = [
  ['sv', 'fräsa med och löken', ['fräsa', 'löken'], ['med', 'och']],
  ['en', 'tea and the water', ['tea', 'water'], ['and', 'the']],
  ['es', 'café con el agua', ['café', 'agua'], ['con', 'el']],
  ['fr', 'café avec une eau', ['café', 'eau'], ['avec', 'une']],
  ['de', 'tee mit dem wasser', ['tee', 'wasser'], ['mit', 'dem']],
  ['pt', 'café com uma água', ['café', 'água'], ['com', 'uma']],
  ['zh', '茶 和 水', ['茶', '水'], ['和', '的']],
  ['th', 'ข้าว และ น้ำ', ['ข้าว', 'น้ำ'], ['และ', 'กับ']],
  ['hi', 'चाय और पानी', ['चाय', 'पानी'], ['और', 'में']],
  ['el', 'τσάι και νερό', ['τσάι', 'νερό'], ['και', 'με']],
]

test('every configured study or lookup language has a common-word list', () => {
  expect(new Set(['sv', ...Object.keys(vocabularyStopWordsData)]))
    .toEqual(new Set(Object.values(LANGUAGES).filter(language => language.dictionary).map(language => language.code)))
})

test.each(examples)('%s fallback removes common words before form or hint matching', (language, query, content, common) => {
  const search = jest.fn(candidate => candidate === content.join('|') ? ['found'] : [])
  expect(searchVocabularyWithFallback(query, search, language)).toEqual(['found'])
  expect(search.mock.calls.map(([candidate]) => candidate)).toEqual([query, content.join('|')])
  for (const word of common) expect(isVocabularySearchStopWord(word.toUpperCase().normalize('NFD') + '!', language)).toBe(true)
})

test.each(examples)('%s explicit alternatives and all-common-word fallbacks use the same list', (language, query, content, common) => {
  const search = jest.fn(() => ['found'])
  const alternatives = [content[0], ...common, content[1]].join('|')
  expect(searchVocabularyWithFallback(alternatives, search, language)).toEqual(['found'])
  expect(search).toHaveBeenCalledWith(content.join('|'))
  const empty = jest.fn(() => [])
  expect(searchVocabularyWithFallback(common.join(' '), empty, language)).toEqual([])
  expect(empty).toHaveBeenCalledTimes(1)
  empty.mockClear()
  expect(searchVocabularyWithFallback(common.join('|'), empty, language)).toEqual([])
  expect(empty).not.toHaveBeenCalled()
})

test.each(examples)('%s real vocabulary fallback finds content entries without unrelated common-word entries', (language, query, content, common) => {
  const matcher = createVocabularyMatcher({ Words: [...content, ...common].map(word => '(example)|' + word + '|') }, { lang: language })
  const hits = searchVocabularyWithFallback(query, candidate => matcher.search(candidate), language)
  expect(hits.map(hit => hit.matched)).toEqual(content)
})

test.each([['zh', '茶和水', ['茶', '水']], ['th', 'ข้าวและน้ำ', ['ข้าว', 'น้ำ']]])(
  '%s segments unspaced text before filtering its fallback', (language, query, content) => {
    const search = jest.fn(candidate => candidate === content.join('|') ? ['found'] : [])
    expect(searchVocabularyWithFallback(query, search, language)).toEqual(['found'])
    expect(search.mock.calls.map(([candidate]) => candidate)).toEqual([query, content.join('|')])
  })

test('prefix-only suggestions do not suppress the segmented fallback, but remain if it has no hits', () => {
  const prefix = [{ kind: 'prefix', matched: 'ข้าว' }]
  const search = jest.fn(query => query === 'ข้าว|น้ำ' ? [{ kind: 'exact', matched: 'น้ำ' }] : prefix)
  expect(searchVocabularyWithFallback('ข้าวและน้ำ', search, 'th')).toEqual([{ kind: 'exact', matched: 'น้ำ' }])
  expect(searchVocabularyWithFallback('ข้าวและน้ำ', query => query.includes('|') ? [] : prefix, 'th')).toEqual(prefix)
  expect(searchVocabularyWithFallback('และกับ', () => prefix, 'th')).toEqual([])
})

test('word segmentation degrades to whitespace when a host lacks Intl.Segmenter', () => {
  const segmenter = Intl.Segmenter
  try {
    Intl.Segmenter = undefined
    expect(vocabularyFallbackWords('茶 和 水', 'zh')).toEqual(['茶', '和', '水'])
    expect(vocabularyFallbackWords('茶和水', 'zh')).toEqual(['茶和水'])
  } finally { Intl.Segmenter = segmenter }
})

test.each(examples)('%s keeps full phrase hits and deliberate standalone common-word searches', (language, phrase, content, common) => {
  for (const query of [phrase, common[0]]) {
    const search = jest.fn(() => ['exact'])
    expect(searchVocabularyWithFallback(query, search, language)).toEqual(['exact'])
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith(query)
  }
})

test('uses language aliases, locale tags and Hindi transliterations without applying a foreign list', () => {
  expect(isVocabularySearchStopWord('mit', 'German')).toBe(true)
  expect(isVocabularySearchStopWord('com', 'pt-BR')).toBe(true)
  expect(isVocabularySearchStopWord('和', 'zh-Hant')).toBe(true)
  const search = jest.fn(query => query === 'chai|paani' ? ['found'] : [])
  expect(searchVocabularyWithFallback('chai aur paani', search, 'Hindi')).toEqual(['found'])
  expect(isVocabularySearchStopWord('som', 'pt')).toBe(false)
  expect(isVocabularySearchStopWord('die', 'en')).toBe(false)
  expect(isVocabularySearchStopWord('med', 'unknown')).toBe(false)
  expect(isVocabularySearchStopWord('till och från', 'sv')).toBe(false)
  expect(isVocabularySearchStopWord("isn’t", 'en')).toBe(true)
})
