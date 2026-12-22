import { aiMenu } from './ai-menu.js'

function mountMenu() {
  document.body.innerHTML = ''
  const picked = []
  const menu = aiMenu({ id: 'm', items: ['a', 'b', 'c'].map(key => ({ id: 'item-' + key, label: key.toUpperCase(), description: 'About ' + key, onSelect: () => picked.push(key) })) })
  document.body.append(menu)
  return { menu, picked, button: menu.querySelector('#m'), list: menu.querySelector('#mList'), items: [...menu.querySelectorAll('[role=menuitem]')] }
}
const key = (node, name) => node.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

test('a labelled button opens a menu of labelled choices and says so to assistive tech', () => {
  const { button, list, items } = mountMenu()
  expect(button.textContent.trim()).toBe('✨ AI')
  expect([button.getAttribute('aria-haspopup'), button.getAttribute('aria-expanded'), button.getAttribute('aria-controls')]).toEqual(['menu', 'false', 'mList'])
  expect(list.hidden).toBe(true)
  expect(list.getAttribute('role')).toBe('menu')
  button.click()
  expect(list.hidden).toBe(false)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement).toBe(items[0])
  expect(items.map(item => item.textContent)).toEqual(['AAbout a', 'BAbout b', 'CAbout c'])
})

test('the arrows, Home and End move between choices, and wrap', () => {
  const { button, list, items } = mountMenu()
  button.click()
  key(list, 'ArrowDown'); expect(document.activeElement).toBe(items[1])
  key(list, 'End'); expect(document.activeElement).toBe(items[2])
  key(list, 'ArrowDown'); expect(document.activeElement).toBe(items[0])
  key(list, 'ArrowUp'); expect(document.activeElement).toBe(items[2])
  key(list, 'Home'); expect(document.activeElement).toBe(items[0])
})

test('the arrows open it from the button, starting at the first or the last choice', () => {
  const { button, items } = mountMenu()
  key(button, 'ArrowUp')
  expect(document.activeElement).toBe(items[2])
  key(items[2].parentElement, 'Escape')
  key(button, 'ArrowDown')
  expect(document.activeElement).toBe(items[0])
})

test('Escape, Tab and a press outside close it; Escape returns to the button', () => {
  const { button, list } = mountMenu()
  button.click(); key(list, 'Escape')
  expect(list.hidden).toBe(true)
  expect(document.activeElement).toBe(button)
  button.click(); key(list, 'Tab')
  expect(list.hidden).toBe(true)
  button.click()
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(list.hidden).toBe(true)
  expect(button.getAttribute('aria-expanded')).toBe('false')
  button.click(); list.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(list.hidden).toBe(false)
})

test('a pick closes the menu and runs its action once; the button toggles it', () => {
  const { button, list, items, picked } = mountMenu()
  button.click(); items[1].click()
  expect(picked).toEqual(['b'])
  expect(list.hidden).toBe(true)
  button.click(); button.click()
  expect(list.hidden).toBe(true)
})
