import { isSearchable, letterExactMatcher, makeSearchable } from './searchable-select.js'

const jquery = require('jquery')
const loadSelect2 = require('../vendor/select2.min.js')

function selectWith(names, parent = document.body) {
  const select = document.createElement('select')
  for (const name of names) {
    const option = document.createElement('option')
    option.value = option.textContent = name
    select.append(option)
  }
  parent.append(select)
  return select
}
const shown = select => select.nextElementSibling.querySelector('.select2-selection__rendered').textContent
// Choosing in select2's list the way a click does.
function choose(select, value) {
  const $ = window.jQuery
  $(select).select2('open')
  const option = [...document.querySelectorAll('.select2-results__option')].find(node => node.textContent === value)
  $(option).trigger('mouseup')
}

beforeEach(() => {
  document.body.innerHTML = ''
  window.jQuery = window.$ = jquery
  loadSelect2(window, jquery)
})

test('given no select2 on the page, then the select is left as it is', () => {
  delete window.jQuery
  const select = selectWith(['Food', 'Verbs'])
  expect(makeSearchable(select)).toBe(false)
  expect(isSearchable(select)).toBe(false)
})

test('given a growing list, then it gets a search box and keeps its value', () => {
  const select = selectWith(['Food', 'Verbs'])
  select.value = 'Verbs'
  expect(makeSearchable(select)).toBe(true)
  expect(isSearchable(select)).toBe(true)
  expect(select.classList.contains('select2-hidden-accessible')).toBe(true)
  expect(shown(select)).toBe('Verbs')
  expect(makeSearchable(select)).toBe(true)
  expect(document.querySelectorAll('.select2-container').length).toBe(1)
})

test('given a plain change listener, when the learner chooses in the list, then it hears one change', () => {
  const select = selectWith(['Food', 'Verbs', 'Travel'])
  makeSearchable(select)
  const heard = []
  select.addEventListener('change', () => heard.push(select.value))
  choose(select, 'Travel')
  expect(heard).toEqual(['Travel'])
})

test('given a jQuery change handler, when the learner chooses, then it runs once, not twice', () => {
  const select = selectWith(['Food', 'Verbs'])
  makeSearchable(select)
  const heard = []
  window.jQuery(select).on('change', () => heard.push(select.value))
  choose(select, 'Verbs')
  expect(heard).toEqual(['Verbs'])
})

test('given an onchange handler, when the learner chooses, then it runs once, and plain listeners hear it too', () => {
  const select = selectWith(['Food', 'Verbs'])
  makeSearchable(select)
  const heard = []
  select.onchange = () => heard.push('onchange')
  select.addEventListener('change', () => heard.push('listener'))
  choose(select, 'Verbs')
  expect(heard.sort()).toEqual(['listener', 'onchange'])
  expect(select.onchange).not.toBeNull()
})

test('given a jQuery handler delegated from the page, when the learner chooses, then it runs once', () => {
  const select = selectWith(['Food', 'Verbs'])
  select.className = 'pick'
  makeSearchable(select)
  const heard = []
  window.jQuery(document).on('change', 'select.pick', () => heard.push(select.value))
  choose(select, 'Verbs')
  window.jQuery(document).off('change')
  expect(heard).toEqual(['Verbs'])
})

test('given code sets the value, then the box shows it, without a change event', () => {
  const select = selectWith(['Food', 'Verbs', 'Travel'])
  makeSearchable(select)
  const heard = []
  select.addEventListener('change', () => heard.push(select.value))
  select.value = 'Travel'
  expect(shown(select)).toBe('Travel')
  select.selectedIndex = 1
  expect(shown(select)).toBe('Verbs')
  window.jQuery(select).val('Food')
  expect(shown(select)).toBe('Food')
  expect(select.value).toBe('Food')
  expect(heard).toEqual([])
})

test('given an onchange that sets the value back, when code sets the value, then onchange does not run and nothing loops', () => {
  const host = document.createElement('div')
  document.body.append(host)
  const select = selectWith(['Food', 'Verbs', 'Travel'], host)
  makeSearchable(select)
  const calls = { select: 0, host: 0 }
  // The word map picker does this when it cannot switch maps.
  select.onchange = () => { calls.select++; select.value = 'Food' }
  host.onchange = () => { calls.host++ }
  select.value = 'Travel'
  window.jQuery(select).val('Verbs')
  expect(calls).toEqual({ select: 0, host: 0 })
  expect(shown(select)).toBe('Verbs')
  // A choice in the list still reaches it, once.
  choose(select, 'Travel')
  expect(calls.select).toBe(1)
  expect(shown(select)).toBe('Food')
})

test('given many searchable selects, then setting a value still refreshes each once', () => {
  const selects = [selectWith(['a', 'b']), selectWith(['c', 'd']), selectWith(['e', 'f'])]
  selects.forEach(select => makeSearchable(select))
  const refreshes = []
  window.jQuery(selects[2]).on('change.select2', () => refreshes.push(selects[2].value))
  selects[2].value = 'f'
  window.jQuery(selects[2]).val('e')
  expect(refreshes).toEqual(['f', 'e'])
})

test('given the options are replaced, then the box follows the new list', async () => {
  const select = selectWith(['Food', 'Verbs'])
  makeSearchable(select)
  select.replaceChildren(...['Animals', 'Weather'].map(name => new Option(name, name)))
  select.value = 'Weather'
  expect(shown(select)).toBe('Weather')
})

test('given a native dialog, then the list opens inside it', () => {
  const dialog = document.createElement('dialog')
  document.body.append(dialog)
  const select = selectWith(['Food', 'Verbs'], dialog)
  makeSearchable(select)
  window.jQuery(select).select2('open')
  expect(dialog.querySelector('.select2-dropdown')).not.toBeNull()
})

test('given the select sits inside its label, when the learner clicks the label or the box, then the search box opens and the hidden select is left alone', () => {
  const label = document.createElement('label')
  label.append('Destination folder')
  document.body.append(label)
  const select = selectWith(['Food', 'Verbs'], label)
  makeSearchable(select)
  const reached = []
  for (const type of ['click', 'focus']) select.addEventListener(type, () => reached.push(type))
  const box = select.nextElementSibling.querySelector('.select2-selection')
  const clickOn = node => node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

  expect(clickOn(box)).toBe(false)
  expect(clickOn(label)).toBe(false)
  expect(reached).toEqual([])
  expect(window.jQuery(select).data('select2').isOpen()).toBe(true)
})

test('given a disabled searchable select, when the learner clicks its label, then nothing opens', () => {
  const label = document.createElement('label')
  label.append('Category')
  document.body.append(label)
  const select = selectWith(['Food', 'Verbs'], label)
  makeSearchable(select)
  select.disabled = true
  label.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  expect(window.jQuery(select).data('select2').isOpen()).toBe(false)
})

test('given code hides or shows the select, then the search box follows', async () => {
  const select = selectWith(['1', '5'])
  select.style.display = 'none'
  makeSearchable(select)
  const box = select.nextElementSibling
  expect(box.style.display).toBe('none')
  window.jQuery(select).show()
  await Promise.resolve()
  expect(box.style.display).toBe('')
  select.hidden = true
  await Promise.resolve()
  expect(box.style.display).toBe('none')
})

test('searching keeps ä apart from a, and looks inside option groups', () => {
  const term = { term: 'ä' }
  expect(letterExactMatcher(term, { text: 'Äta och dricka' })).not.toBeNull()
  expect(letterExactMatcher(term, { text: 'Laga mat' })).toBeNull()
  expect(letterExactMatcher({ term: '' }, { text: 'x' })).toEqual({ text: 'x' })
  const group = { text: 'Folder', children: [{ text: 'Mat' }, { text: 'Hälsa' }] }
  expect(letterExactMatcher(term, group)).toEqual({ text: 'Folder', children: [{ text: 'Hälsa' }] })
  expect(letterExactMatcher({ term: 'zz' }, group)).toBeNull()
})
