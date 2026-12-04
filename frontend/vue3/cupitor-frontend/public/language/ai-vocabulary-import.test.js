import { readAiVocabulary } from './ai-vocabulary-import.js'

const lines = groups => groups.map(({ category, lines }) => [category, lines])

test('lines under "# Category" headers go to those categories, in order', () => {
  const text = '# Food\n(eat)|äta|åt|\n(bread)|bröd|brödet|\n\n## Verbs\n(run)|springa|sprang|\n# Food\n(milk)|mjölk|'
  const { groups } = readAiVocabulary(text)
  expect(lines(groups)).toEqual([['Food', ['(eat)|äta|åt|', '(bread)|bröd|brödet|', '(milk)|mjölk|']], ['Verbs', ['(run)|springa|sprang|']]])
})

test('lines before any header go to the chosen category; without one the import is refused', () => {
  expect(lines(readAiVocabulary('(eat)|äta|\n# Verbs\n(run)|springa|', { category: 'Food' }).groups))
    .toEqual([['Food', ['(eat)|äta|']], ['Verbs', ['(run)|springa|']]])
  expect(() => readAiVocabulary('(eat)|äta|\n# Verbs\n(run)|springa|'))
    .toThrow('Choose a category in Add to Vocabulary first, or ask the AI to put a "# Category" line above its lines.')
})

test('in a reply with code blocks only the blocks are read; prose lines are skipped', () => {
  const reply = 'Here are your words!\n# Not a category\n```text\n# Food\n(eat)|äta|\nThese are verbs\n```\nEnjoy (and practise)|daily'
  const result = readAiVocabulary(reply)
  expect([lines(result.groups), result.notLines]).toEqual([[['Food', ['(eat)|äta|']]], 1])
  const plain = readAiVocabulary('Sure, here they are:\n# Food\n(eat)|äta|\n(bread)|bröd|')
  expect([lines(plain.groups), plain.notLines]).toEqual([[['Food', ['(eat)|äta|', '(bread)|bröd|']]], 1])
})

test('lines the category already has, and repeats, are left out and counted', () => {
  const existing = category => (category === 'Food' ? ['(eat)|äta|'] : [])
  const result = readAiVocabulary('# Food\n(eat)|äta|\n(bread)|bröd|\n(bread)|bröd|', { existing })
  expect([lines(result.groups), result.already]).toEqual([[['Food', ['(bread)|bröd|']]], 2])
  expect(() => readAiVocabulary('# Food\n(eat)|äta|', { existing })).toThrow('All of these lines are already in your vocabulary.')
})

test('a line with unbalanced brackets refuses the whole import, as Add to Vocabulary does', () => {
  expect(() => readAiVocabulary('# Food\n(eat|äta)|\n(bread)|bröd|')).toThrow(
    'Invalid line — brackets must be balanced within each pipe-separated word: (eat|äta)|')
})

test('expansion lines are vocabulary lines; text with none is refused', () => {
  expect(lines(readAiVocabulary('# expansions\nspringa=sprang,sprungit').groups)).toEqual([['expansions', ['springa=sprang,sprungit']]])
  expect(() => readAiVocabulary('Sorry, I cannot help with that.')).toThrow(
    "No vocabulary lines found. Import the AI's file, or paste its whole reply.")
})

test('headers match the learner\'s categories whatever their case, so "# expansions" never hides "Expansions"', () => {
  const categories = ['Expansions', 'Everyday Life']
  const { groups } = readAiVocabulary('# expansions\ngöra=gör,gjorde,gjort\n#  everyday   life \n(home)|hem|', { categories })
  expect(lines(groups)).toEqual([['Expansions', ['göra=gör,gjorde,gjort']], ['Everyday Life', ['(home)|hem|']]])
  expect(lines(readAiVocabulary('(home)|hem|', { category: 'everyday life', categories }).groups)).toEqual([['Everyday Life', ['(home)|hem|']]])
})

test('headers outside code blocks name the blocks below them; expansion lines always go to expansions', () => {
  const reply = '### Food\n```text\n(eat)|äta|\n```\n### Verbs\n```\n(run)|springa|\n```\nAnd the expansions:\n```\nspringa=springer,sprang\n```'
  expect(lines(readAiVocabulary(reply, { categories: ['Expansions'] }).groups))
    .toEqual([['Food', ['(eat)|äta|']], ['Verbs', ['(run)|springa|']], ['Expansions', ['springa=springer,sprang']]])
  expect(lines(readAiVocabulary('springa=springer,sprang').groups)).toEqual([['expansions', ['springa=springer,sprang']]])
})

test('only vocabulary lines are read: list markers are dropped; tables, placeholders and prose are skipped', () => {
  const text = '# Food\n- (eat)|äta|\n2. (bread)|bröd|\n(--kitchen words--)\n| Swedish | English |\n|---|---|\n(cue)|form|form|\n' +
    '(english cue)|form 1|form 2|\n1 cup = 2.4 dl\nRemember: practise daily!'
  const result = readAiVocabulary(text)
  expect([lines(result.groups), result.notLines]).toEqual([[['Food', ['(eat)|äta|', '(bread)|bröd|', '(--kitchen words--)']]], 6])
})

test('an empty or reserved header keeps the current category', () => {
  expect(lines(readAiVocabulary('# Food\n#\n(eat)|äta|\n# __empty__\n(bread)|bröd|').groups)).toEqual([['Food', ['(eat)|äta|', '(bread)|bröd|']]])
})
