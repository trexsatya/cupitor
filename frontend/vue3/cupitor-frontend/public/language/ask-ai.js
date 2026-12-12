// "Ask AI to create …": a prompt the learner pastes into any AI chat. It links
// to the Cupitor guide and has the AI ask about anything unclear before it
// writes, so the result fits the app the first time. What the AI makes comes
// back through the same dialog, as a file or a pasted reply.

import { makeSearchable } from './searchable-select.js'
import { aiReplyLanguageLine } from './ai-reply-language.js'

export const GUIDE_PATH = 'language/skills/cupitor-language-content/SKILL.md'
export const GUIDE_FILE_NAME = 'Cupitor AI guide.md'
// The guide must be reachable by the AI, so a page served from this computer
// or a private network links to the published site instead.
const PUBLISHED_SITE = 'https://trexsatya.github.io/'
const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.+\.(localhost|local|test))$/i
export const MAX_FILE_BYTES = 2000000

// `path`: which guide, relative to the site root.
export function guideUrl(pageUrl, path = GUIDE_PATH) {
  try {
    const page = new URL(pageUrl)
    if ((page.protocol === 'https:' || page.protocol === 'http:') && !PRIVATE_HOST.test(page.hostname)) {
      return new URL(path, page).href
    }
  } catch (_) { /* not a URL: use the published guide */ }
  return new URL(path, PUBLISHED_SITE).href
}

const IMAGE_RULE = 'Images must be links to image files online (https://…), never image data. ' +
  'Use only links you are sure work, or links I give you.'
export const JSON_FILES = '.json,application/json,.txt,text/plain'

export const ASK_AI_KINDS = {
  playlist: {
    title: 'Ask AI to create or edit a playlist',
    noun: 'playlist',
    task: 'create a new playlist of flashcards',
    section: 'section "2. Playlists", part "B. Playlist of flashcards"',
    questions: [
      'what the playlist is about, and how many cards it should have',
      'my level, what goes on the front ("source") and the back ("target") of each card, and which language each side is in',
      `whether the cards should have images. ${IMAGE_RULE}`,
    ],
    result: "give me the playlist as a .json file to download if you can create files. If you can't, reply with it " +
      'as one JSON code block. Use the format the guide shows either way. Give every card a "sourceLanguage" and a ' +
      '"targetLanguage": the language its source and its target are written in, as a language tag such as "sv-SE" ' +
      'or "en-GB". The app reads each side aloud in that language.',
    accept: JSON_FILES,
  },
  'word-map': {
    title: 'Ask AI to create a word map',
    noun: 'word map',
    task: 'create a word map',
    section: 'section "3. Word maps"',
    questions: [
      'which word or topic goes in the middle',
      'how many words it should hold, and how they connect (for example forms, synonyms or examples)',
      `whether the words should have images. ${IMAGE_RULE}`,
    ],
    result: "give me the map as a .json file to download if you can create files. If you can't, reply with it " +
      'as one JSON code block. Use the format the guide shows either way.',
    accept: JSON_FILES,
  },
  vocabulary: {
    title: 'Ask AI to write vocabulary',
    noun: 'vocabulary',
    task: 'write new vocabulary lines',
    section: 'section "1. Vocabulary"',
    questions: [
      'the topic, and how many lines',
      'my level',
      'which category the lines belong to',
    ],
    result: "give me the lines as a .txt file to download if you can create files. If you can't, reply with them " +
      'in one code block. Put each category\'s lines under a "# Category" line, and use the line format the guide shows.',
    accept: '.txt,.md,text/plain,text/markdown',
  },
  'study-calls': {
    title: 'Ask AI to write study calls',
    noun: 'study calls',
    task: 'write questions for study calls: the app rings me and reads each question aloud, and I answer by voice',
    section: 'section "6. Study calls"',
    questions: [
      'the topic, and how many questions',
      'my level',
      'whether I pick from alternatives or say the answer myself',
    ],
    result: "give me the calls as a .json file to download if you can create files. If you can't, reply with them " +
      'as one JSON code block. Use the format the guide shows either way.',
    accept: JSON_FILES,
  },
}

const languageName = language => {
  const name = String(language || '').trim()
  return name ? name[0].toUpperCase() + name.slice(1) : 'a language'
}

export function askAiPrompt(kind, { language, guide, replyLanguage }) {
  const { task, section, questions, result } = ASK_AI_KINDS[kind]
  return [
    `I'm learning ${languageName(language)} with the Cupitor language app. Please help me ${task}.`,
    aiReplyLanguageLine(replyLanguage, 'the content you write'),
    '',
    `First read the Cupitor guide, ${section}: ${guide}`,
    "If you can't open the link, tell me and I'll attach the guide.",
    '',
    'Before you write anything, ask me in one message about whatever my request leaves unclear, such as:',
    ...questions.map((question, i) => `- ${question}${i === questions.length - 1 ? '' : ';'}`),
    '',
    `Then ${result}`,
  ].join('\n')
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function button(text, className) {
  const node = element('button', text, `lang-tool-btn ${className}`)
  node.type = 'button'
  return node
}

// A toolbar button with a magic wand icon. Its label hides on phones (see
// .ask-ai-btn in language.css), leaving the icon with the same accessible name.
export function askAiButton(label, onClick) {
  const node = element('button', '', 'lang-tool-btn ask-ai-btn')
  node.type = 'button'
  node.title = label
  node.setAttribute('aria-label', label)
  const icon = element('i', '', 'fas fa-magic')
  icon.setAttribute('aria-hidden', 'true')
  node.append(icon, element('span', label, 'ask-ai-btn-label'))
  node.addEventListener('click', onClick)
  return node
}

// FileReader rather than Blob.text(), which older in-app web views lack.
export function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read the file.'))
    reader.readAsText(file)
  })
}

const DIALOG_ID = 'askAiDialog'

// `saveFile(text, name, type)`: null where files can't be saved (the
// installed app's web view); the guide is then copied instead.
// `loadGuide()`: the guide's text. `importContent(text, destination)`: brings
// in what the AI made and returns a message, or throws with one.
// `destination` (optional) asks where the import goes before importing:
// `{ label, options: [{ value, label }], value }`; the chosen value is passed
// to importContent.
// `update` adds a second side next to the prompt (vocabulary's Update,
// playlists' Edit):
// `{ initialMode, canOpen(), build(container, dialog) → { refresh() }, remember(mode),
//    labels?: { new, update }, title? }`. Labels default to New / Update; the
// heading on the second side defaults to the vocabulary update title.
// While the second side applies changes it marks the dialog data-busy, and
// the close buttons wait.
// `material`: optional. A choice of what the AI writes about, and the text
// each choice adds to the prompt ({label, options: [{value, label}], text}).
export function openAskAiDialog({ kind, language, replyLanguage, guide, copyText, saveFile, loadGuide, importContent, destination, update, material }) {
  document.getElementById(DIALOG_ID)?.close()
  const { title, noun, accept } = ASK_AI_KINDS[kind]
  const prompt = askAiPrompt(kind, { language, guide, replyLanguage: replyLanguage?.() })
  const dialog = element('dialog', '', 'ai-exchange ask-ai')
  dialog.id = DIALOG_ID
  dialog.setAttribute('aria-labelledby', 'askAiTitle')
  dialog.addEventListener('close', () => dialog.remove())

  const header = element('div', '', 'ai-exchange-header')
  const heading = element('h2', title)
  heading.id = 'askAiTitle'
  const closeIcon = element('button', '✕', 'ai-exchange-close ask-ai-close')
  closeIcon.type = 'button'
  closeIcon.setAttribute('aria-label', 'Close')
  header.append(heading, closeIcon)

  const help = element('p', 'Paste this into your AI chat (ChatGPT, Claude, Gemini or another). ' +
    'The AI reads the Cupitor guide, asks what it needs to know, then writes it.', 'ai-exchange-help')
  const box = element('textarea', '', 'ask-ai-prompt')
  box.readOnly = true
  box.rows = 9
  box.value = prompt
  box.setAttribute('aria-label', 'Prompt for your AI chat')
  const materialSelect = element('select', '', 'ask-ai-material')
  const materialField = element('label', '', 'ai-exchange-field ask-ai-material-field')
  if (material) {
    for (const { value, label } of material.options) {
      const choice = element('option', label)
      choice.value = value
      materialSelect.append(choice)
    }
    materialField.append(element('span', material.label), materialSelect)
    materialSelect.addEventListener('change', () => {
      const extra = materialSelect.value ? material.text(materialSelect.value) : ''
      box.value = extra ? `${prompt}\n\n${extra}` : prompt
    })
  }

  const canSave = typeof saveFile === 'function'
  const copyButton = button('Copy prompt', 'ask-ai-copy')
  const guideButton = button(canSave ? 'Download AI guide' : 'Copy AI guide', 'ask-ai-guide')
  const row = element('div', '', 'ai-exchange-copy-row')
  row.append(copyButton, guideButton)
  const copyStatus = element('p', '', 'ai-exchange-status ask-ai-copy-status')
  copyStatus.setAttribute('role', 'status')

  const importHeading = element('h3', `Bring in the AI's ${noun}`, 'ask-ai-import-heading')
  const importHelp = element('p', "When the AI replies, import its file, or paste its whole reply below.", 'ai-exchange-help')
  const fileInput = element('input', '', 'ask-ai-file')
  fileInput.type = 'file'
  fileInput.accept = accept
  fileInput.hidden = true
  const fileButton = button('Import file…', 'ask-ai-import-file')
  const paste = element('textarea', '', 'ask-ai-reply')
  paste.spellcheck = false
  paste.setAttribute('aria-label', "The AI's reply")
  const pasteButton = button('Import pasted reply', 'ask-ai-import-paste')
  const importRow = element('div', '', 'ai-exchange-copy-row')
  importRow.append(fileButton, pasteButton)
  const destinationSelect = element('select', '', 'ask-ai-destination')
  const destinationField = element('label', '', 'ai-exchange-field ask-ai-destination-field')
  if (destination) {
    for (const { value, label } of destination.options) {
      const choice = element('option', label)
      choice.value = value
      destinationSelect.append(choice)
    }
    destinationSelect.value = destination.value ?? ''
    destinationField.append(element('span', destination.label), destinationSelect)
  }
  const importStatus = element('p', '', 'ai-exchange-status ask-ai-import-status')
  importStatus.setAttribute('role', 'status')

  const actions = element('div', '', 'ai-exchange-actions')
  const close = button('Close', 'ask-ai-done')
  actions.append(close)

  copyButton.addEventListener('click', async () => {
    const copied = await copyText(box.value)
    if (!copied) {
      box.focus()
      box.select()
    }
    copyStatus.textContent = copied ? 'Copied. Paste it into your AI chat.' : 'Your browser blocked copying. The prompt is selected: copy it.'
  })

  guideButton.addEventListener('click', async () => {
    let text
    try {
      text = await loadGuide()
    } catch (_) {
      copyStatus.textContent = 'Could not load the guide. The AI can still open the link in the prompt.'
      return
    }
    if (canSave) {
      saveFile(text, GUIDE_FILE_NAME, 'text/markdown')
      copyStatus.textContent = `Saved "${GUIDE_FILE_NAME}". Attach it in your AI chat if the AI can't open the link.`
    } else {
      copyStatus.textContent = (await copyText(text))
        ? "Copied the guide. Paste it into your AI chat if the AI can't open the link."
        : 'Your browser blocked copying the guide. The AI can still open the link in the prompt.'
    }
  })

  let importing = false
  async function bringIn(text) {
    if (importing) return false
    importing = true
    fileButton.disabled = pasteButton.disabled = destinationSelect.disabled = true
    try {
      importStatus.textContent = await (destination ? importContent(text, destinationSelect.value) : importContent(text))
      return true
    } catch (error) {
      importStatus.textContent = error.message || 'Could not import it.'
      return false
    } finally {
      importing = false
      fileButton.disabled = pasteButton.disabled = destinationSelect.disabled = false
    }
  }

  fileButton.addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', async () => {
    const [file] = fileInput.files || []
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      importStatus.textContent = 'The file is too big (over 2 MB).'
    } else {
      try {
        await bringIn(await readFileText(file))
      } catch (error) {
        importStatus.textContent = error.message
      }
    }
    fileInput.value = ''
  })
  pasteButton.addEventListener('click', async () => {
    if (!paste.value.trim()) {
      importStatus.textContent = "Paste the AI's whole reply first."
      return
    }
    if (await bringIn(paste.value)) paste.value = ''
  })
  const closeUnlessBusy = () => { if (!dialog.dataset.busy) dialog.close() }
  closeIcon.addEventListener('click', closeUnlessBusy)
  close.addEventListener('click', closeUnlessBusy)

  const newParts = [help, ...(material ? [materialField] : []), box, row, copyStatus]
  if (typeof importContent === 'function') {
    newParts.push(importHeading, importHelp, ...(destination ? [destinationField] : []), fileInput, paste, importRow, importStatus)
  }
  if (update) {
    dialog.append(header, ...updateToggle({ dialog, heading, title, newParts, update }), actions)
  } else {
    dialog.append(header, ...newParts, actions)
  }
  // Playlist folders: as many as the learner made.
  if (destination) makeSearchable(destinationSelect)
  if (material) makeSearchable(materialSelect)
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}

const UPDATE_TITLE = 'Ask AI to update vocabulary'
const MODE_LABELS = { new: 'New', update: 'Update' }

// New is the dialog as it is; the second side is built the first time it
// shows. Each side keeps its state while the dialog is open.
function updateToggle({ dialog, heading, title, newParts, update }) {
  const modes = element('div', '', 'ask-ai-modes')
  modes.setAttribute('role', 'group')
  modes.setAttribute('aria-label', 'What to do')
  const labels = { ...MODE_LABELS, ...update.labels }
  const updateTitle = update.title || UPDATE_TITLE
  const buttons = { new: button(labels.new, 'ask-ai-mode'), update: button(labels.update, 'ask-ai-mode') }
  modes.append(buttons.new, buttons.update)
  const newBox = element('div', '', 'ask-ai-new')
  newBox.append(...newParts)
  const updateBox = element('div', '', 'ask-ai-update')
  let built = null

  function show(mode) {
    for (const [name, node] of Object.entries(buttons)) node.setAttribute('aria-pressed', String(name === mode))
    newBox.hidden = mode !== 'new'
    updateBox.hidden = mode !== 'update'
    heading.textContent = mode === 'update' ? updateTitle : title
    if (mode !== 'update') return
    if (built) built.refresh()
    else built = update.build(updateBox, dialog)
  }
  // The choice is remembered before Update reads what this device keeps.
  for (const [mode, node] of Object.entries(buttons)) {
    node.addEventListener('click', () => {
      if (mode === 'update' && !update.canOpen()) return
      update.remember(mode)
      show(mode)
    })
  }
  show(update.initialMode === 'update' && update.canOpen() ? 'update' : 'new')
  return [modes, newBox, updateBox]
}
