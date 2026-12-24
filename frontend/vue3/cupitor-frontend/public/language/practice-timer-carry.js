// The time left in a Practice session when it was closed, kept so that opening
// Practice soon after can offer to carry it over.
export const CARRY_MAX_AGE_MS = 30 * 60000

// Saves the time left with the close time. Nothing is saved when no time is left.
export function saveLeftover(storage, key, remainingMs, now = Date.now()) {
  try {
    if (remainingMs > 0) storage.setItem(key, JSON.stringify({ remainingMs, at: now }))
    else storage.removeItem(key)
  } catch (_) {}
}

// Reads the saved time left and removes it, so it is offered once. Returns 0
// when nothing usable is saved or it is older than CARRY_MAX_AGE_MS.
export function takeLeftover(storage, key, now = Date.now()) {
  try {
    const raw = storage.getItem(key)
    if (raw == null) return 0
    storage.removeItem(key)
    const saved = JSON.parse(raw)
    const age = now - saved.at
    const ms = Number(saved.remainingMs)
    return Number.isFinite(ms) && ms > 0 && age >= 0 && age < CARRY_MAX_AGE_MS ? ms : 0
  } catch (_) { return 0 }
}

export function carryOfferLabel(remainingMs) {
  const total = Math.ceil(remainingMs / 1000)
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0') + ' left from your last session'
}

// The time left that carrying over leftoverMs gives now: the leftover, at most
// the full budget, less the active time used since the open.
export function carriedMs(leftoverMs, fullMs, remainingMs) {
  return Math.min(fullMs, leftoverMs) - (fullMs - remainingMs)
}
