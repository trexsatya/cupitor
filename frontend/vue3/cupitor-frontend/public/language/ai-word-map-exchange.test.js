import { exportWordMap, otherMapMessage, readWordMapAnswer, wordMapInstructions, wordMapMessage } from './ai-word-map-exchange.js'

const MAP = {
  id: 'm1', name: 'Cooking',
  nodes: [{ id: 'n1', word: 'laga mat', x: 1200, y: 800, note: '', lookup: '', color: '#dc3636', textColor: '#ffffff', shape: 'rectangle', images: [] }],
  edges: [{ id: 'e1', from: 'n1', to: 'n1x', relation: 'association', label: '', note: '', source: '', uncertain: false, dashed: false, lineStyle: '', marker: '', arrows: 'none' }],
}
const growing = { language: 'swedish', map: MAP, jobs: ['grow', 'fix'], category: 'Food', maxNewWords: 20, request: 'add the past tense',
  part: 1, parts: 3, material: ['(fry)|steka|stekte|'] }
const fenced = value => '```json\n' + JSON.stringify(value) + '\n```'
const answer = extra => ({ cupitor: 'word-map', version: 1, language: 'swedish', scope: { map: 'Cooking' }, exportId: 'e1', ...extra })
const refusal = text => {
  try {
    readWordMapAnswer(text, { language: 'swedish' })
  } catch (error) {
    return [error.name, error.message]
  }
  return null
}

test('a growing file holds the header, the rules, the map and the lines to grow from', () => {
  const file = exportWordMap(growing)
  const env = JSON.parse(file.text)
  expect(Object.keys(env)).toEqual(['instructions', 'cupitor', 'version', 'language', 'scope', 'exportId', 'map', 'material'])
  expect(env).toMatchObject({ cupitor: 'word-map', version: 1, language: 'swedish', exportId: file.exportId, material: ['(fry)|steka|stekte|'] })
  expect(env.scope).toEqual({ map: 'Cooking', jobs: ['grow', 'fix'], category: 'Food', part: 1, parts: 3, maxNewWords: 20, request: 'add the past tense' })
  expect(env.map).toEqual({ nodes: MAP.nodes, edges: MAP.edges })
  expect(env.instructions).toHaveLength(13)
  expect(env.instructions[1]).toBe('Ask me first which language I prefer you to talk in. Until I answer, use English. The language we talk in doesn\'t change the language or form of the map\'s words; follow the rules for those. Only your messages to me are in the language I choose.')
  expect(env.instructions[4]).toBe('Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: '
    + '{"cupitor":"word-map","version":1,"language":"swedish","scope":{"map":"Cooking","jobs":["grow","fix"],"category":"Food","part":1,"parts":3,'
    + `"maxNewWords":20,"request":"add the past tense"},"exportId":"${file.exportId}","nodes":[…],"edges":[…]}`)
  expect(env.instructions[10]).toBe('A new connection\'s "relation" is one of: association, made from, means, opposite of, related origin, not related. '
    + 'Keep a connection\'s existing relation unless it is wrong.')
  expect(file.fileName).toBe('Cooking - word map edit 1 of 3.json')
})

test('the saved copy holds every word and connection by id, unaffected by later edits', () => {
  const map = JSON.parse(JSON.stringify(MAP))
  const file = exportWordMap({ ...growing, map })
  map.nodes[0].note = 'changed later'
  expect(file.items.map(([key]) => key)).toEqual(['node:n1', 'edge:e1'])
  expect(file.items[0][1].note).toBe('')
})

test('without growing there are no lines, no parts and no limit, and an empty request is left out', () => {
  const file = exportWordMap({ language: 'swedish', map: MAP, jobs: ['fix', 'tidy'], category: 'Food', maxNewWords: 20, request: '  ', part: 0, parts: 0, material: ['x'] })
  const env = JSON.parse(file.text)
  expect(env.scope).toEqual({ map: 'Cooking', jobs: ['fix', 'tidy'] })
  expect('material' in env).toBe(false)
  expect(file.fileName).toBe('Cooking - word map edit.json')
})

test('the message names the map and says where the instructions are', () => {
  expect(wordMapMessage({ mapName: 'Cooking', copied: false }))
    .toBe('Please edit my word map "Cooking" by following the instructions in the attached file. Reply with a file if you can.')
  expect(wordMapMessage({ mapName: 'Cooking', copied: true }))
    .toBe('Please edit my word map "Cooking" by following the instructions in the text below. Reply with a file if you can.')
})

test('an answer in prose and code fences reads, with words and connections joined across blocks', () => {
  const text = 'Here you go!\n' + fenced(answer({ language: 'Swedish', nodes: [{ id: 'new1', word: 'steka' }] })) + '\nAnd the links:\n'
    + fenced(answer({ version: '1', scope: undefined, edges: [{ from: 'new1', to: 'n1' }] })) + '\nEnjoy.'
  expect(readWordMapAnswer(text, { language: 'swedish' })).toEqual({
    exportId: 'e1', scope: { map: 'Cooking' }, nodes: [{ id: 'new1', word: 'steka' }], edges: [{ from: 'new1', to: 'n1' }],
  })
})

test('the file the learner gave the AI is not taken as its answer, alone or after the copied message', () => {
  const own = ['ExchangeError', "This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made."]
  const file = exportWordMap(growing)
  expect(refusal(file.text)).toEqual(own)
  expect(refusal(wordMapMessage({ mapName: 'Cooking', copied: true }) + '\n\n' + file.text)).toEqual(own)
})

test('anything that is not a word map answer is refused in plain words', () => {
  const none = ['ExchangeError', "This doesn't look like a word map answer from the AI. Import the file it made, or paste its whole answer."]
  expect(refusal('Sorry, I cannot help with that.')).toEqual(none)
  expect(refusal(fenced({ cupitor: 'hints', version: 1, language: 'swedish', cues: [] }))).toEqual(none)
  expect(refusal(fenced(answer({ language: undefined, nodes: [] })))).toEqual(none)
  expect(refusal(fenced(answer({ version: 2, nodes: [] })))).toEqual(none)
})

test('an answer for another language, or mixing two files, is refused', () => {
  expect(refusal(fenced(answer({ language: 'spanish', nodes: [] }))))
    .toEqual(['ExchangeError', "This answer is for your Spanish word maps, but you're learning Swedish."])
  expect(refusal(fenced(answer({ nodes: [] })) + fenced(answer({ exportId: 'e2', edges: [] }))))
    .toEqual(['ExchangeError', 'This answer mixes two files. Paste the answer for one file at a time.'])
})

test('an answer made for another map names that map', () => {
  const map = { id: 'm1', name: 'Cooking' }
  const found = mapId => ({ entry: { mapId, mapName: 'Travel' } })
  expect(otherMapMessage({ found: found('m2'), scopeMap: 'Cooking', map })).toBe('This answer is for "Travel". Open that map in Word maps first.')
  expect(otherMapMessage({ found: found('m1'), scopeMap: 'Travel', map })).toBe('')
  expect(otherMapMessage({ found: null, scopeMap: ' cooking ', map })).toBe('')
  expect(otherMapMessage({ found: null, scopeMap: 'Travel', map })).toBe('This answer is for "Travel". Open that map in Word maps first.')
  expect(otherMapMessage({ found: null, scopeMap: undefined, map })).toBe('')
})


test('the lines to grow from reach the AI without the vocabulary file\'s expansion markers', () => {
  const file = exportWordMap({ ...growing, material: ['(do the trick)|<*göra susen|', '(fry)|steka|stekte|'] })
  expect(JSON.parse(file.text).material).toEqual(['(do the trick)|göra susen|', '(fry)|steka|stekte|'])
})
