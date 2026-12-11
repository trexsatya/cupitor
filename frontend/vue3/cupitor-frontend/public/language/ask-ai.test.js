import { askAiPrompt, guideUrl, openAskAiDialog, GUIDE_FILE_NAME } from './ask-ai.js'
import { stepSections } from './ai-steps.js'

const GUIDE = 'https://trexsatya.github.io/language/skills/cupitor-language-content/SKILL.md'
const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const open = options => openAskAiDialog({ kind: 'playlist', language: 'swedish', guide: GUIDE, copyText: async () => true,
  saveFile: jest.fn(), loadGuide: async () => '# Guide', importContent: jest.fn(() => 'Imported.'), ...options })

beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

test('the guide link sits next to the page, or on the public site when the page is not public', () => {
  expect(guideUrl('https://trexsatya.github.io/language.html?lang=swedish')).toBe(GUIDE)
  expect(guideUrl('https://example.org/app/language.html')).toBe('https://example.org/app/language/skills/cupitor-language-content/SKILL.md')
  for (const local of ['http://127.0.0.1:3000/language.html', 'http://localhost:3000/language.html', 'http://192.168.1.20:3000/language.html',
    'http://10.0.0.5/language.html', 'http://cupitor.test/language.html', 'file:///Users/me/language.html', 'not a url']) {
    expect(guideUrl(local)).toBe(GUIDE)
  }
})

test('each prompt names the language, links the guide, asks before writing and asks for a file', () => {
  for (const [kind, file] of [['playlist', '.json'], ['word-map', '.json'], ['vocabulary', '.txt']]) {
    expect(askAiPrompt(kind, { language: 'swedish', guide: GUIDE, replyLanguage: { name: 'Hindi', source: 'setting' } }))
      .toContain("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first.")
    expect(askAiPrompt(kind, { language: 'swedish', guide: GUIDE })).toContain('Ask me first which language I prefer you to talk in.')
    const prompt = askAiPrompt(kind, { language: 'swedish', guide: GUIDE })
    expect(prompt.startsWith("I'm learning Swedish with the Cupitor language app.")).toBe(true)
    expect(prompt).toContain(GUIDE)
    expect(prompt).toContain("If you can't open the link, tell me and I'll attach the guide.")
    expect(prompt).toContain('Before you write anything, ask me in one message about whatever my request leaves unclear')
    expect(prompt).toContain(`as a ${file} file to download if you can create files`)
  }
})

test('playlist and word map prompts ask about images; the vocabulary prompt groups lines by category', () => {
  const rule = 'Images must be links to image files online (https://…), never image data. Use only links you are sure work, or links I give you.'
  expect(askAiPrompt('playlist', { language: 'spanish', guide: GUIDE })).toContain(rule)
  expect(askAiPrompt('word-map', { language: 'spanish', guide: GUIDE })).toContain(rule)
  const vocabulary = askAiPrompt('vocabulary', { language: 'spanish', guide: GUIDE })
  expect(vocabulary).not.toContain('image')
  expect(vocabulary).toContain('Put each category\'s lines under a "# Category" line')
})

test('the dialog shows the prompt read-only and copies it', async () => {
  const copyText = jest.fn(async () => true)
  const d = open({ copyText })
  expect(d.open).toBe(true)
  expect(d.querySelector('h2').textContent).toBe('Ask AI to create or edit a playlist')
  const box = d.querySelector('textarea.ask-ai-prompt')
  expect([box.readOnly, box.value]).toEqual([true, askAiPrompt('playlist', { language: 'swedish', guide: GUIDE })])
  d.querySelector('button.ask-ai-copy').click(); await flush()
  expect(copyText).toHaveBeenCalledWith(box.value)
  expect(d.querySelector('.ask-ai-copy-status').textContent).toBe('Copied. Paste it into your AI chat.')
})

test('a blocked clipboard selects the prompt so it can be copied by hand', async () => {
  const d = open({ kind: 'vocabulary', copyText: async () => false })
  d.querySelector('button.ask-ai-copy').click(); await flush()
  const box = d.querySelector('textarea.ask-ai-prompt')
  expect([box.selectionStart, box.selectionEnd]).toEqual([0, box.value.length])
  expect(d.querySelector('.ask-ai-copy-status').textContent).toBe('Your browser blocked copying. The prompt is selected: copy it.')
})

test('Download AI guide saves the guide as a Markdown file', async () => {
  const saveFile = jest.fn()
  const d = open({ saveFile, loadGuide: async () => '# Cupitor guide' })
  const button = d.querySelector('button.ask-ai-guide')
  expect(button.textContent).toBe('Download AI guide')
  button.click(); await flush()
  expect(saveFile).toHaveBeenCalledWith('# Cupitor guide', GUIDE_FILE_NAME, 'text/markdown')
  expect(d.querySelector('.ask-ai-copy-status').textContent).toBe(
    `Saved "${GUIDE_FILE_NAME}". Attach it in your AI chat if the AI can't open the link.`)
})

test('where files cannot be saved the guide is copied instead; a guide that cannot load is reported', async () => {
  const copyText = jest.fn(async () => true)
  const d = open({ saveFile: null, copyText, loadGuide: async () => '# Cupitor guide' })
  const button = d.querySelector('button.ask-ai-guide')
  expect(button.textContent).toBe('Copy AI guide')
  button.click(); await flush()
  expect(copyText).toHaveBeenCalledWith('# Cupitor guide')
  expect(d.querySelector('.ask-ai-copy-status').textContent).toBe("Copied the guide. Paste it into your AI chat if the AI can't open the link.")
  const e = open({ loadGuide: async () => { throw new Error('offline') } })
  e.querySelector('button.ask-ai-guide').click(); await flush()
  expect(e.querySelector('.ask-ai-copy-status').textContent).toBe("Could not load the guide. The AI can still open the link in the prompt.")
})

test("a pasted reply is imported; the message shows and the box empties, or the error shows and the text stays", async () => {
  const importContent = jest.fn(text => { if (text === 'bad') throw new Error('No Cupitor block found.'); return 'Created "Food" with 3 cards.' })
  const d = open({ importContent })
  expect(d.querySelector('h3').textContent).toBe("Bring in the AI's playlist")
  const paste = d.querySelector('textarea.ask-ai-reply')
  const button = d.querySelector('button.ask-ai-import-paste')
  paste.value = 'bad'; button.click(); await flush()
  expect([d.querySelector('.ask-ai-import-status').textContent, paste.value]).toEqual(['No Cupitor block found.', 'bad'])
  paste.value = '  '; button.click(); await flush()
  expect(d.querySelector('.ask-ai-import-status').textContent).toBe("Paste the AI's whole reply first.")
  paste.value = '{"cupitor":"playlist"}'; button.click(); await flush()
  expect(importContent).toHaveBeenLastCalledWith('{"cupitor":"playlist"}')
  expect([d.querySelector('.ask-ai-import-status').textContent, paste.value]).toEqual(['Created "Food" with 3 cards.', ''])
})

test('a file the AI made is read and imported; a file over 2 MB is refused', async () => {
  const importContent = jest.fn(async () => 'Added 2 lines to "Food".')
  const d = open({ kind: 'vocabulary', importContent })
  expect(d.querySelector('h3').textContent).toBe("Bring in the AI's vocabulary")
  const input = d.querySelector('input.ask-ai-file')
  expect([input.type, input.accept]).toEqual(['file', '.txt,.md,text/plain,text/markdown'])
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['# Food\n(eat)|äta|'], 'words.txt', { type: 'text/plain' })] })
  input.dispatchEvent(new Event('change')); await flush(); await flush()
  expect(importContent).toHaveBeenCalledWith('# Food\n(eat)|äta|')
  expect(d.querySelector('.ask-ai-import-status').textContent).toBe('Added 2 lines to "Food".')
  Object.defineProperty(input, 'files', { configurable: true, value: [{ size: 2000001, name: 'huge.txt' }] })
  input.dispatchEvent(new Event('change')); await flush()
  expect(d.querySelector('.ask-ai-import-status').textContent).toBe('The file is too big (over 2 MB).')
  expect(importContent).toHaveBeenCalledTimes(1)
})

test('closing removes the dialog', () => {
  const d = open({})
  d.querySelector('button.ask-ai-done').click()
  expect(d.isConnected).toBe(false)
})

// Update: a second side of Ask AI to write vocabulary.
function updateOptions(over = {}) {
  const built = { refresh: jest.fn() }
  return {
    built,
    update: {
      initialMode: 'new',
      canOpen: jest.fn(() => true),
      build: jest.fn((container, dialog) => {
        const steps = stepSections({ dialog, prefix: 'upd', titles: ['A', 'B', 'C', 'D'] })
        container.append(...steps.nodes)
        built.steps = steps
        return built
      }),
      remember: jest.fn(),
      ...over,
    },
  }
}
const modeButton = (d, name) => [...d.querySelectorAll('.ask-ai-mode')].find(b => b.textContent === name)

test('vocabulary shows New and Update; Update swaps the content and the heading, and each side keeps its state', () => {
  const { update, built } = updateOptions()
  const d = open({ kind: 'vocabulary', update })
  const modes = d.querySelector('.ask-ai-modes')
  expect([modes.getAttribute('role'), modes.getAttribute('aria-label')]).toEqual(['group', 'What to do'])
  expect([...d.querySelectorAll('.ask-ai-mode')].map(b => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['New', 'true'], ['Update', 'false']])
  expect(d.querySelector('h2').textContent).toBe('Ask AI to write vocabulary')
  expect(d.querySelector('.ask-ai-update').hidden).toBe(true)
  d.querySelector('textarea.ask-ai-reply').value = 'half-pasted reply'
  modeButton(d, 'Update').click()
  expect(d.querySelector('h2').textContent).toBe('Ask AI to update vocabulary')
  expect([d.querySelector('.ask-ai-new').hidden, d.querySelector('.ask-ai-update').hidden]).toEqual([true, false])
  expect(update.build).toHaveBeenCalledTimes(1)
  expect(update.build.mock.calls[0][1]).toBe(d)
  expect(update.remember).toHaveBeenLastCalledWith('update')
  modeButton(d, 'New').click()
  modeButton(d, 'Update').click()
  expect(update.build).toHaveBeenCalledTimes(1)
  expect(built.refresh).toHaveBeenCalledTimes(1)
  modeButton(d, 'New').click()
  expect(d.querySelector('textarea.ask-ai-reply').value).toBe('half-pasted reply')
  expect(update.remember).toHaveBeenLastCalledWith('new')
})

test('Update stays on New when it cannot open, and the dialog opens on the side used last', () => {
  const blocked = updateOptions({ canOpen: jest.fn(() => false) })
  const d = open({ kind: 'vocabulary', update: blocked.update })
  modeButton(d, 'Update').click()
  expect(d.querySelector('.ask-ai-update').hidden).toBe(true)
  expect(modeButton(d, 'New').getAttribute('aria-pressed')).toBe('true')
  expect(blocked.update.build).not.toHaveBeenCalled()
  const last = updateOptions({ initialMode: 'update' })
  const e = open({ kind: 'vocabulary', update: last.update })
  expect(e.querySelector('.ask-ai-update').hidden).toBe(false)
  expect(e.querySelector('h2').textContent).toBe('Ask AI to update vocabulary')
  expect(last.update.remember).not.toHaveBeenCalled()
})

test('playlists and word maps show no toggle', () => {
  for (const kind of ['playlist', 'word-map']) {
    const d = open({ kind })
    expect(d.querySelector('.ask-ai-modes')).toBeNull()
    expect(d.querySelector('.ask-ai-new')).toBeNull()
  }
})

test('Escape does not close the dialog while Update is saving', () => {
  const { update, built } = updateOptions()
  const d = open({ kind: 'vocabulary', update })
  modeButton(d, 'Update').click()
  built.steps.setBusy(true)
  expect(modeButton(d, 'New').disabled).toBe(true)
  const cancel = new Event('cancel', { cancelable: true })
  d.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true)
})

test('a playlist side can carry its own labels and keep the heading; close waits while it is busy', () => {
  const { update } = updateOptions({ labels: { new: 'Create', update: 'Edit' }, title: 'Ask AI to create or edit a playlist' })
  const d = open({ update })
  expect([...d.querySelectorAll('.ask-ai-mode')].map(b => b.textContent)).toEqual(['Create', 'Edit'])
  modeButton(d, 'Edit').click()
  expect(d.querySelector('h2').textContent).toBe('Ask AI to create or edit a playlist')
  expect(d.querySelector('.ask-ai-update').hidden).toBe(false)
  d.dataset.busy = 'true'
  d.querySelector('button.ask-ai-done').click()
  d.querySelector('button.ask-ai-close').click()
  expect(d.isConnected).toBe(true)
  delete d.dataset.busy
  d.querySelector('button.ask-ai-done').click()
  expect(d.isConnected).toBe(false)
})

test('a destination is chosen before importing and passed with what is imported', async () => {
  const importContent = jest.fn(() => 'Created "Food" in "Spanish/Travel" with 1 card.')
  const d = open({ importContent, destination: { label: 'Folder', value: 'Spanish',
    options: [{ value: '', label: 'Unfiled' }, { value: 'Spanish', label: 'Spanish' }, { value: 'Spanish/Travel', label: 'Spanish/Travel' }] } })
  const select = d.querySelector('select.ask-ai-destination')
  expect(select.closest('label').textContent.startsWith('Folder')).toBe(true)
  expect([...select.options].map(o => o.textContent)).toEqual(['Unfiled', 'Spanish', 'Spanish/Travel'])
  expect(select.value).toBe('Spanish')
  // It sits above the import buttons, so it is decided first.
  expect(select.compareDocumentPosition(d.querySelector('button.ask-ai-import-file')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  select.value = 'Spanish/Travel'
  d.querySelector('textarea.ask-ai-reply').value = 'reply'
  d.querySelector('button.ask-ai-import-paste').click(); await flush()
  expect(importContent).toHaveBeenLastCalledWith('reply', 'Spanish/Travel')
})
test('without a destination there is no picker and nothing extra is passed', async () => {
  const importContent = jest.fn(() => 'Imported.')
  const d = open({ importContent })
  expect(d.querySelector('select.ask-ai-destination')).toBe(null)
  d.querySelector('textarea.ask-ai-reply').value = 'reply'
  d.querySelector('button.ask-ai-import-paste').click(); await flush()
  expect(importContent.mock.lastCall).toEqual(['reply'])
})
