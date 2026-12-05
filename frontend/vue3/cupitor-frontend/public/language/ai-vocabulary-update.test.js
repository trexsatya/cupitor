import { buildVocabularyUpdate } from './ai-vocabulary-update.js'
import { setVocabularyEntryId } from './vocabulary-entries.js'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

// A vocabulary whose lines carry ids, as the app's own vocabulary does.
function vocab(categories) {
  const v = {}
  let n = 0
  for (const [name, lines] of Object.entries(categories)) {
    v[name] = [...lines]
    for (const line of lines) setVocabularyEntryId(v, name, line, `entry-${String(++n).padStart(8, '0')}aa`)
  }
  return v
}
const many = (word, count) => Array.from({ length: count }, (_, i) => `(${word} ${i})|${word}${i}|`)

function makeApp(over = {}) {
  const values = new Map()
  const words = vocab({ 'Sleep and rest': many('sova', 214), Life: ['(wake)|sova0|vakna|', '(eat)|äta|'] })
  return {
    studyLanguage: 'swedish',
    vocabulary: () => words,
    hintLanguages: () => [{ code: 'fr', name: 'French' }, { code: 'hi', name: 'Hindi' }],
    notes: jest.fn(() => ''),
    waitsIn: jest.fn(() => []),
    save: jest.fn(async () => ({ waiting: [] })),
    saveHints: jest.fn(async () => {}),
    store: { getItem: key => (values.has(key) ? values.get(key) : null), setItem: (key, value) => values.set(key, value) },
    progressKey: 'vocab-progress',
    saveFile: jest.fn(),
    copyText: jest.fn(async () => true),
    ...over,
  }
}

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const step = n => $(`[data-step="${n}"]`)
const isOpen = n => !$('.ai-vocabulary-update-step-body', step(n)).hidden
const buttonNamed = text => $$('button').find(node => node.textContent.trim() === text)
const visible = node => !!node && !node.closest('[hidden]')
const click = async node => { node.click(); await flush() }
const statusText = () => $('.ai-vocabulary-update-status').textContent
const text = (selector, root = document) => $(selector, root).textContent
const lastFile = app => {
  const [body, name] = app.saveFile.mock.calls.at(-1)
  return { name, env: JSON.parse(body) }
}
const answerFor = (env, changes) => JSON.stringify({ cupitor: 'vocabulary', version: 1, language: 'swedish', scope: env.scope, exportId: env.exportId, changes })
async function paste(body) {
  $('textarea.ai-vocabulary-update-answer').value = body
  await click(buttonNamed('Check the answer'))
}

let dialog
function open(app = makeApp()) {
  dialog = document.createElement('dialog')
  const container = document.createElement('div')
  dialog.append(container)
  document.body.append(dialog)
  const view = buildVocabularyUpdate({ dialog, container, app })
  return { app, view, container }
}

beforeEach(() => {
  document.body.innerHTML = ''
  window.confirm = jest.fn(() => true)
})

test('step 1 offers the categories with lines, all five jobs ticked, and the split line', () => {
  open()
  expect($$('.ai-vocabulary-update-category option').map(o => o.value)).toEqual(['Sleep and rest', 'Life'])
  expect($$('input[name="ai-vocabulary-update-job"]').map(box => [box.value, box.checked])).toEqual([
    ['spelling', true], ['forms', true], ['merge', true], ['split', true], ['move', true]])
  expect($$('.ai-vocabulary-update-job-label').map(label => label.textContent)).toEqual(['Fix spelling and English hints', 'Add missing forms',
    'Merge repeats', 'Split lines with two meanings', 'Move lines to a better category'])
  expect(text('.ai-vocabulary-update-split')).toBe('The AI gets the 214 lines in Sleep and rest in 3 parts of up to 100.')
  expect($$('.ai-vocabulary-update-size option').map(o => o.value)).toEqual(['50', '100', '150'])
  expect(isOpen(1)).toBe(true)
  expect(text('.ai-vocabulary-update-progress')).toBe('Sleep and rest · 0 of 3 parts saved')
  expect(visible($('.ai-vocabulary-update-kinds'))).toBe(false)
})

test('an empty vocabulary says there is nothing to update', () => {
  open(makeApp({ vocabulary: () => ({}) }))
  expect(visible($('.ai-vocabulary-update-no-lines'))).toBe(true)
  expect(visible(buttonNamed('Download for AI'))).toBe(false)
})

test('downloading gives part 1 with related lines, and again gives the same part until it is saved', async () => {
  const { app } = open()
  await click(buttonNamed('Download for AI'))
  const { name, env } = lastFile(app)
  expect(name).toBe('Sleep and rest - vocabulary edit 1 of 3.json')
  expect(env.lines).toHaveLength(100)
  expect(env.lines[0]).toEqual({ id: '00000001', category: 'Sleep and rest', line: '(sova 0)|sova0|' })
  expect(env.related).toEqual([{ id: '00000215', category: 'Life', line: '(wake)|sova0|vakna|' }])
  expect(env.categories).toEqual(['Sleep and rest', 'Life'])
  expect(statusText()).toBe('Saved "Sleep and rest - vocabulary edit 1 of 3.json". Attach it in your AI chat with the message above.')
  expect(text('.ai-vocabulary-update-step-title', step(2))).toBe('Give part 1 of 3 to your AI')
  expect($('.ai-vocabulary-update-message').value).toBe('Please improve my vocabulary in "Sleep and rest" by following the instructions in the attached file. Reply with a file if you can.')
  await click(buttonNamed('Download for AI'))
  expect(lastFile(app).env.scope.part).toBe(1)
  expect(isOpen(2)).toBe(true)
})

test('copying puts the message and the file in one text, where files cannot be saved', async () => {
  const app = makeApp({ saveFile: null })
  open(app)
  expect(visible(buttonNamed('Download for AI'))).toBe(false)
  await click(buttonNamed('Copy for AI'))
  const copied = app.copyText.mock.calls.at(-1)[0]
  expect(copied.startsWith('Please improve my vocabulary in "Sleep and rest" by following the instructions in the text below.')).toBe(true)
  expect(statusText()).toBe('Copied. Paste it into your AI chat.')
})

test('an answer that repeats every line says nothing changed and marks the part saved', async () => {
  const { app } = open()
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  await paste(answerFor(env, env.lines.map(line => ({ id: line.id, line: line.line }))))
  expect(statusText()).toBe("The AI didn't change anything in these lines.")
  expect(text('.ai-vocabulary-update-progress')).toBe('Sleep and rest · 1 of 3 parts saved')
  expect(text('.ai-vocabulary-update-step-title', step(2))).toBe('Give part 2 of 3 to your AI')
})

test('Save hands only ticked rows to the page, then says what it saved and offers the hint check', async () => {
  const app = makeApp({ save: jest.fn(async () => ({ waiting: [{ id: 'entry-00000001aa', category: 'Sleep and rest', before: '(sova 0)|sova0|',
    line: '(sleep 0)|sova0|', hints: { fr: ['dormir'] } }] })) })
  open(app)
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  await paste(answerFor(env, [{ id: env.lines[0].id, line: '(sleep 0)|sova0|' }, { id: env.lines[1].id, category: 'Nowhere' }, { id: 'zzzzzzzz', line: '(x)|yy|' }]))
  expect(isOpen(4)).toBe(true)
  expect($$('.ai-vocabulary-update-group').map(section => section.dataset.group)).toEqual(['changed', 'check', 'unusable'])
  expect(text('.ai-vocabulary-update-save')).toBe('Save 1 change')
  expect($('[data-group="check"]').textContent).toContain('This makes a new category, Nowhere.')
  await click(buttonNamed('Save 1 change'))
  expect(app.save).toHaveBeenCalledTimes(1)
  expect(app.save.mock.calls[0][0].map(row => [row.kind, row.id])).toEqual([['change', 'entry-00000001aa']])
  expect(statusText()).toBe('Saved 1 change on this device. Press Sync vocabulary to send them to GitHub. ' +
    '1 line got a new English hint, so their hints in other languages need checking.')
  expect(visible(buttonNamed('Check their hints with AI'))).toBe(true)
  expect(text('.ai-vocabulary-update-progress')).toBe('Sleep and rest · 1 of 3 parts saved')
  expect(JSON.parse(app.store.getItem('vocab-progress')).waiting.map(item => item.id)).toEqual(['entry-00000001aa'])
})

test('row notes are read after the page has loaded the hints they need, and a failed load says why', async () => {
  let loaded = false
  const app = makeApp({ prepareNotes: jest.fn(async () => { loaded = true }),
    notes: jest.fn((id, kind) => (loaded && kind === 'checking' ? 'Its hints in French will need checking.' : '')) })
  open(app)
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  const answer = answerFor(env, [{ id: env.lines[0].id, line: '(sleep 0)|sova0|' }, { id: env.lines[1].id, line: '(sova 1)|sova1|sover1|' }])
  await paste(answer)
  expect(app.prepareNotes.mock.calls).toEqual([[[['entry-00000001aa', 'checking']]]])
  expect($('[data-group="changed"]').textContent).toContain('Its hints in French will need checking.')
  app.prepareNotes.mockImplementation(async () => { throw new Error('Could not load French hints.') })
  await paste(answer)
  expect(statusText()).toBe('Could not load French hints.')
  expect(dialog.dataset.busy).toBeUndefined()
})

test('a failed save keeps the rows and says why', async () => {
  const app = makeApp({ save: jest.fn(async () => { throw new Error('Could not save') }) })
  open(app)
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  await paste(answerFor(env, [{ id: env.lines[0].id, line: '(sova 0)|sova0|sover0|' }]))
  await click(buttonNamed('Save 1 change'))
  expect(statusText()).toBe('Could not save')
  expect($$('.ai-vocabulary-update-group')).toHaveLength(1)
  expect(buttonNamed('Save 1 change').disabled).toBe(false)
  expect(dialog.dataset.busy).toBeUndefined()
})

test('a hints answer pasted under Lines is refused', async () => {
  open()
  await paste(JSON.stringify({ cupitor: 'vocabulary-hint-check', version: 1, language: 'swedish', exportId: 'h', checks: [] }))
  expect(statusText()).toBe('This is the answer for the hints check. Choose Hints in step 1 first.')
})

test('Skip, Try those again and Start from the beginning work as in the word map window', async () => {
  const { app } = open()
  await click(buttonNamed('Skip to the next part'))
  await click(buttonNamed('Skip to the next part'))
  await click(buttonNamed('Skip to the next part'))
  expect(text('.ai-vocabulary-update-done')).toBe('Done: the AI has looked at all 214 lines in Sleep and rest.')
  await click(buttonNamed('Try those 214 again'))
  await click(buttonNamed('Download for AI'))
  expect(lastFile(app).env.scope).toMatchObject({ part: 1, parts: 3 })
  await click(buttonNamed('Start from the beginning'))
  expect(window.confirm).toHaveBeenCalledWith('Start Sleep and rest from the beginning? Changes you saved stay.')
  expect(text('.ai-vocabulary-update-progress')).toBe('Sleep and rest · 0 of 3 parts saved')
})

test('changing the category, jobs or size redraws the split line and remembers the choice', async () => {
  const { app } = open()
  const size = $('.ai-vocabulary-update-size')
  size.value = '150'
  size.dispatchEvent(new Event('change'))
  await flush()
  expect(text('.ai-vocabulary-update-split')).toBe('The AI gets the 214 lines in Sleep and rest in 2 parts of up to 150.')
  const box = $('input[value="merge"]')
  box.checked = false
  box.dispatchEvent(new Event('change'))
  for (const name of ['spelling', 'forms', 'split', 'move']) {
    $(`input[value="${name}"]`).checked = false
    $(`input[value="${name}"]`).dispatchEvent(new Event('change'))
  }
  await flush()
  expect($('.ai-vocabulary-update-tick-one').hidden).toBe(false)
  expect(buttonNamed('Download for AI').closest('.ai-exchange-copy-row').hidden).toBe(true)
  const select = $('.ai-vocabulary-update-category')
  select.value = 'Life'
  select.dispatchEvent(new Event('change'))
  await flush()
  expect(JSON.parse(app.store.getItem('vocab-progress')).last).toMatchObject({ category: 'Life', size: 150 })
  expect(JSON.parse(app.store.getItem('vocab-progress')).last.jobs).toBeUndefined()
})

test('no screen text says cue, scope, snapshot, clash or JSON', async () => {
  const { app, container } = open()
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  await paste(answerFor(env, [{ id: env.lines[0].id, line: '(sleep 0)|sova0|' }, { id: env.lines[2].id, mergeInto: env.lines[3].id },
    { splitFrom: env.lines[4].id, line: '(other)|sovit|' }, { id: env.lines[5].id, category: 'Life' }]))
  expect(container.textContent).not.toMatch(/\b(cue|scope|snapshot|clash)\b|JSON/i)
})

// The hint check: lines whose English hint changed wait for their hints to be checked.
const waitingItem = n => ({ id: `entry-${String(n).padStart(8, '0')}aa`, category: 'Sleep and rest', before: `(sleep ${n - 1})|sova${n - 1}|`,
  line: `(sova ${n - 1})|sova${n - 1}|`, hints: { fr: [`dormir ${n}`], hi: [`सोना ${n}`] } })
function seeded(waiting, over = {}) {
  const app = makeApp({ waitsIn: jest.fn(() => ['fr', 'hi']), ...over })
  app.store.setItem('vocab-progress', JSON.stringify({ version: 1, scopes: {}, exports: [], last: {}, waiting }))
  return app
}
const chooseKind = async value => {
  const radio = $(`input[name="ai-vocabulary-update-kind"][value="${value}"]`)
  radio.checked = true
  radio.dispatchEvent(new Event('change'))
  await flush()
}
const untick = async boxes => {
  boxes.forEach(box => {
    box.checked = false
    box.dispatchEvent(new Event('change'))
  })
  await flush()
}
const hintAnswer = (env, checks) => JSON.stringify({ cupitor: 'vocabulary-hint-check', version: 1, language: 'swedish', scope: env.scope, exportId: env.exportId, checks })

test('the hints choice shows only while lines wait, and lists each line with its old English hint', async () => {
  const { app } = open(seeded([waitingItem(1), waitingItem(2)]))
  expect(visible($('.ai-vocabulary-update-kinds'))).toBe(true)
  expect($$('.ai-vocabulary-update-kind').map(label => label.textContent)).toEqual(['Lines', 'Hints of 2 lines with a new English hint'])
  await chooseKind('hints')
  expect(visible($('.ai-vocabulary-update-lines'))).toBe(false)
  expect($$('.ai-vocabulary-update-hint-line').map(label => label.textContent)).toEqual(['(sova 0)|sova0| was (sleep 0)', '(sova 1)|sova1| was (sleep 1)'])
  expect($$('.ai-vocabulary-update-language').map(label => label.textContent)).toEqual(['French', 'Hindi'])
  expect($$('.ai-vocabulary-update-hint-category option').map(o => o.textContent)).toEqual(['All waiting lines', 'Sleep and rest'])
  expect(text('.ai-vocabulary-update-hint-split')).toBe('The AI gets 2 lines at a time, up to 50.')
  expect(text('.ai-vocabulary-update-progress')).toBe('Hints · 2 lines waiting')
  expect(JSON.parse(app.store.getItem('vocab-progress')).last.kind).toBe('hints')
})

test('lines that no longer wait drop off the list when Update opens', () => {
  const app = seeded([waitingItem(1)], { waitsIn: jest.fn(() => []) })
  open(app)
  expect(visible($('.ai-vocabulary-update-kinds'))).toBe(false)
  expect(JSON.parse(app.store.getItem('vocab-progress')).waiting).toEqual([])
})

test('the waiting list is kept until the hints have loaded', async () => {
  let ready = false
  const app = seeded([waitingItem(1)], { waitsIn: jest.fn(() => []), hintsReady: jest.fn(async () => ready) })
  const { view } = open(app)
  await flush()
  expect(visible($('.ai-vocabulary-update-kinds'))).toBe(true)
  expect(JSON.parse(app.store.getItem('vocab-progress')).waiting).toHaveLength(1)
  ready = true
  view.refresh()
  await flush()
  expect(visible($('.ai-vocabulary-update-kinds'))).toBe(false)
  expect(JSON.parse(app.store.getItem('vocab-progress')).waiting).toEqual([])
})

test('a hint checked elsewhere after downloading waits for a tick', async () => {
  let frChecked = false
  const app = seeded([waitingItem(1)], { waitsIn: jest.fn(() => (frChecked ? ['hi'] : ['fr', 'hi'])) })
  open(app)
  await chooseKind('hints')
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  frChecked = true
  await paste(hintAnswer(env, [{ id: env.lines[0].id, hints: { fr: ['dormir tôt'], hi: ['सोना 1'] } }]))
  expect($$('.ai-vocabulary-update-group').map(section => section.dataset.group)).toEqual(['same', 'check'])
  expect($('[data-group="check"]').textContent).toContain("You checked this line's hints after downloading the file.")
  expect(text('.ai-vocabulary-update-save')).toBe('Save 1 hint')
})

test('Check their hints with AI picks Hints with those lines and opens step 2', async () => {
  const app = makeApp({ save: jest.fn(async () => ({ waiting: [waitingItem(1)] })), waitsIn: jest.fn(() => ['fr', 'hi']) })
  app.store.setItem('vocab-progress', JSON.stringify({ version: 1, scopes: {}, exports: [], last: {}, waiting: [waitingItem(5)] }))
  open(app)
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  await paste(answerFor(env, [{ id: env.lines[0].id, line: '(sleep 0)|sova0|' }]))
  await click(buttonNamed('Save 1 change'))
  await click(buttonNamed('Check their hints with AI'))
  expect($('input[name="ai-vocabulary-update-kind"][value="hints"]').checked).toBe(true)
  expect(isOpen(2)).toBe(true)
  expect($$('.ai-vocabulary-update-hint-line input').map(box => [box.value, box.checked])).toEqual([['entry-00000005aa', false], ['entry-00000001aa', true]])
  expect(visible(buttonNamed('Check their hints with AI'))).toBe(false)
})

test('the hint file holds at most 50 ticked lines and only the ticked languages', async () => {
  const app = seeded(Array.from({ length: 60 }, (_, i) => waitingItem(i + 1)))
  open(app)
  await chooseKind('hints')
  await untick([$('.ai-vocabulary-update-language input[value="hi"]')])
  expect(text('.ai-vocabulary-update-hint-split')).toBe('The AI gets 50 lines at a time, up to 50.')
  await click(buttonNamed('Download for AI'))
  const { name, env } = lastFile(app)
  expect(name).toBe('Vocabulary - hint check.json')
  expect(env.lines).toHaveLength(50)
  expect(env.scope).toEqual({ languages: ['fr'], category: '' })
  expect(env.lines[0]).toEqual({ id: '00000001', category: 'Sleep and rest', before: '(sleep 0)|sova0|', line: '(sova 0)|sova0|', hints: { fr: ['dormir 1'] } })
  expect($('.ai-vocabulary-update-message').value).toBe('Please check the hints in my vocabulary by following the instructions in the attached file. Reply with a file if you can.')
  expect(visible(buttonNamed('Skip to the next part'))).toBe(false)
  await untick($$('.ai-vocabulary-update-hint-line input'))
  expect($('.ai-vocabulary-update-tick-line').hidden).toBe(false)
})

test('saving hints hands ticked rows to the page and drops checked lines from the waiting list', async () => {
  let checked = false
  const app = seeded([waitingItem(1)], { waitsIn: jest.fn(() => (checked ? [] : ['fr', 'hi'])), saveHints: jest.fn(async () => { checked = true }) })
  open(app)
  await chooseKind('hints')
  await click(buttonNamed('Download for AI'))
  const { env } = lastFile(app)
  await paste(hintAnswer(env, [{ id: env.lines[0].id, hints: { fr: ['dormir tôt'], hi: ['सोना 1'] } }]))
  expect($$('.ai-vocabulary-update-group').map(section => section.dataset.group)).toEqual(['changed', 'same'])
  await click(buttonNamed('Save 2 hints'))
  expect(app.saveHints.mock.calls[0][0].map(row => [row.id, row.code, row.after])).toEqual([
    ['entry-00000001aa', 'fr', ['dormir tôt']], ['entry-00000001aa', 'hi', ['सोना 1']]])
  expect(statusText()).toBe('Checked hints for 1 line on this device. Press Sync vocabulary to send them to GitHub.')
  expect(visible($('.ai-vocabulary-update-kinds'))).toBe(false)
  expect(visible($('.ai-vocabulary-update-lines'))).toBe(true)
  expect(JSON.parse(app.store.getItem('vocab-progress')).waiting).toEqual([])
})

test('a lines answer pasted under Hints is refused', async () => {
  open(seeded([waitingItem(1)]))
  await chooseKind('hints')
  await paste(JSON.stringify({ cupitor: 'vocabulary', version: 1, language: 'swedish', exportId: 'x', changes: [] }))
  expect(statusText()).toBe('This is the answer for vocabulary lines. Choose Lines in step 1 first.')
})
