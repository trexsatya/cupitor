import { createUnsentTracker, syncReminderDue, syncReminderText } from './sync-reminder.js'

const DAY = 24 * 60 * 60 * 1000
const memoryStorage = () => {
  const data = new Map()
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) }
}

test('given a change waits, when more changes follow, then the time it started waiting is kept', () => {
  let now = 1000
  const tracker = createUnsentTracker({ storage: memoryStorage(), key: 'k', now: () => now })
  tracker.update('vocabulary', true)
  now = 5000
  tracker.update('vocabulary', true)
  expect(tracker.entries()).toEqual([{ kind: 'vocabulary', since: 1000 }])
})

test('given a kind is sent, then it no longer waits; unknown kinds are ignored', () => {
  const tracker = createUnsentTracker({ storage: memoryStorage(), key: 'k', now: () => 1 })
  tracker.update('playlists', true)
  tracker.update('nonsense', true)
  tracker.update('playlists', false)
  expect(tracker.entries()).toEqual([])
})

test('given changes with their own times, then the oldest of them is used', () => {
  const tracker = createUnsentTracker({ storage: memoryStorage(), key: 'k', now: () => 9000 })
  tracker.update('captures', true, 3000)
  tracker.update('captures', true, 2000)
  tracker.update('subtitleEdits', true, Infinity)
  expect(tracker.entries()).toEqual([{ kind: 'captures', since: 2000 }, { kind: 'subtitleEdits', since: 9000 }])
})

test('given the oldest change is 10 days old, then the reminder is due unless snoozed', () => {
  const now = 100 * DAY
  const entries = [{ kind: 'vocabulary', since: now - 10 * DAY }, { kind: 'wordMaps', since: now - DAY }]
  expect(syncReminderDue({ entries, days: 10, now })).toEqual({ due: true, kinds: ['vocabulary', 'wordMaps'], ageDays: 10 })
  expect(syncReminderDue({ entries, days: 11, now }).due).toBe(false)
  expect(syncReminderDue({ entries, days: 10, now, snoozedUntil: now + 1 }).due).toBe(false)
  expect(syncReminderDue({ entries: [], days: 10, now }).due).toBe(false)
  expect(syncReminderText({ kinds: ['vocabulary', 'wordMaps', 'captures'], ageDays: 12 }))
    .toMatch("for 12 days: vocabulary, word maps and captured subtitles.")
})

test('given a listener, when a kind starts or stops waiting, then it is told once per change', () => {
  const tracker = createUnsentTracker({ storage: memoryStorage(), key: 'k', now: () => 1 })
  const listener = jest.fn()
  const stop = tracker.onChange(listener)
  tracker.update('vocabulary', true)
  tracker.update('vocabulary', true)
  tracker.update('vocabulary', false)
  expect(listener).toHaveBeenCalledTimes(2)
  stop()
  tracker.update('vocabulary', true)
  expect(listener).toHaveBeenCalledTimes(2)
})
