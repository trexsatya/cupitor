// The Sync changes dialog. One row for every kind of change waiting on this
// device, each with Sync and Discard, and Sync all on top. The page decides
// what the kinds are and how each is synced or discarded:
//
// adapters: { [kind]: { pending() → bool, summary() → text, sync() → promise
//   (rejects on failure), discard() → promise, discardWarning() → text of
//   what is lost, opensOwnDialog?: true when syncing may open a dialog that
//   cannot be used on top of this one,
//   checkRemote?: async () → null | { state: 'behind'|'current'|'unknown',
//   summary?, message? } looks at GitHub when the dialog opens and after
//   each action; null means not applicable, and it must not throw,
//   getLatest?: async () → brings GitHub's newer changes in (rejects on
//   failure), latestBlocked?: () → text of why that cannot be done now, or '',
//   latestOpensOwnDialog?: true when getLatest may open a dialog that cannot
//   be used on top of this one } }
// onChange(): called after each action, so the page can refresh its button.

import { buildModel, syncKinds, isCancelled } from './sync-center.js'

const DIALOG_ID = 'syncCenterDialog'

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

const safely = (fn, fallback) => {
  try { return fn() } catch (_) { return fallback }
}

export function openSyncCenterDialog({ adapters, onChange = () => {} }) {
  // One dialog at a time. While it syncs it stays the one: shown again if it
  // is closed, and left aside while a kind's own dialog is up.
  const existing = document.getElementById(DIALOG_ID)
  if (existing?.dataset.busy) {
    if (!existing.dataset.hiding && !existing.open) existing.showModal()
    return existing
  }
  existing?.close()
  const results = {}

  const dialog = element('dialog', '', 'ai-exchange sync-center')
  dialog.id = DIALOG_ID
  dialog.setAttribute('aria-labelledby', 'syncCenterTitle')
  dialog.addEventListener('cancel', event => { if (dialog.dataset.busy) event.preventDefault() })
  // close() reports 'close' later: by then a step that was aside may have
  // shown the dialog again, and it must stay.
  dialog.addEventListener('close', () => {
    if (dialog.dataset.hiding || dialog.open) return
    dialog.remove()
    safely(onChange)
  })

  const header = element('div', '', 'ai-exchange-header')
  const heading = element('h2', 'Sync changes')
  heading.id = 'syncCenterTitle'
  const closeIcon = element('button', '✕', 'ai-exchange-close')
  closeIcon.type = 'button'
  closeIcon.setAttribute('aria-label', 'Close')
  closeIcon.addEventListener('click', () => { if (!dialog.dataset.busy) dialog.close() })
  header.append(heading, closeIcon)

  const syncAll = button('Sync all', 'sync-center-all')
  const check = element('p', '', 'sync-center-check')
  const empty = element('p', '', 'sync-center-empty')
  const list = element('ul', '', 'sync-center-list')
  dialog.append(header, check, syncAll, empty, list)
  const remote = {}
  const checkRuns = {}

  const states = () => Object.entries(adapters).map(([kind, adapter]) => {
    const pending = !!safely(() => adapter.pending(), false)
    return {
      kind, pending, summary: pending ? safely(() => adapter.summary(), '') : '',
      blocked: adapter.latestBlocked ? safely(() => adapter.latestBlocked(), '') : '',
    }
  })

  function render() {
    const model = buildModel(states(), results, remote)
    const busy = !!dialog.dataset.busy
    const answers = Object.values(remote)
    syncAll.disabled = busy || !model.waiting.length
    check.hidden = !model.checking && !(answers.some(answer => answer?.state === 'current') &&
      answers.every(answer => !answer || answer.state === 'current'))
    check.textContent = model.checking ? 'Checking GitHub for newer changes…' : 'Nothing newer on GitHub.'
    empty.hidden = !model.allSynced || model.anyBehind
    empty.textContent = model.checking ? 'Nothing is waiting on this device.' : 'Everything on this device is synced.'
    list.replaceChildren(...model.rows.map(row => {
      const item = element('li', '', 'sync-center-row')
      item.dataset.kind = row.kind
      const text = element('div', '', 'sync-center-text')
      text.append(element('strong', row.label.charAt(0).toUpperCase() + row.label.slice(1), 'sync-center-label'))
      if (row.summary) text.append(element('span', row.summary, 'sync-center-summary'))
      const status = element('span', row.status, 'sync-center-status')
      status.setAttribute('role', 'status')
      text.append(status)
      if (row.remote) text.append(element('span', row.remote, 'sync-center-remote'))
      const actions = element('div', '', 'sync-center-actions')
      const sync = button('Sync', 'sync-center-sync')
      const discard = button('Discard…', 'sync-center-discard')
      sync.disabled = discard.disabled = busy || !row.pending
      if (row.behind) {
        const latest = button('Get latest', 'sync-center-latest')
        latest.disabled = busy || !!row.blocked
        if (row.blocked) latest.title = row.blocked
        latest.addEventListener('click', () => getLatest(row.kind))
        actions.append(latest)
      }
      sync.addEventListener('click', () => syncAndShow([row.kind]))
      discard.addEventListener('click', () => discardKind(row.kind))
      actions.append(sync, discard)
      item.append(text, actions)
      return item
    }))
  }

  function setBusy(busy) {
    if (busy) dialog.dataset.busy = 'true'
    else delete dialog.dataset.busy
  }

  // A dialog that opens above this one in the page's own way cannot be used
  // while this one is modal, so this one steps aside while it runs.
  async function runAside(fn, opensOwnDialog) {
    if (!opensOwnDialog) return fn()
    dialog.dataset.hiding = 'true'
    dialog.close()
    try { await fn() } finally {
      delete dialog.dataset.hiding
      if (dialog.isConnected && !dialog.open) dialog.showModal()
    }
  }

  const syncOne = kind => runAside(() => adapters[kind].sync(), adapters[kind].opensOwnDialog)

  // Asks GitHub about one kind. A late answer after the dialog is gone, or
  // after a newer check of the same kind started, is ignored.
  async function checkKind(kind) {
    const adapter = adapters[kind]
    if (!adapter.checkRemote) return
    const run = checkRuns[kind] = (checkRuns[kind] || 0) + 1
    remote[kind] = { state: 'checking' }
    render()
    let answer
    try { answer = await adapter.checkRemote() } catch (error) {
      answer = { state: 'unknown', message: error?.message || String(error) }
    }
    if (!dialog.isConnected || checkRuns[kind] !== run) return
    remote[kind] = answer || null
    render()
  }

  const checkKinds = kinds => Promise.all(kinds.map(checkKind))

  async function syncAndShow(kinds) {
    setBusy(true)
    render()
    let outcome = {}
    try {
      outcome = await syncKinds(kinds, syncOne, (kind, result) => { results[kind] = result; render() })
    } finally {
      setBusy(false)
      safely(onChange)
      render()
    }
    await checkKinds(kinds.filter(kind => outcome[kind] === 'synced'))
  }

  async function getLatest(kind) {
    const adapter = adapters[kind]
    setBusy(true)
    results[kind] = { state: 'updating' }
    render()
    try {
      await runAside(() => adapter.getLatest(), adapter.latestOpensOwnDialog)
      results[kind] = { state: 'updated' }
    } catch (error) {
      results[kind] = isCancelled(error) ? { state: 'cancelled' }
        : { state: 'update-failed', message: error?.message || String(error) }
    } finally {
      setBusy(false)
      safely(onChange)
      render()
    }
    await checkKind(kind)
  }

  async function discardKind(kind) {
    const adapter = adapters[kind]
    const label = buildModel([{ kind, pending: true }]).rows[0].label
    const warning = safely(() => adapter.discardWarning(), '')
    if (!window.confirm(`Discard the ${label} changes on this device? ${warning} This can't be undone.`)) return
    setBusy(true)
    results[kind] = { state: 'discarding' }
    render()
    try {
      await adapter.discard()
      results[kind] = { state: 'discarded' }
    } catch (error) {
      results[kind] = { state: 'discard-failed', message: isCancelled(error) ? 'Cancelled' : error?.message || String(error) }
    } finally {
      setBusy(false)
      safely(onChange)
      render()
    }
    await checkKind(kind)
  }

  syncAll.addEventListener('click', () => syncAndShow(buildModel(states(), results).waiting))

  render()
  document.body.append(dialog)
  dialog.showModal()
  checkKinds(Object.keys(adapters))
  return dialog
}
