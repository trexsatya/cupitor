// The AI exchange dialog: copy content for an AI tool, paste the AI's reply,
// review the proposed changes and apply the ticked ones. Each content type
// plugs in as a provider; the dialog itself knows nothing about playlists.
//
// Provider: { type, label, scopes() → [{ value, label }], newScope?() → name|null,
//   copy(scope) → text, review(scope, text) → { review, warnings },
//   apply(scope, entries) → status message, describe?(value) → text }

const DIALOG_ID = 'aiExchangeDialog'
const SNAPSHOT_NOTICE = 'Compared with what is in the app now. Check changed items: edits made after copying could be undone.'
const SECTIONS = [
  ['added', 'Added', ''],
  ['changed', 'Changed', ''],
  ['removed', 'Removed', 'These are missing from the reply. Tick the ones to remove.'],
  ['invalid', 'Not usable', "These can't be applied."],
]

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function button(text, className) {
  const node = element('button', text, `lang-tool-btn ${className}`)
  node.type = 'button'
  return node
}

function option(value, text) {
  const node = element('option', text)
  node.value = value
  return node
}

const textOf = value => (value == null ? '' : String(value).trim())
const joinParts = (...parts) => parts.map(textOf).filter(Boolean).join(' — ')

// A readable one-line summary for items whose provider has no describe().
export function describeValue(value) {
  if (value == null) return ''
  if (typeof value !== 'object') return String(value)
  const text = value.type === 'clip' ? joinParts(value.phrase, value.translation)
    : 'source' in value || 'target' in value ? joinParts(value.source, value.target)
      : JSON.stringify(value)
  return value.enabled === false ? `${text} (turned off)` : text
}

const changeCount = entries => entries.filter(entry => entry.ticked && entry.kind !== 'invalid').length

export function openAiExchangeDialog({ providers, type, scope, copyText }) {
  let dialog = document.getElementById(DIALOG_ID)
  if (!dialog) {
    dialog = element('dialog', '', 'ai-exchange')
    dialog.id = DIALOG_ID
    dialog.setAttribute('aria-labelledby', 'aiExchangeTitle')
    dialog.addEventListener('cancel', event => { if (dialog.dataset.busy) event.preventDefault() })
    dialog.addEventListener('close', () => dialog.remove())
    document.body.append(dialog)
  }
  dialog.replaceChildren()
  delete dialog.dataset.busy

  let provider = providers.find(p => p.type === type) || providers[0]
  let currentScope = scope || ''
  let entries = []
  let busy = false

  const header = element('div', '', 'ai-exchange-header')
  const title = element('h2', 'AI exchange')
  title.id = 'aiExchangeTitle'
  const closeButton = element('button', '✕', 'ai-exchange-close')
  closeButton.type = 'button'
  closeButton.setAttribute('aria-label', 'Close')
  header.append(title, closeButton)

  const help = element('p', "Copy the content for your AI tool and ask for the changes you want. " +
    "Then paste the AI's whole reply here, review the changes and apply the ones you want.", 'ai-exchange-help')

  const contentSelect = element('select', '', 'ai-exchange-content')
  contentSelect.append(...providers.map(p => option(p.type, p.label)))
  contentSelect.value = provider.type
  const contentField = element('label', '', 'ai-exchange-field')
  contentField.append(element('span', 'Content'), contentSelect)

  const scopeSelect = element('select', '', 'ai-exchange-scope')
  const scopeName = element('span')
  const scopeField = element('label', '', 'ai-exchange-field')
  scopeField.append(scopeName, scopeSelect)
  const pickers = element('div', '', 'ai-exchange-pickers')
  pickers.append(contentField, scopeField)

  const copyButton = button('Copy for AI', 'ai-exchange-copy')
  const copyBox = element('textarea', '', 'ai-exchange-copy-text')
  copyBox.readOnly = true
  copyBox.hidden = true
  copyBox.setAttribute('aria-label', 'Text to copy for your AI tool')
  const selectAll = button('Select all', 'ai-exchange-select-all')
  selectAll.hidden = true

  const pasteBox = element('textarea', '', 'ai-exchange-paste')
  pasteBox.spellcheck = false
  const pasteField = element('label', '', 'ai-exchange-field')
  pasteField.append(element('span', "Paste the AI's reply"), pasteBox)
  const reviewButton = button('Review changes', 'ai-exchange-review')

  const warningsBox = element('div', '', 'ai-exchange-warnings')
  warningsBox.hidden = true
  const reviewList = element('div', '', 'ai-exchange-review-list')
  const status = element('p', '', 'ai-exchange-status')
  status.setAttribute('role', 'status')

  const cancelButton = button('Cancel', 'ai-exchange-cancel')
  const applyButton = button('Apply changes', 'ai-exchange-apply')
  const actions = element('div', '', 'ai-exchange-actions')
  actions.append(cancelButton, applyButton)

  const setStatus = text => { status.textContent = text || '' }

  function updateButtons() {
    const count = changeCount(entries)
    applyButton.textContent = count ? `Apply ${count} change${count === 1 ? '' : 's'}` : 'Apply changes'
    applyButton.disabled = busy || !count
    copyButton.disabled = reviewButton.disabled = busy || !currentScope
    contentSelect.disabled = scopeSelect.disabled = cancelButton.disabled = closeButton.disabled = busy
  }

  function setBusy(value) {
    busy = value
    if (value) dialog.dataset.busy = 'true'
    else delete dialog.dataset.busy
    updateButtons()
  }

  function clearReview() {
    entries = []
    reviewList.replaceChildren()
    warningsBox.replaceChildren()
    warningsBox.hidden = true
    updateButtons()
  }

  function startOver() {
    clearReview()
    setStatus('')
    copyBox.hidden = selectAll.hidden = true
    copyBox.value = ''
  }

  function fillScopes() {
    scopeName.textContent = provider.label
    const list = provider.scopes() || []
    if (!list.some(item => item.value === currentScope)) currentScope = list.length ? list[0].value : ''
    const options = list.map(item => option(item.value, item.label))
    if (!list.length) {
      const none = option('', 'None yet')
      none.disabled = true
      options.push(none)
    }
    if (provider.newScope) {
      const create = option('\u0000new', `＋ New ${provider.label.toLowerCase()}…`)
      create.dataset.newScope = 'true'
      options.push(create)
    }
    scopeSelect.replaceChildren(...options)
    scopeSelect.value = currentScope
    updateButtons()
  }

  const describe = value => textOf(provider.describe ? provider.describe(value) : describeValue(value))

  function line(label, value) {
    const node = element('span', '', 'ai-exchange-line')
    node.dir = 'auto'
    if (label) node.append(element('strong', label), ' ')
    node.append(describe(value) || '(no text)')
    return node
  }

  function entryItem(entry) {
    const item = element('li', '', 'ai-exchange-item')
    const body = element('span', '', 'ai-exchange-body')
    if (entry.kind === 'changed') {
      body.append(line('Before:', entry.before), line('After:', entry.after))
      if (entry.conflict) {
        body.append(line('Now in the app:', entry.now), element('span', 'Changed in the app since you copied it', 'ai-exchange-note'))
        item.classList.add('ai-exchange-conflict')
      }
    } else {
      body.append(line('', entry.kind === 'removed' ? entry.before : entry.after))
      if (entry.unknownId) body.append(element('span', 'Unknown id: will be added as a new item', 'ai-exchange-note'))
      if (entry.kind === 'invalid') body.append(element('span', entry.reason, 'ai-exchange-note'))
    }
    if (entry.kind === 'invalid') {
      item.append(body)
      return item
    }
    const pick = element('label', '', 'ai-exchange-pick')
    const box = element('input')
    box.type = 'checkbox'
    box.checked = !!entry.ticked
    box.addEventListener('change', () => {
      entry.ticked = box.checked
      updateButtons()
    })
    pick.append(box, body)
    item.append(pick)
    return item
  }

  function showReview({ review, warnings = [] }) {
    entries = review.entries.map(entry => ({ ...entry }))
    const notes = [...warnings]
    if (!review.usedSnapshot && entries.some(entry => entry.kind === 'changed')) notes.push(SNAPSHOT_NOTICE)
    warningsBox.replaceChildren(...notes.map(note => element('p', note)))
    warningsBox.hidden = !notes.length
    for (const [kind, name, hint] of SECTIONS) {
      const group = entries.filter(entry => entry.kind === kind)
      if (!group.length) continue
      const section = element('section', '', `ai-exchange-section ai-exchange-${kind}`)
      section.append(element('h3', `${name} (${group.length})`))
      if (hint) section.append(element('p', hint, 'ai-exchange-note'))
      const list = element('ul')
      list.append(...group.map(entryItem))
      section.append(list)
      reviewList.append(section)
    }
    setStatus(entries.length ? '' : 'No changes: the reply matches what is in the app.')
    updateButtons()
  }

  contentSelect.addEventListener('change', () => {
    provider = providers.find(p => p.type === contentSelect.value) || provider
    currentScope = ''
    startOver()
    fillScopes()
  })

  scopeSelect.addEventListener('change', async () => {
    const chosen = scopeSelect.selectedOptions[0]
    startOver()
    if (!chosen || !chosen.dataset.newScope) {
      currentScope = scopeSelect.value
      updateButtons()
      return
    }
    scopeSelect.value = currentScope
    try {
      const created = await provider.newScope()
      if (created) currentScope = created
    } catch (error) {
      setStatus(error.message || 'Could not create it.')
    }
    fillScopes()
  })

  copyButton.addEventListener('click', async () => {
    let text
    try {
      text = provider.copy(currentScope)
    } catch (error) {
      setStatus(error.message || 'Could not prepare the copy.')
      return
    }
    copyBox.value = text
    const copied = await copyText(text)
    copyBox.hidden = selectAll.hidden = !!copied
    setStatus(copied ? "Copied. Paste it into your AI chat, then paste the AI's whole reply below."
      : "Your browser blocked copying. Select the text below and copy it.")
  })

  selectAll.addEventListener('click', () => {
    copyBox.focus()
    copyBox.select()
  })

  reviewButton.addEventListener('click', () => {
    clearReview()
    let result
    try {
      result = provider.review(currentScope, pasteBox.value)
    } catch (error) {
      setStatus(error.message || "Could not read the AI's reply.")
      return
    }
    showReview(result)
  })

  applyButton.addEventListener('click', async () => {
    if (busy || !changeCount(entries)) return
    setBusy(true)
    setStatus('Applying changes…')
    try {
      const message = await provider.apply(currentScope, entries)
      // The reply is used up and the copied text is out of date: reviewing
      // either again would offer the applied edits as clashes.
      startOver()
      pasteBox.value = ''
      setStatus(message || 'Changes applied.')
    } catch (error) {
      setStatus(error.message || 'Could not apply the changes.')
    } finally {
      setBusy(false)
    }
  })

  cancelButton.addEventListener('click', () => dialog.close())
  closeButton.addEventListener('click', () => dialog.close())

  const copyRow = element('div', '', 'ai-exchange-copy-row')
  copyRow.append(copyButton, selectAll)
  dialog.append(header, help, pickers, copyRow, copyBox, pasteField, reviewButton, warningsBox, reviewList, status, actions)
  fillScopes()
  if (!dialog.open) dialog.showModal()
  return dialog
}
