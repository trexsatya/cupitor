import { boxesOverlap, freeSpot, placeNewWords } from './word-map-placement.js'

// A one-line rectangle word of up to 6 letters is 110 wide and 54 high.
const word = (id, x, y) => ({ id, word: 'steka', shape: 'rectangle', ...(x === undefined ? {} : { x, y }) })
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const onCanvas = node => node.x >= 80 && node.x <= 2320 && node.y >= 40 && node.y <= 1560
const overlapsAny = (node, others) => others.some(other => other.id !== node.id && boxesOverlap(node, other))

test('boxes overlap when closer than their half sizes plus the gap', () => {
  expect(boxesOverlap(word('a', 100, 100), word('b', 100 + 110 + 19, 100))).toBe(true)
  expect(boxesOverlap(word('a', 100, 100), word('b', 100 + 110 + 21, 100))).toBe(false)
  expect(boxesOverlap(word('a', 100, 100), word('b', 100, 100 + 54 + 21))).toBe(false)
})

test("a word whose own spot is free keeps the AI's position", () => {
  const [placed] = placeNewWords([word('n1', 1200, 800)], [word('a', 1700, 800)], [])
  expect([placed.x, placed.y]).toEqual([1700, 800])
})

test('a word placed off the canvas is pulled back onto it', () => {
  const [placed] = placeNewWords([word('n1', 1200, 800)], [word('a', 5000, -10)], [])
  expect([placed.x, placed.y]).toEqual([2320, 40])
})

test('a word without a position goes next to the first word it connects to', () => {
  const existing = [word('n1', 1200, 800), word('n2', 400, 300)]
  const [placed] = placeNewWords(existing, [word('a')], [{ from: 'n2', to: 'a' }, { from: 'a', to: 'n1' }])
  expect(distance(placed, existing[1])).toBeLessThanOrEqual(300)
  expect(overlapsAny(placed, existing)).toBe(false)
  expect(onCanvas(placed)).toBe(true)
})

test('two new words given the same spot do not land on each other', () => {
  const existing = [word('n1', 1200, 800)]
  const placed = placeNewWords(existing, [word('a', 1700, 800), word('b', 1700, 800)], [{ from: 'n1', to: 'b' }])
  expect([placed[0].x, placed[0].y]).toEqual([1700, 800])
  expect(overlapsAny(placed[1], [...existing, placed[0]])).toBe(false)
  expect(distance(placed[1], existing[0])).toBeLessThanOrEqual(300)
})

test('a new word that connects to another new word is placed next to it', () => {
  const placed = placeNewWords([], [word('a', 600, 600), word('b')], [{ from: 'b', to: 'a' }])
  expect(distance(placed[1], placed[0])).toBeLessThanOrEqual(300)
  expect(overlapsAny(placed[1], placed)).toBe(false)
})

test('a word that connects to nothing goes to the middle when it is free, and next to it when not', () => {
  const [alone] = placeNewWords([], [word('a')], [])
  expect([alone.x, alone.y]).toEqual([1200, 800])
  const [beside] = placeNewWords([word('n1', 1200, 800)], [word('a')], [])
  expect(distance(beside, { x: 1200, y: 800 })).toBeLessThanOrEqual(300)
  expect(overlapsAny(beside, [word('n1', 1200, 800)])).toBe(false)
})

test('on a full canvas the word still gets a spot on the canvas', () => {
  const full = []
  for (let x = 50; x <= 2400; x += 100) for (let y = 30; y <= 1600; y += 50) full.push(word(`f${x}-${y}`, x, y))
  const spot = freeSpot(full, word('a'), { x: 1200, y: 800 })
  expect(onCanvas(spot)).toBe(true)
  expect(spot).toEqual({ x: 1200, y: 800 })
})
