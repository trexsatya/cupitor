import { openAiHintsDialog } from './ai-hints-dialog.js'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const NAMES = { th: 'Thai', bn: 'Bengali', sv: 'Swedish' }
const lines = (name, count) => Array.from({ length: count }, (_, i) => `(${name} ${i})|mat${i}|`)

function makeApp(over = {}) {
  const store = new Map()
  const app = {
    studyLanguage: 'swedish',
    languages: ['th', 'sv'],
    language: 'th',
    languageName: code => NAMES[code] || code,
    vocabulary: () => ({ Food: lines('food', 160), Verbs: ['(cook)|laga mat|', '(eat)|ata|'] }),
    prepare: jest.fn(async () => {}),
    hintsOf: (code, key) => (key === 'food 0' ? ['x'] : []),
    overrides: () => () => 0,
    store: { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, value) },
    progressKey: 'hints-progress',
    saveFile: jest.fn(),
    copyText: jest.fn(async () => true),
    save: jest.fn(async () => {}),
    ...over,
  }
  return app
}

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const step = n => $(`[data-step="${n}"]`)
const buttonNamed = (text, root = document) => $$('button', root).find(b => b.textContent.trim() === text)
const click = async node => { node.click(); await flush() }
const titleOf = n => $('.ai-hints-step-title', step(n)).textContent
const isOpen = n => $('.ai-hints-step-head', step(n)).getAttribute('aria-expanded') === 'true'

async function open(app = makeApp()) {
  const dialog = openAiHintsDialog(app)
  await flush()
  return { dialog, app }
}

async function chooseAll() {
  const all = $('input[name="ai-hints-mode"][value="all"]')
  all.checked = true
  all.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}

const envelopeOf = text => JSON.parse(text.slice(text.indexOf('{')))

const answerFor = (app, rows, extra = {}) => {
  const env = envelopeOf(app.saveFile.mock.calls.at(-1)[0])
  return JSON.stringify({ cupitor: 'hints', version: 1, language: 'swedish', hintLanguage: 'th', scope: env.scope, exportId: env.exportId, cues: rows, ...extra })
}

async function checkAnswer(text) {
  const box = $('textarea.ai-hints-answer')
  box.value = text
  await click(buttonNamed('Check the answer'))
}

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

test('step 1 shows the counts and how the work is split', async () => {
  const app = makeApp()
  const order = []
  app.prepare = jest.fn(async code => { order.push(`prepare ${code}`) })
  const dialog = openAiHintsDialog(app)
  expect($('.ai-hints-count', dialog).textContent).toBe('Loading Thai hints…')
  await flush()
  const category = $('select.ai-hints-category')
  category.value = 'Food'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  const count = $('.ai-hints-count', dialog).textContent
  expect(app.prepare).toHaveBeenCalledWith('th')
  expect(count).toBe('159 words have no Thai hints')
  expect($('p.ai-hints-split', dialog).textContent).toBe('The AI gets them in 2 parts of up to 150 words.')
})

test('downloading twice gives the same words, and Skip moves to the next part', async () => {
  const { app } = await open()
  const category = $('select.ai-hints-category')
  category.value = 'Food'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
  await click(buttonNamed('Download file'))
  await click(buttonNamed('Download file'))
  expect(app.saveFile).toHaveBeenCalledTimes(2)
  const cuesOf = call => envelopeOf(call[0]).cues.map(c => c.cue)
  expect(cuesOf(app.saveFile.mock.calls[0])).toEqual(cuesOf(app.saveFile.mock.calls[1]))
  expect(cuesOf(app.saveFile.mock.calls[0])).toHaveLength(150)
  expect(titleOf(2)).toBe('Give part 1 of 2 to your AI')
  await click(buttonNamed('Skip to the next part'))
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
})

test('a checked answer shows its groups, with Please check unticked and open', async () => {
  const { app } = await open()
  await chooseAll()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, [
    { cue: 'food 1', hints: ['ทำอาหาร', 'tham aahaan'] },
    { cue: 'food 0', hints: ['y'] },
    { cue: 'cook', hints: ['ทำอาหาร'] },
  ]))
  expect($('.ai-hints-answer-note').textContent).toBe('This is the answer for part 1.')
  const group = name => $(`section.ai-hints-group[data-group="${name}"]`)
  expect($$('li', group('added'))).toHaveLength(1)
  expect($$('li', group('changed'))).toHaveLength(1)
  expect($$('li', group('check'))).toHaveLength(1)
  expect($('input[type="checkbox"]', group('check')).checked).toBe(false)
  expect($('details', group('check')).open).toBe(true)
  expect($('details', group('added')).open).toBe(false)
  expect($('details', group('changed')).open).toBe(false)
  expect(group('check').textContent).toContain('cook — laga mat')
  expect(group('check').textContent).toContain("This word wasn't in the file you gave the AI.")
  expect(group('added').textContent).toContain('Thai: (none) → ทำอาหาร | tham aahaan')
  expect($('button.ai-hints-save').textContent).toBe('Save 2 hints')
  expect(isOpen(4)).toBe(true)
})

test('saving sends the ticked hints and moves on to the next part', async () => {
  const { app } = await open()
  await chooseAll()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, [
    { cue: 'food 1', hints: ['a'] },
    { cue: 'food 0', hints: ['y'] },
    { cue: 'cook', hints: ['z'] },
  ]))
  await click($('button.ai-hints-save'))
  expect(app.save).toHaveBeenCalledWith('th', { sharedHints: { th: { 'food 1': ['a'], 'food 0': ['y'] } } })
  expect($('p.ai-hints-progress').textContent).toBe('Thai hints · All categories · 1 of 2 parts saved')
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
  expect(isOpen(2)).toBe(true)
  expect($('.ai-hints-status').textContent).toBe('Saved Thai hints for 2 words on this device. Press Sync to send them to GitHub.')
  expect($$('section.ai-hints-group')).toHaveLength(0)
  const saved = JSON.parse(app.store.getItem('hints-progress')).scopes
  const part = Object.values(saved)[0].parts[0]
  expect(part.status).toBe('saved')
  // The unticked Please check row comes back through "Try those again".
  expect(part.retry).toEqual(['cook'])
})

test('an answer for a part of another category switches step 1 to it', async () => {
  const { app } = await open()
  const category = $('select.ai-hints-category')
  category.value = 'Verbs'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
  await click(buttonNamed('Download file'))
  const answer = answerFor(app, [{ cue: 'cook', hints: ['ทำอาหาร'] }])
  category.value = 'Food'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
  expect(app.saveFile).toHaveBeenCalledTimes(1)
  await checkAnswer(answer)
  expect($('select.ai-hints-category').value).toBe('Verbs')
  expect($('.ai-hints-answer-note').textContent).toBe('This is the answer for part 1.')
  expect($('button.ai-hints-save').textContent).toBe('Save 1 hint')
})

test('without file saving only Copy the text shows', async () => {
  const { app } = await open(makeApp({ saveFile: null, copyText: jest.fn(async () => false) }))
  expect(buttonNamed('Download file').hidden).toBe(true)
  expect(buttonNamed('Copy the text instead')).toBeUndefined()
  await click(buttonNamed('Copy the text'))
  const box = $('textarea.ai-hints-copy-text')
  expect(box.hidden).toBe(false)
  expect(box.value.startsWith('Please add Thai hints by following the instructions in the text below.')).toBe(true)
  expect(box.value).toContain('\n\n')
  expect(app.copyText).toHaveBeenCalledWith(box.value)
  await click(buttonNamed('Copy message'))
  expect(app.copyText).toHaveBeenLastCalledWith($('textarea.ai-hints-message').value)
  expect($('textarea.ai-hints-message').value).toBe('Please add Thai hints by following the instructions in the text below. Reply with a file if you can.')
})

test('Another language… adds a language by name or code, and refuses English', async () => {
  await open()
  const input = $('input.ai-hints-other')
  const set = async value => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); await flush() }
  await set('Bengali')
  const options = () => $$('select.ai-hints-language option').map(o => o.value)
  expect(options()).toContain('bn')
  expect($('select.ai-hints-language').value).toBe('bn')
  await set('bn')
  expect(options().filter(v => v === 'bn')).toHaveLength(1)
  const refusal = 'Choose a language from the list, or type its code, such as bn.'
  await set('English')
  expect($('.ai-hints-status').textContent).toBe(refusal)
  await set('zz-qq-x')
  expect($('.ai-hints-status').textContent).toBe(refusal)
})

test('the window never shows technical words', async () => {
  const { app, dialog } = await open()
  await chooseAll()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, [{ cue: 'food 1', hints: ['a'] }, { cue: 'food 0', hints: ['y'] }, { cue: 'cook', hints: ['z'] }, { cue: 'nope', hints: ['q'] }]))
  const text = $$('*', dialog).filter(node => node.tagName !== 'TEXTAREA' && node.tagName !== 'STYLE')
    .flatMap(node => [...node.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent)).join(' ')
  expect(text).not.toMatch(/\b(cue|cues|scope|snapshot|clash)\b/i)
  expect(text).not.toMatch(/\bJSON\b/)
})

test('a reload resumes at the same part', async () => {
  const app = makeApp()
  const first = await open(app)
  await click(buttonNamed('Download file'))
  await click(buttonNamed('Skip to the next part'))
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
  first.dialog.close()
  await open(app)
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
})

test('an answer with no changes finishes its part', async () => {
  const { app } = await open()
  await chooseAll()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, []))
  expect($('.ai-hints-status').textContent).toBe("The AI didn't change anything in this part.")
  expect(titleOf(2)).toBe('Give part 2 of 2 to your AI')
  expect(isOpen(2)).toBe(true)
  expect(app.save).not.toHaveBeenCalled()
  expect($('p.ai-hints-progress').textContent).toBe('Thai hints · All categories · 1 of 2 parts saved')
})

test('Copy the text instead copies even when files can be saved', async () => {
  const { app } = await open()
  await click(buttonNamed('Copy the text instead'))
  expect(app.copyText).toHaveBeenCalledTimes(1)
  expect(app.copyText.mock.calls[0][0].startsWith('Please add Thai hints by following the instructions in the text below.')).toBe(true)
  expect(app.saveFile).not.toHaveBeenCalled()
})

test('step 2 stays open after a download or a blocked copy', async () => {
  const { app } = await open()
  await click(buttonNamed('Download file'))
  expect(step(2).querySelector('.ai-hints-step-body').hidden).toBe(false)
  expect(step(3).querySelector('.ai-hints-step-body').hidden).toBe(true)
  expect(isOpen(2)).toBe(true)
  app.copyText.mockResolvedValueOnce(false)
  await click(buttonNamed('Copy the text instead'))
  const box = $('textarea.ai-hints-copy-text')
  expect(box.hidden).toBe(false)
  expect(isOpen(2)).toBe(true)
  expect(step(2).querySelector('.ai-hints-step-body').hidden).toBe(false)
})

test('nothing is exported, skipped or checked until the language has loaded', async () => {
  let finish
  const app = makeApp({ prepare: jest.fn(() => new Promise(resolve => { finish = resolve })) })
  const { dialog } = await open(app)
  $('textarea.ai-hints-answer').value = '{}'
  for (const name of ['Download file', 'Skip to the next part', 'Check the answer']) await click(buttonNamed(name))
  expect(app.saveFile).not.toHaveBeenCalled()
  expect(app.store.getItem('hints-progress')).toBeNull()
  expect($('.ai-hints-status').textContent).toBe('')
  expect($('.ai-hints-handover', step(2)).hidden).toBe(true)
  finish()
  await flush()
  await click(buttonNamed('Download file'))
  expect(app.saveFile).toHaveBeenCalledTimes(1)
  expect(dialog.isConnected).toBe(true)
})

test('an answer for another hint language switches to it and keeps the pasted text', async () => {
  const { app } = await open(makeApp({ languages: ['th', 'bn'] }))
  await click(buttonNamed('Download file'))
  const answer = answerFor(app, [{ cue: 'food 1', hints: ['a'] }])
  const language = $('select.ai-hints-language')
  language.value = 'bn'
  language.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
  expect(app.prepare).toHaveBeenLastCalledWith('bn')
  await checkAnswer(answer)
  expect($('select.ai-hints-language').value).toBe('th')
  expect(app.prepare).toHaveBeenLastCalledWith('th')
  expect($('textarea.ai-hints-answer').value).toBe(answer)
  expect($('button.ai-hints-save').textContent).toBe('Save 1 hint')
})

test('a refused answer is not wiped', async () => {
  const { app } = await open()
  const text = JSON.stringify({ cupitor: 'hints', version: 1, language: 'swedish', hintLanguage: 'bn', scope: {}, exportId: 'unknown', cues: [] })
  await checkAnswer(text)
  expect($('.ai-hints-status').textContent).toContain('Bengali hints')
  expect($('textarea.ai-hints-answer').value).toBe(text)
})

test('sentences say "all categories" in lower case when no category is chosen', async () => {
  await open(makeApp({ hintsOf: () => ['x'] }))
  expect($('.ai-hints-note', step(2)).textContent).toBe('Every word in all categories has Thai hints. Choose Check and fix all hints to have the AI look them over.')
  expect($('select.ai-hints-category option').textContent).toBe('All categories')
})

test('the Done text uses singular forms for one word', async () => {
  const { app } = await open(makeApp({ vocabulary: () => ({ Food: ['(cook)|laga mat|'] }), hintsOf: () => [] }))
  const category = $('select.ai-hints-category')
  category.value = 'Food'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, []))
  expect($('.ai-hints-note:not([hidden])', step(2)).textContent).toBe('Done: 0 of 1 word in Food now has Thai hints. 1 still has none.')
  expect($('p.ai-hints-progress').textContent).toBe('Thai hints · Food · 1 of 1 part saved')
  expect(buttonNamed('Try that word again')).toBeDefined()
})

test('each step head shows its number', async () => {
  await open()
  expect([1, 2, 3, 4].map(n => $('.ai-hints-step-number', step(n)).textContent)).toEqual(['1', '2', '3', '4'])
})

test('a language that fails to load shows the error and counts nothing', async () => {
  const app = makeApp({ prepare: jest.fn(async () => { throw new Error('Could not load Thai hints.') }) })
  const { dialog } = await open(app)
  expect($('.ai-hints-status', dialog).textContent).toBe('Could not load Thai hints.')
  expect($('.ai-hints-count', dialog).textContent).toBe('')
  expect($('.ai-hints-split', dialog).textContent).toBe('')
  expect(buttonNamed('Check the answer').disabled).toBe(true)
})

test('rows show forms as learners read them, without markers', async () => {
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {})
  const app = makeApp({ vocabulary: () => ({ Weather: ['(hail)|hagel(sl-pl)|hagelskur|', '(go on)|<*gå an|', '(take care)|ta hand om (ngn)|',
    '(take)|ta (ngt) med sig|', '(parse)|för<*se|', '(odd)|ta (hand|'] }), hintsOf: () => [] })
  await open(app)
  const category = $('select.ai-hints-category')
  category.value = 'Weather'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, [{ cue: 'hail', hints: ['x'] }, { cue: 'go on', hints: ['y'] },
    { cue: 'take care', hints: ['a'] }, { cue: 'take', hints: ['b'] }, { cue: 'parse', hints: ['c'] }, { cue: 'odd', hints: ['d'] }]))
  const titles = $$('.ai-hints-groups .ai-exchange-line').map(node => node.textContent).filter(text => text.includes('—'))
  expect(titles).toEqual(['hail — hagel', 'go on — gå an', 'take care — ta hand om', 'take — ta med sig', 'parse — förse', 'odd — ta hand'])
  expect(alert).not.toHaveBeenCalled()
  alert.mockRestore()
})

test('a reload opens on the last category and choice', async () => {
  const app = makeApp()
  await open(app)
  const category = $('select.ai-hints-category')
  category.value = 'Food'
  category.dispatchEvent(new Event('change', { bubbles: true }))
  await chooseAll()
  await click(buttonNamed('Download file'))
  document.getElementById('aiHintsDialog').close()
  await open(app)
  expect($('select.ai-hints-category').value).toBe('Food')
  expect($('input[name="ai-hints-mode"][value="all"]').checked).toBe(true)
  expect(titleOf(2)).toBe('Give part 1 of 2 to your AI')
})

test("the learner's own part file is not taken for the AI's answer", async () => {
  const { app } = await open()
  await chooseAll()
  await click(buttonNamed('Download file'))
  const file = app.saveFile.mock.calls.at(-1)[0]
  await checkAnswer(file)
  expect($('.ai-hints-status').textContent).toBe("This is the part you gave the AI, not its answer. Paste the AI's answer, or import the file it made.")
  await checkAnswer('Please add Thai hints by following the instructions in the text below.\n\n' + file)
  expect($('.ai-hints-status').textContent).toContain('This is the part you gave the AI')
  expect($('p.ai-hints-progress').textContent).toBe('Thai hints · All categories · 0 of 2 parts saved')
  expect(titleOf(2)).toBe('Give part 1 of 2 to your AI')
})

test('an answer where nothing can be used says so and leaves the part open', async () => {
  const { app } = await open()
  await chooseAll()
  await click(buttonNamed('Download file'))
  await checkAnswer(answerFor(app, [{ cue: 'not a word', hints: ['x'] }]))
  expect($('.ai-hints-status').textContent).toBe("None of the AI's answer could be used. Give the AI this part again.")
  expect($('p.ai-hints-progress').textContent).toBe('Thai hints · All categories · 0 of 2 parts saved')
  expect(titleOf(2)).toBe('Give part 1 of 2 to your AI')
})

test('in the installed app part 2 is not shown, because the copied text already starts with the message', async () => {
  await open(makeApp({ saveFile: null }))
  const parts = $$('.ai-hints-handover li')
  expect(parts.map(li => li.hidden)).toEqual([false, true])
  expect($('.ai-hints-handover').classList.contains('ai-handover-single')).toBe(true)
  await click(buttonNamed('Copy the text'))
  expect(parts.map(li => li.hidden)).toEqual([false, true])
})

test('after a copy part 2 gives way to a note, and a download brings it back', async () => {
  await open()
  const [give, send] = $$('.ai-hints-handover li')
  const note = $('.ai-handover-note', give)
  expect([send.hidden, note.hidden]).toEqual([false, true])
  await click(buttonNamed('Copy the text instead'))
  expect([send.hidden, note.hidden, note.textContent]).toEqual([true, false, 'The message is at the top of the copied text.'])
  await click(buttonNamed('Download file'))
  expect([send.hidden, note.hidden]).toEqual([false, true])
})

test('a blocked copy keeps part 2', async () => {
  await open(makeApp({ copyText: jest.fn(async () => false) }))
  await click(buttonNamed('Copy the text instead'))
  const [, send] = $$('.ai-hints-handover li')
  expect(send.hidden).toBe(false)
})

test('Skip shows only when there is more than one part', async () => {
  await open()
  expect(buttonNamed('Skip to the next part').hidden).toBe(false)
  document.body.innerHTML = ''
  await open(makeApp({ vocabulary: () => ({ Verbs: ['(cook)|laga mat|', '(eat)|ata|'] }) }))
  expect(buttonNamed('Skip to the next part').hidden).toBe(true)
})

describe('hints marked for review', () => {
  const marks = [{ key: 'cook', category: 'Verbs' }, { key: 'food 3', category: 'Food' }, { key: 'food 3', category: 'Other' }, { key: 'gone', category: 'Food' }]
  const listOf = app => JSON.parse(app.store.getItem('review-list')).byHintLanguage.th
  const reviewApp = (list = marks) => {
    const app = makeApp({ reviewKey: 'review-list' })
    app.store.setItem('review-list', JSON.stringify({ version: 1, byHintLanguage: { th: list } }))
    return app
  }
  const chooseReview = async () => {
    const input = $('input[name="ai-hints-mode"][value="review"]')
    input.checked = true
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
  }
  const reviewInput = () => $('input[name="ai-hints-mode"][value="review"]')

  test('the mode is off with a note when nothing is marked', async () => {
    await open(makeApp({ reviewKey: 'review-list' }))
    expect(reviewInput().disabled).toBe(true)
    expect(reviewInput().parentElement.textContent).toBe('Hints marked for review (0)')
    expect($('.ai-hints-review-note').hidden).toBe(false)
    expect($('.ai-hints-review-note').textContent).toBe('Mark lines in Edit vocabulary hints first.')
  })

  test('the count is the marked words still in the vocabulary, and the category does not apply', async () => {
    const { dialog } = await open(reviewApp())
    expect(reviewInput().parentElement.textContent).toBe('Hints marked for review (2)')
    expect($('.ai-hints-review-note').hidden).toBe(true)
    await chooseReview()
    expect($('select.ai-hints-category').disabled).toBe(true)
    expect($('.ai-hints-count', dialog).textContent).toBe('2 words are marked for review, from any category')
    expect($('.ai-hints-progress').textContent).toBe('Thai hints · Marked words · 0 of 1 part saved')
  })

  test('the exported part holds exactly the marked words, each with every category it was marked in', async () => {
    const app = reviewApp()
    await open(app)
    await chooseReview()
    await click(buttonNamed('Download for AI'))
    const file = envelopeOf(app.saveFile.mock.calls[0][0])
    expect(file.scope).toMatchObject({ category: null, cues: 'review' })
    expect(file.cues.map(c => [c.cue, c.categories])).toEqual([['food 3', ['Food', 'Other']], ['cook', ['Verbs']]])
    expect(file.cues.every(c => c.lines.length > 0)).toBe(true)
    expect(app.saveFile.mock.calls[0][1]).toBe('Marked for review - Thai hints 1 of 1.json')
  })

  test('saving takes the part off the list; an unticked word and words outside the vocabulary stay', async () => {
    const app = reviewApp([...marks, { key: 'food 5', category: 'Food' }])
    await open(app)
    await chooseReview()
    await click(buttonNamed('Download for AI'))
    await checkAnswer(answerFor(app, [{ cue: 'food 3', hints: ['a'] }, { cue: 'cook', hints: ['b'] }]))
    const untick = $$('input[type="checkbox"]').find(box => box.closest('li').textContent.includes('cook'))
    untick.checked = false
    untick.dispatchEvent(new Event('change', { bubbles: true }))
    await click($('button.ai-hints-save'))
    expect(app.save).toHaveBeenCalledWith('th', { sharedHints: { th: { 'food 3': ['a'] } } })
    expect(listOf(app).map(e => e.key).sort()).toEqual(['cook', 'gone'])
    expect(reviewInput().parentElement.textContent).toBe('Hints marked for review (1)')
  })

  describe('words the AI finds right', () => {
    const three = [{ key: 'food 1', category: 'Food' }, { key: 'food 2', category: 'Food' }, { key: 'cook', category: 'Verbs' }]
    const start = async () => {
      const app = reviewApp(three)
      await open(app)
      await chooseReview()
      await click(buttonNamed('Download for AI'))
      return app
    }
    const untick = text => {
      const box = $$('input[type="checkbox"]').find(b => b.closest('li').textContent.includes(text))
      box.checked = false
      box.dispatchEvent(new Event('change', { bubbles: true }))
    }

    test('changing one of three marked words takes all three off the list', async () => {
      const app = await start()
      await checkAnswer(answerFor(app, [{ cue: 'cook', hints: ['b'] }]))
      await click($('button.ai-hints-save'))
      expect(app.save).toHaveBeenCalledWith('th', { sharedHints: { th: { cook: ['b'] } } })
      expect(listOf(app)).toBeUndefined()
      expect(reviewInput().parentElement.textContent).toBe('Hints marked for review (0)')
    })

    test('an answer that changes nothing takes every word of the part off the list', async () => {
      const app = await start()
      await checkAnswer(answerFor(app, []))
      expect(app.save).not.toHaveBeenCalled()
      expect(listOf(app)).toBeUndefined()
    })

    test('an unticked word stays marked', async () => {
      const app = await start()
      await checkAnswer(answerFor(app, [{ cue: 'food 1', hints: ['a'] }, { cue: 'cook', hints: ['b'] }]))
      untick('cook')
      await click($('button.ai-hints-save'))
      expect(listOf(app).map(e => e.key)).toEqual(['cook'])
    })

    test('a word the app could not use stays marked', async () => {
      const app = await start()
      await checkAnswer(answerFor(app, [{ cue: 'food 1', hints: ['a|b'] }, { cue: 'cook', hints: ['b'] }]))
      await click($('button.ai-hints-save'))
      expect(listOf(app).map(e => e.key)).toEqual(['food 1'])
    })

    test('an answer not matched to a part only clears its ticked rows', async () => {
      const app = await start()
      const env = envelopeOf(app.saveFile.mock.calls.at(-1)[0])
      await checkAnswer(JSON.stringify({ cupitor: 'hints', version: 1, language: 'swedish', hintLanguage: 'th', scope: env.scope, exportId: 'unknown', cues: [{ cue: 'cook', hints: ['b'] }] }))
      await click($('button.ai-hints-save'))
      expect(listOf(app).map(e => e.key)).toEqual(['food 1', 'food 2'])
    })
  })

  test('progress follows the list: marking more words starts the parts again', async () => {
    const app = reviewApp()
    await open(app)
    await chooseReview()
    await click(buttonNamed('Download for AI'))
    expect($('p.ai-hints-progress').textContent).toBe('Thai hints · Marked words · 0 of 1 part saved')
    document.getElementById('aiHintsDialog').close()
    app.store.setItem('review-list', JSON.stringify({ version: 1, byHintLanguage: { th: [...marks, { key: 'food 7', category: 'Food' }] } }))
    await open(app)
    expect($('p.ai-hints-split').textContent).toBe('The AI gets them in 1 part of up to 150 words.')
    expect(titleOf(2)).toBe('Give part 1 of 1 to your AI')
    expect(isOpen(2)).toBe(false)
  })

  test('the window falls back to filling in hints when the remembered review mode has no words', async () => {
    const app = makeApp({ reviewKey: 'review-list' })
    app.store.setItem('hints-progress', JSON.stringify({ version: 1, size: 150, scopes: {}, last: { category: '', mode: 'review' } }))
    await open(app)
    expect($('input[name="ai-hints-mode"][value="missing"]').checked).toBe(true)
  })
})
