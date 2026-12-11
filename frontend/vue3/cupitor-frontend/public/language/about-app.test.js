import { aboutAppPrompt, renderAboutApp, AI_CHATS, APP_GUIDE_FILE_NAME } from './about-app.js'

const GUIDE = 'https://trexsatya.github.io/language/skills/cupitor-app-guide/SKILL.md'
const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const byText = text => [...document.querySelectorAll('a,button')].find(node => node.textContent.trim() === text)

function render(options = {}) {
  document.body.innerHTML = '<div id="about"></div>'
  const calls = { copied: [], saved: [] }
  renderAboutApp(document.getElementById('about'), {
    pageUrl: 'https://trexsatya.github.io/language.html?lang=swedish',
    inApp: () => false,
    loadVideoUrl: async () => '',
    copyText: async text => { calls.copied.push(text); return true },
    fileSaver: () => (text, name, type) => calls.saved.push({ text, name, type }),
    loadGuide: async () => '# Guide',
    ...options,
  })
  return calls
}

test('the prompt links the app guide and asks what the user wants before explaining', () => {
  const prompt = aboutAppPrompt(GUIDE)
  expect(prompt).toContain(GUIDE)
  expect(prompt).toMatch(/what it is for and how to use it/)
  expect(prompt).toMatch(/ask me what I want to use it for/)
})

test('given the help opens, when Ask AI is pressed, then chats open with the prompt already written', () => {
  render()
  const askAi = byText('Ask AI')
  const panel = document.getElementById('aboutAppAi')
  expect(panel.hidden).toBe(true)
  askAi.click()
  expect(panel.hidden).toBe(false)
  expect(askAi.getAttribute('aria-expanded')).toBe('true')
  const prompt = aboutAppPrompt(GUIDE)
  for (const [label, origin, path] of [['Open in ChatGPT', 'https://chatgpt.com', '/'], ['Open in Claude', 'https://claude.ai', '/new']]) {
    const url = new URL(byText(label).href)
    expect([url.origin, url.pathname, url.searchParams.get('q')]).toEqual([origin, path, prompt])
  }
  expect(AI_CHATS.map(chat => chat.name)).toEqual(['ChatGPT', 'Claude'])
})

test('given the reply language changes after the help is drawn, when the user acts, then the prompt uses the new language', async () => {
  let reply = { name: 'German', source: 'browser' }
  const calls = render({ replyLanguage: () => reply })
  reply = { name: 'Hindi', source: 'setting' }
  byText('Ask AI').click()
  const q = label => new URL(byText(label).href).searchParams.get('q')
  expect(q('Open in ChatGPT')).toContain('Talk to me in Hindi.')
  expect(document.querySelector('.about-app-prompt').value).toContain('Talk to me in Hindi.')
  reply = { name: 'French', source: 'setting' }
  const chat = byText('Open in Claude')
  chat.addEventListener('click', e => e.preventDefault())
  chat.click()
  expect(q('Open in Claude')).toContain('Talk to me in French.')
  reply = { name: 'Swedish', source: 'setting' }
  byText('Copy question for another AI').click()
  await flush()
  expect(calls.copied[0]).toContain('Talk to me in Swedish.')
})

test('given a browser, links open a new tab; given the app, they load in place for the app to catch', () => {
  let inApp = false
  render({ inApp: () => inApp })
  const chat = byText('Open in ChatGPT')
  chat.addEventListener('click', e => e.preventDefault()) // jsdom cannot navigate
  chat.click()
  expect(chat.target).toBe('_blank')
  expect(chat.rel).toBe('noopener noreferrer')
  inApp = true
  chat.click()
  expect(chat.hasAttribute('target')).toBe(false)
})

test('when the question is copied, then the status says so; when copying is blocked, the question is shown selected', async () => {
  const calls = render()
  byText('Copy question for another AI').click()
  await flush()
  expect(calls.copied[0]).toBe(aboutAppPrompt(GUIDE))
  expect(aboutAppPrompt(GUIDE, { name: 'Hindi', source: 'setting' })).toContain("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first.")
  expect(aboutAppPrompt(GUIDE)).toContain('Ask me first which language I prefer you to talk in.')
  expect(document.querySelector('[role=status]').textContent).toMatch(/Copied/)
  expect(document.querySelector('.about-app-prompt').hidden).toBe(true)

  render({ copyText: async () => false })
  byText('Copy question for another AI').click()
  await flush()
  expect(document.querySelector('.about-app-prompt').hidden).toBe(false)
  expect(document.querySelector('[role=status]').textContent).toMatch(/blocked/)
})

test('Get the guide saves it where files can be saved, and copies it elsewhere', async () => {
  const calls = render()
  byText('Get the guide').click()
  await flush()
  expect(calls.saved).toEqual([{ text: '# Guide', name: APP_GUIDE_FILE_NAME, type: 'text/markdown' }])

  const copyCalls = render({ fileSaver: () => null })
  byText('Get the guide').click()
  await flush()
  expect(copyCalls.copied).toEqual(['# Guide'])
  expect(document.querySelector('[role=status]').textContent).toMatch(/Copied the guide/)

  render({ loadGuide: async () => { throw new Error('offline') } })
  byText('Get the guide').click()
  await flush()
  expect(document.querySelector('[role=status]').textContent).toMatch(/Could not load the guide/)
})

test('Watch a video shows only once a video link is configured', async () => {
  render()
  await flush()
  expect(byText('Watch a video').hidden).toBe(true)

  render({ loadVideoUrl: async () => 'https://youtu.be/abc' })
  await flush()
  expect(byText('Watch a video').hidden).toBe(false)
  expect(byText('Watch a video').href).toBe('https://youtu.be/abc')

  render({ loadVideoUrl: async () => { throw new Error('offline') } })
  await flush()
  expect(byText('Watch a video').hidden).toBe(true)
})
