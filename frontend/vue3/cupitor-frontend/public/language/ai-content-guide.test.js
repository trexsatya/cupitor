// The AI content guide (skills/cupitor-language-content/SKILL.md) is handed to
// chatbots that write vocabulary, playlists, word maps and hint files for
// learners. Every example marked `<!-- validated: kind [language] -->` is run
// through the app's own parsers here, so the guide cannot drift from the code.
import { parseVocabularyFile, isProperlyBracketed, mergeVocabulary } from './vocab-merge.js'
import { createVocabularyMatcher } from './vocabulary-matcher.js'
import { buildExpansionMap, expandWords, removeHintsInBrackets } from './vocab-expand.js'
import { getSearchedTerms, withWordBoundaries } from './search-text.js'
import { LANGUAGES, speechLocale } from './language-config.js'
import { createVocabularyHintIndex, mergeVocabularyCatalogs, parseVocabularyHintLanguages,
  parseVocabularyHintTranslations, vocabularyLineParts } from './vocabulary-hints.js'
import { keepNodeOnCanvas, LINE_STYLES, MAX_IMAGES, MAX_NODE_LINES, MAX_NODE_TEXT, NODE_SHAPES,
  readMap, RELATIONS } from './word-map-model.js'
import { readExchange } from './ai-exchange.js'
import { playlistInstructions, reviewPlaylistPaste } from './ai-exchange-playlist.js'
import { hintsInstructions, readHintsAnswer, reviewHints } from './ai-hints-exchange.js'
import { readRefineAnswer, refineInstructions, reviewRefine } from './ai-subtitle-refine.js'
import { readWordMapAnswer, wordMapInstructions } from './ai-word-map-exchange.js'
import { reviewWordMap } from './ai-word-map-review.js'
import { ASK_AI_KINDS, askAiPrompt, openAskAiDialog } from './ask-ai.js'
import { readVocabularyAnswer, vocabularyUpdateInstructions } from './ai-vocabulary-exchange.js'
import { hintCheckInstructions } from './ai-vocabulary-hint-check.js'
import { reviewVocabularyUpdate } from './ai-vocabulary-review.js'
import { JOBS as UPDATE_JOBS } from './ai-vocabulary-parts.js'

const fs = require('fs')
const path = require('path')

const guide = fs.readFileSync(path.join(__dirname, 'skills/cupitor-language-content/SKILL.md'), 'utf8')
const CODES = { swedish: 'sv', spanish: 'es' }

function examples(kind) {
  const found = []
  const block = /<!-- validated: ([\w-]+)(?: ([\w-]+))? -->\n([ \t]*)```[\w-]*\n([\s\S]*?)\n\3```/g
  for (const [, name, language, indent, body] of guide.matchAll(block)) {
    if (name !== kind) continue
    const text = body.split('\n').map(line => line.startsWith(indent) ? line.slice(indent.length) : line).join('\n')
    found.push({ language, lang: CODES[language], text })
  }
  return found
}
const linesOf = text => text.split('\n').filter(line => line.trim())
// Values listed in backticks on the guide's table row for a field.
const tableValues = field => {
  const row = guide.split('\n').find(line => line.startsWith('| `' + field + '` |'))
  return [...row.split('|').slice(3).join('|').matchAll(/`([^`]+)`/g)].map(m => m[1])
}

function expectVocabularyLine(line, lang) {
  expect(line.startsWith('#')).toBe(false)
  expect(line).not.toMatch(/[=[\]{}]/)
  expect(line).not.toMatch(/ \||\| /)
  expect(isProperlyBracketed(line)).toBe(true)
  const { hints, forms } = vocabularyLineParts(line)
  expect(hints.length).toBeGreaterThan(0)
  expect(forms.length).toBeGreaterThan(0)
  forms.forEach(form => expect(form.length).toBeGreaterThanOrEqual(2))
  // Letters, spaces, hyphens and apostrophes, plus the documented extras.
  forms.forEach(form => expect(form.replace(/ \((?:ngn|ngt)\)|^[\p{L}-]*<\*/gu, '')).toMatch(/^[\p{L}\p{M}' -]+$/u))
  // "From Category" searches each phrase of the line; the English cue is not one.
  const phrases = expandWords(line, lang).split('|').map(p => p.trim()).filter(Boolean)
  expect(phrases.length).toBeGreaterThan(0)
  hints.forEach(hint => expect(phrases).not.toContain(hint.toLowerCase()))
}

test('the guide names exactly the study languages the app supports', () => {
  const study = Object.values(LANGUAGES).filter(language => language.capabilities.study && language.dictionary)
    .map(language => language.name[0].toUpperCase() + language.name.slice(1))
  const [, listed] = guide.match(/the app supports ([^)]*)\)/)
  expect([...listed.matchAll(/\*\*([A-Za-z]+)\*\*/g)].map(m => m[1]).sort()).toEqual(study.sort())
})

test('the guide has every validated example', () => {
  expect(examples('vocabulary-lines').map(e => e.language).sort()).toEqual(['spanish', 'swedish'])
  for (const kind of ['vocabulary-file', 'word-map', 'hint-file', 'hint-languages']) {
    expect(examples(kind)).toHaveLength(1)
  }
  expect(examples('playlist-exchange')).toHaveLength(1)
})

test('vocabulary lines paste into one category and parse as entries', () => {
  for (const { lang, text } of examples('vocabulary-lines')) {
    const lines = linesOf(text)
    // The Add to Vocabulary dialog appends the lines under the chosen category.
    expect(parseVocabularyFile('#topic\n' + lines.join('\n')).topic).toEqual(lines)
    expect(new Set(lines).size).toBe(lines.length)
    lines.forEach(line => expectVocabularyLine(line, lang))
  }
})

test('the whole vocabulary file example parses, including expansions and placeholders', () => {
  const [{ lang, text }] = examples('vocabulary-file')
  const vocab = parseVocabularyFile(text)
  expect(Object.keys(vocab).filter(cat => vocab[cat].length)).toEqual(['cooking', 'expansions'])
  const expansions = buildExpansionMap(vocab)
  expect(expansions['bestå']).toEqual(['bestå', 'består', 'bestod', 'bestått'])
  for (const line of vocab.cooking) {
    expectVocabularyLine(line, lang)
    for (const [, key] of line.matchAll(/<\*([^\s|>]+)/g)) expect(expansions).toHaveProperty(key)
  }
  const consist = vocab.cooking.find(line => line.includes('<*bestå'))
  expect(expandWords(consist, lang, expansions).split('|')).toEqual(
    expect.arrayContaining(['bestå av', 'består av', 'bestod av', 'bestått av']))
  const lookAfter = vocab.cooking.find(line => line.includes('(ngn)'))
  const patterns = expandWords(lookAfter, lang, expansions).split('|').map(p => new RegExp(p))
  expect(patterns.some(p => p.test('ta hand om barnen'))).toBe(true)
})

test('the vocabulary warnings in the guide describe what the app does', () => {
  // A repeated header joins its lines into one category, so pasting a block
  // for an existing category at the end of the file is safe.
  expect(guide).toContain('the\napp joins the lines under every copy into one category')
  const repeated = parseVocabularyFile('#cooking\n(eat)|äta|\n#expansions\nha=ha,har\n#cooking\n(fry)|steka|')
  expect(repeated.cooking).toEqual(['(eat)|äta|', '(fry)|steka|'])
  // Lines above the first header are dropped on save.
  expect(guide).toContain('Never put lines above the first header: the app drops them.')
  expect(mergeVocabulary('orphan|x|\n#cooking\n(eat)|äta|', parseVocabularyFile('orphan|x|\n#cooking\n(eat)|äta|'),
    'orphan|x|\n#cooking\n(eat)|äta|')).toEqual({ cooking: ['(eat)|äta|'] })
  // Entry tags are not part of the line, and a copied tag stops the file loading.
  expect(guide).toContain('two lines with the same tag stop the file from loading')
  expect(parseVocabularyFile('#cooking\n(stove)|spis|\t[entry:entry-abc]').cooking).toEqual(['(stove)|spis|'])
  expect(() => parseVocabularyFile('#a\n(x)|ett|\t[entry:same]\n#b\n(y)|två|\t[entry:same]')).toThrow()
  // A space next to a pipe turns off whole-word matching for that form.
  expect(getSearchedTerms('(cook)| laga mat |', removeHintsInBrackets)).toContain(' laga mat ')
  expect(withWordBoundaries(' laga mat ')).toBe(' laga mat ')
  // A question mark is a pattern symbol: "¿qué tal?" does not find "qué tal".
  const [question] = expandWords('(how are you)|¿qué tal?|', 'es').split('|')
  expect(new RegExp(question, 'i').test('qué tal')).toBe(false)
})

test('the playlist example reads as a playlist block whose cards all come in as new', () => {
  const [{ text }] = examples('playlist-exchange')
  const block = readExchange(text, { type: 'playlist', language: 'spanish' })
  const { review, warnings } = reviewPlaylistPaste(text,
    { name: block.scope.playlist, rec: { items: {} }, language: 'spanish', snapshot: null })
  expect(warnings).toEqual([])
  expect(review.entries.length).toBeGreaterThan(1)
  review.entries.forEach(entry => expect([entry.kind, entry.ticked, entry.unknownId]).toEqual(['added', true, undefined]))
  for (const card of block.cards) {
    for (const value of [card.source, card.target]) {
      for (const [, tag] of value.matchAll(/<([a-z]+)>/g)) {
        expect(value.split('</' + tag + '>').length).toBe(value.split('<' + tag + '>').length)
      }
    }
  }
})

test('the edit example changes, removes and adds only what it lists', () => {
  const [{ text }] = examples('playlist-edit')
  const card = (id, source, target) => ({ manual: true, id, source, target, enabled: true })
  const rec = { items: {
    Manual: { Card: [card('mc-restaurant-1', '¿Me trae la carta?', 'The menu?'), card('mc-restaurant-2', 'Hola.', 'Hello.'),
      card('mc-restaurant-3', 'La cuenta, por favor.', 'The bill, please.')] },
    'la cuenta': { cuenta: [{ id: 'abc123', searchText: 'la cuenta', lineIndex: 12, target: 'bill', enabled: true }] },
  } }
  const { review, warnings } = reviewPlaylistPaste(text, { name: 'Restaurant', rec, language: 'spanish', snapshot: null })
  expect(warnings).toEqual([])
  expect(review.entries.map(e => [e.kind, e.id, e.ticked])).toEqual([
    ['changed', 'mc-restaurant-1', true], ['removed', 'mc-restaurant-2', true], ['changed', 'clip:abc123:12', true], ['added', undefined, true]])
})

test('the guide says the app tells the AI which language to talk in', () => {
  expect(guide).toContain('The app\'s prompts and files tell you which language to talk to the learner in')
  expect(playlistInstructions({ language: 'spanish', name: 'P', exportId: 'e1', replyLanguage: { name: 'Hindi', source: 'setting' } })[1]).toMatch(/^Talk to me in Hindi\./)
})

test('the guide repeats the rules the downloaded playlist file gives the AI', () => {
  const rules = playlistInstructions({ language: 'spanish', name: 'P', exportId: 'e1' }).join(' ')
  for (const rule of ['Cards you leave out stay as they are.', 'Keep every "id" exactly as it is.', '{"id":"…","remove":true}']) {
    expect(rules).toContain(rule)
    expect(guide).toContain(rule)
  }
})

test('the guide repeats the rules the hints file gives the AI, and names the button', () => {
  const rules = hintsInstructions({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', scope: {}, exportId: 'e1' })
  for (const rule of rules.slice(5)) expect(guide).toContain(rule)
  expect(guide).toContain('**Ask AI to write hints**')
})

test('the hints answer example reads as one answer with an added, a changed and a cleared word', () => {
  const [{ text }] = examples('hints-answer')
  const { rows } = readHintsAnswer(text, { language: 'swedish', hintLanguage: 'hi', nameOf: c => c })
  expect(rows.map(r => [r.cue, r.hints.length > 0])).toEqual([['cook', true], ['stove', true], ['pan', false]])
  // Hold words with hints too, so the part is a Check and fix all hints part.
  expect(JSON.parse(text).scope.cues).toBe('all')
  const words = new Map(['cook', 'stove', 'pan'].map(key => [key, { cue: key, lines: [`(${key})|laga mat|`] }]))
  const current = new Map([['cook', []], ['stove', ['चूल्हा', 'chulha']], ['pan', ['x']]])
  const { entries } = reviewHints({ rows, words, current, partKeys: new Set(current.keys()), snapshot: new Map(current),
    overrides: () => 0, languageName: 'Hindi' })
  expect(entries.map(e => [e.group, e.key])).toEqual([['added', 'cook'], ['changed', 'stove'], ['removed', 'pan']])
})

test('the guide repeats the rules the subtitle file gives the AI, and names both buttons', () => {
  const rules = refineInstructions({ language: 'swedish', languageName: 'Swedish', scope: {}, exportId: 'e1' })
  for (const rule of [...rules.slice(2, 6), ...rules.slice(7)]) expect(guide).toContain(rule)
  expect(guide).toContain('**Refine with AI**')
  expect(guide).toContain('**Refine subtitles with AI**')
})

test('the subtitle answer example reads as one corrected line the app would offer', () => {
  const [{ text }] = examples('subtitle-refine-answer')
  const { rows } = readRefineAnswer(text, { language: 'swedish' })
  expect(rows.map(r => r.id)).toEqual(['abc123:42'])
  const { entries, skipped } = reviewRefine({ rows, current: () => 'Jag vill gärna ha en kopp kaffee.', snapshot: new Map([['abc123:42', { text: 'Jag vill gärna ha en kopp kaffee.' }]]), isReadOnly: () => false })
  expect(skipped).toEqual([])
  expect(entries.map(e => [e.link, e.index, e.ticked])).toEqual([['abc123', '42', true]])
})

test('the guide repeats the rules the word map file gives the AI, and names the button', () => {
  const rules = wordMapInstructions({ language: 'swedish', scope: {}, exportId: 'e1' })
  for (const rule of rules.slice(5)) expect(guide).toContain(rule)
  expect(guide).toContain('**Edit with AI**')
})

test('the word map answer example reads as a new word, a changed note and a removed connection', () => {
  const [{ text }] = examples('word-map-answer')
  const [{ text: mapText }] = examples('word-map')
  const map = readMap(mapText)
  const answer = readWordMapAnswer(text, { language: 'swedish' })
  const snapshot = new Map([...map.nodes.map(n => ['node:' + n.id, n]), ...map.edges.map(e => ['edge:' + e.id, e])])
  const rows = reviewWordMap({ answer, map, snapshot, exportId: answer.exportId, jobs: ['grow', 'fix'], maxNewWords: 20 })
  expect(rows.map(r => r.group)).toEqual(['newWords', 'changedWords', 'newLinks', 'removedLinks'])
  expect(rows.every(r => r.ticked)).toBe(true)
})

test('the word map example imports without values being replaced or moved', () => {
  const [{ text }] = examples('word-map')
  const source = JSON.parse(text)
  const map = readMap(text)
  expect(map).toMatchObject({ version: 1, name: source.name, folder: source.folder })
  source.nodes.forEach((node, i) => {
    expect(map.nodes[i]).toMatchObject({ id: node.id, word: node.word, x: node.x, y: node.y })
    if (node.shape) expect(map.nodes[i].shape).toBe(node.shape)
  })
  source.edges.forEach((edge, i) => {
    for (const field of ['relation', 'arrows', 'lineStyle']) {
      if (edge[field]) expect(map.edges[i][field]).toBe(edge[field])
    }
  })
  // Several maps, or a map without positions, are refused as the guide says.
  expect(() => readMap([source])).toThrow()
  expect(() => readMap({ ...source, nodes: [{ id: 'n1', word: 'hej' }], edges: [] })).toThrow()
  expect(() => readMap({ ...source, edges: [{ id: 'e1', from: 'n1', to: 'missing' }] })).toThrow()
})

test('the word map field lists and limits in the guide match the app', () => {
  expect(tableValues('relation')).toEqual(RELATIONS)
  expect(tableValues('shape')).toEqual(NODE_SHAPES.map(([shape]) => shape))
  expect(tableValues('lineStyle')).toEqual(LINE_STYLES)
  expect(tableValues('arrows')).toEqual(['none', 'start', 'end', 'both'])
  expect([MAX_NODE_TEXT, MAX_NODE_LINES, MAX_IMAGES]).toEqual([500, 24, 12])
  expect(guide).toContain('up to 500')
  expect(guide).toContain('up to 2,000')
  const node = id => ({ id, word: 'ord', x: 1200, y: 800 })
  expect(() => readMap({ version: 1, name: 'Big', nodes: Array.from({ length: 501 }, (_, i) => node('n' + i)), edges: [] })).toThrow()
  // A one-line word anywhere in the recommended area stays where it was put.
  for (const [x, y] of [[200, 100], [2200, 1500], [200, 1500], [2200, 100]]) {
    expect(keepNodeOnCanvas({ word: 'skärbrädorna', x, y })).toEqual({ x, y })
  }
  // The Arrange grid holds about 55 words before rows are pushed back up.
  const grid = i => ({ word: 'ord', x: 180 + (i % 5) * 420, y: 120 + Math.floor(i / 5) * 140 })
  expect(guide).toContain('The canvas fits roughly 55 words in that')
  expect(keepNodeOnCanvas(grid(54)).y).toBe(grid(54).y)
  expect(keepNodeOnCanvas(grid(55)).y).toBeLessThan(grid(55).y)
  // A custom relation is kept; an unknown shape, arrow or line style is not.
  const odd = readMap({ version: 1, name: 'Odd', nodes: [{ id: 'a', word: 'a1', x: 600, y: 600, shape: 'star' },
    { id: 'b', word: 'b1', x: 1200, y: 600 }], edges: [{ id: 'e', from: 'a', to: 'b', relation: 'rhymes with',
    arrows: 'sideways', lineStyle: 'wavy' }] })
  expect(odd.nodes[0].shape).toBe('rectangle')
  expect(odd.edges[0]).toMatchObject({ relation: 'rhymes with', arrows: 'none', lineStyle: '' })
})

test('the hint file example finds the matching vocabulary lines', () => {
  const [{ language, text }] = examples('hint-file')
  const translations = parseVocabularyHintTranslations(text, language)
  const swedish = examples('vocabulary-lines').find(e => e.language === 'swedish')
  const lines = linesOf(swedish.text)
  const cues = new Set(lines.flatMap(line => vocabularyLineParts(line).hints.map(h => h.toLowerCase())))
  // Each hint cue is one comma-separated piece of a vocabulary cue, and every
  // vocabulary cue gets a hint line.
  expect([...translations.keys()].filter(cue => !cues.has(cue) || cue.includes(','))).toEqual([])
  expect([...cues].filter(cue => !translations.has(cue))).toEqual([])
  const index = createVocabularyHintIndex(createVocabularyMatcher({ cooking: lines }, { lang: 'sv' }).rows,
    'sv', mergeVocabularyCatalogs(), language, translations)
  expect(index.search('khana banana').map(r => r.line)).toEqual([lines[0]])
  expect(index.search('talna').map(r => r.line)).toEqual([lines[1]])
  expect(index.hintsFor(lines.find(line => line.startsWith('(stove)')))).toContain('चूल्हा')
})

test('the Given/When/Then hint example behaves as described', () => {
  const [, line] = guide.match(/Given a vocabulary line `([^`]+)`/)
  const [, hint] = guide.match(/and a hint\nline `([^`]+)`/)
  const [, query] = guide.match(/and searches `([^`]+)`/)
  const index = createVocabularyHintIndex(createVocabularyMatcher({ Food: [line] }, { lang: 'sv' }).rows,
    'sv', mergeVocabularyCatalogs(), 'hi', parseVocabularyHintTranslations(hint, 'hi'))
  expect(index.search(query).map(r => r.line)).toEqual([line])
})

test('a comma-separated list of cues before = matches nothing, as the guide warns', () => {
  const [, wrong] = guide.match(/Never put a comma-separated\n {2}list of cues before `=`: `([^`]+)` matches nothing/)
  const swedish = examples('vocabulary-lines').find(e => e.language === 'swedish')
  const lines = linesOf(swedish.text)
  const index = createVocabularyHintIndex(createVocabularyMatcher({ cooking: lines }, { lang: 'sv' }).rows,
    'sv', mergeVocabularyCatalogs(), 'hi', parseVocabularyHintTranslations(wrong.replace('…', 'khana banana'), 'hi'))
  expect(index.search('khana banana')).toEqual([])
  // A semicolon separates vocabulary cues just like a comma.
  expect(guide).toContain('split it at every comma\n  or semicolon')
  expect(vocabularyLineParts('(go; travel)|resa|').hints).toEqual(['go', 'travel'])
  // Only a pipe separates hints; a comma keeps them together as one hint.
  expect(guide).toContain('A comma does not separate hints; only `|` does.')
  expect(parseVocabularyHintTranslations('cook = pakana, khana banana', 'hi').get('cook')).toEqual(['pakana, khana banana'])
})

test('the hint languages example is a valid languages.txt', () => {
  const [{ text }] = examples('hint-languages')
  expect(parseVocabularyHintLanguages(text)).toEqual(linesOf(text))
})

test('every Ask AI prompt points at sections the guide has, and the guide names each button', () => {
  const headings = guide.split('\n').filter(line => /^#{2,3} /.test(line)).map(line => line.replace(/^#+ /, ''))
  for (const [kind, { title, section }] of Object.entries(ASK_AI_KINDS)) {
    const names = [...section.matchAll(/"([^"]+)"/g)].map(m => m[1])
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) expect(headings).toContain(name)
    expect(guide).toContain(`**${title}**`)
    expect(askAiPrompt(kind, { language: 'swedish', guide: 'https://x' })).toContain(section)
  }
  for (const label of ['Download AI guide', 'Import file…', 'Import pasted reply']) {
    expect(guide).toContain(`**${label}**`)
  }
})

test('the Ask AI dialog uses the button names the guide gives', () => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  const d = openAskAiDialog({ kind: 'vocabulary', language: 'swedish', guide: 'https://x', copyText: async () => true,
    saveFile() {}, loadGuide: async () => '', importContent: () => '' })
  const labels = [...d.querySelectorAll('button')].map(b => b.textContent)
  for (const label of ['Download AI guide', 'Import file…', 'Import pasted reply']) expect(labels).toContain(label)
})

test('the guide gives the AI the same image rule as the Ask AI prompts', () => {
  const rule = 'Images must be links to image files online (https://…), never image data.'
  expect(askAiPrompt('playlist', { language: 'swedish', guide: 'https://x' })).toContain(rule)
  expect(guide).toContain(rule)
})

test('the guide repeats the rules the vocabulary update file gives the AI, and names the toggle', () => {
  for (const rule of vocabularyUpdateInstructions({ language: 'swedish', scope: {}, exportId: 'e1' }).slice(4)) expect(guide).toContain(rule)
  for (const rule of hintCheckInstructions({ language: 'swedish', scope: {}, exportId: 'e1' }).slice(4)) expect(guide).toContain(rule)
  for (const label of ['Update', 'New', 'Check their hints with AI', 'Fix spelling and English hints', 'Add missing forms', 'Merge repeats',
    'Split lines with two meanings', 'Move lines to a better category']) expect(guide).toContain(`**${label}**`)
})

test('the vocabulary update answer example reads as a change, a merge, a split and a move', () => {
  const [{ text }] = examples('vocabulary-update-answer')
  const answer = readVocabularyAnswer(text, { language: 'swedish' })
  const lines = [
    ['b71e44d0', '(wake up)|vakna|'], ['0c5d9e3a', '(wake)|vakna|'], ['3f9a01c2', '(kind, type)|snäll|sort|'],
    ['5d0f22a1', '(cook)|laga mat|'], ['9e21b4c7', '(fry)|steka|steker|'],
  ].map(([short, line]) => ({ short, id: `entry-${short}00000000000000000000000000`.slice(0, 38), category: 'Everyday Life', line }))
  const current = new Map(lines.map(l => [l.id, { category: l.category, line: l.line }]))
  const snapshot = new Map(lines.map(l => [l.short, { id: l.id, category: l.category, line: l.line, related: false }]))
  const rows = reviewVocabularyUpdate({ answer, current, snapshot, ids: [...current.keys()], category: 'Everyday Life', jobs: UPDATE_JOBS,
    categories: ['Everyday Life', 'Food'], notes: () => '' })
  expect(rows.map(row => row.group).sort()).toEqual(['changed', 'merged', 'moved', 'split'])
  expect(rows.every(row => row.ticked)).toBe(true)
})

test('every new card in the playlist examples names both of its languages, and the app knows them', () => {
  const cards = [...examples('playlist-exchange'), ...examples('playlist-edit')]
    .flatMap(({ text }) => readExchange(text, { type: 'playlist', language: 'spanish' }).cards)
    .filter(card => card.type === 'card' && card.id == null)
  expect(cards.length).toBeGreaterThan(1)
  for (const card of cards) {
    expect([speechLocale(card.sourceLanguage, ''), speechLocale(card.targetLanguage, '')]).toEqual(['es-ES', 'en-GB'])
  }
  expect(playlistInstructions({ language: 'spanish', name: 'P', exportId: 'e1' }).join(' ')).toContain('"sourceLanguage"')
})
