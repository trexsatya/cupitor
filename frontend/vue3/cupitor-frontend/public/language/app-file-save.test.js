import { appFileSaver } from './app-file-save.js'

test('without the app bridge there is no saver', () => {
  expect(appFileSaver({})).toBe(null)
  expect(appFileSaver({ FileSaveBridge: {} })).toBe(null)
})

test("the app is asked to save the file and its answer settles the save", async () => {
  const sent = []
  const win = { FileSaveBridge: { postMessage: message => sent.push(JSON.parse(message)) } }
  const save = appFileSaver(win)
  expect(appFileSaver(win)).toBe(save)
  const first = save('{"cards":[]}', 'Food - Cupitor playlist.json')
  const second = save('# Guide', 'Cupitor AI guide.md')
  expect(sent).toEqual([
    { id: '1', name: 'Food - Cupitor playlist.json', text: '{"cards":[]}' },
    { id: '2', name: 'Cupitor AI guide.md', text: '# Guide' }])
  win.cupitorFileSaved('2', 'cancelled')
  win.cupitorFileSaved('1', 'saved')
  win.cupitorFileSaved('1', 'saved')
  await expect(first).resolves.toBe('saved')
  await expect(second).resolves.toBe('cancelled')
})

describe('saveTextFile', () => {
  const { saveTextFile, saveResultMessage, APP_SAVE_MAX_BYTES } = require('./app-file-save.js')
  const browser = () => {
    const clicks = []
    return { clicks, win: { TextEncoder: require('util').TextEncoder, Blob, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, setTimeout: () => {},
      document: { createElement: () => ({ click() { clicks.push(this.download) } }) } } }
  }

  test('in the app, the app saves the file and no browser download starts', async () => {
    const { win, clicks } = browser()
    const sent = []
    win.FileSaveBridge = { postMessage: m => { sent.push(JSON.parse(m)); win.cupitorFileSaved(JSON.parse(m).id, 'saved') } }
    await expect(saveTextFile('{"a":1}', 'calls.json', { win })).resolves.toBe('saved')
    expect(sent.map(m => [m.name, m.text])).toEqual([['calls.json', '{"a":1}']])
    expect(clicks).toEqual([])
  })

  const timers = win => Object.assign(win, { setTimeout: (fn, ms) => { win.pendingTimer = fn; return 1 }, clearTimeout() {} })

  test('in an older app, text over 5 MB is not sent', async () => {
    const { win } = browser()
    timers(win)
    const sent = []
    win.FileSaveBridge = { postMessage: m => sent.push(JSON.parse(m)) }
    const result = saveTextFile('x'.repeat(APP_SAVE_MAX_BYTES + 1), 'big.json', { win })
    await Promise.resolve()
    expect(sent.map(m => m.op)).toEqual(['limits'])
    win.pendingTimer()  // the older app never answers
    await expect(result).resolves.toBe('needs-update')
    expect(sent.length).toBe(1)
  })

  test('an app that takes more saves larger text', async () => {
    const { win } = browser()
    timers(win)
    const sent = []
    win.FileSaveBridge = { postMessage: m => {
      const body = JSON.parse(m); sent.push(body)
      if (body.op === 'limits') win.cupitorFileSaveLimit(body.id, 50e6)
      else win.cupitorFileSaved(body.id, 'saved')
    } }
    await expect(saveTextFile('x'.repeat(APP_SAVE_MAX_BYTES + 1), 'big.json', { win })).resolves.toBe('saved')
    expect(sent.map(m => m.op || m.name)).toEqual(['limits', 'big.json'])
    expect(win.cupitorFileSaveLimit).toBeUndefined()
  })

  test('in a browser, the file downloads', async () => {
    const { win, clicks } = browser()
    await expect(saveTextFile('{}', 'calls.json', { win })).resolves.toBe('downloaded')
    expect(clicks).toEqual(['calls.json'])
  })

  test('messages', () => {
    expect(saveResultMessage('saved', 'a.json')).toBe('Saved a.json.')
    expect(saveResultMessage('failed', 'a.json')).toBe('Could not save a.json.')
    expect(saveResultMessage('needs-update', 'a.json')).toMatch(/Update the app/)
    expect(saveResultMessage('too-large', 'a.json')).toBe('a.json is too large to save from the app.')
    expect(saveResultMessage('cancelled', 'a.json')).toBe('')
    expect(saveResultMessage('downloaded', 'a.json')).toBe('')
  })
})
