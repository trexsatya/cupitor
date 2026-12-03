import { openAiExchangeDialog } from './ai-exchange-dialog.js'

const entries = [
  { kind: 'added', after: { type: 'card', source: '<img src=x onerror="window.hacked=1">', target: 'T' }, ticked: true },
  { kind: 'changed', id: 'mc-a', before: { source: 'A' }, after: { source: 'B' }, ticked: true },
  { kind: 'removed', id: 'mc-b', before: { source: 'C' }, ticked: false },
  { kind: 'invalid', after: { type: 'clip' }, reason: "New clips can't be added; add a card instead.", ticked: false }]
const provider = (apply = jest.fn(() => 'Applied 2 changes.')) => ({ type: 'playlist', label: 'Playlist',
  scopes: () => [{ value: 'P', label: 'P' }], copy: () => 'COPY', review: () => ({ review: { entries, usedSnapshot: true }, warnings: ['w1'] }), apply })

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

test('review shows counts, default ticks, escaped text and applies only ticked entries', async () => {
  const p = provider(); const d = openAiExchangeDialog({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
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
test('a blocked clipboard shows the copy text in a read-only box', async () => {
  const d = openAiExchangeDialog({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => false })
  d.querySelector('button.ai-exchange-copy').click(); await Promise.resolve(); await Promise.resolve()
  const box = d.querySelector('textarea.ai-exchange-copy-text')
  expect([box.readOnly, box.value, box.hidden]).toEqual([true, 'COPY', false])
})
test('without a snapshot, changed items come with a check-them notice', () => {
  const p = { ...provider(), review: () => ({ review: { entries, usedSnapshot: false }, warnings: [] }) }
  const d = openAiExchangeDialog({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  expect(d.querySelector('.ai-exchange-warnings').textContent)
    .toContain('Compared with what is in the app now. Check changed items: edits made after copying could be undone.')
})
test('a review error is shown and nothing can be applied', () => {
  const p = { ...provider(), review: () => { throw new Error('No Cupitor block found.') } }
  const d = openAiExchangeDialog({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  expect(d.querySelector('[role=status]').textContent).toBe('No Cupitor block found.')
  expect(d.querySelector('button.ai-exchange-apply').disabled).toBe(true)
})
test('after applying, the message shows and the used reply and copy text are cleared', async () => {
  const d = openAiExchangeDialog({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => false })
  d.querySelector('button.ai-exchange-copy').click(); await Promise.resolve(); await Promise.resolve()
  d.querySelector('textarea.ai-exchange-paste').value = 'reply'
  d.querySelector('button.ai-exchange-review').click()
  d.querySelector('button.ai-exchange-apply').click(); await Promise.resolve(); await Promise.resolve()
  expect(d.querySelector('[role=status]').textContent).toBe('Applied 2 changes.')
  expect([d.querySelector('textarea.ai-exchange-paste').value, d.querySelector('textarea.ai-exchange-copy-text').hidden]).toEqual(['', true])
  expect(d.querySelectorAll('.ai-exchange-section')).toHaveLength(0)
})
