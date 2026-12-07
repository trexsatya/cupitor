import { runStartupStep, createStartupFailureReport, startupFailureMessage } from './startup-steps.js'

describe('start-up steps', () => {
  let errorSpy
  beforeEach(() => { errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => errorSpy.mockRestore())

  test('given a step that works, when it runs, then nothing is reported', () => {
    const report = jest.fn()
    expect(runStartupStep('ok', () => {}, report)).toBe(true)
    expect(report).not.toHaveBeenCalled()
  })

  test('given a step that throws, when it runs, then it is logged by name and reported without throwing', () => {
    const report = jest.fn()
    const error = new ReferenceError("Can't find variable: audioPlayer")
    expect(runStartupStep('media players', () => { throw error }, report)).toBe(false)
    expect(errorSpy).toHaveBeenCalledWith('[startup] media players failed:', error)
    expect(report).toHaveBeenCalledWith('media players', error)
  })

  test('given a failing report, when a step throws, then the step runner still returns', () => {
    expect(runStartupStep('x', () => { throw new Error('a') }, () => { throw new Error('b') })).toBe(false)
  })

  test('given two failed steps, when reported, then the notice names each once', () => {
    const show = jest.fn()
    const report = createStartupFailureReport(show)
    report('languages'); report('languages'); report('dialogs and pickers')
    expect(show).toHaveBeenLastCalledWith(['languages', 'dialogs and pickers'])
    expect(startupFailureMessage(['languages'])).toMatch(/didn't start \(languages\)/)
  })
})
