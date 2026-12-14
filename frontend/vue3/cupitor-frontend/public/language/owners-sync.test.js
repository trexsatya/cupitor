import { ACCOUNT_KEY, APP_CONFIG_CACHE_KEY, OWNER, setOwners, ownerFor, loadAccount } from './account-state.js'
import { ownersReady, resetOwnersReady, setOwnersHooks } from './owners-sync.js'

const anna = { login: 'anna', name: 'Anna', repo: 'cupitor-data', branch: 'main' }
const answer = text => async () => ({ ok: true, status: 200, text: async () => text })
const memSession = () => {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }
}

beforeEach(() => {
  localStorage.clear()
  setOwners(null)
  resetOwnersReady()
  window.history.pushState({}, '', '/language.html?lang=german')
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ login: 'bob', repo: 'bob-data', branch: 'main' }))
})
afterEach(() => { setOwners(null); window.history.pushState({}, '', '/') })

describe('ownersReady', () => {
  test('given a fresh config with a german owner, then the owners are set and the page reloads once', async () => {
    const reload = jest.fn(), session = memSession()
    expect(loadAccount().other).toEqual(OWNER)
    await ownersReady({ fetchFn: answer(JSON.stringify({ owners: { german: anna } })), reload, session })
    expect(ownerFor('german')).toEqual(anna)
    expect(loadAccount().other).toEqual(anna)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(APP_CONFIG_CACHE_KEY)).toContain('anna')
  })

  test('given the same owners were already applied for this tab, then it does not reload again', async () => {
    const reload = jest.fn(), session = memSession()
    const fetchFn = answer(JSON.stringify({ owners: { german: anna } }))
    await ownersReady({ fetchFn, reload, session })
    setOwners(null); resetOwnersReady()
    await ownersReady({ fetchFn, reload, session })
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('given a config that changes nothing for this account, then the page does not reload', async () => {
    const reload = jest.fn()
    await ownersReady({ fetchFn: answer(JSON.stringify({ owners: { swedish: { ...OWNER } } })), reload, session: memSession() })
    expect(reload).not.toHaveBeenCalled()
  })

  test('given unsaved work is open, then the page does not reload and the person is told', async () => {
    const reload = jest.fn(), notify = jest.fn()
    await ownersReady({ fetchFn: answer(JSON.stringify({ owners: { german: anna } })), reload, notify, session: memSession(), hasUnsavedWork: () => true })
    expect(ownerFor('german')).toEqual(anna)
    expect(reload).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledTimes(1)
  })

  test('given the page set the hooks, then a caller without options still honours them', async () => {
    const reload = jest.fn(), notify = jest.fn()
    setOwnersHooks({ hasUnsavedWork: () => true, notify })
    await ownersReady({ fetchFn: answer(JSON.stringify({ owners: { german: anna } })), reload, session: memSession() })
    expect(reload).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledTimes(1)
    setOwnersHooks({ hasUnsavedWork: () => false, notify: () => {} })
  })

  test('given no unsaved work, then the person is not told', async () => {
    const notify = jest.fn()
    await ownersReady({ fetchFn: answer(JSON.stringify({ owners: { german: anna } })), reload: jest.fn(), notify, session: memSession(), hasUnsavedWork: () => false })
    expect(notify).not.toHaveBeenCalled()
  })

  test('given the network fails and no cache, then it resolves and keeps the built-in owner', async () => {
    const reload = jest.fn()
    await ownersReady({ fetchFn: async () => { throw new Error('offline') }, reload, session: memSession() })
    expect(ownerFor('german')).toEqual(OWNER)
    expect(reload).not.toHaveBeenCalled()
  })

  test('given the owners are cached from an earlier visit, then they are known before any fetch', async () => {
    localStorage.setItem(APP_CONFIG_CACHE_KEY, JSON.stringify({ owners: { german: anna } }))
    jest.resetModules()
    const fresh = await import('./account-state.js')
    expect(fresh.ownerFor('german')).toEqual(anna)
  })
})
