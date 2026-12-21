// A card can carry its own "Gap after": whole seconds to wait after it, in
// place of the playlist gap. Same 0-600 rails as the playlist gap setter.
const MAX_GAP = 600
const clamp = n => Math.max(0, Math.min(MAX_GAP, n))

// The card's own gap in seconds, or null when it has none or it is invalid.
export function itemGapSeconds(item) {
  const raw = item?.gapAfter
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return null
  const n = Number(raw)
  return Number.isInteger(n) ? clamp(n) : null
}

// Read the editor box. Blank clears the gap; a whole number sets it (clamped);
// anything else is refused, never read as 0.
export function parseGapAfter(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') return { ok: true, value: null }
  if (!/^[+-]?\d+$/.test(text)) return { ok: false, value: null }
  return { ok: true, value: clamp(parseInt(text, 10)) }
}
