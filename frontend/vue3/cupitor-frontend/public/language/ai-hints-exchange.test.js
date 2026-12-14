import { ExchangeError, exchangeFileName } from './ai-exchange.js'
import { canonicalHintLanguage } from './vocabulary-hints.js'
import { exportHintsPart, hintsInstructions, hintsMessage, hintsPatch, readHintsAnswer, reviewHints, saveMessage } from './ai-hints-exchange.js'

const words = new Map(['cook', 'stove', 'pan', 'oven'].map(key => [key, { cue: key, lines: [`(${key})|laga mat|`] }]))
const current = new Map([['cook', []], ['stove', ['เตา']], ['pan', ['กระทะ']], ['oven', ['เตาอบ']]])
const snapshot = new Map(current)
const partKeys = new Set(current.keys())
const run = (rows, over = {}) => reviewHints({ rows, words, current, partKeys, snapshot, overrides: () => 0, languageName: 'Thai', ...over }).entries
const review = (rows, over) => run(rows, over).map(e => [e.group, e.key, e.ticked, e.reason || ''])
const nameOf = c => ({ th: 'Thai', fr: 'French' })[c]
const answer = (body, extra = {}) => '```json\n' + JSON.stringify({ cupitor: 'hints', version: 1, language: 'swedish', hintLanguage: 'th', exportId: 'p1', cues: [], ...extra, ...body }) + '\n```'
const read = text => readHintsAnswer(text, { language: 'swedish', hintLanguage: 'th', nameOf })
const refused = (text, message) => {
  let error
  try { read(text) } catch (e) { error = e }
  expect(error).toBeInstanceOf(ExchangeError)
  expect(error.message).toBe(message)
}

test('a part file puts the rules first and lists each word with its hints and lines', () => {
  const part = exportHintsPart({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', category: 'Food', mode: 'missing',
    number: 1, total: 3, words: [{ key: 'cook', cue: 'cook', lines: ['(cook)|laga mat|'] }], hintsOf: () => [] })
  const file = JSON.parse(part.text)
  expect(Object.keys(file)[0]).toBe('instructions')
  expect(file).toMatchObject({ cupitor: 'hints', hintLanguage: 'th', scope: { category: 'Food', cues: 'missing', part: 1, parts: 3 }, exportId: part.exportId })
  expect(file.cues[0]).toEqual({ cue: 'cook', hints: [], lines: ['(cook)|laga mat|'] })
  expect(part.fileName).toBe('Food - Thai hints 1 of 3.json')
  expect(part.items).toEqual(new Map([['cook', []]]))
  const all = exportHintsPart({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', category: '', mode: 'all', number: 1, total: 3, words: [], hintsOf: () => [] })
  expect(all.fileName).toBe('All categories - Thai hints 1 of 3.json')
})

test('the rules say to list only what changes, and the message says where the instructions are', () => {
  const rules = hintsInstructions({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', scope: {}, exportId: 'x', replyLanguage: { name: 'Hindi', source: 'setting' } })
  expect(rules[1]).toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first. The language we talk in doesn't change the language or form of the hints; follow the rules for those. Only your messages to me are in Hindi.")
  expect(rules).toContain('In "cues", list only the cues you add hints to or change, as {"cue":"…","hints":["…"]}. "hints" is the cue\'s complete new list, so keep the hints that are right. Cues you leave out keep their hints.')
  expect(rules).toContain('To clear a cue\'s wrong hints without new ones, write "hints": [].')
  expect(rules).toContain("Copy each cue exactly as it is in the file, and don't add cues that aren't in the file.")
  expect(rules[4]).toMatch(/^Reply with this JSON, as a \.json file to download if you can create files, otherwise in one code block: \{"cupitor":"hints".*,"cues":\[…\]\}$/)
  expect(hintsMessage({ languageName: 'Thai', copied: false })).toBe('Please add Thai hints by following the instructions in the attached file. Reply with a file if you can.')
  expect(hintsMessage({ languageName: 'Thai', copied: true })).toBe('Please add Thai hints by following the instructions in the text below. Reply with a file if you can.')
})

test('an answer for another hint language or study language is refused in plain words', () => {
  refused(answer({ language: 'norwegian' }), "This answer is for your Norwegian vocabulary, but you're learning Swedish.")
  refused(answer({ hintLanguage: 'fr' }), "This answer has French hints, but you're working on Thai hints. Choose French in step 1, or give the AI the Thai part again.")
})

test('text without a hints block is refused; two blocks from one part are one answer; two parts are refused', () => {
  refused('```json\n{"cupitor":"playlist","version":1,"language":"swedish","cards":[]}\n```', "This doesn't look like hints from the AI. Import the file it made, or paste its whole answer.")
  const two = answer({ cues: [{ cue: 'a', hints: ['x'] }] }) + '\n' + answer({ cues: [{ cue: 'b', hints: ['y'] }] })
  expect(read(two).rows.map(r => r.cue)).toEqual(['a', 'b'])
  expect(read(two).exportId).toBe('p1')
  refused(two.replace('"p1"', '"p2"'), 'This answer mixes two parts. Paste the answer for one part at a time.')
})

test('new, changed and removed hints are sorted into groups; left-out and unchanged words are not listed', () => {
  expect(review([{ cue: 'cook', hints: ['ทำอาหาร', 'tham aahaan'] }, { cue: 'stove', hints: ['เตาไฟ'] }, { cue: 'pan', hints: [] },
    { cue: 'oven', remove: true }, { cue: 'stove', hints: ['เตาไฟ'] }]))
    .toEqual([['added', 'cook', true, ''], ['changed', 'stove', true, ''], ['removed', 'pan', true, ''], ['removed', 'oven', true, '']])
  expect(review([{ cue: 'stove', hints: ['เตา'] }])).toEqual([])
})

test('anything the app cannot vouch for goes to Please check, unticked', () => {
  const clash = new Map(current).set('stove', ['spis-th'])
  const entries = run([{ cue: 'stove', hints: ['เตาไฟ'] }], { current: clash })
  expect(entries.map(e => [e.group, e.key, e.ticked, e.reason])).toEqual([['check', 'stove', false, 'You changed this after downloading the file.']])
  expect(entries[0].now).toEqual(['spis-th'])
  expect(review([{ cue: 'oven', hints: ['x'] }], { partKeys: new Set(['cook']) }))
    .toEqual([['check', 'oven', false, "This word wasn't in the file you gave the AI."]])
  const noCopy = review([{ cue: 'pan', hints: ['กระทะไฟฟ้า'] }, { cue: 'cook', hints: ['ก'] }], { snapshot: null, partKeys: null })
  expect(noCopy[0].slice(0, 3)).toEqual(['check', 'pan', false])
  expect(noCopy[0][3]).toMatch(/another device or an older file/)
  expect(noCopy[1]).toEqual(['added', 'cook', true, ''])
})

test('rows that cannot be used say why', () => {
  expect(review([{ cue: 'fridge', hints: ['ตู้เย็น'] }])).toEqual([['unusable', 'fridge', false, 'Not in your vocabulary.']])
  expect(review([{ cue: 'cook', hints: ['a|b'] }])).toEqual([['unusable', 'cook', false, "A hint can't contain | or =."]])
  expect(review([{ cue: 'cook', hints: [3] }])[0][3]).toBe("This isn't text.")
  expect(review([{ hints: ['x'] }])[0]).toEqual(['unusable', null, false, 'This row has no English hint.'])
  expect(review(['cook'])[0][3]).toBe('This row has no English hint.')
})

test('a word listed twice is merged, and case or spacing in the cue does not matter', () => {
  const entries = run([{ cue: ' Cook ', hints: ['ก'] }, { cue: 'cook', hints: ['ข'] }])
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ group: 'added', key: 'cook', after: ['ก', 'ข'], cue: 'cook', forms: 'laga mat' })
})

test('a removal beside a row with bad hints is not used', () => {
  expect(review([{ cue: 'oven', remove: true }, { cue: 'oven', hints: ['a|b'] }])).toEqual([['unusable', 'oven', false, "A hint can't contain | or =."]])
  expect(review([{ cue: 'oven', remove: true }, { cue: 'oven', hints: [3] }])).toEqual([['unusable', 'oven', false, "This isn't text."]])
  expect(review([{ cue: 'oven', remove: true }, { cue: 'oven', hints: ['ก'] }])).toEqual([['changed', 'oven', true, '']])
})

test('a word deleted from the vocabulary since the download cannot be used', () => {
  const gone = new Map(current)
  gone.delete('pan')
  expect(review([{ cue: 'pan', hints: ['x'] }], { current: gone })).toEqual([['unusable', 'pan', false, 'Not in your vocabulary.']])
})

test('lines with their own hints are noted on the row', () => {
  const overrides = k => (k === 'cook' ? 2 : 0)
  expect(run([{ cue: 'cook', hints: ['ก'] }], { overrides })[0].note).toBe("2 lines use their own Thai hints and won't change.")
  expect(run([{ cue: 'cook', hints: ['ก'] }], { overrides: () => 1 })[0].note).toBe("1 line uses its own Thai hints and won't change.")
})

test('the patch holds the ticked rows, with removals as empty lists', () => {
  const entries = run([{ cue: 'cook', hints: ['ทำอาหาร'] }, { cue: 'pan', hints: [] }, { cue: 'stove', hints: ['เตาไฟ'] }, { cue: 'fridge', hints: ['x'] }])
  entries.find(e => e.key === 'stove').ticked = false
  expect(hintsPatch('th', entries)).toEqual({ sharedHints: { th: { cook: ['ทำอาหาร'], pan: [] } } })
})

test('the save message counts words in the singular and plural', () => {
  expect(saveMessage('Thai', 1)).toBe('Saved Thai hints for 1 word on this device. Press Sync to send them to GitHub.')
  expect(saveMessage('Thai', 2)).toBe('Saved Thai hints for 2 words on this device. Press Sync to send them to GitHub.')
})

test('hint language codes are tidied, and anything else is refused', () => {
  expect(canonicalHintLanguage('PT_br')).toBe('pt-BR')
  expect(canonicalHintLanguage(' th ')).toBe('th')
  for (const bad of ['Thai', '', 'x']) expect(canonicalHintLanguage(bad)).toBeNull()
})

test('exchangeFileName keeps its output', () => {
  expect(exchangeFileName('a/b', 'playlist')).toBe('a-b - Cupitor playlist.json')
})

test("the learner's own part file is not taken for the AI's answer", () => {
  const part = exportHintsPart({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', category: 'Food', mode: 'all', number: 1, total: 2,
    words: [{ key: 'cook', cue: 'cook', lines: ['(cook)|laga mat|'] }], hintsOf: () => ['ก'] })
  const message = 'Please add Thai hints by following the instructions in the text below. Reply with a file if you can.'
  const refusal = "This is the part you gave the AI, not its answer. Paste the AI's answer, or import the file it made."
  refused(part.text, refusal)
  refused(message + '\n\n' + part.text, refusal)
  const reply = answer({ cues: [{ cue: 'cook', hints: ['ทำ'] }], exportId: JSON.parse(part.text).exportId })
  const both = read(part.text + '\n' + reply)
  expect(both.rows).toEqual([{ cue: 'cook', hints: ['ทำ'] }])
})

test('a language name or a missing code in an answer is refused in plain words, never thrown', () => {
  const names = new Intl.DisplayNames(['en'], { type: 'language' })
  const real = code => names.of(code) || code
  const readReal = text => readHintsAnswer(text, { language: 'swedish', hintLanguage: 'th', nameOf: real })
  const refusedReal = (text, message) => {
    let error
    try { readReal(text) } catch (e) { error = e }
    expect(error).toBeInstanceOf(ExchangeError)
    expect(error.message).toBe(message)
  }
  const again = "This answer doesn't say which language its hints are in. Give the AI the Thai part again."
  refusedReal(answer({ hintLanguage: 'Thai' }), again)
  refusedReal(answer({ hintLanguage: 'Thai (th)' }), again)
  refusedReal(answer({ hintLanguage: undefined }), again)
  refusedReal(answer({ language: undefined }), "This doesn't look like hints from the AI. Import the file it made, or paste its whole answer.")
})

test('given Hindi hints and Hindi replies, when the rules are written, then nothing tells the AI to avoid Hindi', () => {
  const rules = hintsInstructions({ language: 'swedish', hintLanguage: 'hi', languageName: 'Hindi', scope: {}, exportId: 'x', replyLanguage: { name: 'Hindi', source: 'setting' } })
  expect(rules.join('\n')).toContain('Hindi hints')
  expect(rules.join('\n')).not.toMatch(/not in Hindi|instead of Hindi/)
})

test('a review part names the categories of each cue and the file says what to do', () => {
  const part = exportHintsPart({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', category: '', mode: 'review', number: 1, total: 1,
    words: [{ key: 'cook', cue: 'cook', lines: ['(cook)|laga mat|'], categories: ['Food', 'Verbs'] }], hintsOf: () => ['ทำอาหาร'] })
  const file = JSON.parse(part.text)
  expect(file.cues).toEqual([{ cue: 'cook', hints: ['ทำอาหาร'], lines: ['(cook)|laga mat|'], categories: ['Food', 'Verbs'] }])
  expect(file.scope.cues).toBe('review')
  expect(file.instructions.some(line => line.startsWith('"categories"') && line.includes('Leave out the cues whose hints are already right; they count as checked.'))).toBe(true)
  expect(part.fileName).toBe('Marked for review - Thai hints 1 of 1.json')
  const plain = JSON.parse(exportHintsPart({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', category: 'Food', mode: 'all', number: 1, total: 1,
    words: [{ key: 'cook', cue: 'cook', lines: [], categories: ['Food'] }], hintsOf: () => [] }).text)
  expect(plain.cues[0]).not.toHaveProperty('categories')
  expect(plain.instructions.some(line => line.startsWith('"categories"'))).toBe(false)
})
