import { fitNameSizes, NAME_MAX_PX, NAME_MIN_PX } from './note-name-fit'

const row = (xs, y = 0, em = 1.6, emShort = 1) => xs.map(x => ({ x, y, em, emShort }))

test('labels with room keep the largest size', () => {
  expect(fitNameSizes(row([0, 60, 120]))).toEqual({ size: NAME_MAX_PX, short: new Set() })
})
test('closer labels shrink until they fit', () => {
  const r = fitNameSizes(row([0, 20, 40, 60]))
  // 20 px apart: (1.6*size + 3) must be <= 20 -> size <= 10.6
  expect(r.size).toBe(10.5)
  expect(r.short.size).toBe(0)
})
test('labels that touch even at the smallest size drop their octave', () => {
  const r = fitNameSizes(row([0, 12, 24, 100]))
  expect(r.size).toBe(NAME_MIN_PX)
  expect([...r.short].sort()).toEqual([0, 1, 2])
})
test('labels on different lines (far apart vertically) never touch', () => {
  const items = [...row([0, 10, 20], 0), ...row([0, 10, 20], 80)]
  expect(fitNameSizes(items).size).toBe(8)
  const apart = fitNameSizes([{ x: 0, y: 0, em: 1.6, emShort: 1 }, { x: 5, y: 80, em: 1.6, emShort: 1 }])
  expect(apart.size).toBe(NAME_MAX_PX)
})
test('no labels is a fit at the largest size', () => {
  expect(fitNameSizes([])).toEqual({ size: NAME_MAX_PX, short: new Set() })
})
