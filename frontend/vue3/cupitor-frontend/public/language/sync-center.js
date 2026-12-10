// The Sync dialog: one place for every kind of change kept on this device but
// not yet sent to GitHub. This module holds the logic that needs no page:
// the button label, the rows the dialog shows, and syncing kinds one by one.
// The page supplies, per kind, what is waiting and how to sync or discard it.

import { UNSENT_KINDS } from './sync-reminder.js'
import { sameJson } from './recordings-3way.js'

const NAMES_SHOWN = 3

export const syncButtonLabel = count => (count > 0 ? `Sync (${count})` : 'Sync')

export const countText = (count, one, many = one + 's') => `${count} ${count === 1 ? one : many}`

// Names that were added, changed or removed going from `base` to `current`.
// Both are plain objects keyed by name (or id); `label` turns a value into the
// name to show.
export function diffKeyed(base, current, label = (value, key) => key) {
  const before = base || {}, after = current || {}
  const added = [], changed = [], removed = []
  for (const key of Object.keys(after)) {
    if (!Object.hasOwn(before, key)) added.push(label(after[key], key))
    else if (!sameJson(before[key], after[key])) changed.push(label(after[key], key))
  }
  for (const key of Object.keys(before)) {
    if (!Object.hasOwn(after, key)) removed.push(label(before[key], key))
  }
  return { added, changed, removed }
}

// "2 new, 1 changed: Rock, Jazz, Blues and 1 more"; '' when nothing differs.
export function changeSummary({ added, changed, removed }) {
  const parts = [
    added.length && `${added.length} new`,
    changed.length && `${changed.length} changed`,
    removed.length && `${removed.length} removed`,
  ].filter(Boolean)
  if (!parts.length) return ''
  const names = [...added, ...changed, ...removed]
  const shown = names.slice(0, NAMES_SHOWN).join(', ')
  const more = names.length > NAMES_SHOWN ? ` and ${names.length - NAMES_SHOWN} more` : ''
  return `${parts.join(', ')}: ${shown}${more}`
}

// Names for a summary line: the first few, then "and N more".
export function namesText(names) {
  const shown = names.slice(0, NAMES_SHOWN).join(', ')
  return names.length > NAMES_SHOWN ? `${shown} and ${names.length - NAMES_SHOWN} more` : shown
}

// What the person reads next to a row while or after it is worked on.
export function statusText({ state, message } = {}) {
  if (state === 'syncing') return 'Syncing…'
  if (state === 'discarding') return 'Discarding…'
  if (state === 'synced') return 'Synced'
  if (state === 'discarded') return 'Discarded'
  if (state === 'cancelled') return 'Cancelled'
  if (state === 'failed') return `Could not sync: ${message || 'something went wrong'}`
  if (state === 'discard-failed') return `Could not discard: ${message || 'something went wrong'}`
  if (state === 'updating') return 'Getting latest…'
  if (state === 'updated') return 'Updated from GitHub'
  if (state === 'update-failed') return `Could not get the latest: ${message || 'something went wrong'}`
  return ''
}

// The line about GitHub's copy of a kind. `remoteResult` is null (not
// applicable), or { state: 'checking'|'behind'|'current'|'unknown', summary,
// message }; `blocked` is why Get latest is off, if it is.
export function remoteText(remoteResult, blocked = '') {
  const state = remoteResult?.state
  if (state === 'checking') return 'Checking GitHub…'
  if (state === 'current') return 'Up to date with GitHub'
  if (state === 'unknown') return `Couldn't check GitHub: ${remoteResult.message || 'something went wrong'}`
  if (state !== 'behind') return ''
  const text = remoteResult.summary ? `Newer on GitHub: ${remoteResult.summary}` : 'Newer on GitHub'
  return blocked ? `${text} (${blocked})` : text
}

// A row stays while it waits, is behind GitHub, could not be checked, or was
// worked on in this dialog so its result can be read. `kinds` is [{ kind,
// pending, summary, blocked }], `results` is { [kind]: { state, message } },
// `remote` is { [kind]: check result } (see remoteText); a kind missing from
// it was not checked.
export function buildModel(kinds, results = {}, remote = {}) {
  const order = Object.keys(UNSENT_KINDS)
  const stateOf = item => remote[item.kind]?.state
  const rows = kinds
    .filter(item => item.pending || stateOf(item) === 'behind' || stateOf(item) === 'unknown' || results[item.kind])
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map(item => {
      const result = results[item.kind] || null
      const behind = stateOf(item) === 'behind'
      return {
        kind: item.kind,
        label: UNSENT_KINDS[item.kind],
        summary: item.pending ? item.summary || '' : '',
        pending: !!item.pending,
        busy: result?.state === 'syncing' || result?.state === 'discarding' || result?.state === 'updating',
        status: statusText(result || {}),
        remote: remoteText(remote[item.kind], behind ? item.blocked : ''),
        behind,
        blocked: behind ? item.blocked || '' : '',
      }
    })
  const waiting = rows.filter(row => row.pending)
  const checks = Object.values(remote)
  return {
    rows,
    waiting: waiting.map(row => row.kind),
    allSynced: waiting.length === 0,
    checking: checks.some(check => check?.state === 'checking'),
    anyBehind: checks.some(check => check?.state === 'behind'),
  }
}

export const isCancelled = error =>
  error?.code === 'word-maps-sync-cancelled' || error?.message === 'sync cancelled'

// Syncs `kinds` one after another. A kind that fails does not stop the rest.
// `syncOne(kind)` rejects on failure; `report(kind, { state, message })` is
// told about each step. Resolves to { [kind]: final state }.
export async function syncKinds(kinds, syncOne, report) {
  const outcome = {}
  for (const kind of kinds) {
    report(kind, { state: 'syncing' })
    let result
    try {
      await syncOne(kind)
      result = { state: 'synced' }
    } catch (error) {
      result = isCancelled(error) ? { state: 'cancelled' }
        : { state: 'failed', message: error?.message || String(error) }
    }
    outcome[kind] = result.state
    report(kind, result)
  }
  return outcome
}
