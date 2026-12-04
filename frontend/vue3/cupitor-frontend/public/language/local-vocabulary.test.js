import { pollLocalVocabulary, readLocalVocabulary } from './local-vocabulary'

const URL = 'http://localhost:5000/vocabulary?lang=swedish'
// What fetch resolves to, as far as the reader uses it (Node 16 has no Response).
const reply = (status, body) => Promise.resolve({
  status, ok: status >= 200 && status < 300, json: async () => JSON.parse(body),
})

describe('readLocalVocabulary', () => {
  test('a working service gives its vocabulary text', async () => {
    const fetchImpl = jest.fn(() => reply(200, JSON.stringify({ text: '#Words\n(tea)|te|\n' })))
    await expect(readLocalVocabulary(URL, fetchImpl)).resolves.toEqual({ status: 'ok', text: '#Words\n(tea)|te|\n' })
    expect(fetchImpl).toHaveBeenCalledWith(URL)
  })

  test('404 means there is no local service', async () => {
    await expect(readLocalVocabulary(URL, () => reply(404, '<title>404 Not Found</title>')))
      .resolves.toEqual({ status: 'gone' })
  })

  test('an unreachable service (refused connection, network error) means there is no local service', async () => {
    await expect(readLocalVocabulary(URL, () => Promise.reject(new TypeError('Failed to fetch'))))
      .resolves.toEqual({ status: 'gone' })
  })

  test('other error statuses are failures of a service that is there', async () => {
    for (const status of [500, 503, 403]) {
      await expect(readLocalVocabulary(URL, () => reply(status, 'Internal Server Error')))
        .resolves.toEqual({ status: 'error', reason: `HTTP ${status}` })
    }
  })

  test('an answer without vocabulary text is a failure, not an empty vocabulary', async () => {
    for (const body of ['not json', '{}', '{"text": 7}', 'null']) {
      await expect(readLocalVocabulary(URL, () => reply(200, body)))
        .resolves.toEqual({ status: 'error', reason: 'the answer has no vocabulary text' })
    }
  })
})

describe('pollLocalVocabulary', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  // Lets the awaited read and the handlers after it run.
  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
  const tick = async ms => { jest.advanceTimersByTime(ms); await settle() }

  test('a working service refreshes the vocabulary every 5 seconds', async () => {
    let n = 0
    const read = jest.fn(async () => ({ status: 'ok', text: `text ${n++}` }))
    const onText = jest.fn()
    const onGone = jest.fn()
    pollLocalVocabulary({ read, onText, onGone })
    await tick(4999)
    expect(read).not.toHaveBeenCalled()
    await tick(1)
    await tick(5000)
    await tick(5000)
    expect(read).toHaveBeenCalledTimes(3)
    expect(onText.mock.calls).toEqual([['text 0'], ['text 1'], ['text 2']])
    expect(onGone).not.toHaveBeenCalled()
  })

  test('the service going away stops the polling for good and reports it once', async () => {
    const answers = [{ status: 'ok', text: 'local' }, { status: 'gone' }]
    const read = jest.fn(async () => answers.shift() || { status: 'ok', text: 'back again' })
    const onText = jest.fn()
    const onGone = jest.fn()
    pollLocalVocabulary({ read, onText, onGone })
    await tick(5000)
    await tick(5000)
    expect(onGone).toHaveBeenCalledTimes(1)
    await tick(30000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(onText.mock.calls).toEqual([['local']])
    expect(onGone).toHaveBeenCalledTimes(1)
  })

  test('other failures keep the polling and the current vocabulary', async () => {
    const answers = [{ status: 'error', reason: 'HTTP 500' }, { status: 'error', reason: 'HTTP 500' }, { status: 'ok', text: 'recovered' }]
    const read = jest.fn(async () => answers.shift())
    const onText = jest.fn()
    const onGone = jest.fn()
    pollLocalVocabulary({ read, onText, onGone })
    await tick(5000)
    await tick(5000)
    expect(onText).not.toHaveBeenCalled()
    await tick(5000)
    expect(read).toHaveBeenCalledTimes(3)
    expect(onText.mock.calls).toEqual([['recovered']])
    expect(onGone).not.toHaveBeenCalled()
  })

  test('a slow answer that comes back after the service was found gone is dropped', async () => {
    let slowAnswer
    const answers = [
      () => new Promise(resolve => { slowAnswer = resolve }),
      async () => ({ status: 'gone' }),
    ]
    const read = jest.fn(() => answers.shift()())
    const onText = jest.fn()
    const onGone = jest.fn()
    pollLocalVocabulary({ read, onText, onGone })
    await tick(5000)
    await tick(5000)
    expect(onGone).toHaveBeenCalledTimes(1)
    // Would put the old local vocabulary back over the remote one.
    slowAnswer({ status: 'ok', text: 'stale local text' })
    await settle()
    await tick(30000)
    expect(onText).not.toHaveBeenCalled()
    expect(read).toHaveBeenCalledTimes(2)
  })
})
