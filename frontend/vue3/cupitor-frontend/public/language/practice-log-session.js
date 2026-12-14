import { loadAccount, scopedKey, storageOwner } from './account-state.js'
import { captureSourceContext, hasSelf, langFromLocation } from './data-source.js'

// A guest (also a device with no account record) has its own log key, never the owner's.
export function practiceLogLocalKey(language, account = loadAccount()) {
  return scopedKey(`cupitor:practiceLog:${language}`, account)
}

const identity = account => JSON.stringify([
  storageOwner(account), account.repo?.toLowerCase(), account.branch,
])

export function capturePracticeLogSession(language = langFromLocation()) {
  const account = loadAccount(), initial = identity(account)
  const context = captureSourceContext(language)
  return Object.freeze({
    key: practiceLogLocalKey(language, account),
    remote: hasSelf(),
    assertCurrent() {
      context.assertCurrent()
      if (identity(loadAccount()) !== initial)
        throw Object.assign(new Error('The account changed. Reload before opening your practice log.'), { code: 'stale-data-source' })
    },
  })
}
