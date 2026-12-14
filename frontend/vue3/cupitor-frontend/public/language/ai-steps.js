// The frame shared by the four-step AI windows (Ask AI to write hints, Edit
// with AI for word maps, and Update in Ask AI to write vocabulary, whose
// steps sit inside another dialog): numbered steps with one open at a time, a status
// line, a progress line, the hand-over and answer rows, and the review
// groups. Every part carries `ai-steps-<part>` for styling and
// `<prefix>-<part>` for the window's own tests and rules.
import { MAX_EXCHANGE_CHARS } from './ai-exchange.js'
import { readFileText } from './ask-ai.js'

export const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`

export function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

export function button(text, className) {
  const node = element('button', text, `lang-tool-btn ${className}`)
  node.type = 'button'
  return node
}

export function field(label, control) {
  const node = element('label', '', 'ai-exchange-field')
  node.append(element('span', label), control)
  return node
}

export function option(value, text) {
  const node = element('option', text)
  node.value = value
  return node
}

const part = (prefix, name) => `ai-steps-${name} ${prefix}-${name}`

export function stepsWindow({ id, prefix, heading: headingText, titles }) {
  const dialog = element('dialog', '', `ai-exchange ai-steps ${prefix}`)
  dialog.id = id
  const titleId = `${id}Title`
  dialog.setAttribute('aria-labelledby', titleId)
  dialog.addEventListener('close', () => dialog.remove())

  const header = element('div', '', 'ai-exchange-header')
  const heading = element('h2', headingText)
  heading.id = titleId
  const closeButton = element('button', '✕', 'ai-exchange-close')
  closeButton.type = 'button'
  closeButton.setAttribute('aria-label', 'Close')
  closeButton.addEventListener('click', () => dialog.close())
  header.append(heading, closeButton)

  const { nodes, ...sections } = stepSections({ dialog, prefix, titles })
  dialog.append(header, ...nodes)
  return { dialog, heading, ...sections }
}

// The steps, status and progress lines on their own, for a dialog that has
// other content too. `nodes` go wherever the caller puts them; busy covers
// the whole dialog, and Escape can't close it while busy.
export function stepSections({ dialog, prefix, titles }) {
  let busy = false
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })

  // One step's body is open at a time.
  const steps = titles.map((text, i) => {
    const section = element('section', '', part(prefix, 'step'))
    section.dataset.step = String(i + 1)
    const head = button('', part(prefix, 'step-head'))
    const number = element('span', String(i + 1), part(prefix, 'step-number'))
    const title = element('span', text, part(prefix, 'step-title'))
    const summary = element('span', '', part(prefix, 'step-summary'))
    head.append(number, title, summary)
    const body = element('div', '', part(prefix, 'step-body'))
    section.append(head, body)
    head.addEventListener('click', () => openStep(i + 1))
    return { section, head, title, summary, body }
  })
  function openStep(n) {
    steps.forEach((step, i) => {
      step.head.setAttribute('aria-expanded', String(i + 1 === n))
      step.body.hidden = i + 1 !== n
    })
  }

  const status = element('p', '', `ai-exchange-status ${part(prefix, 'status')}`)
  status.setAttribute('role', 'status')
  const progressLine = element('p', '', part(prefix, 'progress'))
  const setStatus = text => { status.textContent = text || '' }

  // While busy, nothing else can be pressed and Escape is ignored.
  function setBusy(value) {
    busy = value
    if (value) dialog.dataset.busy = 'true'
    else delete dialog.dataset.busy
    for (const node of dialog.querySelectorAll('button, select, input')) {
      if (value) {
        node.dataset.wasDisabled = node.disabled ? '1' : ''
        node.disabled = true
      } else if (node.dataset.wasDisabled !== undefined) {
        node.disabled = node.dataset.wasDisabled === '1'
        delete node.dataset.wasDisabled
      }
    }
  }

  const nodes = [...steps.map(step => step.section), status, progressLine]
  return { nodes, steps, openStep, status, setStatus, progressLine, setBusy, isBusy: () => busy }
}

// The hand-over: part 1 gives the AI the file, part 2 is the message to send
// with it, then Skip. Where files can't be saved (the installed app's web
// view) copying is the only way: the copied text already starts with the
// message, so part 1 is the only step. Where files can be saved, a successful
// copy also hides part 2. Hiding `box` hides everything.
//   reset()        part 2 back as the start shows it, copy box and note hidden
//   copied(ok)     after a copy: on success part 2 gives way to the note
//   setSingleFile  part 1 says "file" instead of "part"
export function handOverControls({ prefix, canSave }) {
  const download = button('Download file', `${part(prefix, 'download')} ai-handover-primary`)
  download.hidden = !canSave
  const copy = button(canSave ? 'Copy the text instead' : 'Copy the text', part(prefix, 'copy'))
  copy.classList.add(canSave ? 'ai-handover-link' : 'ai-handover-primary')
  const copyBox = element('textarea', '', part(prefix, 'copy-text'))
  copyBox.readOnly = true
  copyBox.hidden = true
  copyBox.setAttribute('aria-label', 'Text to copy for your AI tool')
  const row = element('div', '', 'ai-exchange-copy-row')
  row.append(download)
  if (canSave) row.append(element('span', 'or', 'ai-handover-or'))
  row.append(copy)
  const copiedNote = element('p', 'The message is at the top of the copied text.', 'ai-handover-note')
  copiedNote.hidden = true

  const messageBox = element('textarea', '', part(prefix, 'message'))
  messageBox.readOnly = true
  messageBox.rows = 3
  messageBox.setAttribute('aria-label', 'Message for your AI chat')
  const message = button('Copy message', part(prefix, 'copy-message'))
  const skip = button('Skip to the next part', `${part(prefix, 'skip')} ai-handover-skip`)

  const giveHeading = element('h4', 'Give the AI this part', 'ai-handover-heading')
  const give = element('li', '', 'ai-handover-part')
  give.append(giveHeading, row, copiedNote, copyBox)
  const send = element('li', '', 'ai-handover-part')
  send.append(element('h4', 'Send it with this message', 'ai-handover-heading'), messageBox, message)
  send.hidden = !canSave
  const parts = element('ol', '', 'ai-handover-parts')
  parts.append(give, send)
  const box = element('div', '', `ai-handover ${part(prefix, 'handover')}`)
  if (!canSave) box.classList.add('ai-handover-single')
  box.append(parts, skip)

  const reset = () => {
    copyBox.hidden = true
    copiedNote.hidden = true
    send.hidden = !canSave
  }
  const copied = ok => {
    if (!canSave) return
    send.hidden = !!ok
    copiedNote.hidden = !ok
  }
  const setSingleFile = single => { giveHeading.textContent = single ? 'Give the AI this file' : 'Give the AI this part' }
  return { box, row, download, copy, message, skip, messageBox, copyBox, reset, copied, setSingleFile }
}

// The AI's answer, pasted or imported from its file.
export function answerControls({ prefix, setStatus, onCheck }) {
  const fileInput = element('input', '', part(prefix, 'file'))
  fileInput.type = 'file'
  fileInput.accept = '.json,application/json,text/plain'
  fileInput.hidden = true
  const fileButton = button('Import file…', part(prefix, 'import'))
  const answerBox = element('textarea', '', part(prefix, 'answer'))
  answerBox.spellcheck = false
  answerBox.setAttribute('aria-label', "The AI's answer")
  const checkButton = button('Check the answer', part(prefix, 'check'))
  const row = element('div', '', 'ai-exchange-copy-row')
  row.append(fileButton, checkButton)
  const note = element('p', '', part(prefix, 'answer-note'))
  checkButton.addEventListener('click', () => onCheck())
  fileButton.addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', async () => {
    const [file] = fileInput.files || []
    if (!file) return
    if (file.size > MAX_EXCHANGE_CHARS) {
      setStatus('The file is too big (over 2 MB).')
    } else {
      try {
        answerBox.value = await readFileText(file)
        await onCheck()
      } catch (error) {
        setStatus(error.message)
      }
    }
    fileInput.value = ''
  })
  return { fileInput, fileButton, answerBox, checkButton, row, note }
}

// The answer in groups, each with Tick all and Untick all. `groups` is
// [[group, title, hint, starts open]]; rows in "unusable" can't be ticked.
// `onTick(entry)` runs after each change, so a window can tick or untick
// related rows; the boxes then follow the entries.
export function reviewGroups({ box, prefix, groups, entries, rowBody, onTick }) {
  box.replaceChildren()
  const boxes = []
  const refresh = () => { for (const [input, entry] of boxes) input.checked = !!entry.ticked }
  for (const [group, title, hint, startOpen] of groups) {
    const rows = entries.filter(entry => entry.group === group)
    if (!rows.length) continue
    const section = element('section', '', part(prefix, 'group'))
    section.dataset.group = group
    const details = element('details')
    details.open = startOpen
    details.append(element('summary', `${title} (${rows.length})`))
    if (hint) details.append(element('p', hint, 'ai-exchange-note'))
    const list = element('ul')
    const own = []
    for (const entry of rows) {
      const item = element('li', '', 'ai-exchange-item')
      if (group === 'unusable') item.append(rowBody(entry))
      else {
        const input = element('input')
        input.type = 'checkbox'
        input.checked = !!entry.ticked
        input.addEventListener('change', () => {
          entry.ticked = input.checked
          onTick(entry)
          refresh()
        })
        own.push([input, entry])
        const pick = element('label', '', 'ai-exchange-pick')
        pick.append(input, rowBody(entry))
        item.append(pick)
      }
      list.append(item)
    }
    if (own.length) {
      const row = element('div', '', part(prefix, 'tick-row'))
      for (const [label, value] of [['Tick all', true], ['Untick all', false]]) {
        const all = button(label, part(prefix, 'tick'))
        all.addEventListener('click', () => {
          for (const [, entry] of own) {
            entry.ticked = value
            onTick(entry)
          }
          refresh()
        })
        row.append(all)
      }
      details.append(row)
      boxes.push(...own)
    }
    details.append(list)
    section.append(details)
    box.append(section)
  }
  return { refresh }
}
