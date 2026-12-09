import { openAiWordMapDialog } from './ai-word-map-dialog.js'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const lines = (name, count) => Array.from({ length: count }, (_, i) => `(${name} ${i})|${name}${i}|`)
const MAP = {
  id: 'm1', name: 'Cooking',
  nodes: [{ id: 'n1', word: 'laga mat', x: 1200, y: 800, lookup: '', note: '', color: '#dc3636', textColor: '#ffffff', shape: 'rectangle', images: [] }],
  edges: [],
}

function makeApp(over = {}) {
  const values = new Map()
  let current = JSON.parse(JSON.stringify(MAP))
  return {
    studyLanguage: 'swedish',
    vocabulary: () => ({ Food: lines('food', 160), Verbs: ['(cook)|laga mat|', '(eat)|äta|'] }),
    map: () => JSON.parse(JSON.stringify(current)),
    apply: jest.fn(next => { current = { ...current, ...next }; return true }),
    store: { getItem: key => (values.has(key) ? values.get(key) : null), setItem: (key, value) => values.set(key, value) },
    progressKey: 'map-progress',
    saveFile: jest.fn(),
    copyText: jest.fn(async () => true),
    ...over,
  }
}

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const step = n => $(`[data-step="${n}"]`)
const isOpen = n => !$('.ai-word-map-step-body', step(n)).hidden
const titleOf = n => $('.ai-word-map-step-title', step(n)).textContent
const buttonNamed = (text, root = document) => $$('button', root).find(node => node.textContent.trim() === text)
const visible = node => !!node && !node.closest('[hidden]')
const click = async node => { node.click(); await flush() }
const statusText = () => $('.ai-word-map-status').textContent
const jobBox = job => $(`input[name="ai-word-map-job"][value="${job}"]`)
const setJob = async (job, on) => {
  jobBox(job).checked = on
  jobBox(job).dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}
const lastFile = app => {
  const [text, name] = app.saveFile.mock.calls.at(-1)
  return { name, env: JSON.parse(text), text }
}
const answerFor = (env, extra) => JSON.stringify({ cupitor: 'word-map', version: 1, language: 'swedish', scope: env.scope, exportId: env.exportId,
  nodes: [], edges: [], ...extra })
const GOOD = {
  nodes: [{ id: 'new1', word: 'food0', x: 600, y: 400 }, { id: 'new2', word: 'food1', x: 1800, y: 400 }, { id: 'n1', note: 'to cook' }],
  edges: [{ from: 'new1', to: 'n1', relation: 'association' }],
}
async function paste(text) {
  $('textarea.ai-word-map-answer').value = text
  await click(buttonNamed('Check the answer'))
}
async function open(app = makeApp()) {
  const dialog = openAiWordMapDialog(app)
  await flush()
  return { dialog, app }
}

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  window.confirm = jest.fn(() => true)
})

test('step 1 offers the four jobs, with growing from the first category and fixing ticked', async () => {
  const { dialog } = await open()
  expect($('h2', dialog).textContent).toBe('Edit "Cooking" with AI')
  expect([1, 2, 3, 4].map(titleOf)).toEqual(['What should the AI do?', 'Give part 1 of 2 to your AI', "Bring back the AI's answer", 'Check and apply'])
  expect(isOpen(1)).toBe(true)
  expect(['grow', 'fix', 'images', 'tidy'].map(job => jobBox(job).checked)).toEqual([true, true, false, false])
  expect($$('label', step(1)).map(node => node.textContent.trim()).filter(Boolean)).toEqual(expect.arrayContaining(
    ['Grow it with words from', 'Fix notes and connections', 'Add images and lookups', 'Tidy the layout']))
  expect($('select.ai-word-map-category').value).toBe('Food')
  expect($$('select.ai-word-map-category option').map(node => node.value)).toEqual(['Food', 'Verbs'])
  expect($('select.ai-word-map-limit').value).toBe('20')
  expect($('.ai-word-map-split').textContent).toBe("The AI gets Food's 160 words in 2 parts of up to 150.")
  expect($('.ai-word-map-step-summary', step(1)).textContent).toBe('Grow from Food · Fix')
  expect($('.ai-word-map-progress').textContent).toBe('Cooking · Food · 0 of 2 parts done')
})

test('with nothing ticked there is nothing to hand over', async () => {
  await open()
  await setJob('grow', false)
  await setJob('fix', false)
  await click($('.ai-word-map-step-head', step(2)))
  expect(visible(buttonNamed('Download for AI'))).toBe(false)
  expect(visible($('.ai-word-map-tick-one'))).toBe(true)
  expect($('.ai-word-map-tick-one').textContent).toBe('Tick at least one thing for the AI to do, or say what you want under "Anything else?".')
})

test('given nothing ticked, when you write what you want under Anything else, then it can be handed over and its answer applied', async () => {
  const { app } = await open()
  await setJob('grow', false)
  await setJob('fix', false)
  const request = $('input.ai-word-map-request')
  request.value = 'add the opposite of each verb'
  request.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  await click($('.ai-word-map-step-head', step(2)))
  expect(visible($('.ai-word-map-tick-one'))).toBe(false)
  await click(buttonNamed('Download for AI'))
  const file = lastFile(app)
  expect(file.env.scope).toEqual({ map: 'Cooking', jobs: [], request: 'add the opposite of each verb' })
  expect(file.env.instructions.join(' ')).toContain('If "scope.jobs" is empty, do only what "scope.request" asks.')
  await paste(answerFor(file.env, { nodes: [{ id: 'new1', word: 'vila', x: 600, y: 400 }, { id: 'n1', note: 'to cook' }],
    edges: [{ from: 'new1', to: 'n1', relation: 'opposite of' }] }))
  expect($$('.ai-steps-group').map(node => node.dataset.group)).not.toContain('check')
  await click($('.ai-word-map-apply'))
  expect(app.apply).toHaveBeenCalled()
  expect(app.map().nodes.map(item => item.word)).toEqual(['laga mat', 'vila'])
})

test('a part is downloaded with its lines, stays the same until applied, and Skip moves on', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  const first = lastFile(app)
  expect(first.name).toBe('Cooking - word map edit 1 of 2.json')
  expect(first.env.material).toHaveLength(150)
  expect(first.env.material[0]).toBe('(food 0)|food0|')
  expect(statusText()).toBe('Saved "Cooking - word map edit 1 of 2.json". Attach it in your AI chat with the message above.')
  expect($('textarea.ai-word-map-message').value)
    .toBe('Please edit my word map "Cooking" by following the instructions in the attached file. Reply with a file if you can.')
  await click(buttonNamed('Download for AI'))
  expect(lastFile(app).env.material).toEqual(first.env.material)
  expect(lastFile(app).env.exportId).not.toBe(first.env.exportId)
  await click(buttonNamed('Skip to the next part'))
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
  await click(buttonNamed('Download for AI'))
  expect(lastFile(app).env.material).toEqual(lines('food', 160).slice(150))
})

test('without growing, the whole map goes in one file with no lines, no parts and no Skip', async () => {
  const { app } = await open()
  await setJob('grow', false)
  await setJob('tidy', true)
  expect(titleOf(2)).toBe('Give it to your AI')
  expect(visible(buttonNamed('Skip to the next part'))).toBe(false)
  $('input.ai-word-map-request').value = 'add the past tense'
  await click(buttonNamed('Download for AI'))
  const file = lastFile(app)
  expect(file.name).toBe('Cooking - word map edit.json')
  expect(file.env.scope).toEqual({ map: 'Cooking', jobs: ['fix', 'tidy'], request: 'add the past tense' })
  expect('material' in file.env).toBe(false)
  expect($('.ai-word-map-progress').textContent).toBe('Cooking')
})

test('the downloaded file and an answer for another map are refused', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await paste(lastFile(app).text)
  expect(statusText()).toBe("This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made.")
  await paste(answerFor({ scope: { map: 'Travel' }, exportId: 'unknown' }, GOOD))
  expect(statusText()).toBe('This answer is for "Travel". Open that map in Word maps first.')
  expect(isOpen(4)).toBe(false)
})

test('a good answer is shown in groups, and unticking a new word takes its connection with it', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await paste(answerFor(lastFile(app).env, GOOD))
  expect(isOpen(4)).toBe(true)
  expect($('.ai-word-map-answer-note').textContent).toBe('This is the answer for part 1.')
  expect($$('.ai-word-map-group summary').map(node => node.textContent)).toEqual(['New words (2)', 'Changed words (1)', 'New connections (1)'])
  expect(buttonNamed('Apply 4 changes')).toBeTruthy()
  const food0 = $$('.ai-word-map-group li').find(item => item.textContent.startsWith('food0')).querySelector('input')
  food0.checked = false
  food0.dispatchEvent(new Event('change'))
  expect($('[data-group="newLinks"] input').checked).toBe(false)
  expect(buttonNamed('Apply 2 changes')).toBeTruthy()
})

test('Apply puts the changes into the map, finishes the part, and the same answer then offers nothing', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  const answer = answerFor(lastFile(app).env, GOOD)
  await paste(answer)
  await click(buttonNamed('Apply 4 changes'))
  const [next] = app.apply.mock.calls[0]
  expect(next.nodes.map(item => item.word)).toEqual(['laga mat', 'food0', 'food1'])
  expect(next.nodes[0].note).toBe('to cook')
  expect(next.edges).toHaveLength(1)
  expect(statusText()).toBe('Applied 4 changes to "Cooking". Press Save map to keep them, then Sync.')
  expect(isOpen(2)).toBe(true)
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
  expect($('.ai-word-map-progress').textContent).toBe('Cooking · Food · 1 of 2 parts done')
  expect($('textarea.ai-word-map-answer').value).toBe('')

  await paste(answer)
  expect(statusText()).toBe("The AI didn't change anything in this map.")
  expect(app.apply).toHaveBeenCalledTimes(1)
})

test('when the map does not take the changes, nothing else changes', async () => {
  const { app } = await open(makeApp({ apply: jest.fn(() => false) }))
  await click(buttonNamed('Download for AI'))
  await paste(answerFor(lastFile(app).env, GOOD))
  await click(buttonNamed('Apply 4 changes'))
  expect(statusText()).toBe('Could not apply the changes. Close this window, finish what you are doing in the map, and try again.')
  expect(isOpen(4)).toBe(true)
  expect($('.ai-word-map-progress').textContent).toBe('Cooking · Food · 0 of 2 parts done')
})

test('where files cannot be saved, the file is copied with the message, and a blocked copy shows the text', async () => {
  const app = makeApp({ saveFile: null, copyText: jest.fn(async () => false) })
  await open(app)
  expect(visible(buttonNamed('Download for AI'))).toBe(false)
  await click(buttonNamed('Copy for AI'))
  const box = $('textarea.ai-word-map-copy-text')
  expect(visible(box)).toBe(true)
  expect(box.value.startsWith('Please edit my word map "Cooking" by following the instructions in the text below. Reply with a file if you can.\n\n{'))
    .toBe(true)
  expect(statusText()).toBe('Your browser blocked copying. Select the text below and copy it.')
  expect($('.ai-word-map-step-summary', step(2)).textContent).toBe('Part 1 of 2 copied')
})

test('Start from the beginning goes back to part 1, and choices are remembered for the map', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await click(buttonNamed('Skip to the next part'))
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
  await click(buttonNamed('Start from the beginning'))
  expect(window.confirm).toHaveBeenCalledWith('Start "Cooking" from the beginning? Changes you applied stay.')
  expect(titleOf(2)).toBe('Give part 1 of 2 to your AI')

  const limit = $('select.ai-word-map-limit')
  limit.value = '40'
  limit.dispatchEvent(new Event('change'))
  await setJob('images', true)
  $('#aiWordMapDialog').close()
  await open(app)
  expect(['grow', 'fix', 'images', 'tidy'].map(job => jobBox(job).checked)).toEqual([true, true, true, false])
  expect($('select.ai-word-map-limit').value).toBe('40')
})

test('with no categories to grow from, growing is off and says why', async () => {
  await open(makeApp({ vocabulary: () => ({}) }))
  expect([jobBox('grow').checked, jobBox('grow').disabled]).toEqual([false, true])
  expect(visible($('.ai-word-map-no-categories'))).toBe(true)
  expect(titleOf(2)).toBe('Give it to your AI')
})

test('no visible words name the file format or its fields', async () => {
  const { app, dialog } = await open()
  await click(buttonNamed('Download for AI'))
  await paste(answerFor(lastFile(app).env, { ...GOOD, edges: [...GOOD.edges, { from: 'zzz', to: 'n1' }] }))
  const words = dialog.textContent
  expect(words).not.toMatch(/\b(cues?|scope|snapshot|clash)\b/i)
  expect(words).not.toMatch(/JSON/)
})

test('when growing is finished, step 2 says how to give the AI the other jobs', async () => {
  await open(makeApp({ vocabulary: () => ({ Verbs: ['(cook)|laga mat|'] }) }))
  await click($('.ai-word-map-step-head', step(2)))
  expect(visible(buttonNamed('Download for AI'))).toBe(false)
  expect($('.ai-word-map-done').textContent).toBe('Every word in Verbs is already in this map.')
  expect(visible($('.ai-word-map-untick-grow'))).toBe(true)
  expect($('.ai-word-map-untick-grow').textContent).toBe('To have the AI work on the map without new words, untick "Grow it with words from" in step 1.')
  await setJob('fix', false)
  expect(visible($('.ai-word-map-untick-grow'))).toBe(false)
})
