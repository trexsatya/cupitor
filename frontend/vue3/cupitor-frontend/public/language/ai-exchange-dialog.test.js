import { buildAiExchange } from './ai-exchange-dialog.js'

// The exchange lives inside a host dialog; here the dialog is its container.
function build(options) {
  const dialog = document.createElement('dialog')
  document.body.append(dialog)
  buildAiExchange({ ...options, container: dialog, dialog })
  return dialog
}

const entries = [
  { kind: 'added', after: { type: 'card', source: '<img src=x onerror="window.hacked=1">', target: 'T' }, ticked: true },
  { kind: 'changed', id: 'mc-a', before: { source: 'A' }, after: { source: 'B' }, ticked: true },
  { kind: 'removed', id: 'mc-b', before: { source: 'C' }, ticked: false },
  { kind: 'invalid', after: { type: 'clip' }, reason: "New clips can't be added; add a card instead.", ticked: false }]
const provider = (apply = jest.fn(() => 'Applied 2 changes.')) => ({ type: 'playlist', label: 'Playlist',
  scopes: () => [{ value: 'P', label: 'P' }], exportFile: () => ({ fileName: 'P - Cupitor playlist.json', text: 'FILE' }), review: () => ({ review: { entries, usedSnapshot: true }, warnings: ['w1'] }), apply })

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

test('review shows counts, default ticks, escaped text and applies only ticked entries', async () => {
  const p = provider(); const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('textarea.ai-exchange-paste').value = 'anything'
  d.querySelector('button.ai-exchange-review').click()
  expect([...d.querySelectorAll('.ai-exchange-section h3')].map(h => h.textContent)).toEqual(['Added (1)', 'Changed (1)', 'Removed (1)', 'Not usable (1)'])
  expect(d.querySelector('img')).toBe(null)
  expect(d.textContent).toContain('<img src=x onerror="window.hacked=1">')
  expect(d.querySelector('.ai-exchange-warnings').textContent).toContain('w1')
  const apply = d.querySelector('button.ai-exchange-apply')
  expect(apply.textContent).toBe('Apply 2 changes')
  d.querySelectorAll('.ai-exchange-section input[type=checkbox]')[2].click()
  expect(apply.textContent).toBe('Apply 3 changes')
  apply.click()
  expect(p.apply.mock.calls[0][1].filter(e => e.ticked).map(e => e.kind)).toEqual(['added', 'changed', 'removed'])
})
test('Download file saves the file and says what to do with it', () => {
  const saveFile = jest.fn()
  const d = build({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => true, saveFile })
  const download = d.querySelector('button.ai-exchange-download')
  expect(download.textContent).toBe('Download file')
  download.click()
  expect(saveFile).toHaveBeenCalledWith('FILE', 'P - Cupitor playlist.json')
  expect(d.querySelector('[role=status]').textContent).toBe(
    'Saved "P - Cupitor playlist.json". Attach it in your AI chat, ask for the changes you want, then paste the AI\'s reply below.')
})
test('where files cannot be saved, copying is the only way to hand the content over', () => {
  const d = build({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => true, saveFile: null })
  expect(d.querySelector('button.ai-exchange-download').hidden).toBe(true)
  expect(d.querySelector('button.ai-exchange-copy').textContent).toBe('Copy the text')
  expect(d.querySelector('.ai-exchange-help').textContent.startsWith('Copy the content and paste it in your AI chat')).toBe(true)
})
test('a file that cannot be prepared or saved is reported', () => {
  const failing = { ...provider(), exportFile: () => { throw new Error('"P" can\'t be changed here.') } }
  const d = build({ providers: [failing], type: 'playlist', scope: 'P', copyText: async () => true, saveFile: jest.fn() })
  d.querySelector('button.ai-exchange-download').click()
  expect(d.querySelector('[role=status]').textContent).toBe('"P" can\'t be changed here.')
  const e = build({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => true,
    saveFile: () => { throw new Error('') } })
  e.querySelector('button.ai-exchange-download').click()
  expect(e.querySelector('[role=status]').textContent).toBe('Could not save the file.')
})
test('Copy the text instead copies the same text; a blocked clipboard shows it in a read-only box', async () => {
  const copyText = jest.fn(async () => false)
  const d = build({ providers: [provider()], type: 'playlist', scope: 'P', copyText, saveFile: jest.fn() })
  const copy = d.querySelector('button.ai-exchange-copy')
  expect(copy.textContent).toBe('Copy the text instead')
  copy.click(); await Promise.resolve(); await Promise.resolve()
  expect(copyText).toHaveBeenCalledWith('FILE')
  const box = d.querySelector('textarea.ai-exchange-copy-text')
  expect([box.readOnly, box.value, box.hidden]).toEqual([true, 'FILE', false])
})
test('removals say the AI asked for them, and one changed in the app since copying is marked', () => {
  const removal = { kind: 'removed', id: 'mc-b', before: { source: 'C2' }, conflict: true, ticked: false }
  const p = { ...provider(), review: () => ({ review: { entries: [removal], usedSnapshot: true }, warnings: [] }) }
  const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  const section = d.querySelector('.ai-exchange-removed')
  expect(section.querySelector('p.ai-exchange-note').textContent).toBe('The AI asked to remove these. Untick any you want to keep.')
  const item = section.querySelector('li')
  expect(item.classList.contains('ai-exchange-conflict')).toBe(true)
  expect(item.textContent).toContain('Changed in the app since you downloaded or copied it')
  expect(item.querySelector('input').checked).toBe(false)
})
test('without a snapshot, changed items come with a check-them notice', () => {
  const p = { ...provider(), review: () => ({ review: { entries, usedSnapshot: false }, warnings: [] }) }
  const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  expect(d.querySelector('.ai-exchange-warnings').textContent)
    .toContain('Compared with what is in the app now. Check changed items: edits made after downloading or copying could be undone.')
})
test('a review error is shown and nothing can be applied', () => {
  const p = { ...provider(), review: () => { throw new Error('No Cupitor block found.') } }
  const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  expect(d.querySelector('[role=status]').textContent).toBe('No Cupitor block found.')
  expect(d.querySelector('button.ai-exchange-apply').disabled).toBe(true)
})
test('after applying, the message shows and the used reply and copy text are cleared', async () => {
  const d = build({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => false })
  d.querySelector('button.ai-exchange-copy').click(); await Promise.resolve(); await Promise.resolve()
  d.querySelector('textarea.ai-exchange-paste').value = 'reply'
  d.querySelector('button.ai-exchange-review').click()
  d.querySelector('button.ai-exchange-apply').click(); await Promise.resolve(); await Promise.resolve()
  expect(d.querySelector('[role=status]').textContent).toBe('Applied 2 changes.')
  expect([d.querySelector('textarea.ai-exchange-paste').value, d.querySelector('textarea.ai-exchange-copy-text').hidden]).toEqual(['', true])
  expect(d.querySelectorAll('.ai-exchange-section')).toHaveLength(0)
})
test('one kind of content shows no content picker', () => {
  const d = build({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => true })
  expect(d.querySelector('select.ai-exchange-content').closest('label').hidden).toBe(true)
})
test('while applying, the host dialog is busy and Escape does not close it', async () => {
  let finish
  const p = provider(jest.fn(() => new Promise(resolve => { finish = resolve })))
  const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('textarea.ai-exchange-paste').value = 'reply'
  d.querySelector('button.ai-exchange-review').click()
  d.querySelector('button.ai-exchange-apply').click()
  expect(d.dataset.busy).toBe('true')
  const escape = new Event('cancel', { cancelable: true })
  d.dispatchEvent(escape)
  expect(escape.defaultPrevented).toBe(true)
  finish('Applied.'); await Promise.resolve(); await Promise.resolve()
  expect(d.dataset.busy).toBe(undefined)
})
test("Import file reads the AI's file into the reply box and reviews it", async () => {
  const p = { ...provider(), review: jest.fn(provider().review) }
  const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  const input = d.querySelector('input.ai-exchange-file')
  expect(input.accept).toContain('.json')
  expect(d.querySelector('button.ai-exchange-import-file').textContent).toBe('Import file…')
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['{"cupitor":"playlist"}'], 'reply.json', { type: 'application/json' })] })
  input.dispatchEvent(new Event('change'))
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(d.querySelector('textarea.ai-exchange-paste').value).toBe('{"cupitor":"playlist"}')
  expect(p.review).toHaveBeenCalledWith('P', '{"cupitor":"playlist"}')
  expect([...d.querySelectorAll('.ai-exchange-section h3')].length).toBe(4)
})
test('a file over 2 MB is refused without reviewing', async () => {
  const p = { ...provider(), review: jest.fn() }
  const d = build({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  const input = d.querySelector('input.ai-exchange-file')
  Object.defineProperty(input, 'files', { configurable: true, value: [{ size: 3000000, name: 'big.json' }] })
  input.dispatchEvent(new Event('change'))
  await Promise.resolve()
  expect(d.querySelector('[role=status]').textContent).toBe('The file is too big (over 2 MB).')
  expect(p.review).not.toHaveBeenCalled()
})
