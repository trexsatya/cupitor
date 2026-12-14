// The "Ask AI to write hints" window. Four steps: choose the work, give a part
// of the vocabulary to an AI, bring its answer back, check and save. Progress
// lives on this device, so a learner can stop and come back to the same part.
import { findJsonObjects } from './ai-exchange.js'
import { hintsMessage, exportHintsPart, hintsPatch, readHintsAnswer, reviewHints, saveMessage } from './ai-hints-exchange.js'
import { DEFAULT_PART_SIZE, PART_SIZES, findPartExport, hintCategories, hintWords, planParts, progressScope, readHintsProgress,
  recordExport, reviewProgress, setPartStatus, startRound, writeHintsProgress } from './ai-hints-parts.js'
import { markedCategories, readReviewList, removeKeys, writeReviewList } from './ai-hints-review-list.js'
import { answerControls, button, element, field, handOverControls, option, plural, reviewGroups, stepsWindow } from './ai-steps.js'
import { canonicalHintLanguage } from './vocabulary-hints.js'
import { stripBracketHints, stripExpansionMarkers } from './vocab-search.js'
import { makeSearchable } from './searchable-select.js'

const DIALOG_ID = 'aiHintsDialog'
const PREFIX = 'ai-hints'
const OTHER = '\u0000other'
const REFUSAL = 'Choose a language from the list, or type its code, such as bn.'
const HINT_LANGUAGE_CODES = ['ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'es', 'fa', 'fi', 'fr', 'gu', 'he', 'hi', 'hr', 'hu', 'id', 'it',
  'ja', 'kn', 'ko', 'ml', 'mr', 'ms', 'nl', 'no', 'pa', 'pl', 'pt', 'ro', 'ru', 'sk', 'sv', 'ta', 'te', 'th', 'tr', 'uk', 'ur', 'vi', 'zh']
// [group, title, hint, starts open]
const GROUPS = [
  ['added', 'New hints', '', false],
  ['changed', 'Changed hints', '', false],
  ['removed', 'Hints to remove', 'The AI thinks these are wrong. Untick any you want to keep.', true],
  ['check', 'Please check', '', true],
  ['unusable', "Couldn't use", '', false],
]
const MODE_LABELS = { missing: 'Fill in missing hints', all: 'Check and fix all hints', review: 'Hints marked for review' }
const NOTHING_MARKED = 'Mark lines in Edit vocabulary hints first.'

const isEnglish = code => code === 'en' || code.startsWith('en-')
// A form as learners read it, without bracket hints or expansion markers.
const readable = form => stripExpansionMarkers(stripBracketHints(form)).replace(/ {2,}/g, ' ').trim()
const forms = list => (list.length ? list.join(' | ') : '(none)')

export function openAiHintsDialog(app) {
  document.getElementById(DIALOG_ID)?.close()
  const data = readHintsProgress(app.store, app.progressKey)
  let code = app.language
  let category = ''
  let mode = 'missing'
  let ready = false
  let loadFailed = false
  let loadToken = 0
  let review = null // { entries, found, known }
  const canSave = typeof app.saveFile === 'function'
  const last = data.last
  if (last && (last.category === '' || hintCategories(app.vocabulary()).includes(last.category))) {
    category = last.category
    mode = last.mode
  }
  const langName = value => app.languageName(value)
  const reviewing = () => mode === 'review'
  // The marked words come from any category, so the category choice does not apply to them.
  const scopeCategory = () => (reviewing() ? '' : category)
  const categoryName = () => (reviewing() ? 'Marked words' : category || 'All categories')
  // Mid-sentence the missing category reads in lower case.
  const sentenceCategory = () => (reviewing() ? 'the marked words' : category || 'all categories')
  // Word key -> categories it was marked in, for the chosen hint language.
  const marks = () => markedCategories(readReviewList(app.store, app.reviewKey), code)
  function markedWordCount() {
    const marked = marks()
    return hintWords(app.vocabulary()).filter(word => marked.has(word.key)).length
  }
  if (reviewing() && !markedWordCount()) mode = 'missing'

  const titles = ['What should the AI do?', 'Give the words to your AI', "Bring back the AI's answer", 'Check and save']
  const frame = stepsWindow({ id: DIALOG_ID, prefix: PREFIX, heading: 'Ask AI to write hints', titles })
  const { dialog, steps, openStep, setStatus, progressLine, setBusy } = frame

  // Step 1
  const languageSelect = element('select', '', 'ai-hints-language')
  const otherInput = element('input', '', 'ai-hints-other')
  otherInput.setAttribute('list', 'aiHintsLanguageNames')
  otherInput.setAttribute('aria-label', 'Another language')
  otherInput.hidden = true
  const names = element('datalist')
  names.id = 'aiHintsLanguageNames'
  names.append(...HINT_LANGUAGE_CODES.map(value => option(langName(value), '')))
  const categorySelect = element('select', '', 'ai-hints-category')
  const modeBox = element('div', '', 'ai-hints-modes')
  const modeLabels = {}
  const modeInputs = Object.entries(MODE_LABELS).map(([value, label]) => {
    const input = element('input')
    input.type = 'radio'
    input.name = 'ai-hints-mode'
    input.value = value
    const wrap = element('label', '', 'ai-hints-mode')
    modeLabels[value] = element('span', label)
    wrap.append(input, modeLabels[value])
    modeBox.append(wrap)
    return input
  })
  const reviewInput = modeInputs.find(input => input.value === 'review')
  const reviewNote = element('p', NOTHING_MARKED, 'ai-hints-note ai-hints-review-note')
  const countLine = element('p', '', 'ai-hints-count')
  const splitLine = element('p', '', 'ai-hints-split')
  const sizeSelect = element('select', '', 'ai-hints-size')
  sizeSelect.append(...PART_SIZES.map(size => option(String(size), String(size))))
  const restartButton = button('Start from the beginning', 'ai-hints-restart ai-steps-wide')
  const more = element('details', '', 'ai-hints-more')
  more.append(element('summary', 'More options'), field('Words in each part', sizeSelect), restartButton)
  const pickers = element('div', '', 'ai-exchange-pickers')
  pickers.append(field('Hints in', languageSelect), field('Words from', categorySelect))
  steps[0].body.append(pickers, otherInput, names, modeBox, reviewNote, countLine, splitLine, more)

  // Step 2
  const everyWord = element('p', '', 'ai-hints-note')
  const doneNote = element('p', '', 'ai-hints-note')
  const againButton = button('', 'ai-hints-again ai-steps-wide')
  const { box: handOverBox, download: downloadButton, copy: copyButton, message: messageButton, skip: skipButton, messageBox, copyBox, reset: resetHandOver, copied: copiedHandOver } =
    handOverControls({ prefix: PREFIX, canSave })
  steps[1].body.append(everyWord, doneNote, againButton, handOverBox)

  // Step 3
  const { fileInput, fileButton, answerBox, checkButton, row: answerRow, note: answerNote } =
    answerControls({ prefix: PREFIX, setStatus, onCheck: checkAnswer })
  steps[2].body.append(fileInput, answerBox, answerRow, answerNote)

  // Step 4
  const groupsBox = element('div', '', 'ai-steps-groups ai-hints-groups')
  const saveButton = button('', 'ai-hints-save ai-steps-wide')
  saveButton.hidden = true
  steps[3].body.append(groupsBox, saveButton)

  const writeData = () => writeHintsProgress(app.store, app.progressKey, data)
  const hasHints = key => app.hintsOf(code, key).length > 0

  function compute() {
    let words = hintWords(app.vocabulary(), { category: scopeCategory() })
    if (reviewing()) {
      const marked = marks()
      words = words.filter(word => marked.has(word.key)).map(word => ({ ...word, categories: marked.get(word.key) }))
    }
    const key = progressScope({ hintLanguage: code, category: scopeCategory(), mode })
    const stored = data.scopes[key] || { round: 0, parts: [] }
    const sp = reviewing() ? reviewProgress(stored, words.map(word => word.key)) : stored
    const plan = planParts(words, sp, { size: data.size, mode, hasHints })
    return { words, key, sp, plan }
  }

  // The result of "Check the answer"; the answer text stays.
  function clearResult() {
    review = null
    answerNote.textContent = ''
    groupsBox.replaceChildren()
    saveButton.hidden = true
    steps[3].summary.textContent = ''
  }

  function clearAnswer() {
    clearResult()
    answerBox.value = ''
    fileInput.value = ''
    steps[2].summary.textContent = ''
  }

  function drawStep1() {
    const name = langName(code)
    const markedCount = markedWordCount()
    modeLabels.review.textContent = `${MODE_LABELS.review} (${markedCount})`
    reviewInput.disabled = !markedCount
    reviewNote.hidden = markedCount > 0
    categorySelect.disabled = reviewing()
    steps[0].summary.textContent = ready ? `${name} · ${categoryName()} · ${MODE_LABELS[mode]}` : ''
    if (!ready) {
      countLine.textContent = loadFailed ? '' : `Loading ${name} hints…`
      splitLine.textContent = ''
      return
    }
    const { words, plan } = compute()
    const missing = words.filter(word => !hasHints(word.key)).length
    const all = plural(words.length, 'word', 'words')
    if (reviewing()) countLine.textContent = `${plural(words.length, 'word is', 'words are')} marked for review, from any category`
    else countLine.textContent = mode === 'missing' ? `${plural(missing, 'word has', 'words have')} no ${name} hints` : all
    splitLine.textContent = plan.total ? `The AI gets them in ${plural(plan.total, 'part', 'parts')} of up to ${data.size} words.` : ''
  }

  function drawStep2() {
    const { words, key, sp, plan } = compute()
    const { current } = plan
    const name = langName(code)
    const left = words.filter(word => !hasHints(word.key)).length
    const doneText = `Done: ${words.length - left} of ${plural(words.length, 'word', 'words')} in ${sentenceCategory()} now ${words.length === 1 ? 'has' : 'have'} ${name} hints. ${left} still ${left === 1 ? 'has' : 'have'} none.`
    steps[1].title.textContent = current ? `Give part ${current.number} of ${plan.total} to your AI` : 'Give the words to your AI'
    steps[1].summary.textContent = current && current.handedOut ? `Part ${current.number} of ${plan.total} ${canSave ? 'downloaded' : 'copied'}` : ''
    handOverBox.hidden = !current
    skipButton.hidden = plan.total < 2
    everyWord.hidden = doneNote.hidden = againButton.hidden = true
    if (!current) {
      resetHandOver()
      if (!words.length) {
        everyWord.textContent = reviewing() ? `No words are marked for review. ${NOTHING_MARKED}` : 'There are no words to give the AI here.'
        everyWord.hidden = false
      } else if (mode === 'missing' && !sp.parts.length) {
        everyWord.textContent = `Every word in ${sentenceCategory()} has ${name} hints. Choose Check and fix all hints to have the AI look them over.`
        everyWord.hidden = false
      } else {
        doneNote.textContent = mode === 'missing' ? doneText : `Done: the AI has looked at all ${plural(words.length, 'word', 'words')}.`
        doneNote.hidden = false
      }
      if (plan.again.length) {
        againButton.textContent = plan.again.length === 1 ? 'Try that word again' : `Try those ${plan.again.length} again`
        againButton.hidden = false
      }
    }
    messageBox.value = hintsMessage({ languageName: name, copied: !canSave })
    restartButton.disabled = frame.isBusy() || !data.scopes[key]
    progressLine.textContent = `${name} hints · ${categoryName()} · ${plan.saved} of ${plural(plan.total, 'part', 'parts')} saved`
  }

  function redraw() {
    drawStep1()
    // Nothing can be handed out or checked before the language has loaded.
    checkButton.disabled = fileButton.disabled = !ready
    if (ready) drawStep2()
    else {
      progressLine.textContent = ''
      handOverBox.hidden = everyWord.hidden = doneNote.hidden = againButton.hidden = true
    }
  }

  function fillPickers() {
    const categories = hintCategories(app.vocabulary())
    if (category && !categories.includes(category)) category = ''
    categorySelect.replaceChildren(option('', 'All categories'), ...categories.map(value => option(value, value)))
    categorySelect.value = category
    for (const input of modeInputs) input.checked = input.value === mode
    categorySelect.disabled = reviewing()
    sizeSelect.value = String(data.size)
    languageSelect.value = code
  }

  // A language's hints must be loaded before anything is counted or reviewed.
  async function loadLanguage(keepAnswer) {
    const token = ++loadToken
    ready = false
    loadFailed = false
    if (keepAnswer) clearResult()
    else clearAnswer()
    setStatus('')
    resetHandOver()
    if (reviewing() && !markedWordCount()) {
      mode = 'missing'
      fillPickers()
    }
    redraw()
    try {
      await app.prepare(code)
    } catch (error) {
      if (token === loadToken) {
        loadFailed = true
        setStatus(error.message || `Could not load ${langName(code)} hints.`)
        redraw()
      }
      return
    }
    if (token !== loadToken) return
    ready = true
    redraw()
  }

  // Any change in step 1 empties steps 3 and 4 and redraws step 2.
  function stepOneChanged() {
    data.last = { category, mode }
    writeData()
    clearAnswer()
    setStatus('')
    resetHandOver()
    redraw()
  }

  function ensureLanguage(value) {
    if (![...languageSelect.options].some(item => item.value === value)) {
      languageSelect.insertBefore(option(value, langName(value)), languageSelect.lastElementChild)
    }
  }
  languageSelect.append(...app.languages.map(value => option(value, langName(value))), option(OTHER, '＋ Another language…'))
  languageSelect.addEventListener('change', () => {
    if (languageSelect.value === OTHER) {
      languageSelect.value = code
      otherInput.hidden = false
      otherInput.focus()
      return
    }
    code = languageSelect.value
    loadLanguage()
  })
  otherInput.addEventListener('change', () => {
    const typed = otherInput.value.trim()
    if (!typed) return
    const chosen = HINT_LANGUAGE_CODES.find(value => langName(value).toLowerCase() === typed.toLowerCase()) || canonicalHintLanguage(typed)
    if (!chosen || isEnglish(chosen)) {
      setStatus(REFUSAL)
      return
    }
    ensureLanguage(chosen)
    otherInput.value = ''
    otherInput.hidden = true
    languageSelect.value = code = chosen
    loadLanguage()
  })
  categorySelect.addEventListener('change', () => { category = categorySelect.value; stepOneChanged() })
  for (const input of modeInputs) input.addEventListener('change', () => { if (input.checked) { mode = input.value; stepOneChanged() } })
  sizeSelect.addEventListener('change', () => {
    data.size = Number(sizeSelect.value) || DEFAULT_PART_SIZE
    writeData()
    stepOneChanged()
  })
  restartButton.addEventListener('click', () => {
    if (!ready || !window.confirm(`Start ${langName(code)} hints for ${sentenceCategory()} from the beginning? Hints you saved stay.`)) return
    delete data.scopes[progressScope({ hintLanguage: code, category: scopeCategory(), mode })]
    writeData()
    stepOneChanged()
  })

  // Step 2. Every hand-over is a fresh export of the part.
  async function handOver(copied) {
    if (!ready) return
    const { words, key, sp, plan } = compute()
    const { current } = plan
    if (!current) return
    const byKey = new Map(words.map(word => [word.key, word]))
    const file = exportHintsPart({
      language: app.studyLanguage, hintLanguage: code, languageName: langName(code), replyLanguage: app.replyLanguage?.(), category: scopeCategory(), mode,
      number: current.number, total: plan.total, words: current.keys.map(k => byKey.get(k)).filter(Boolean),
      hintsOf: k => app.hintsOf(code, k),
    })
    resetHandOver()
    copyBox.value = ''
    if (copied) {
      const text = `${hintsMessage({ languageName: langName(code), copied: true })}\n\n${file.text}`
      copyBox.value = text
      const ok = await app.copyText(text)
      copyBox.hidden = !!ok
      copiedHandOver(ok)
      setStatus(ok ? 'Copied. Paste it into your AI chat.' : 'Your browser blocked copying. Select the text below and copy it.')
    } else {
      try {
        app.saveFile(file.text, file.fileName)
      } catch (error) {
        setStatus(error.message || 'Could not save the file.')
        return
      }
      setStatus(`Saved "${file.fileName}". Attach it in your AI chat with the message below.`)
    }
    data.scopes[key] = recordExport(sp, current, file.exportId, file.items)
    writeData()
    // Step 2 stays open: its message and copy box are still needed.
    drawStep2()
    openStep(2)
  }
  downloadButton.addEventListener('click', () => handOver(false))
  copyButton.addEventListener('click', () => handOver(true))
  messageButton.addEventListener('click', async () => {
    const ok = await app.copyText(messageBox.value)
    setStatus(ok ? 'Copied the message.' : 'Your browser blocked copying. Select the message and copy it.')
  })
  skipButton.addEventListener('click', () => {
    if (!ready) return
    const { key, sp, plan } = compute()
    if (!plan.current) return
    data.scopes[key] = setPartStatus(sp, plan.current, 'skipped')
    writeData()
    resetHandOver()
    setStatus('')
    drawStep2()
  })
  againButton.addEventListener('click', () => {
    if (!ready) return
    const { key, sp, plan } = compute()
    data.scopes[key] = startRound(sp, plan.again)
    writeData()
    redraw()
  })

  // Step 3
  // The stored part this answer was made from, if the app handed it out.
  function partOf(text) {
    try {
      const [block] = findJsonObjects(text, value => value.cupitor === 'hints' && Array.isArray(value.cues))
      return block ? findPartExport(data, block.exportId) : null
    } catch (_) {
      return null // readHintsAnswer explains what is wrong with the text
    }
  }

  async function checkAnswer() {
    if (!ready) return
    if (!answerBox.value.trim()) {
      setStatus("Paste the AI's answer or import its file first.")
      return
    }
    clearResult()
    const found = partOf(answerBox.value)
    if (found) {
      // The part may belong to another language, category or mode than the pickers show.
      const [wantedLanguage, wantedCategory, wantedMode] = JSON.parse(found.scope)
      if (wantedLanguage !== code || wantedCategory !== scopeCategory() || wantedMode !== mode) {
        const otherLanguage = wantedLanguage !== code
        if (wantedMode !== 'review') category = wantedCategory
        mode = wantedMode
        data.last = { category, mode }
        writeData()
        if (otherLanguage) {
          ensureLanguage(wantedLanguage)
          code = wantedLanguage
        }
        fillPickers()
        if (otherLanguage) {
          await loadLanguage(true)
          if (!ready) return
        } else redraw()
      }
    }
    let parsed
    try {
      parsed = readHintsAnswer(answerBox.value, { language: app.studyLanguage, hintLanguage: code, nameOf: app.languageName })
    } catch (error) {
      setStatus(error.message || "Could not read the AI's answer.")
      return
    }
    const everyWord = hintWords(app.vocabulary())
    const result = reviewHints({
      rows: parsed.rows,
      words: new Map(everyWord.map(word => [word.key, { cue: word.cue, lines: word.lines }])),
      current: new Map(everyWord.map(word => [word.key, app.hintsOf(code, word.key)])),
      partKeys: found ? new Set(found.part.keys) : null,
      snapshot: found ? found.snapshot : undefined,
      overrides: app.overrides(code),
      languageName: langName(code),
    })
    review = { entries: result.entries.map(entry => ({ ...entry })), found, known: new Set(everyWord.map(word => word.key)) }
    answerNote.textContent = found ? `This is the answer for part ${found.part.number}.` : ''
    steps[2].summary.textContent = found ? `Answer for part ${found.part.number}` : 'Answer read'
    if (!review.entries.length) {
      // Nothing to save, but the part is done: don't leave Skip as the only way on.
      if (found) {
        data.scopes[found.scope] = setPartStatus(data.scopes[found.scope], found.part, 'saved', { retry: [] })
        writeData()
        if (reviewing()) takeOffList([], found)
        clearAnswer()
        redraw()
        openStep(2)
      }
      setStatus("The AI didn't change anything in this part.")
      return
    }
    drawGroups()
    if (review.entries.every(entry => entry.group === 'unusable')) {
      setStatus("None of the AI's answer could be used. Give the AI this part again.")
      return
    }
    setStatus('')
    openStep(4)
  }

  // Marked words the AI has checked leave the list. For an answer to a part we gave out,
  // that is every marked word of the part, because the AI leaves out the cues it finds right;
  // only words the learner unticked or the app couldn't use stay. Otherwise it is the ticked rows.
  function takeOffList(entries, found) {
    const marked = marks()
    const held = new Set(entries.filter(entry => !entry.ticked || entry.group === 'unusable').map(entry => entry.key))
    const reviewed = found
      ? found.part.keys.filter(key => !held.has(key))
      : entries.filter(entry => entry.ticked && entry.group !== 'unusable').map(entry => entry.key)
    writeReviewList(app.store, app.reviewKey, removeKeys(readReviewList(app.store, app.reviewKey), code, reviewed.filter(key => marked.has(key))))
  }

  // Step 4
  function rowBody(entry) {
    const name = langName(code)
    const body = element('span', '', 'ai-exchange-body')
    const title = element('span', readable(entry.forms) ? `${entry.cue} — ${readable(entry.forms)}` : entry.cue, 'ai-exchange-line')
    title.dir = 'auto'
    body.append(title)
    // Unusable rows have nothing to compare, only a reason.
    if (entry.group !== 'unusable') {
      const change = entry.group === 'check' && entry.now
        ? `${name} now: ${forms(entry.now)} · AI: ${forms(entry.after)}`
        : `${name}: ${forms(entry.before)} → ${forms(entry.group === 'removed' ? [] : entry.after)}`
      const line = element('span', change, 'ai-exchange-line')
      line.dir = 'auto'
      body.append(line)
    }
    if (entry.reason) body.append(element('span', entry.reason, 'ai-exchange-note'))
    if (entry.note) body.append(element('span', entry.note, 'ai-exchange-note'))
    return body
  }

  const tickedCount = () => review.entries.filter(entry => entry.ticked && entry.group !== 'unusable').length
  function updateSave() {
    const count = tickedCount()
    saveButton.textContent = `Save ${plural(count, 'hint', 'hints')}`
    saveButton.disabled = frame.isBusy() || !count
  }

  function drawGroups() {
    reviewGroups({ box: groupsBox, prefix: PREFIX, groups: GROUPS, entries: review.entries, rowBody, onTick: () => updateSave() })
    saveButton.hidden = false
    updateSave()
    steps[3].summary.textContent = `${plural(review.entries.length, 'word', 'words')} to look at`
  }

  saveButton.addEventListener('click', async () => {
    if (frame.isBusy() || !review || !tickedCount()) return
    const { entries, found, known } = review
    const count = tickedCount()
    const patch = hintsPatch(code, entries)
    setBusy(true)
    setStatus('Saving…')
    try {
      await app.save(code, patch)
      if (found) {
        // Unticked rows, and rows the app couldn't use, come back through "Try those again".
        const retry = entries.filter(entry => entry.key != null
          && (entry.group === 'unusable' ? known.has(entry.key) : !entry.ticked)).map(entry => entry.key)
        data.scopes[found.scope] = setPartStatus(data.scopes[found.scope], found.part, 'saved', { retry })
        writeData()
      }
      if (reviewing()) takeOffList(entries, found)
    } catch (error) {
      setBusy(false)
      setStatus(error.message || 'Could not save the hints.')
      return
    }
    setBusy(false)
    clearAnswer()
    resetHandOver()
    redraw()
    openStep(2)
    setStatus(saveMessage(langName(code), count))
  })

  fillPickers()
  openStep(1)
  // Languages and vocabulary categories grow with the learner's data.
  makeSearchable(languageSelect)
  makeSearchable(categorySelect)
  document.body.append(dialog)
  dialog.showModal()
  loadLanguage().then(() => { if (ready && compute().sp.parts.length) openStep(2) })
  return dialog
}
