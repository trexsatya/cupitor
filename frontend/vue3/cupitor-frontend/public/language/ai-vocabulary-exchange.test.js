import { exportVocabularyUpdate, readVocabularyAnswer, vocabularyUpdateInstructions, vocabularyUpdateMessage } from './ai-vocabulary-exchange.js'

const file = (extra = {}) => exportVocabularyUpdate({
  language: 'swedish', category: 'Sleep', jobs: ['forms'], request: '  ', part: 1, parts: 3,
  lines: [{ id: 'entry-aaaaaaaa11', category: 'Sleep', line: '(provide)|för<*se|' }],
  related: [{ id: 'entry-bbbbbbbb22', category: 'Life', line: '(wake)|vakna|' }],
  categories: ['Sleep', 'Life'], shortIdOf: id => id.slice(6, 14), ...extra,
})
const answer = (fields = {}) => JSON.stringify({ cupitor: 'vocabulary', version: 1, language: 'swedish', exportId: 'e1', changes: [], ...fields })

test('the file carries every line with its category, the related lines and the category list', () => {
  const made = file()
  const block = JSON.parse(made.text)
  expect(block.cupitor).toBe('vocabulary')
  expect(block.exportId).toBe(made.exportId)
  expect(block.scope).toEqual({ category: 'Sleep', jobs: ['forms'], part: 1, parts: 3 })
  expect(block.lines).toEqual([{ id: 'aaaaaaaa', category: 'Sleep', line: '(provide)|för<*se|' }])
  expect(block.related).toEqual([{ id: 'bbbbbbbb', category: 'Life', line: '(wake)|vakna|' }])
  expect(block.categories).toEqual(['Sleep', 'Life'])
  expect(block.instructions).toHaveLength(13)
  expect(made.items).toEqual([
    ['aaaaaaaa', { id: 'entry-aaaaaaaa11', category: 'Sleep', line: '(provide)|för<*se|', related: false }],
    ['bbbbbbbb', { id: 'entry-bbbbbbbb22', category: 'Life', line: '(wake)|vakna|', related: true }],
  ])
  expect(made.fileName).toBe('Sleep - vocabulary edit 1 of 3.json')
})

test("the learner's request travels in the file when there is one", () => {
  expect(JSON.parse(file({ request: ' use SAOL spelling ' }).text).scope.request).toBe('use SAOL spelling')
})

test('the message says where the rules are', () => {
  expect(vocabularyUpdateMessage({ category: 'Sleep', copied: false }))
    .toBe('Please improve my vocabulary in "Sleep" by following the instructions in the attached file. Reply with a file if you can.')
  expect(vocabularyUpdateMessage({ category: 'Sleep', copied: true })).toContain('in the text below.')
})

test('the file pasted back is refused, alone or after the copied message', () => {
  const own = "This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made."
  expect(() => readVocabularyAnswer(file().text, { language: 'swedish' })).toThrow(own)
  expect(() => readVocabularyAnswer(`${vocabularyUpdateMessage({ category: 'Sleep', copied: true })}\n\n${file().text}`, { language: 'swedish' })).toThrow(own)
})

test('an answer in another language, one mixing two files, and text that is no answer are refused', () => {
  expect(() => readVocabularyAnswer(answer({ language: 'spanish' }), { language: 'swedish' }))
    .toThrow("This answer is for your Spanish vocabulary, but you're learning Swedish.")
  expect(() => readVocabularyAnswer(`${answer()}\n${answer({ exportId: 'e2' })}`, { language: 'swedish' }))
    .toThrow('This answer mixes two files. Paste the answer for one file at a time.')
  const notAnswer = "This doesn't look like a vocabulary answer from the AI. Import the file it made, or paste its whole answer."
  expect(() => readVocabularyAnswer('Sure! I fixed them.', { language: 'swedish' })).toThrow(notAnswer)
  expect(() => readVocabularyAnswer(answer({ language: '' }), { language: 'swedish' })).toThrow(notAnswer)
  expect(() => readVocabularyAnswer(JSON.stringify({ cupitor: 'word-map', version: 1, language: 'swedish' }), { language: 'swedish' })).toThrow(notAnswer)
})

test('an answer is read from prose and code fences, and says whether it is for lines or hints', () => {
  const lines = readVocabularyAnswer(`Here you go:\n\`\`\`json\n${answer({ changes: [{ id: 'aaaaaaaa', line: '(a)|bb|' }] })}\n\`\`\`\nDone.`, { language: 'Swedish' })
  expect(lines).toEqual({ kind: 'lines', exportId: 'e1', scope: {}, changes: [{ id: 'aaaaaaaa', line: '(a)|bb|' }], checks: [] })
  const hints = readVocabularyAnswer(JSON.stringify({ cupitor: 'vocabulary-hint-check', version: 1, language: 'swedish', exportId: 'h1',
    scope: { languages: ['fr'] }, checks: [{ id: 'aaaaaaaa', hints: { fr: ['x'] } }] }), { language: 'swedish' })
  expect(hints).toEqual({ kind: 'hints', exportId: 'h1', scope: { languages: ['fr'] }, changes: [], checks: [{ id: 'aaaaaaaa', hints: { fr: ['x'] } }] })
})

test('an answer split into two blocks of the same file is read as one', () => {
  const read = readVocabularyAnswer(`${answer({ changes: [{ id: 'a1' }] })}\n${answer({ changes: [{ id: 'a2' }] })}`, { language: 'swedish' })
  expect(read.changes.map(change => change.id)).toEqual(['a1', 'a2'])
})

test('the rules the AI gets are the twelve in the plan, after the line on what language to talk in', () => {
  const rules = vocabularyUpdateInstructions({ language: 'swedish', scope: { category: 'Sleep' }, exportId: 'e1', replyLanguage: { name: 'Hindi', source: 'setting' } })
  expect(rules).toHaveLength(13)
  expect(rules[1]).toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first. The language we talk in doesn't change the language or form of the vocabulary lines; follow the rules for those. Only your messages to me are in Hindi.")
  expect(rules[3]).toBe('Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ' +
    '{"cupitor":"vocabulary","version":1,"language":"swedish","scope":{"category":"Sleep"},"exportId":"e1","changes":[…]}')
  expect(rules[7]).toBe('Some forms contain "<*", for example "för<*se". Keep it exactly where it is.')
  expect(rules[12]).toBe('Never remove a line except by merging it, and never add new words.')
})
