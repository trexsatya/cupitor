import { changeJobs, englishHintChanged, GROUP_ORDER, languageList, lineProblem, reviewVocabularyUpdate, tidyLine } from './ai-vocabulary-review.js'
import { JOBS } from './ai-vocabulary-parts.js'

const line = (key, category, text, related = false) => ({ id: `entry-${key.repeat(8)}xx`, short: key.repeat(8), category, line: text, related })
const idOf = key => `entry-${key.repeat(8)}xx`

function review(changes, lines, { jobs = JOBS, category = 'Sleep', categories, snapshot = true, current, notes } = {}) {
  const now = current || new Map(lines.map(l => [l.id, { category: l.category, line: l.line }]))
  const saved = snapshot ? new Map(lines.map(l => [l.short, { id: l.id, category: l.category, line: l.line, related: l.related }])) : null
  return reviewVocabularyUpdate({ answer: { changes }, current: now, snapshot: saved, ids: [...now.keys()], category, jobs,
    categories: categories || [...new Set(lines.map(l => l.category))], notes: notes || (() => '') })
}

test('the groups come in the order the window shows them', () => {
  expect(GROUP_ORDER).toEqual(['changed', 'moved', 'merged', 'split', 'check', 'unusable'])
})

test('spaces next to | are tidied away', () => {
  expect(tidyLine('  (dizzy)| yr | yra |  ')).toBe('(dizzy)|yr|yra|')
  expect(tidyLine('(cook)|laga mat|')).toBe('(cook)|laga mat|')
})

test('a line with spaces next to | gains a form and the spaces go', () => {
  const rows = review([{ id: 'aaaaaaaa', line: '(dizzy)| yr | yra|' }], [line('a', 'Sleep', '(dizzy)| yr |')], { jobs: ['forms'] })
  expect(rows).toEqual([{ kind: 'change', group: 'changed', ticked: true, id: idOf('a'), category: 'Sleep', before: '(dizzy)| yr |', after: '(dizzy)|yr|yra|' }])
})

test('a change that only removes spaces next to | is a spelling change', () => {
  const rows = review([{ id: 'aaaaaaaa', line: '(dizzy)|yr|' }], [line('a', 'Sleep', '(dizzy)| yr |')], { jobs: ['forms'] })
  expect(rows[0]).toMatchObject({ group: 'check', reason: "You didn't ask for this." })
  expect(changeJobs('(dizzy)| yr |', '(dizzy)|yr|')).toEqual(['spelling'])
})

test('jobs follow what changed: added forms, a fixed form, a new English hint, a dropped <* mark', () => {
  expect(changeJobs('(wake)|vakna|', '(wake)|vakna|vaknar|')).toEqual(['forms'])
  expect(changeJobs('(wake)|vakan|', '(wake)|vakna|')).toEqual(['spelling'])
  expect(changeJobs('(wake)|vakan|', '(wake)|vakna|vaknar|')).toEqual(['spelling', 'forms'])
  expect(changeJobs('(wake)|vakna|', '(wake up)|vakna|')).toEqual(['spelling'])
  expect(changeJobs('(provide)|för<*se|', '(provide)|förse|')).toEqual(['spelling'])
  expect(changeJobs('(wake)|vakna|vaknar|', '(wake)|vaknar|vakna|')).toEqual(['spelling'])
})

test('the English hint counts as changed only when its meanings change', () => {
  expect(englishHintChanged('(wake, get up)|vakna|', '(get up, Wake)|vakna|vaknar|')).toBe(false)
  expect(englishHintChanged('(wake)|vakna|', '(wake early)|vakna|')).toBe(true)
})

test('each line rule gives its reason, in order', () => {
  expect(lineProblem('#Sleep')).toBe("A line can't start with #.")
  expect(lineProblem('vakna|vaknar|')).toBe('A line needs an English hint in brackets first.')
  expect(lineProblem('()|redig|')).toBe('A line needs an English hint in brackets first.')
  expect(lineProblem('(wake)|vak(na|')).toBe('Brackets must be balanced in each part of the line.')
  expect(lineProblem('(wake)|vakna=wake|')).toBe("A line can't contain =.")
  expect(lineProblem('(wake)|')).toBe('A line needs at least one form.')
  expect(lineProblem('(in)|i|')).toBe('Each form needs at least two letters.')
  expect(lineProblem('(provide)|för<*se|ta hand om (någon)|')).toBe('')
})

test('line breaks and tabs in a line or a category, and lines going into Expansions, cannot be used', () => {
  expect(lineProblem('(wake)|vakna\n#Life|vaknar|')).toBe("A line can't contain line breaks or tabs.")
  expect(lineProblem('(wake)|vakna\tvaknar|')).toBe("A line can't contain line breaks or tabs.")
  const lines = [line('a', 'Sleep', '(wake)|vakna|')]
  const unusable = changes => review(changes, lines).filter(row => row.group === 'unusable').map(row => row.reason)
  expect(unusable([{ id: 'aaaaaaaa', line: '(wake)|vakna\n#Life|vaknar|' }])).toEqual(["A line can't contain line breaks or tabs."])
  expect(unusable([{ id: 'aaaaaaaa', category: 'Life\n(x)|yy|' }])).toEqual(['A category must be a name.'])
  expect(unusable([{ splitFrom: 'aaaaaaaa', line: '(wake up)|vakna|', category: 'Night\tx' }])).toEqual(['A category must be a name.'])
  expect(unusable([{ id: 'aaaaaaaa', category: 'Expansions' }])).toEqual(["Lines can't go into Expansions."])
  expect(unusable([{ splitFrom: 'aaaaaaaa', line: '(wake up)|vakna|', category: '__empty__' }])).toEqual(["Lines can't go into __empty__."])
})

test('a change no ticked job covers is offered unticked', () => {
  const rows = review([{ id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }], [line('a', 'Sleep', '(wake)|vakna|')], { jobs: ['merge'] })
  expect(rows[0]).toMatchObject({ kind: 'change', group: 'check', ticked: false, reason: "You didn't ask for this." })
})

test('an answer that repeats every line unchanged gives no rows', () => {
  const lines = [line('a', 'Sleep', '(dizzy)| yr |'), line('b', 'Sleep', '(wake)|vakna|'), line('c', 'Life', '(wake)|vakna|', true)]
  expect(review(lines.map(l => ({ id: l.short, line: l.line, category: l.category })), lines)).toEqual([])
  expect(review([{ id: 'bbbbbbbb' }, { id: 'bbbbbbbb', line: '(wake)| vakna |' }], lines)).toEqual([])
})

test('a merge inside a category is one ticked row; across categories it waits for a tick', () => {
  const inside = review([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }],
    [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Sleep', '(wake)|vakna|')], { jobs: ['merge'] })
  expect(inside).toEqual([{ kind: 'merge', group: 'merged', ticked: true,
    keep: { id: idOf('a'), category: 'Sleep', before: '(wake)|vakna|', after: '(wake)|vakna|' }, gone: [{ id: idOf('b'), category: 'Sleep', line: '(wake)|vakna|' }] }])
  const across = review([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }, { id: 'cccccccc', mergeInto: 'aaaaaaaa' }, { id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }],
    [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Sleep', '(wake)|vaknar|'), line('c', 'Life', '(wake)|vakna|', true)], { jobs: ['merge'] })
  expect(across).toHaveLength(1)
  expect(across[0]).toMatchObject({ kind: 'merge', group: 'check', ticked: false, reason: 'This merges lines from different categories.',
    keep: { after: '(wake)|vakna|vaknar|' } })
  expect(across[0].gone.map(g => g.id)).toEqual([idOf('b'), idOf('c')])
})

test('a merge needs the merge job, and its kept line may move with it', () => {
  const lines = [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Sleep', '(wake)|vakna|')]
  expect(review([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }], lines, { jobs: ['forms'] })[0]).toMatchObject({ group: 'check', reason: "You didn't ask for this." })
  const moved = review([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }, { id: 'aaaaaaaa', category: 'Life' }], lines, { categories: ['Sleep', 'Life'] })
  expect(moved[0]).toMatchObject({ kind: 'merge', group: 'merged', keep: { id: idOf('a'), to: 'Life' } })
})

test('a split is one row with its new lines, and a split into a new category waits for a tick', () => {
  const lines = [line('a', 'Sleep', '(kind, type)|snäll|sort|')]
  const rows = review([{ id: 'aaaaaaaa', line: '(kind)|snäll|' }, { splitFrom: 'aaaaaaaa', line: '(type, sort)| sort |' }], lines, { jobs: ['split'] })
  expect(rows).toEqual([{ kind: 'split', group: 'split', ticked: true,
    source: { id: idOf('a'), category: 'Sleep', before: '(kind, type)|snäll|sort|', after: '(kind)|snäll|' }, added: [{ category: 'Sleep', line: '(type, sort)|sort|' }] }])
  const elsewhere = review([{ splitFrom: 'aaaaaaaa', line: '(type)|sort|', category: 'Sleepy' }], lines, { jobs: ['split'] })
  expect(elsewhere[0]).toMatchObject({ group: 'check', reason: 'This makes a new category, Sleepy.' })
  expect(review([{ splitFrom: 'aaaaaaaa', line: '(type)|sort|' }], lines, { jobs: ['forms'] })[0]).toMatchObject({ group: 'check', reason: "You didn't ask for this." })
})

test('a move needs the move job and goes to a known category, and a related line may only be merged', () => {
  const lines = [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Life', '(get up)|stiga upp|', true), line('c', 'Sleep', '(doze)|slumra|', true)]
  expect(review([{ id: 'aaaaaaaa', category: 'Life' }], lines, { jobs: ['move'] })).toEqual([{ kind: 'move', group: 'moved', ticked: true,
    id: idOf('a'), from: 'Sleep', to: 'Life', before: '(wake)|vakna|', after: '(wake)|vakna|' }])
  expect(review([{ id: 'aaaaaaaa', category: 'Life' }], lines, { jobs: ['forms'] })[0]).toMatchObject({ group: 'check', reason: "You didn't ask for this." })
  expect(review([{ id: 'aaaaaaaa', category: 'Sleep' }], lines)).toEqual([])
  expect(review([{ id: 'aaaaaaaa', category: 'Night' }], lines)[0]).toMatchObject({ group: 'check', reason: 'This makes a new category, Night.' })
  expect(review([{ id: 'bbbbbbbb', line: '(get up)|stiga upp|steg upp|' }], lines)[0]).toMatchObject({ group: 'check', reason: 'This line is in Life.' })
  expect(review([{ id: 'cccccccc', line: '(doze)|slumra|slumrar|' }], lines)[0]).toMatchObject({ group: 'check', reason: 'This line is in another part of Sleep.' })
})

test('changes since the download, and answers without a saved copy, wait for a tick', () => {
  const lines = [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Life', '(get up)|stiga upp|')]
  const current = new Map([[idOf('a'), { category: 'Sleep', line: '(wake)|vakna|vaknade|' }], [idOf('b'), { category: 'Life', line: '(get up)|stiga upp|' }]])
  expect(review([{ id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }], lines, { current })[0])
    .toMatchObject({ group: 'check', reason: 'You changed this line after downloading the file.' })
  const other = "This answer came from another device or an older file, so the app can't tell whether you changed this since."
  const rows = review([{ id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }, { id: 'entry-bbbbbbbbxx', line: '(get up)|stiga upp|steg upp|' }], lines, { snapshot: false })
  expect(rows.map(row => [row.id, row.group, row.reason])).toEqual([[idOf('a'), 'check', other], [idOf('b'), 'check', other]])
})

test("each Couldn't use reason", () => {
  const lines = [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Sleep', '(sleep)|sova|'), line('c', 'Sleep', '(nap)|slumra|')]
  const current = new Map([[idOf('a'), { category: 'Sleep', line: '(wake)|vakna|' }], [idOf('b'), { category: 'Sleep', line: '(sleep)|sova|' }]])
  const reasons = changes => review(changes, lines, { current }).filter(row => row.group === 'unusable').map(row => row.reason)
  expect(reasons(['just text', { line: '(a)|bb|' }])).toEqual(["This isn't a change to a line.", "This isn't a change to a line."])
  expect(reasons([{ id: 'zzzzzzzz', line: '(a)|bb|' }])).toEqual(["This line isn't in the file you gave the AI."])
  expect(reasons([{ id: 'cccccccc', line: '(nap)|slumra|tupplur|' }])).toEqual(['You removed this line after downloading the file.'])
  expect(reasons([{ id: 'aaaaaaaa', mergeInto: 'aaaaaaaa' }])).toEqual(["A line can't be merged into itself."])
  expect(reasons([{ id: 'aaaaaaaa', remove: true }])).toEqual(['To remove a line, merge it into the line that stays.'])
  expect(reasons([{ id: 'aaaaaaaa', category: 7 }])).toEqual(['A category must be a name.'])
  expect(reasons([{ id: 'aaaaaaaa', line: '(wake)|vakna=wake|' }])).toEqual(["A line can't contain =."])
  expect(reasons([{ id: 'aaaaaaaa', mergeInto: 'bbbbbbbb' }, { id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }])).toEqual(['This line is merged into another one.'])
  expect(reasons([{ id: 'aaaaaaaa', mergeInto: 'bbbbbbbb' }, { id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }]).length).toBe(2)
  expect(reasons([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }, { splitFrom: 'aaaaaaaa', line: '(other)|vaken|' }])).toEqual(['This line is already in a merge.'])
  expect(reasons([{ splitFrom: 'aaaaaaaa', line: '(other)|v|' }])).toEqual(['Each form needs at least two letters.'])
})

test('row notes come from the page for new English hints and merged-away lines', () => {
  const notes = (id, kind) => `${kind}:${id.slice(6, 7)}`
  const lines = [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Sleep', '(wake)|vaknar|')]
  expect(review([{ id: 'aaaaaaaa', line: '(wake early)|vakna|' }], lines, { notes })[0].note).toBe('checking:a')
  expect(review([{ id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }], lines, { notes })[0].note).toBeUndefined()
  expect(review([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }], lines, { notes })[0].note).toBe('goes:b')
  expect(review([{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }], lines, { notes: () => '' })[0].note).toBeUndefined()
})

test('row notes name up to three languages, then say how many more', () => {
  expect(languageList(['French'])).toBe('French')
  expect(languageList(['French', 'Hindi'])).toBe('French and Hindi')
  expect(languageList(['French', 'Hindi', 'Thai'])).toBe('French, Hindi and Thai')
  expect(languageList(['French', 'Hindi', 'Thai', 'German', 'Polish', 'Spanish', 'Ukrainian', 'Portuguese', 'Chinese'])).toBe('French, Hindi and 7 more languages')
  expect(languageList(['French', 'Hindi', 'Thai', 'German'])).toBe('French, Hindi and 2 more languages')
})
