// Sizing the note names drawn over a score. The sizes are screen pixels.
//
// items: one per label, { x, y, em, emShort }
//   x, y      centre and baseline of the label on screen
//   em        width of the full text ("F#4") per px of font size
//   emShort   width of the text without its octave ("F#") per px of font size
// Returns { size, short } where `size` is the largest size from `max` down to
// `min` at which no two labels touch, and `short` the labels that must drop
// their octave because they still touch at `min`.
export const NAME_MAX_PX = 11.5
export const NAME_MIN_PX = 8

function touching(items, size, short, { pad, lineH }) {
  const order = items.map((_, i) => i).sort((a, b) => items[a].x - items[b].x)
  const widest = Math.max(0, ...items.map(it => it.em)) * size + pad
  const hit = new Set()
  for (let a = 0; a < order.length; a++) {
    const i = order[a], p = items[i]
    const wi = (short.has(i) ? p.emShort : p.em) * size + pad
    for (let b = a + 1; b < order.length; b++) {
      const j = order[b], q = items[j]
      if (q.x - p.x >= (wi + widest) / 2) break
      const wj = (short.has(j) ? q.emShort : q.em) * size + pad
      if (Math.abs(q.x - p.x) < (wi + wj) / 2 && Math.abs(q.y - p.y) < size * lineH) { hit.add(i); hit.add(j) }
    }
  }
  return hit
}

export function fitNameSizes(items, { max = NAME_MAX_PX, min = NAME_MIN_PX, step = 0.5, pad = 3, lineH = 1.15 } = {}) {
  const opts = { pad, lineH }
  const none = new Set()
  for (let size = max; size >= min - 1e-9; size -= step) {
    if (!touching(items, size, none, opts).size) return { size, short: none }
  }
  // Still touching at the smallest size: the letters of those labels stand alone.
  const short = touching(items, min, none, opts)
  return { size: min, short }
}
