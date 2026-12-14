import { loadAccount, sources, currentOwners, setOwners } from './account-state.js'
import { fetchAppConfig } from './account.js'
import { configure } from './data-source.js'

// The owners per language come from config.json. The page starts with the
// cached copy (account-state.js hydrates it at import). Before the other
// library is first read, a fresh copy is asked for, for a short time. The page
// starts the check at boot. When the fresh copy changes which libraries this
// account reads or writes, the page reloads once so that every layer follows
// the new owners: the fresh copy is cached by then, so the reload sees no
// difference. With unsaved work open it does not reload; it calls `notify`
// so that the person can reload when ready.
export const OWNERS_WAIT_MS = 2000
const RELOAD_FLAG = 'cupitor:ownersReload'

const identity = () => JSON.stringify(sources(loadAccount()))
const signature = owners => JSON.stringify(Object.entries(owners).sort(([a], [b]) => a < b ? -1 : 1))

let ready = null
// What to do when the owners change under open work. Set once by the page, so
// it does not matter which caller starts the check.
const hooks = { hasUnsavedWork: () => false, notify: () => {} }
export function setOwnersHooks({ hasUnsavedWork, notify } = {}) {
  if (hasUnsavedWork) hooks.hasUnsavedWork = hasUnsavedWork
  if (notify) hooks.notify = notify
}

// Resolves once the owners are as fresh as they can be within OWNERS_WAIT_MS.
// Never rejects. One check per page.
export function ownersReady({ fetchFn, reload = () => window.location.reload(), session, hasUnsavedWork = (...a) => hooks.hasUnsavedWork(...a), notify = (...a) => hooks.notify(...a) } = {}) {
  if (ready) return ready
  const timeout = new Promise(resolve => { const t = setTimeout(() => resolve(null), OWNERS_WAIT_MS); t?.unref?.() })
  ready = Promise.race([fetchAppConfig({ fetchFn, tries: 1, timeoutMs: OWNERS_WAIT_MS }), timeout]).then(config => {
    if (!config) return
    const store = session || (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
    const before = signature(currentOwners()), sourcesBefore = identity()
    setOwners(config.owners)
    if (signature(currentOwners()) === before) {
      try { store?.removeItem(RELOAD_FLAG) } catch (_) {}
      return
    }
    configure(null)
    if (identity() === sourcesBefore) return
    let unsaved = false
    try { unsaved = !!hasUnsavedWork() } catch (_) {}
    if (unsaved) { notify(); return }
    const mark = signature(currentOwners())
    try {
      if (store?.getItem(RELOAD_FLAG) === mark) return
      store?.setItem(RELOAD_FLAG, mark)
    } catch (_) { return }
    reload()
  }).catch(() => {})
  return ready
}

export function resetOwnersReady() { ready = null }
