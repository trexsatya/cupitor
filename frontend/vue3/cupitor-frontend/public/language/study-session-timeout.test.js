import { createStudySessionTimeout, studyTimeoutMinutes, sessionTimeLeftLabel } from './study-session-timeout.js'

describe('time left in the session', () => {
  test('given a 2-minute session, when 30s pass with activity, then 1:30 is left and counting', () => {
    const timeout = createStudySessionTimeout(() => {}, { idleAfterMs: 60000 })
    timeout.start(2)
    jest.advanceTimersByTime(30000)
    timeout.activity()
    expect(timeout.status()).toEqual({ remainingMs: 90000, counting: true })
    expect(sessionTimeLeftLabel(timeout.status())).toBe('Session time left: 1:30')
  })

  test('given no activity for over the idle limit, then the time left stops going down', () => {
    const timeout = createStudySessionTimeout(() => {}, { idleAfterMs: 60000 })
    timeout.start(5)
    jest.advanceTimersByTime(3 * 60000)
    expect(timeout.status()).toEqual({ remainingMs: 4 * 60000, counting: false })
    expect(sessionTimeLeftLabel(timeout.status())).toBe('Session time left: 4:00 (paused until you tap or type)')
  })

  test('given a recording in progress, then its time counts beyond the idle limit', () => {
    let busy = true
    const timeout = createStudySessionTimeout(() => {}, { idleAfterMs: 60000, busy: () => busy })
    timeout.start(5)
    jest.advanceTimersByTime(90000)
    expect(timeout.status()).toEqual({ remainingMs: 210000, counting: true })
  })

  test('off, not started and expired sessions say so', () => {
    const timeout = createStudySessionTimeout(() => {})
    expect(timeout.status()).toBe(null)
    expect(sessionTimeLeftLabel(null)).toBe('Session timeout is off')
    timeout.start(1)
    jest.advanceTimersByTime(60000)
    expect(timeout.status()).toEqual({ expired: true })
    expect(sessionTimeLeftLabel(timeout.status())).toBe('Session timed out')
    expect(sessionTimeLeftLabel({ remainingMs: 3723000, counting: true })).toBe('Session time left: 1:02:03')
  })
})

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

test('defaults to 30 minutes and starts the next session only on demand', () => {
  const expire = jest.fn()
  const timeout = createStudySessionTimeout(expire)
  timeout.start()
  jest.advanceTimersByTime(29 * 60000)
  timeout.ensure(30)
  jest.advanceTimersByTime(60000)
  expect(expire).toHaveBeenCalledTimes(1)
  expect(timeout.expired).toBe(true)
  timeout.ensure(2)
  expect(timeout.expired).toBe(false)
  jest.advanceTimersByTime(120000)
  expect(expire).toHaveBeenCalledTimes(2)
})

test('allows disabling, cancels on close, and waits for an active recording', () => {
  const expire = jest.fn().mockReturnValueOnce(false)
  const timeout = createStudySessionTimeout(expire)
  expect(studyTimeoutMinutes('0')).toBe(0)
  expect(studyTimeoutMinutes('')).toBe(30)
  timeout.start(0)
  jest.advanceTimersByTime(60000)
  expect(expire).not.toHaveBeenCalled()
  timeout.start(1)
  timeout.cancel()
  jest.advanceTimersByTime(60000)
  expect(expire).not.toHaveBeenCalled()
  timeout.start(1)
  jest.advanceTimersByTime(61000)
  expect(expire).toHaveBeenCalledTimes(2)
})

// Given a 3-minute Practice session that treats a minute without activity as
// idle, when the learner walks away for 10 minutes, then those minutes beyond
// the first don't count and the session ends after 3 active minutes.
test('with an idle limit, time without activity beyond it does not count', () => {
  const expire = jest.fn()
  const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000 })
  timeout.start(3)
  jest.advanceTimersByTime(30000)
  timeout.activity()                 // 0.5 min used
  jest.advanceTimersByTime(10 * 60000)
  expect(expire).not.toHaveBeenCalled() // 1.5 min used: idle after 1 min
  timeout.activity()
  jest.advanceTimersByTime(50000)
  timeout.activity()                 // 2 min 20 s used
  jest.advanceTimersByTime(39000)
  expect(expire).not.toHaveBeenCalled()
  jest.advanceTimersByTime(1000)
  expect(expire).toHaveBeenCalledTimes(1)
  expect(timeout.expired).toBe(true)
})

test('with an idle limit, a busy recorder counts as activity', () => {
  const expire = jest.fn()
  let recording = true
  const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000, busy: () => recording })
  timeout.start(2)
  jest.advanceTimersByTime(90000)
  expect(expire).not.toHaveBeenCalled()
  recording = false
  jest.advanceTimersByTime(30000)
  expect(expire).toHaveBeenCalledTimes(1)
})

test('with an idle limit, activity before start or after cancel does nothing', () => {
  const expire = jest.fn()
  const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000 })
  timeout.activity()
  timeout.start(1)
  timeout.cancel()
  timeout.activity()
  jest.advanceTimersByTime(5 * 60000)
  expect(expire).not.toHaveBeenCalled()
})

// Given a 2-minute session with 30s used, when it is paused, then nothing
// counts, whatever happens, until it is resumed.
describe('manual pause', () => {
  test('given a pause, when time passes with activity, then the time left stays and no expiry fires', () => {
    const expire = jest.fn()
    const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000 })
    timeout.start(2)
    jest.advanceTimersByTime(30000)
    timeout.pause()
    expect(timeout.isPaused()).toBe(true)
    for (let i = 0; i < 20; i++) { jest.advanceTimersByTime(30000); timeout.activity() }
    expect(expire).not.toHaveBeenCalled()
    expect(timeout.status()).toEqual({ remainingMs: 90000, counting: false, paused: true })
    expect(sessionTimeLeftLabel(timeout.status())).toBe('Session time left: 1:30 (paused)')
  })

  test('given a pause during a recording, then busy time does not count', () => {
    const expire = jest.fn()
    const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000, busy: () => true })
    timeout.start(2)
    jest.advanceTimersByTime(30000)
    timeout.pause()
    jest.advanceTimersByTime(10 * 60000)
    timeout.check()
    expect(expire).not.toHaveBeenCalled()
    expect(timeout.status().remainingMs).toBe(90000)
  })

  test('given a resume, then it continues from the same time left and expires on time', () => {
    const expire = jest.fn()
    const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000 })
    timeout.start(2)
    jest.advanceTimersByTime(30000)
    timeout.pause()
    jest.advanceTimersByTime(5 * 60000)
    timeout.resume()
    expect(timeout.isPaused()).toBe(false)
    expect(timeout.status()).toEqual({ remainingMs: 90000, counting: true })
    jest.advanceTimersByTime(30000)
    timeout.activity()
    jest.advanceTimersByTime(59000)
    expect(expire).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1000)
    expect(expire).toHaveBeenCalledTimes(1)
  })

  test('given a resume, then the idle rule still applies', () => {
    const expire = jest.fn()
    const timeout = createStudySessionTimeout(expire, { idleAfterMs: 60000 })
    timeout.start(5)
    timeout.pause()
    timeout.resume()
    jest.advanceTimersByTime(10 * 60000)
    expect(expire).not.toHaveBeenCalled()
    expect(timeout.status()).toEqual({ remainingMs: 4 * 60000, counting: false })
  })

  test('given no running session, then pause does nothing', () => {
    const timeout = createStudySessionTimeout(() => {})
    timeout.pause()
    expect(timeout.isPaused()).toBe(false)
    expect(timeout.status()).toBe(null)
    timeout.start(0)
    timeout.pause()
    expect(timeout.isPaused()).toBe(false)
  })

  test('given a pause, when the session is cancelled or started again, then the pause is gone', () => {
    const timeout = createStudySessionTimeout(() => {})
    timeout.start(1)
    timeout.pause()
    timeout.cancel()
    expect(timeout.isPaused()).toBe(false)
    timeout.start(1)
    timeout.pause()
    timeout.start(1)
    expect(timeout.isPaused()).toBe(false)
    expect(timeout.status().counting).toBe(true)
  })
})

describe('carrying over time left', () => {
  test('given 20s counted since start, when 90s are carried over, then 70s are left', () => {
    const timeout = createStudySessionTimeout(() => {}, { idleAfterMs: 60000 })
    timeout.start(2)
    jest.advanceTimersByTime(20000)
    expect(timeout.carryOver(90000)).toBe(true)
    expect(timeout.status()).toEqual({ remainingMs: 70000, counting: true })
  })

  test('given more than the full budget, then the budget is the limit', () => {
    const timeout = createStudySessionTimeout(() => {})
    timeout.start(1)
    jest.advanceTimersByTime(10000)
    timeout.carryOver(5 * 60000)
    expect(timeout.status().remainingMs).toBe(50000)
  })

  test('given a carried amount, then it expires on time and not before', () => {
    const onExpire = jest.fn()
    const timeout = createStudySessionTimeout(onExpire)
    timeout.start(5)
    timeout.carryOver(30000)
    jest.advanceTimersByTime(29000)
    expect(onExpire).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1000)
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(timeout.expired).toBe(true)
  })

  test('given less counted time than carried, or 0 carried, then it never goes below 0 and 0 expires', () => {
    const onExpire = jest.fn()
    const timeout = createStudySessionTimeout(onExpire)
    timeout.start(5)
    jest.advanceTimersByTime(40000)
    timeout.carryOver(30000)
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(timeout.expired).toBe(true)
    timeout.start(5)
    timeout.carryOver(-5)
    expect(onExpire).toHaveBeenCalledTimes(2)
  })

  test('given a paused session, then the carried time stays put until resume', () => {
    const timeout = createStudySessionTimeout(() => {})
    timeout.start(5)
    jest.advanceTimersByTime(10000)
    timeout.pause()
    timeout.carryOver(60000)
    jest.advanceTimersByTime(120000)
    expect(timeout.status()).toEqual({ remainingMs: 50000, counting: false, paused: true })
    timeout.resume()
    jest.advanceTimersByTime(20000)
    expect(timeout.status().remainingMs).toBe(30000)
  })

  test('given no running session, then nothing is carried', () => {
    const timeout = createStudySessionTimeout(() => {})
    expect(timeout.carryOver(60000)).toBe(false)
    timeout.start(0)
    expect(timeout.carryOver(60000)).toBe(false)
    expect(timeout.status()).toBeNull()
  })
})
