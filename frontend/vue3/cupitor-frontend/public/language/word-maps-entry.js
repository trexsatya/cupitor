import { userDataReady } from './user-data.js'
import { githubWordMapSync } from './word-maps-github.js'
import { wordMapStorageKey } from './word-map-search.js'
import { openWordMaps, hostBridge } from './word-maps.js'
import { loadAccount, isOwnerHere } from './account-state.js'
import { loadOtherWordMaps, otherWordMapsEnabled } from './other-word-maps.js'
import { ownersReady } from './owners-sync.js'
import { languageFromLocation } from './language-config.js'
import { subjectCan } from './subject-features.js'

// Resolve the account and studied language at open time, just like other tools.
window.openWordMaps = async (focus) => {
  if (!subjectCan(languageFromLocation(window.location).definition, 'wordMaps')) return
  const storage = await userDataReady()
  const storageKey = wordMapStorageKey()
  const other = otherWordMapsEnabled() ? loadAccount()?.other : null
  return openWordMaps({
    storageKey,
    storage,
    focus,
    canShare: isOwnerHere(loadAccount()),
    otherMaps: other && { owner: other.name || other.login || 'the other user', load: () => ownersReady().then(() => loadOtherWordMaps()) },
    sync: githubWordMapSync(storageKey, { storage }),
    vocabulary: Object.values(window.vocabulary || {})
      .flat()
      .filter((line) => typeof line === 'string')
      .flatMap((line) => line.split('|').slice(1))
      .map((word) => word.trim())
      .filter(Boolean),
    onLookup: (term) => {
      const settings = window.jQuery('#settingsPanel')
      if (settings.hasClass('ui-dialog-content')) settings.dialog('close')
      window.jQuery('#searchText').val(term).trigger('change')
    },
    onAskAi: ({ importContent }) => window.openAskAi?.('word-map', { importContent }),
    onEditWithAi: (host) => window.openAiWordMapEdit?.(host),
    ...(typeof WordMapsHost !== 'undefined' ? hostBridge((m) => WordMapsHost.postMessage(m)) : {}),
  })
}
