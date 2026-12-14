import { answerControls, button, handOverControls, plural, reviewGroups, stepSections, stepsWindow } from './ai-steps.js'

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
async function until(check) {
  for (let i = 0; i < 50 && !check(); i++) await flush()
}

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

function frame() {
  const w = stepsWindow({ id: 'stepsTest', prefix: 'p', heading: 'Heading', titles: ['A', 'B', 'C', 'D'] })
  document.body.append(w.dialog)
  return w
}

test('one step is open at a time and the heads say which', () => {
  const w = frame()
  w.openStep(2)
  expect(w.steps.map(step => step.body.hidden)).toEqual([true, false, true, true])
  const heads = [...w.dialog.querySelectorAll('.ai-steps-step-head.p-step-head')]
  expect(heads.map(head => head.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false', 'false'])
  heads[3].click()
  expect(w.steps.map(step => step.body.hidden)).toEqual([true, true, true, false])
  expect([...w.dialog.querySelectorAll('.p-step-title')].map(node => node.textContent)).toEqual(['A', 'B', 'C', 'D'])
  expect([...w.dialog.querySelectorAll('.ai-steps-step-number')].map(node => node.textContent)).toEqual(['1', '2', '3', '4'])
  expect(w.heading.textContent).toBe('Heading')
  expect([...w.dialog.classList]).toEqual(['ai-exchange', 'ai-steps', 'p'])
})

test('the status line reads what it is given, and nothing when given nothing', () => {
  const w = frame()
  w.setStatus('Saved.')
  expect(w.dialog.querySelector('.ai-steps-status.p-status').textContent).toBe('Saved.')
  w.setStatus()
  expect(w.status.textContent).toBe('')
  expect(w.progressLine.classList.contains('p-progress')).toBe(true)
})

test('busy disables every control and restores only what was enabled', () => {
  const w = frame()
  const on = button('On', 'x')
  const off = button('Off', 'y')
  off.disabled = true
  w.steps[0].body.append(on, off)
  w.setBusy(true)
  expect([on.disabled, off.disabled, w.isBusy()]).toEqual([true, true, true])
  w.setBusy(false)
  expect([on.disabled, off.disabled, w.isBusy()]).toEqual([false, true, false])
})

test('Escape is ignored while busy, and closing removes the window', () => {
  const w = frame()
  w.dialog.showModal()
  const cancelled = () => {
    const event = new Event('cancel', { cancelable: true })
    w.dialog.dispatchEvent(event)
    return event.defaultPrevented
  }
  w.setBusy(true)
  expect(cancelled()).toBe(true)
  w.setBusy(false)
  expect(cancelled()).toBe(false)
  w.dialog.querySelector('button[aria-label="Close"]').click()
  expect(document.getElementById('stepsTest')).toBeNull()
})

test('the hand-over has two numbered parts then Skip, and copying becomes the main button where files cannot be saved', () => {
  const saving = handOverControls({ prefix: 'p', canSave: true })
  expect([saving.download.hidden, saving.download.textContent, saving.copy.textContent]).toEqual([false, 'Download file', 'Copy the text instead'])
  expect(saving.row.textContent).toBe('Download fileorCopy the text instead')
  const copying = handOverControls({ prefix: 'p', canSave: false })
  expect([copying.download.hidden, copying.copy.textContent]).toEqual([true, 'Copy the text'])
  expect(copying.row.textContent).not.toContain('or')
  expect([copying.copyBox.readOnly, copying.copyBox.hidden, copying.messageBox.readOnly]).toEqual([true, true, true])
  expect(copying.copyBox.classList.contains('p-copy-text')).toBe(true)
  const [give, send] = copying.box.querySelectorAll('ol > li')
  expect([...give.children]).toEqual([give.firstChild, copying.row, give.querySelector('.ai-handover-note'), copying.copyBox])
  expect([give.firstChild.tagName, give.firstChild.textContent]).toEqual(['H4', 'Give the AI this part'])
  copying.setSingleFile(true)
  expect(give.firstChild.textContent).toBe('Give the AI this file')
  expect(send.hidden).toBe(true)
  const savingSend = saving.box.querySelectorAll('ol > li')[1]
  expect(savingSend.hidden).toBe(false)
  saving.copied(true)
  expect(savingSend.hidden).toBe(true)
  saving.reset()
  expect(savingSend.hidden).toBe(false)
  expect([...send.children].slice(1)).toEqual([copying.messageBox, copying.message])
  expect([send.firstChild.tagName, send.firstChild.textContent]).toEqual(['H4', 'Send it with this message'])
  expect(copying.box.lastElementChild).toBe(copying.skip)
})

test('groups draw in order, skip empty ones, and keep boxes in step with entries', () => {
  const entries = [
    { group: 'a', name: 'one', ticked: true },
    { group: 'c', name: 'two', ticked: false },
    { group: 'c', name: 'three', ticked: false },
    { group: 'unusable', name: 'four', ticked: false },
  ]
  // Unticking "one" also unticks "two", as a window's own rules might.
  const onTick = jest.fn(entry => { if (entry.name === 'one' && !entry.ticked) entries[1].ticked = false })
  const box = document.createElement('div')
  const view = reviewGroups({
    box, prefix: 'p', entries, onTick,
    groups: [['a', 'A', '', false], ['b', 'B', '', true], ['c', 'C', 'Look here.', true], ['unusable', 'U', '', false]],
    rowBody: entry => document.createTextNode(entry.name),
  })
  expect([...box.querySelectorAll('section')].map(section => section.dataset.group)).toEqual(['a', 'c', 'unusable'])
  expect([...box.querySelectorAll('summary')].map(node => node.textContent)).toEqual(['A (1)', 'C (2)', 'U (1)'])
  expect(box.querySelector('[data-group="c"] details').open).toBe(true)
  expect(box.querySelector('[data-group="c"] .ai-exchange-note').textContent).toBe('Look here.')
  expect(box.querySelector('[data-group="unusable"] input')).toBeNull()
  expect(box.querySelector('[data-group="unusable"] .p-tick-row')).toBeNull()

  const boxOf = name => [...box.querySelectorAll('li')].find(item => item.textContent === name).querySelector('input')
  const tickAll = [...box.querySelectorAll('[data-group="c"] .p-tick')].find(node => node.textContent === 'Tick all')
  tickAll.click()
  expect(onTick).toHaveBeenCalledTimes(2)
  expect([entries[1].ticked, entries[2].ticked, boxOf('two').checked]).toEqual([true, true, true])

  boxOf('one').checked = false
  boxOf('one').dispatchEvent(new Event('change'))
  expect([entries[0].ticked, entries[1].ticked]).toEqual([false, false])
  expect(boxOf('two').checked).toBe(false)

  entries[2].ticked = false
  view.refresh()
  expect(boxOf('three').checked).toBe(false)
})

test('a file over 2 MB is refused, and a readable file is put in the box and checked', async () => {
  const setStatus = jest.fn()
  const onCheck = jest.fn(async () => {})
  const controls = answerControls({ prefix: 'p', setStatus, onCheck })
  document.body.append(controls.fileInput, controls.answerBox, controls.row)
  const choose = file => {
    Object.defineProperty(controls.fileInput, 'files', { configurable: true, value: [file] })
    controls.fileInput.dispatchEvent(new Event('change'))
  }
  choose({ size: 2000001, name: 'big.json' })
  await until(() => setStatus.mock.calls.length)
  expect(setStatus).toHaveBeenCalledWith('The file is too big (over 2 MB).')
  expect(onCheck).not.toHaveBeenCalled()

  choose(new File(['{"answer":1}'], 'answer.json'))
  await until(() => onCheck.mock.calls.length)
  expect(controls.answerBox.value).toBe('{"answer":1}')
  expect(onCheck).toHaveBeenCalledTimes(1)
  controls.checkButton.click()
  expect(onCheck).toHaveBeenCalledTimes(2)
})

test('plural picks the word for the count', () => {
  expect([plural(1, 'word', 'words'), plural(0, 'word', 'words'), plural(2, 'word', 'words')]).toEqual(['1 word', '0 words', '2 words'])
})

test('steps can live inside another dialog, which then ignores Escape while busy', () => {
  const dialog = document.createElement('dialog')
  const toggle = document.createElement('button')
  dialog.append(toggle)
  const s = stepSections({ dialog, prefix: 'q', titles: ['A', 'B', 'C', 'D'] })
  const box = document.createElement('div')
  box.append(...s.nodes)
  dialog.append(box)
  s.openStep(3)
  expect(s.steps.map(step => step.body.hidden)).toEqual([true, true, false, true])
  expect(box.querySelector('[data-step="3"] .q-step-head.ai-steps-step-head').getAttribute('aria-expanded')).toBe('true')
  s.setBusy(true)
  expect(toggle.disabled).toBe(true)
  expect(s.isBusy()).toBe(true)
  const cancel = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true)
  s.setBusy(false)
  expect(toggle.disabled).toBe(false)
  const later = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(later)
  expect(later.defaultPrevented).toBe(false)
})
