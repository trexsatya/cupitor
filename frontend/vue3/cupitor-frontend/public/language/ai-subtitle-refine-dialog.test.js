import { openAiSubtitleRefineDialog } from './ai-subtitle-refine-dialog.js'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const buttonNamed = (text, root = document) => $$('button', root).find(b => b.textContent.trim() === text)
const click = async node => { node.click(); await flush() }
const step = n => $(`[data-step="${n}"]`)
const isOpen = n => $('.ai-refine-step-head', step(n)).getAttribute('aria-expanded') === 'true'

const cues = count => Array.from({ length: count }, (_, i) => ({ index: String(i + 1), text: `rad ${i + 1}` }))

function makeApp(over = {}) {
  const store = new Map()
  const lines = new Map()
  const app = {
    language: 'swedish', languageName: 'Swedish', scopeName: 'Cooking',
    load: jest.fn(async () => ({ videos: [{ link: 'v', title: 'Video', cues: cues(20), clipIndexes: ['10'] }], readOnlyVideos: 0 })),
    current: jest.fn((link, index) => lines.get(`${link}:${index}`) ?? `rad ${index}`),
    isReadOnly: () => false,
    keep: jest.fn(async (link, index, text) => { lines.set(`${link}:${index}`, text) }),
    done: jest.fn(),
    store: { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, value) },
    snapshotKey: 'refine-snapshots',
    saveFile: jest.fn(),
    copyText: jest.fn(async () => true),
    ...over,
  }
  return app
}

async function open(app = makeApp()) {
  const dialog = openAiSubtitleRefineDialog(app)
  await flush()
  return { dialog, app }
}

const envelopeOf = text => JSON.parse(text.slice(text.indexOf('{')))
const answerFor = (app, rows) => {
  const env = envelopeOf(app.saveFile.mock.calls.at(-1)[0])
  return JSON.stringify({ cupitor: 'subtitle-refine', version: 1, language: 'swedish', scope: env.scope, exportId: env.exportId, lines: rows })
}
async function checkAnswer(text) {
  $('textarea.ai-refine-answer').value = text
  await click(buttonNamed('Check the answer'))
}

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

test('given a clip, when opened, then it shows what the AI will look at and the hand-over step is open', async () => {
  await open()
  expect($('.ai-refine-count').textContent).toBe('1 line to look at, with 6 lines around them to help the AI. The AI gets them in 1 part.')
  expect(isOpen(2)).toBe(true)
  expect($('h2').textContent).toBe('Refine with AI')
})

test('given read-only videos, when opened, then the window says they are left out', async () => {
  await open(makeApp({ readOnlyVideos: 0, load: async () => ({ videos: [], readOnlyVideos: 2 }) }))
  expect($('.ai-refine-readonly').textContent).toBe("2 videos are from another user's library and read-only, so they are left out.")
  expect($('.ai-refine-count').textContent).toBe('There are no Swedish subtitle lines to refine here.')
})

test('given a failed load, when opened, then the error is shown', async () => {
  await open(makeApp({ load: async () => { throw new Error('No subtitles') } }))
  expect($('.ai-refine-status').textContent).toBe('No subtitles')
})

test('given Download for AI, when pressed, then a file with the lines is saved and its lines are remembered', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  const [text, name] = app.saveFile.mock.calls[0]
  expect(name).toBe('Cooking - Swedish subtitles 1 of 1.json')
  expect(JSON.parse(text).videos[0].lines).toHaveLength(7)
  expect($('.ai-refine-status').textContent).toMatch(/^Saved "Cooking - Swedish subtitles 1 of 1.json"/)
  expect(app.store.getItem('refine-snapshots')).toContain('"v:10"')
})

test('given Copy instead on a device that cannot save, when pressed, then the message and file are copied', async () => {
  const { app } = await open(makeApp({ saveFile: null }))
  await click(buttonNamed('Copy for AI'))
  expect(app.copyText.mock.calls[0][0]).toMatch(/^Please correct the misheard words[\s\S]*"cupitor": "subtitle-refine"/)
  expect($('.ai-refine-status').textContent).toBe('Copied. Paste it into your AI chat.')
})

test('given an AI answer, when checked, then each changed line shows before and after, ticked', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }]))
  expect(isOpen(4)).toBe(true)
  const row = $('.ai-steps-group[data-group="changed"] li')
  expect($('.ai-refine-before', row).textContent).toBe('rad 10')
  expect($('.ai-refine-after', row).textContent).toBe('→ rad tio')
  expect($('input[type="checkbox"]', row).checked).toBe(true)
  expect($('.ai-refine-keep').textContent).toBe('Keep 1 ticked line')
})

test('given a ticked line, when kept, then it is saved through the app, the card is refreshed and the message says Sync', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }]))
  await click($('.ai-refine-keep'))
  expect(app.keep).toHaveBeenCalledWith('v', '10', 'rad tio')
  expect(app.done).toHaveBeenCalledTimes(1)
  expect($('.ai-refine-status').textContent).toBe('Kept 1 line on this device. Press Sync to send them to GitHub.')
  expect($('.ai-refine-note').textContent).toBe('Done: the AI has looked at every part.')
})

test('given an unticked line, when kept is pressed, then nothing is saved and the button is off', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }]))
  await click($('.ai-steps-group[data-group="changed"] input[type="checkbox"]'))
  expect($('.ai-refine-keep').disabled).toBe(true)
  await click($('.ai-refine-keep'))
  expect(app.keep).not.toHaveBeenCalled()
})

test('given Cancel in the review, when pressed, then nothing is saved and the answer step opens', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }]))
  await click($('.ai-refine-cancel'))
  expect(app.keep).not.toHaveBeenCalled()
  expect(isOpen(3)).toBe(true)
  expect($('.ai-steps-group')).toBeNull()
})

test('given lines that cannot be used, when checked, then they are listed with a reason and not ticked', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }, { id: 'v:99', text: 'x' }, { id: 'v:7', text: 'a\n\nb' }]))
  const skipped = $$('.ai-steps-group[data-group="unusable"] li').map(li => li.textContent)
  expect(skipped).toEqual(["xThis line wasn't in the file you gave the AI.", "a\n\nbThe AI's text would break the subtitle file, so it wasn't used."])
  expect($$('.ai-steps-group[data-group="unusable"] input')).toHaveLength(0)
})

test('given an answer where nothing can be used, when checked, then the reasons are shown and the part is done', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:99', text: 'x' }]))
  expect($('.ai-refine-status').textContent).toBe("None of the AI's lines could be used.")
  expect($('.ai-refine-answer-note').textContent).toBe("This line wasn't in the file you gave the AI.")
})

test('given text that is not an answer, when checked, then the status explains', async () => {
  await open()
  await checkAnswer('hello')
  expect($('.ai-refine-status').textContent).toMatch(/doesn't look like corrected subtitle lines/)
})

test('given a line that cannot be saved, when kept, then the message counts it', async () => {
  const { app } = await open(makeApp({ keep: jest.fn(async () => { throw new Error('boom') }) }))
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }]))
  await click($('.ai-refine-keep'))
  expect($('.ai-refine-status').textContent).toBe('Kept 0 lines on this device. Press Sync to send them to GitHub. 1 line could not be saved.')
  expect(app.done).not.toHaveBeenCalled()
  expect($('.ai-refine-step-title', step(2)).textContent).toBe('Give part 1 of 1 to your AI')
})

test('given a context line, when the AI fixes it, then it is offered and kept like the clip line', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:7', text: 'rad sju' }]))
  expect($('.ai-steps-group[data-group="changed"] .ai-refine-after').textContent).toBe('→ rad sju')
  await click($('.ai-refine-keep'))
  expect(app.keep).toHaveBeenCalledWith('v', '7', 'rad sju')
})

test('given an answer with another export id, when checked, then the lines planned in this window are the reference', async () => {
  const { app } = await open()
  await click(buttonNamed('Download for AI'))
  const env = JSON.parse(app.saveFile.mock.calls.at(-1)[0])
  await checkAnswer(JSON.stringify({ cupitor: 'subtitle-refine', version: 1, language: 'swedish', exportId: 'lost', lines: [{ id: 'v:10', text: 'rad tio' }, { id: 'v:99', text: 'x' }] }))
  expect(env.exportId).not.toBe('lost')
  expect($$('.ai-steps-group[data-group="changed"] li')).toHaveLength(1)
  expect($('.ai-steps-group[data-group="unusable"]').textContent).toMatch(/wasn't in the file you gave the AI/)
})

test('given an answer, when checked, then the videos it names are prepared first', async () => {
  const order = []
  const { app } = await open(makeApp({ prepare: jest.fn(async () => { order.push('prepare') }), current: (link, index) => { order.push('current'); return `rad ${index}` } }))
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, [{ id: 'v:10', text: 'rad tio' }, { id: 'v:9', text: 'rad nio' }]))
  expect(app.prepare).toHaveBeenCalledWith(['v'])
  expect(order[0]).toBe('prepare')
})

test('given clips left out, when opened, then step 1 says how many', async () => {
  await open(makeApp({ load: async () => ({ videos: [{ link: 'v', title: 'V', cues: cues(20), clipIndexes: ['10'] }], readOnlyVideos: 0, missingClips: 2 }) }))
  expect($('.ai-refine-missing').textContent).toBe('2 clips were left out because their subtitle line could not be found.')
})

test('given an answer that names the first part but echoes another number, when kept, then the first part is done', async () => {
  const many = { videos: [{ link: 'v', title: 'V', cues: cues(1000), clipIndexes: Array.from({ length: 60 }, (_, i) => String(10 + i * 16)) }], readOnlyVideos: 0 }
  const { app } = await open(makeApp({ load: async () => many }))
  await click(buttonNamed('Download for AI'))
  const env = JSON.parse(app.saveFile.mock.calls.at(-1)[0])
  const id = env.videos[0].lines[3].id
  await checkAnswer(JSON.stringify({ cupitor: 'subtitle-refine', version: 1, language: 'swedish', scope: { part: 3 }, exportId: env.exportId, lines: [{ id, text: 'ny text' }] }))
  await click($('.ai-refine-keep'))
  expect($('.ai-refine-step-title', step(2)).textContent).toBe('Give part 2 of 3 to your AI')
})

test('given a playlist with many lines, when opened, then it is handed out in parts one after the other', async () => {
  const many = { videos: [{ link: 'v', title: 'V', cues: cues(1000), clipIndexes: Array.from({ length: 60 }, (_, i) => String(10 + i * 16)) }], readOnlyVideos: 0 }
  const { app } = await open(makeApp({ load: async () => many }))
  expect($('.ai-refine-count').textContent).toMatch(/The AI gets them in 3 parts\.$/)
  expect($('.ai-refine-step-title', step(2)).textContent).toBe('Give part 1 of 3 to your AI')
  await click(buttonNamed('Download for AI'))
  await checkAnswer(answerFor(app, []))
  expect($('.ai-refine-step-title', step(2)).textContent).toBe('Give part 2 of 3 to your AI')
})

test('given playlists to choose from, when another is chosen, then its clips are loaded and the parts start again', async () => {
  const load = jest.fn(async name => ({
    videos: [{ link: name, title: name, cues: cues(20), clipIndexes: name === 'Cooking' ? ['10'] : ['3', '15'] }], readOnlyVideos: 0,
  }))
  const { app } = await open(makeApp({ choices: ['Cooking', 'Travel'], load }))
  const select = $('select.ai-refine-playlist')
  expect([...select.options].map(o => o.value)).toEqual(['Cooking', 'Travel'])
  expect(select.value).toBe('Cooking')
  expect(load).toHaveBeenLastCalledWith('Cooking')
  expect($('.ai-refine-scope').hidden).toBe(true)
  expect(isOpen(1)).toBe(true)
  select.value = 'Travel'
  select.dispatchEvent(new Event('change'))
  await flush()
  expect(load).toHaveBeenLastCalledWith('Travel')
  expect($('.ai-refine-count').textContent).toMatch(/^2 lines to look at/)
  await click(buttonNamed('Download for AI'))
  expect(envelopeOf(app.saveFile.mock.calls.at(-1)[0]).scope.name).toBe('Travel')
})

test('given a playlist chosen while another loads, when both answer, then only the last one counts', async () => {
  let finishFirst
  const load = jest.fn(name => name === 'Cooking'
    ? new Promise(resolve => { finishFirst = () => resolve({ videos: [{ link: 'c', title: 'c', cues: cues(20), clipIndexes: ['1'] }] }) })
    : Promise.resolve({ videos: [{ link: 't', title: 't', cues: cues(20), clipIndexes: ['3', '15'] }] }))
  await open(makeApp({ choices: ['Cooking', 'Travel'], load }))
  const select = $('select.ai-refine-playlist')
  select.value = 'Travel'
  select.dispatchEvent(new Event('change'))
  await flush()
  finishFirst()
  await flush()
  expect($('.ai-refine-count').textContent).toMatch(/^2 lines to look at/)
})
