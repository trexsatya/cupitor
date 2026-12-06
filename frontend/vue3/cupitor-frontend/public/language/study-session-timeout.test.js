import { createStudySessionTimeout, studyTimeoutMinutes } from './study-session-timeout.js'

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
