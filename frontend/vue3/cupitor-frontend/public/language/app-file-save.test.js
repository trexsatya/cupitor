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
