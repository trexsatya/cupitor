import { CARRY_MAX_AGE_MS, saveLeftover, takeLeftover, carryOfferLabel, carriedMs } from './practice-timer-carry.js'

const memory = () => {
  const data = new Map()
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) }
}

describe('saved time left', () => {
  test('given time left, when saved and taken soon after, then it comes back once', () => {
    const s = memory()
    saveLeftover(s, 'k', 90000, 1000)
    expect(takeLeftover(s, 'k', 61000)).toBe(90000)
    expect(takeLeftover(s, 'k', 61000)).toBe(0)
  })

  test('given a save 30 minutes old, when taken, then it is discarded', () => {
    const s = memory()
    saveLeftover(s, 'k', 90000, 0)
    expect(takeLeftover(s, 'k', CARRY_MAX_AGE_MS)).toBe(0)
    expect(s.getItem('k')).toBeNull()
  })

  test('given a save just under 30 minutes old, then it is offered', () => {
    const s = memory()
    saveLeftover(s, 'k', 5000, 0)
    expect(takeLeftover(s, 'k', CARRY_MAX_AGE_MS - 1)).toBe(5000)
  })

  test('given no time left, when saved, then an earlier save is cleared', () => {
    const s = memory()
    saveLeftover(s, 'k', 5000, 0)
    saveLeftover(s, 'k', 0, 1)
    expect(takeLeftover(s, 'k', 2)).toBe(0)
  })

  test('given broken or missing data, then nothing is offered and nothing throws', () => {
    const s = memory()
    s.setItem('k', 'not json')
    expect(takeLeftover(s, 'k', 0)).toBe(0)
    s.setItem('k', JSON.stringify({ remainingMs: -5, at: 0 }))
    expect(takeLeftover(s, 'k', 1)).toBe(0)
    expect(takeLeftover(null, 'k', 0)).toBe(0)
    expect(() => saveLeftover(null, 'k', 5, 0)).not.toThrow()
  })
})

describe('offer label', () => {
  test('shows minutes and seconds, rounding up', () => {
    expect(carryOfferLabel(90000)).toBe('1:30 left from your last session')
    expect(carryOfferLabel(59001)).toBe('1:00 left from your last session')
    expect(carryOfferLabel(5000)).toBe('0:05 left from your last session')
  })
})

describe('carried time', () => {
  test('given 20s used of a 60s budget, then 40s carry over as 20s', () => {
    expect(carriedMs(40000, 60000, 40000)).toBe(20000)
  })
  test('given a leftover above the budget, then the budget is the limit', () => {
    expect(carriedMs(5 * 60000, 60000, 50000)).toBe(50000)
  })
  test('given more time used than leftover, then it is 0 or less', () => {
    expect(carriedMs(10000, 60000, 40000)).toBeLessThanOrEqual(0)
  })
})
