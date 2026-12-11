import { checkedHintRecord, exportHintCheck, HINT_GROUP_ORDER, hintCheckInstructions, hintCheckMessage, reviewHintCheck } from './ai-vocabulary-hint-check.js'
import { readVocabularyAnswer } from './ai-vocabulary-exchange.js'
import { setVocabularyEntryId } from './vocabulary-entries.js'
import { createVocabularyMatcher } from './vocabulary-matcher.js'
import { createVocabularyHintIndex } from './vocabulary-hints.js'

const ID = 'entry-0123456789abcdef0123456789abcdef'
const SHORT = '01234567'
const waitingLine = { id: ID, category: 'Sleep', before: '(wake)|vakna|', line: '(wake early)|vakna|', hints: { fr: ['se réveiller'], hi: ['जागना'], th: [] } }
const names = { fr: 'French', hi: 'Hindi', th: 'Thai' }

function review(checks, { snapshot = true, current, languages = ['fr', 'hi'], waitsIn } = {}) {
  const now = current || new Map([[ID, { category: 'Sleep', line: '(wake early)|vakna|' }]])
  const saved = snapshot ? new Map([[SHORT, { id: ID, category: 'Sleep', line: '(wake early)|vakna|', hints: { fr: ['se réveiller'], hi: ['जागना'] } }]]) : null
  return reviewHintCheck({ checks, current: now, snapshot: saved, ids: [...now.keys()], languages, nameOf: code => names[code], waitsIn })
}

test('the groups come in the order the window shows them', () => {
  expect(HINT_GROUP_ORDER).toEqual(['changed', 'same', 'check', 'unusable'])
})

test('the hint-check file has each waiting line with its old line and its hints in the chosen languages only', () => {
  const file = exportHintCheck({ language: 'swedish', languages: ['fr', 'th'], category: '', lines: [waitingLine], shortIdOf: id => id.slice(6, 14) })
  const block = JSON.parse(file.text)
  expect(block.cupitor).toBe('vocabulary-hint-check')
  expect(block.scope).toEqual({ languages: ['fr', 'th'], category: '' })
  expect(block.lines).toEqual([{ id: SHORT, category: 'Sleep', before: '(wake)|vakna|', line: '(wake early)|vakna|', hints: { fr: ['se réveiller'], th: [] } }])
  expect(block.instructions).toHaveLength(6)
  expect(file.items).toEqual([[SHORT, { id: ID, category: 'Sleep', line: '(wake early)|vakna|', hints: { fr: ['se réveiller'], th: [] } }]])
  expect(file.fileName).toBe('Vocabulary - hint check.json')
  expect(exportHintCheck({ language: 'swedish', languages: ['fr'], category: 'Sleep', lines: [], shortIdOf: id => id }).fileName).toBe('Sleep - hint check.json')
})

test('the file pasted back is refused, and the answer reads as a hints answer', () => {
  const file = exportHintCheck({ language: 'swedish', languages: ['fr'], category: '', lines: [waitingLine], shortIdOf: id => id.slice(6, 14) })
  expect(() => readVocabularyAnswer(file.text, { language: 'swedish' })).toThrow('This is the file you gave the AI')
})

test('the message and the rules are the ones in the plan', () => {
  expect(hintCheckMessage({ copied: false }))
    .toBe('Please check the hints in my vocabulary by following the instructions in the attached file. Reply with a file if you can.')
  expect(hintCheckMessage({ copied: true })).toContain('in the text below.')
  const rules = hintCheckInstructions({ language: 'swedish', scope: { languages: ['fr'] }, exportId: 'h1', replyLanguage: { name: 'Hindi', source: 'browser' } })
  expect(rules[1]).toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first. The language we talk in doesn't change the language or form of the hints; follow the rules for those. Only your messages to me are in Hindi.")
  expect(rules[3]).toBe('Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ' +
    '{"cupitor":"vocabulary-hint-check","version":1,"language":"swedish","scope":{"languages":["fr"]},"exportId":"h1","checks":[…]}')
  expect(rules[4]).toBe('Give every line in every language, also when its hints stay the same. A line or language you leave out stays waiting.')
})

test('rows split into changed hints and hints that still fit, one per line and language', () => {
  const rows = review([{ id: SHORT, hints: { fr: [' se réveiller tôt ', 'se réveiller tôt'], hi: ['जागना'] } }])
  expect(rows).toEqual([
    { id: ID, code: 'fr', language: 'French', line: '(wake early)|vakna|', before: ['se réveiller'], after: ['se réveiller tôt'], group: 'changed', ticked: true },
    { id: ID, code: 'hi', language: 'Hindi', line: '(wake early)|vakna|', before: ['जागना'], after: ['जागना'], group: 'same', ticked: true },
  ])
})

test('unknown languages, empty hints, lines not in the file and removed lines cannot be used', () => {
  const reasons = (checks, options) => review(checks, options).filter(row => row.group === 'unusable').map(row => row.reason)
  expect(reasons([{ id: SHORT, hints: { de: ['aufwachen'], fr: ['  '], hi: 'जागना' } }]))
    .toEqual(["This language wasn't in the file you gave the AI.", 'Give at least one hint.', 'Give at least one hint.'])
  expect(reasons([{ id: 'zzzzzzzz', hints: { fr: ['x'] } }, 'text', { hints: {} }]))
    .toEqual(["This line isn't in the file you gave the AI.", "This isn't a change to a line.", "This isn't a change to a line."])
  expect(reasons([{ id: SHORT, hints: { fr: ['x'] } }], { current: new Map() })).toEqual(['You removed this line after downloading the file.'])
})

test('a line changed since the download, or an answer without a saved copy, waits for a tick', () => {
  const current = new Map([[ID, { category: 'Sleep', line: '(wake early)|vakna|vaknar|' }]])
  expect(review([{ id: SHORT, hints: { fr: ['x'] } }], { current })[0]).toMatchObject({ group: 'check', ticked: false, reason: 'You changed this line after downloading the file.' })
  expect(review([{ id: ID, hints: { fr: ['x'] } }], { snapshot: false })[0]).toMatchObject({ group: 'check', ticked: false, before: [],
    reason: "This answer came from another device or an older file, so the app can't tell whether you changed this since." })
})

test('hints the learner checked after downloading wait for a tick', () => {
  const rows = review([{ id: SHORT, hints: { fr: ['se lever tôt'], hi: ['जल्दी उठना'] } }], { waitsIn: () => ['hi'] })
  expect(rows.map(row => [row.code, row.group, row.ticked, row.reason || ''])).toEqual([
    ['fr', 'check', false, "You checked this line's hints after downloading the file."], ['hi', 'changed', true, '']])
})

test('a checked line shows its new hints in that language, and still waits in the others', () => {
  const waiting = { language: 'sv', category: 'Sleep', line: '(wake early)|vakna|', entryId: ID, forms: [], reviewRequired: true, reviewedHints: [],
    hintOverrides: { fr: ['se réveiller'], hi: ['जागना'] } }
  const next = checkedHintRecord({ group: waiting, owned: waiting, entryId: ID, category: 'Sleep', line: '(wake early)|vakna|', code: 'fr', hints: ['se réveiller tôt'] })
  expect(next.hintOverrides).toEqual({ fr: ['se réveiller tôt'], hi: ['जागना'] })
  expect(next.reviewedHints).toEqual(['fr'])
  expect(next.reviewRequired).toBe(true)
  const vocab = { Sleep: ['(wake early)|vakna|'] }
  setVocabularyEntryId(vocab, 'Sleep', '(wake early)|vakna|', ID)
  const rows = createVocabularyMatcher(vocab).rows
  const catalog = { groups: { g: next }, meanings: {} }
  expect(createVocabularyHintIndex(rows, 'sv', catalog, 'fr').hintsFor(rows[0].line, rows[0].index)).toEqual(['se réveiller tôt'])
  expect(createVocabularyHintIndex(rows, 'sv', catalog, 'hi').hintsFor(rows[0].line, rows[0].index)).toEqual([])
})

test("a check builds on the learner's own record, not on hints from elsewhere", () => {
  const merged = { language: 'sv', category: 'Sleep', line: '(wake early)|vakna|', entryId: ID, forms: [], hintOverrides: { fr: ['generated'], de: ['generated'] } }
  const owned = { ...merged, hintOverrides: { hi: ['जागना'] }, reviewRequired: true, reviewedHints: ['hi'] }
  const next = checkedHintRecord({ group: merged, owned, entryId: ID, category: 'Sleep', line: '(wake early)|vakna|', code: 'fr', hints: ['x'] })
  expect(next.hintOverrides).toEqual({ hi: ['जागना'], fr: ['x'] })
  expect(next.reviewedHints).toEqual(['hi', 'fr'])
})
