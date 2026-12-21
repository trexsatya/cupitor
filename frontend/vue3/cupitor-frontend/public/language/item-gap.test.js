import { itemGapSeconds, parseGapAfter } from './item-gap.js'

test('given a card with its own gap, itemGapSeconds returns it', () => {
  expect(itemGapSeconds({ gapAfter: 0 })).toBe(0)
  expect(itemGapSeconds({ gapAfter: 12 })).toBe(12)
  expect(itemGapSeconds({ gapAfter: 900 })).toBe(600)
  expect(itemGapSeconds({ gapAfter: -4 })).toBe(0)
})

test('given a card with no valid gap, itemGapSeconds returns null', () => {
  expect(itemGapSeconds({})).toBeNull()
  expect(itemGapSeconds(null)).toBeNull()
  expect(itemGapSeconds({ gapAfter: 'x' })).toBeNull()
  expect(itemGapSeconds({ gapAfter: null })).toBeNull()
  expect(itemGapSeconds({ gapAfter: '' })).toBeNull()
})

test('given typed text, parseGapAfter clears, clamps or refuses', () => {
  expect(parseGapAfter('')).toEqual({ ok: true, value: null })
  expect(parseGapAfter('  ')).toEqual({ ok: true, value: null })
  expect(parseGapAfter(null)).toEqual({ ok: true, value: null })
  expect(parseGapAfter('0')).toEqual({ ok: true, value: 0 })
  expect(parseGapAfter('12')).toEqual({ ok: true, value: 12 })
  expect(parseGapAfter('-3')).toEqual({ ok: true, value: 0 })
  expect(parseGapAfter('900')).toEqual({ ok: true, value: 600 })
  expect(parseGapAfter('1.5').ok).toBe(false)
  expect(parseGapAfter('abc').ok).toBe(false)
})
