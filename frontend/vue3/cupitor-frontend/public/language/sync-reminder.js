// Changes kept on this device but not yet sent to the user's GitHub repo.
// For each kind, the time it last went from "all sent" to "something
// waiting" is kept. When the oldest of those is at least `days` old (from
// cupitor-users' config.json), the user is asked to sync.
//
// Each kind follows the signal its own Sync button already shows: the code
// that refreshes that button calls update(kind, unsent). Kinds whose changes
// carry their own times (captured subtitles, subtitle edits) pass the oldest
// of them as `since`.

export const UNSENT_KINDS = Object.freeze({
  vocabulary: 'vocabulary',
  playlists: 'playlists',
  practiceLog: 'practice log',
  wordMaps: 'word maps',
  captures: 'captured subtitles',
  subtitleEdits: 'subtitle edits',
})

const DAY_MS = 24 * 60 * 60 * 1000

export function createUnsentTracker({ storage = null, key = null, now = Date.now } = {}) {
  let memory = {}
  const listeners = new Set()
  const read = () => {
    if (!storage || !key) return { ...memory }
    try {
      const value = JSON.parse(storage.getItem(key) || '{}')
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch (_) { return {} }
  }
  const write = value => {
    memory = value
    if (!storage || !key) return
    try {
      if (Object.keys(value).length) storage.setItem(key, JSON.stringify(value))
      else storage.removeItem(key)
    } catch (_) {}
    for (const listener of listeners) {
      try { listener() } catch (_) {}
    }
  }
  return {
    // Runs `listener` after every change to what is waiting. Returns a function that stops it.
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    configure(options) {
      storage = options.storage ?? storage
      key = options.key ?? key
    },
    update(kind, unsent, since) {
      if (!Object.hasOwn(UNSENT_KINDS, kind)) return
      const value = read()
      const known = Number.isFinite(since) && since > 0 ? since : null
      if (!unsent) {
        if (!Object.hasOwn(value, kind)) return
        delete value[kind]
      } else if (!Number.isFinite(value[kind])) {
        value[kind] = known ?? now()
      } else if (known && known < value[kind]) {
        value[kind] = known
      } else return
      write(value)
    },
    // [{ kind, since }] oldest first.
    entries() {
      return Object.entries(read())
        .filter(([kind, since]) => Object.hasOwn(UNSENT_KINDS, kind) && Number.isFinite(since))
        .map(([kind, since]) => ({ kind, since }))
        .sort((a, b) => a.since - b.since)
    },
  }
}

// { due, kinds, ageDays }: due when the oldest unsent change is at least
// `days` old and the reminder is not snoozed.
export function syncReminderDue({ entries, days, now = Date.now(), snoozedUntil = 0 }) {
  if (!entries.length || !(days >= 1)) return { due: false, kinds: [], ageDays: 0 }
  const ageDays = Math.floor((now - entries[0].since) / DAY_MS)
  const due = now - entries[0].since >= days * DAY_MS && !(snoozedUntil > now)
  return { due, kinds: entries.map(entry => entry.kind), ageDays }
}

export function syncReminderText({ kinds, ageDays }) {
  const names = kinds.map(kind => UNSENT_KINDS[kind])
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  return `Some changes on this device haven't been sent to GitHub for ${ageDays} days: ${list}. Sync them so they are safe and reach your other devices.`
}

export const SNOOZE_MS = DAY_MS

// Shared by every module of the page; language.js configures its storage.
export const unsentChanges = createUnsentTracker()
