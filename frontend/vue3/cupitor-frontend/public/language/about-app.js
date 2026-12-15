// "Tell me about this app" in Cupitor help: an AI chat explains the app from
// the app guide published with this page, or the intro video plays. The
// video link is `introVideoUrl` in cupitor-users' config.json.
// The installed app shows the same choices on its first launch
// (cupitor-flutter lib/about_app.dart); keep the prompt the same in both.

import { guideUrl } from './ask-ai.js'
import { aiReplyLanguageLine } from './ai-reply-language.js'

export const APP_GUIDE_PATH = 'language/skills/cupitor-app-guide/SKILL.md'

export function aboutAppPrompt(guide, replyLanguage) {
  return [
    "I've just started using the Cupitor app. Please tell me what it is for and how to use it.",
    aiReplyLanguageLine(replyLanguage),
    '',
    `First read the Cupitor app guide: ${guide}`,
    "If you can't open the link, tell me and I'll attach the guide.",
    '',
    'Start with a short overview. Then ask me what I want to use it for, such as learning a new ' +
      'language, enriching one I already know, or organising what I learn, and explain the features ' +
      'that fit, step by step.',
  ].join('\n')
}

// Chats that open with the prompt already typed in.
export const AI_CHATS = [
  { name: 'ChatGPT', url: prompt => 'https://chatgpt.com/?q=' + encodeURIComponent(prompt) },
  { name: 'Claude', url: prompt => 'https://claude.ai/new?q=' + encodeURIComponent(prompt) },
]

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

// Inside the installed app a link must load in the page's own frame: the app
// catches it there and opens it in its second window. A browser opens a tab.
// Decided on click, once the app's bridges have surely arrived.
function link(text, href, inApp) {
  const a = element('a', text, 'lang-tool-btn')
  a.href = href
  a.rel = 'noopener noreferrer'
  a.addEventListener('click', () => {
    if (inApp()) a.removeAttribute('target')
    else a.target = '_blank'
  })
  return a
}

export const APP_GUIDE_FILE_NAME = 'Cupitor app guide.md'

// Fills `container` with the section.
// `inApp()`: true inside the installed app.
// `loadVideoUrl()`: the video link, or '' when none is set; the video button
// shows only once there is one. `copyText(text)`: resolves true once copied.
// `fileSaver()`: a `(text, name, type)` saver, or null where files can't be
// saved; the guide is copied instead. `loadGuide()`: the guide's text.
export function renderAboutApp(container, { pageUrl, inApp, loadVideoUrl, copyText, fileSaver, loadGuide, replyLanguage }) {
  if (!container) return
  const guide = guideUrl(pageUrl, APP_GUIDE_PATH)
  // Made again whenever the learner acts, so a changed "I know well" language
  // shows up without reloading the page.
  const makePrompt = () => aboutAppPrompt(guide, replyLanguage?.())
  const prompt = makePrompt()

  const section = element('section', null, 'about-app')
  section.setAttribute('aria-labelledby', 'aboutAppTitle')
  const title = element('h3', 'Tell me about this app')
  title.id = 'aboutAppTitle'
  const intro = element('p', 'Let an AI explain what Cupitor is for and how to use it, or watch a short video.')

  const actions = element('div', null, 'about-app-actions')
  const askAi = element('button', '', 'lang-tool-btn')
  askAi.type = 'button'
  askAi.dataset.feature = 'ai'
  const wand = element('i', '', 'fas fa-magic')
  wand.setAttribute('aria-hidden', 'true')
  askAi.append(wand, ' Ask AI')
  askAi.setAttribute('aria-expanded', 'false')
  askAi.setAttribute('aria-controls', 'aboutAppAi')
  const video = link('', '#', inApp)
  const play = element('i', '', 'fas fa-play-circle')
  play.setAttribute('aria-hidden', 'true')
  video.append(play, ' Watch a video')
  video.hidden = true
  actions.append(askAi, video)

  const ai = element('div', null, 'about-app-ai')
  ai.id = 'aboutAppAi'
  ai.dataset.feature = 'ai'
  ai.hidden = true
  const how = element('p', 'Opens the chat with the question already written. Sign in there if it asks.')
  const chats = element('div', null, 'about-app-actions')
  const chatLinks = AI_CHATS.map(chat => {
    const a = link('Open in ' + chat.name, chat.url(prompt), inApp)
    a.dataset.chat = chat.name
    return a
  })
  chats.append(...chatLinks)
  const refresh = () => {
    const current = makePrompt()
    promptBox.value = current
    chatLinks.forEach((a, i) => { a.href = AI_CHATS[i].url(current) })
    return current
  }
  chatLinks.forEach(a => a.addEventListener('click', refresh))
  const copyButton = element('button', 'Copy question for another AI', 'lang-tool-btn')
  copyButton.type = 'button'
  chats.append(copyButton)
  // Shown, selected, when the browser blocks copying.
  const promptBox = element('textarea', '', 'about-app-prompt')
  promptBox.readOnly = true
  promptBox.value = prompt
  promptBox.setAttribute('aria-label', 'Question for the AI')
  promptBox.hidden = true
  const guideNote = element('p', "If the AI can't open the guide: ", 'about-app-note')
  const guideButton = element('button', 'Get the guide', 'lang-tool-btn')
  guideButton.type = 'button'
  guideNote.append(guideButton)
  const status = element('p', '', 'about-app-status')
  status.setAttribute('role', 'status')
  ai.append(how, chats, promptBox, guideNote, status)

  askAi.addEventListener('click', () => {
    ai.hidden = !ai.hidden
    if (!ai.hidden) refresh()
    askAi.setAttribute('aria-expanded', String(!ai.hidden))
  })
  copyButton.addEventListener('click', async () => {
    const copied = await copyText(refresh())
    promptBox.hidden = copied
    if (!copied) {
      promptBox.focus()
      promptBox.select()
    }
    status.textContent = copied ? 'Copied. Paste it into any AI chat.' : 'Your browser blocked copying. The question is selected: copy it.'
  })
  guideButton.addEventListener('click', async () => {
    let text
    try {
      text = await loadGuide()
    } catch (_) {
      status.textContent = 'Could not load the guide. The AI can still open the link in the question.'
      return
    }
    const saveFile = fileSaver()
    if (saveFile) {
      saveFile(text, APP_GUIDE_FILE_NAME, 'text/markdown')
      status.textContent = `Saved "${APP_GUIDE_FILE_NAME}". Attach it in your AI chat.`
    } else {
      status.textContent = (await copyText(text))
        ? 'Copied the guide. Paste it into your AI chat.'
        : 'Your browser blocked copying the guide. The AI can still open the link in the question.'
    }
  })

  section.append(title, intro, actions, ai)
  container.replaceChildren(section)

  Promise.resolve()
    .then(() => loadVideoUrl())
    .then(url => {
      if (!url) return
      video.href = url
      video.hidden = false
    })
    .catch(() => { /* no video: the button stays hidden */ })
}
