// One "✨ AI" button that opens a small menu of what AI can do here, each
// choice with a one-line description. Used where several AI actions would
// otherwise sit side by side as look-alike icons.
//
// `items`: [{ id, label, description, onSelect }]. Keys: Enter, Space or the
// arrows open it; the arrows, Home and End move; Escape, Tab, a pick or a
// press outside close it.
export function aiMenu({ id, items, label = 'AI', className = '' }) {
  const wrap = document.createElement('div')
  wrap.className = `ai-menu ${className}`.trim()
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.id = id
  toggle.className = 'lang-tool-btn ai-menu-btn'
  toggle.setAttribute('aria-haspopup', 'menu')
  toggle.setAttribute('aria-expanded', 'false')
  const spark = document.createElement('span')
  spark.textContent = '✨'
  spark.setAttribute('aria-hidden', 'true')
  toggle.append(spark, ` ${label}`)
  const list = document.createElement('div')
  list.className = 'ai-menu-list'
  list.id = `${id}List`
  list.setAttribute('role', 'menu')
  list.setAttribute('aria-label', 'AI')
  list.hidden = true
  toggle.setAttribute('aria-controls', list.id)
  const entries = items.map(({ id: itemId, label: text, description, onSelect }) => {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'ai-menu-item'
    item.setAttribute('role', 'menuitem')
    item.tabIndex = -1
    if (itemId) item.id = itemId
    const title = document.createElement('span')
    title.className = 'ai-menu-title'
    title.textContent = text
    const hint = document.createElement('span')
    hint.className = 'ai-menu-desc'
    hint.textContent = description
    item.append(title, hint)
    item.addEventListener('click', () => { close(); onSelect() })
    list.append(item)
    return item
  })
  wrap.append(toggle, list)

  const isOpen = () => !list.hidden
  // Fixed under the button, kept inside the screen.
  function place() {
    const room = document.documentElement.clientWidth
    const width = Math.min(352, room - 16)
    const box = toggle.getBoundingClientRect()
    list.style.width = `${width}px`
    list.style.left = `${Math.max(8, Math.min(box.left, room - width - 8))}px`
    list.style.top = `${box.bottom + 4}px`
  }
  function open(last = false) {
    list.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    place()
    ;(last ? entries[entries.length - 1] : entries[0]).focus()
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
  }
  function close(refocus = false) {
    if (!isOpen()) return
    list.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('resize', close)
    if (refocus === true) toggle.focus()
  }
  function outside(event) { if (!wrap.contains(event.target)) close() }

  toggle.addEventListener('click', () => (isOpen() ? close() : open()))
  toggle.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); open() }
    else if (event.key === 'ArrowUp') { event.preventDefault(); open(true) }
  })
  list.addEventListener('keydown', event => {
    const at = entries.indexOf(document.activeElement)
    const go = index => { event.preventDefault(); entries[(index + entries.length) % entries.length].focus() }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(entries.length - 1)
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) }
    else if (event.key === 'Tab') close()
  })
  return wrap
}
