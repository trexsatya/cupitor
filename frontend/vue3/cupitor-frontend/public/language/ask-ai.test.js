import { askAiPrompt, guideUrl, openAskAiDialog, GUIDE_FILE_NAME } from './ask-ai.js'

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
  expect(d.querySelector('h2').textContent).toBe('Ask AI to create a playlist')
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
