// "Update" in Ask AI to write vocabulary: four steps inside the Ask AI
// dialog. For lines: choose a category and what the AI should do, give it one
// part of the category (with the lines elsewhere that repeat their forms),
// bring its answer back, check and save. For hints: lines whose English hint
// the AI changed wait until their hints in other languages are checked, and
// the same four steps hand them to the AI. Saving goes through the page like
// any vocabulary edit; progress lives on this device.
import { openPart, planParts, setPartStatus, SKIPPED_CATEGORIES, startRound } from './ai-hints-parts.js'
import { answerControls, button, element, field, handOverControls, option, plural, reviewGroups, stepSections } from './ai-steps.js'
import { exportVocabularyUpdate, readVocabularyAnswer, vocabularyUpdateMessage } from './ai-vocabulary-exchange.js'
import { exportHintCheck, hintCheckMessage, reviewHintCheck } from './ai-vocabulary-hint-check.js'
import { addWaiting, DEFAULT_PART_SIZE, findUpdateExport, HINT_PART_SIZE, JOBS, offeredLines, PART_SIZES, progressScope, pruneWaiting,
  readUpdateProgress, recordUpdateExport, relatedLines, restartCategory, shortIds, updateCategories, writeUpdateProgress } from './ai-vocabulary-parts.js'
import { reviewVocabularyUpdate } from './ai-vocabulary-review.js'
import { vocabularyEntries } from './vocabulary-entries.js'
import { vocabularyLineParts } from './vocabulary-hints.js'
import { makeSearchable } from './searchable-select.js'

const PREFIX = 'ai-vocabulary-update'
// [group, title, hint, starts open]
const LINE_GROUPS = [
  ['changed', 'Changed lines', '', false],
  ['moved', 'Moved lines', '', false],
  ['merged', 'Merged lines', '', true],
  ['split', 'Split lines', '', true],
  ['check', 'Please check', '', true],
  ['unusable', "Couldn't use", '', false],
]
const HINT_GROUPS = [
  ['changed', 'Changed hints', '', true],
  ['same', 'Hints that still fit', '', false],
  ['check', 'Please check', '', true],
  ['unusable', "Couldn't use", '', false],
]
const JOB_LABELS = {
  spelling: 'Fix spelling and English hints', forms: 'Add missing forms', merge: 'Merge repeats',
  split: 'Split lines with two meanings', move: 'Move lines to a better category',
}
const JOB_SHORT = { spelling: 'Spelling', forms: 'Forms', merge: 'Merges', split: 'Splits', move: 'Moves' }
const TITLES = ['What should the AI do?', 'Give it to your AI', "Bring back the AI's answer", 'Check and save']

// Every category a line can move to.
const moveTargets = vocabulary => Object.keys(vocabulary || {}).filter(name => !SKIPPED_CATEGORIES.has(name))
const ownLines = vocabulary => new Map(vocabularyEntries(vocabulary).filter(entry => entry.id).map(entry => [entry.id, { category: entry.category, line: entry.line }]))
// The lines a row touches.
const rowIds = row => (row.kind === 'merge' ? [row.keep.id, ...row.gone.map(line => line.id)] : row.kind === 'split' ? [row.source.id] : row.id ? [row.id] : [])

export function buildVocabularyUpdate({ dialog, container, app }) {
  let data = readUpdateProgress(app.store, app.progressKey)
  let vocabulary = app.vocabulary()
  let categories = updateCategories(vocabulary)
  let category = categories.includes(data.last.category) ? data.last.category : categories[0] || ''
  let jobs = data.last.jobs ? [...data.last.jobs] : [...JOBS]
  let size = data.last.size || DEFAULT_PART_SIZE
  let kind = data.last.kind === 'hints' ? 'hints' : 'lines'
  let hintCategory = ''
  const hintUnticked = new Set()
  const languageUnticked = new Set()
  let review = null // { kind, rows, found }
  const canSave = typeof app.saveFile === 'function'

  container.classList.add('ai-steps', PREFIX)
  const frame = stepSections({ dialog, prefix: PREFIX, titles: TITLES })
  const { steps, openStep, setStatus, progressLine } = frame
  container.append(...frame.nodes)

  // Step 1: lines or hints
  const kinds = element('div', '', `${PREFIX}-kinds`)
  const kindInputs = {}
  const kindLabels = {}
  kinds.append(element('span', 'Update', `${PREFIX}-kinds-title`))
  for (const value of ['lines', 'hints']) {
    const input = element('input')
    input.type = 'radio'
    input.name = `${PREFIX}-kind`
    input.value = value
    kindInputs[value] = input
    const label = element('label', '', `${PREFIX}-kind`)
    kindLabels[value] = element('span')
    label.append(input, kindLabels[value])
    kinds.append(label)
  }
  kindLabels.lines.textContent = 'Lines'

  // Step 1: lines
  const categorySelect = element('select', '', `${PREFIX}-category`)
  const jobList = element('div', '', `${PREFIX}-jobs`)
  const jobInputs = {}
  for (const job of JOBS) {
    const input = element('input')
    input.type = 'checkbox'
    input.name = `${PREFIX}-job`
    input.value = job
    jobInputs[job] = input
    const label = element('label', '', `${PREFIX}-job`)
    label.append(input, element('span', JOB_LABELS[job], `${PREFIX}-job-label`))
    jobList.append(label)
  }
  const noLines = element('p', 'Your vocabulary has no lines to update.', `${PREFIX}-note ${PREFIX}-no-lines`)
  const splitLine = element('p', '', `${PREFIX}-split`)
  const requestInput = element('input', '', `${PREFIX}-request`)
  requestInput.type = 'text'
  requestInput.maxLength = 500
  const sizeSelect = element('select', '', `${PREFIX}-size`)
  sizeSelect.append(...PART_SIZES.map(value => option(String(value), String(value))))
  const restartButton = button('Start from the beginning', `${PREFIX}-restart ai-steps-wide`)
  const more = element('details', '', `${PREFIX}-more`)
  more.append(element('summary', 'More options'), field('Lines in each part', sizeSelect), restartButton)
  const linesBox = element('div', '', `${PREFIX}-lines`)
  linesBox.append(field('Lines from', categorySelect), jobList, noLines, splitLine, field('Anything else?', requestInput), more)

  // Step 1: hints
  const hintCategorySelect = element('select', '', `${PREFIX}-hint-category`)
  const hintList = element('div', '', `${PREFIX}-hint-lines`)
  const languageList = element('div', '', `${PREFIX}-languages`)
  const tickLine = element('p', 'Tick at least one line.', `${PREFIX}-note ${PREFIX}-tick-line`)
  const tickLanguage = element('p', 'Tick at least one language.', `${PREFIX}-note ${PREFIX}-tick-language`)
  const hintSplit = element('p', '', `${PREFIX}-hint-split`)
  const hintsBox = element('div', '', `${PREFIX}-hints`)
  hintsBox.append(field('Lines from', hintCategorySelect), hintList, element('p', 'Languages', `${PREFIX}-languages-title`), languageList, hintSplit)
  // Vocabulary categories: as many as the learner made.
  makeSearchable(categorySelect, { parent: dialog })
  makeSearchable(hintCategorySelect, { parent: dialog })
  steps[0].body.append(kinds, linesBox, hintsBox)

  // Step 2
  const tickOne = element('p', 'Tick at least one thing for the AI to do.', `${PREFIX}-note ${PREFIX}-tick-one`)
  const doneNote = element('p', '', `${PREFIX}-note ${PREFIX}-done`)
  const againButton = button('', `${PREFIX}-again ai-steps-wide`)
  const { box: handOverBox, download: downloadButton, copy: copyButton, message: messageButton, skip: skipButton, messageBox, copyBox, reset: resetHandOver, copied: copiedHandOver, setSingleFile } =
    handOverControls({ prefix: PREFIX, canSave })
  steps[1].body.append(tickOne, tickLine, tickLanguage, doneNote, againButton, handOverBox)

  // Step 3
  const { fileInput, answerBox, row: answerRow, note: answerNote } = answerControls({ prefix: PREFIX, setStatus, onCheck: checkAnswer })
  steps[2].body.append(fileInput, answerBox, answerRow, answerNote)

  // Step 4
  const groupsBox = element('div', '', `ai-steps-groups ${PREFIX}-groups`)
  const saveButton = button('', `${PREFIX}-save ai-steps-wide`)
  saveButton.hidden = true
  steps[3].body.append(groupsBox, saveButton)
  const hintCheckButton = button('Check their hints with AI', `${PREFIX}-hint-check ai-steps-wide`)
  hintCheckButton.hidden = true
  frame.status.after(hintCheckButton)
  let lastWaiting = []

  const writeData = () => writeUpdateProgress(app.store, app.progressKey, data)
  const remember = () => {
    data.last = { ...data.last, category, size, kind }
    if (jobs.length) data.last.jobs = [...jobs]
    else delete data.last.jobs
    writeData()
  }
  const languageName = code => app.hintLanguages().find(item => item.code === code)?.name || code

  function compute() {
    const lines = offeredLines(vocabulary, category)
    const key = progressScope('lines', category)
    const sp = data.scopes[key] || { round: 0, parts: [] }
    const plan = category ? planParts(lines, sp, { size, mode: 'all', hasHints: () => false }) : null
    return { lines, key, sp, plan }
  }

  // The waiting lines, the ones shown under "Lines from", and what goes in the file.
  function hintChoice() {
    const shown = data.waiting.filter(item => !hintCategory || item.category === hintCategory)
    const languages = [...new Set(data.waiting.flatMap(item => Object.keys(item.hints)))]
    const ticked = shown.filter(item => !hintUnticked.has(item.id))
    const chosen = languages.filter(code => !languageUnticked.has(code))
    return { shown, languages, ticked, chosen, handOut: ticked.slice(0, HINT_PART_SIZE) }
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

  function drawKinds() {
    if (!data.waiting.length) kind = 'lines'
    kinds.hidden = !data.waiting.length
    kindLabels.hints.textContent = `Hints of ${plural(data.waiting.length, 'line', 'lines')} with a new English hint`
    kindInputs.lines.checked = kind === 'lines'
    kindInputs.hints.checked = kind === 'hints'
    linesBox.hidden = kind !== 'lines'
    hintsBox.hidden = kind !== 'hints'
  }

  function drawLines() {
    categorySelect.replaceChildren(...categories.map(name => option(name, name)))
    categorySelect.value = category
    for (const job of JOBS) jobInputs[job].checked = jobs.includes(job)
    sizeSelect.value = String(size)
    noLines.hidden = categories.length > 0
    const { lines, plan } = compute()
    splitLine.hidden = !plan
    if (plan) splitLine.textContent = `The AI gets the ${plural(lines.length, 'line', 'lines')} in ${category} in ${plural(plan.total, 'part', 'parts')} of up to ${size}.`
    steps[0].summary.textContent = category ? [category, ...jobs.map(job => JOB_SHORT[job])].join(' · ') : ''
  }

  function drawHints() {
    const waitingCategories = [...new Set(data.waiting.map(item => item.category))]
    if (hintCategory && !waitingCategories.includes(hintCategory)) hintCategory = ''
    hintCategorySelect.replaceChildren(option('', 'All waiting lines'), ...waitingCategories.map(name => option(name, name)))
    hintCategorySelect.value = hintCategory
    const { shown, languages, ticked } = hintChoice()
    hintList.replaceChildren(...shown.map(item => {
      const input = element('input')
      input.type = 'checkbox'
      input.value = item.id
      input.checked = !hintUnticked.has(item.id)
      input.addEventListener('change', () => {
        if (input.checked) hintUnticked.delete(item.id)
        else hintUnticked.add(item.id)
        hintsChanged()
      })
      const label = element('label', '', `${PREFIX}-hint-line`)
      const text = element('span', item.line)
      text.dir = 'auto'
      label.append(input, text, element('span', ` was (${vocabularyLineParts(item.before).hints.join(', ')})`, `${PREFIX}-was`))
      return label
    }))
    languageList.replaceChildren(...languages.map(code => {
      const input = element('input')
      input.type = 'checkbox'
      input.value = code
      input.checked = !languageUnticked.has(code)
      input.addEventListener('change', () => {
        if (input.checked) languageUnticked.delete(code)
        else languageUnticked.add(code)
        hintsChanged()
      })
      const label = element('label', '', `${PREFIX}-language`)
      label.append(input, element('span', languageName(code)))
      return label
    }))
    hintSplit.textContent = `The AI gets ${plural(Math.min(ticked.length, HINT_PART_SIZE), 'line', 'lines')} at a time, up to ${HINT_PART_SIZE}.`
    steps[0].summary.textContent = `Hints · ${plural(data.waiting.length, 'line', 'lines')}`
  }

  function drawStep2() {
    tickOne.hidden = tickLine.hidden = tickLanguage.hidden = doneNote.hidden = againButton.hidden = true
    steps[1].title.textContent = 'Give it to your AI'
    steps[1].summary.textContent = ''
    if (kind === 'hints') {
      const { ticked, chosen } = hintChoice()
      tickLine.hidden = ticked.length > 0
      tickLanguage.hidden = chosen.length > 0
      const canHandOver = ticked.length > 0 && chosen.length > 0
      handOverBox.hidden = !canHandOver
      if (!canHandOver) resetHandOver()
      skipButton.hidden = true
      setSingleFile(true)
      messageBox.value = hintCheckMessage({ copied: !canSave })
      progressLine.textContent = `Hints · ${plural(data.waiting.length, 'line', 'lines')} waiting`
      return
    }
    const { sp, plan } = compute()
    const current = plan?.current || null
    tickOne.hidden = jobs.length > 0 || !categories.length
    const canHandOver = jobs.length > 0 && !!current
    if (plan && !current) {
      const handedOut = new Set(sp.parts.flatMap(part => part.keys)).size
      doneNote.textContent = `Done: the AI has looked at all ${plural(handedOut, 'line', 'lines')} in ${category}.`
      doneNote.hidden = false
      if (plan.again.length) {
        againButton.textContent = plan.again.length === 1 ? 'Try that line again' : `Try those ${plan.again.length} again`
        againButton.hidden = false
      }
    }
    handOverBox.hidden = !canHandOver
    if (!canHandOver) resetHandOver()
    skipButton.hidden = !plan || plan.total < 2
    setSingleFile(false)
    messageBox.value = vocabularyUpdateMessage({ category, copied: !canSave })
    if (current) steps[1].title.textContent = `Give part ${current.number} of ${plan.total} to your AI`
    steps[1].summary.textContent = current?.handedOut ? `Part ${current.number} of ${plan.total} ${canSave ? 'downloaded' : 'copied'}` : ''
    progressLine.textContent = plan ? `${category} · ${plan.saved} of ${plural(plan.total, 'part', 'parts')} saved` : ''
    restartButton.disabled = !data.scopes[progressScope('lines', category)] && !data.exports.some(entry => entry.kind === 'lines' && entry.category === category)
  }

  function redraw() {
    drawKinds()
    if (kind === 'hints') drawHints()
    else drawLines()
    drawStep2()
  }

  // Any change in step 1 empties steps 3 and 4 and redraws step 2.
  function stepOneChanged() {
    remember()
    clearAnswer()
    setStatus('')
    resetHandOver()
    hintCheckButton.hidden = true
    redraw()
  }
  function hintsChanged() {
    clearAnswer()
    setStatus('')
    resetHandOver()
    redraw()
  }
  for (const value of ['lines', 'hints']) {
    kindInputs[value].addEventListener('change', () => {
      if (!kindInputs[value].checked) return
      kind = value
      stepOneChanged()
    })
  }
  for (const job of JOBS) {
    jobInputs[job].addEventListener('change', () => {
      jobs = JOBS.filter(name => jobInputs[name].checked)
      stepOneChanged()
    })
  }
  categorySelect.addEventListener('change', () => { category = categorySelect.value; stepOneChanged() })
  sizeSelect.addEventListener('change', () => { size = Number(sizeSelect.value) || DEFAULT_PART_SIZE; stepOneChanged() })
  hintCategorySelect.addEventListener('change', () => { hintCategory = hintCategorySelect.value; hintsChanged() })
  restartButton.addEventListener('click', () => {
    if (!window.confirm(`Start ${category} from the beginning? Changes you saved stay.`)) return
    data = restartCategory(data, category)
    stepOneChanged()
  })
  hintCheckButton.addEventListener('click', () => {
    const fromSave = new Set(lastWaiting.map(item => item.id))
    hintUnticked.clear()
    for (const item of data.waiting) if (!fromSave.has(item.id)) hintUnticked.add(item.id)
    languageUnticked.clear()
    hintCategory = ''
    kind = 'hints'
    stepOneChanged()
    openStep(2)
  })

  // Step 2: each hand-over is made from the vocabulary as it is now.
  async function deliver(file, message, copied) {
    resetHandOver()
    copyBox.value = ''
    if (copied) {
      const body = `${message(true)}\n\n${file.text}`
      copyBox.value = body
      const ok = await app.copyText(body)
      copyBox.hidden = !!ok
      copiedHandOver(ok)
      setStatus(ok ? 'Copied. Paste it into your AI chat.' : 'Your browser blocked copying. Select the text below and copy it.')
      return true
    }
    try {
      app.saveFile(file.text, file.fileName)
    } catch (error) {
      setStatus(error.message || 'Could not save the file.')
      return false
    }
    setStatus(`Saved "${file.fileName}". Attach it in your AI chat with the message below.`)
    return true
  }

  async function handOver(copied) {
    const shorts = shortIds([...ownLines(vocabulary).keys()])
    if (kind === 'hints') {
      const { handOut, chosen } = hintChoice()
      if (!handOut.length || !chosen.length) return
      const file = exportHintCheck({ language: app.studyLanguage, replyLanguage: app.replyLanguage?.(), languages: chosen, category: hintCategory, lines: handOut, shortIdOf: id => shorts.get(id) })
      if (!await deliver(file, copy => hintCheckMessage({ copied: copy }), copied)) return
      data = recordUpdateExport(data, { exportId: file.exportId, kind: 'hints', category: hintCategory, part: 0, languages: chosen, items: file.items })
      writeData()
      openStep(2)
      return
    }
    const { lines, key, sp, plan } = compute()
    if (!jobs.length || !plan?.current) return
    const byId = new Map(lines.map(line => [line.id, line]))
    const part = plan.current.keys.map(id => byId.get(id)).filter(Boolean)
    const file = exportVocabularyUpdate({ language: app.studyLanguage, replyLanguage: app.replyLanguage?.(), category, jobs, request: requestInput.value, part: plan.current.number,
      parts: plan.total, lines: part, related: relatedLines(vocabulary, part), categories: moveTargets(vocabulary), shortIdOf: id => shorts.get(id) })
    if (!await deliver(file, copy => vocabularyUpdateMessage({ category, copied: copy }), copied)) return
    data.scopes[key] = openPart(sp, plan.current)
    data = recordUpdateExport(data, { exportId: file.exportId, kind: 'lines', category, part: plan.current.number, jobs: [...jobs], items: file.items })
    writeData()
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
    const { key, sp, plan } = compute()
    if (!plan?.current) return
    data.scopes[key] = setPartStatus(sp, plan.current, 'skipped')
    writeData()
    resetHandOver()
    setStatus('')
    redraw()
  })
  againButton.addEventListener('click', () => {
    const { key, sp, plan } = compute()
    if (!plan) return
    data.scopes[key] = startRound(sp, plan.again)
    writeData()
    redraw()
  })

  // Step 3
  function finishPart(found, retry = []) {
    const progress = found?.part && data.scopes[found.scopeKey]
    if (!progress) return
    data.scopes[found.scopeKey] = setPartStatus(progress, found.part, 'saved', { retry: retry.filter(id => found.part.keys.includes(id)) })
    writeData()
  }

  async function readRows(answer) {
    vocabulary = app.vocabulary()
    const current = ownLines(vocabulary)
    const ids = [...current.keys()]
    let found = findUpdateExport(data, answer.exportId)
    if (found?.entry.kind !== kind) found = null
    const snapshot = found ? found.snapshot : null
    const { scope } = answer
    if (kind === 'hints') {
      const named = Array.isArray(scope.languages) ? scope.languages.filter(code => typeof code === 'string') : []
      const languages = found ? found.entry.languages : named.length ? named : hintChoice().languages
      if (app.hintsReady && !await app.hintsReady()) throw new Error("Your hints in other languages haven't loaded yet. Try again in a moment.")
      return { found, rows: reviewHintCheck({ checks: answer.checks, current, snapshot, ids, languages, nameOf: languageName, waitsIn: app.waitsIn }) }
    }
    const wanted = found ? { jobs: found.entry.jobs, category: found.entry.category } : {
      jobs: Array.isArray(scope.jobs) && scope.jobs.some(job => JOBS.includes(job)) ? JOBS.filter(job => scope.jobs.includes(job)) : [...JOBS],
      category: typeof scope.category === 'string' ? scope.category : '',
    }
    const reviewWith = notes => reviewVocabularyUpdate({ answer, current, snapshot, ids, category: wanted.category, jobs: wanted.jobs,
      categories: moveTargets(vocabulary), notes })
    if (!app.prepareNotes) return { found, rows: reviewWith(app.notes) }
    // Notes need hints the page may have to load first, so a first pass
    // finds which notes the rows ask for.
    const asked = []
    const rows = reviewWith((id, notesKind) => { asked.push([id, notesKind]); return '' })
    if (!asked.length) return { found, rows }
    await app.prepareNotes(asked)
    return { found, rows: reviewWith(app.notes) }
  }

  async function checkAnswer() {
    if (!answerBox.value.trim()) {
      setStatus("Paste the AI's answer or import its file first.")
      return
    }
    clearResult()
    let rows, found
    frame.setBusy(true)
    try {
      const answer = readVocabularyAnswer(answerBox.value, { language: app.studyLanguage })
      if (answer.kind !== kind) {
        setStatus(answer.kind === 'hints' ? 'This is the answer for the hints check. Choose Hints in step 1 first.'
          : 'This is the answer for vocabulary lines. Choose Lines in step 1 first.')
        return
      }
      ({ rows, found } = await readRows(answer))
    } catch (error) {
      setStatus(error.message || "Could not read the AI's answer.")
      return
    } finally {
      frame.setBusy(false)
    }
    review = { kind, rows, found }
    answerNote.textContent = found?.part ? `This is the answer for part ${found.part.number}.` : ''
    steps[2].summary.textContent = found?.part ? `Answer for part ${found.part.number}` : 'Answer read'
    if (!rows.length) {
      // Nothing to save, but the part is done.
      if (found) finishPart(found)
      clearAnswer()
      redraw()
      openStep(2)
      setStatus("The AI didn't change anything in these lines.")
      return
    }
    drawGroups()
    setStatus(rows.every(row => row.group === 'unusable') ? "None of the AI's answer could be used. Give the AI the file again." : '')
    if (rows.some(row => row.group !== 'unusable')) openStep(4)
  }

  // Step 4
  function rowBody(row) {
    const body = element('span', '', 'ai-exchange-body')
    const line = (content, className = 'ai-exchange-line') => {
      const node = element('span', content, className)
      node.dir = 'auto'
      body.append(node)
    }
    const kept = ({ category: from, before, after, to }) => {
      line(`${before} · ${from}`)
      if (after !== before || to) line(`→ ${after} · ${to || from}`)
    }
    if (row.code && row.group !== 'unusable') {
      line(`${row.line} · ${row.language}`)
      line(`${row.before.join(', ') || '(none)'} → ${row.after.join(', ')}`)
    } else if (row.kind === 'change') kept(row)
    else if (row.kind === 'move') kept({ category: row.from, before: row.before, after: row.after, to: row.to })
    else if (row.kind === 'merge') {
      for (const gone of row.gone) line(`− ${gone.line} · ${gone.category}`)
      kept(row.keep)
    } else if (row.kind === 'split') {
      kept(row.source)
      for (const added of row.added) line(`+ ${added.line} · ${added.category}`)
    } else line(row.text)
    for (const note of [row.reason, row.note]) if (note) body.append(element('span', note, 'ai-exchange-note'))
    return body
  }

  const tickedRows = () => review.rows.filter(row => row.ticked && row.group !== 'unusable')
  function updateSave() {
    const count = tickedRows().length
    saveButton.textContent = review.kind === 'hints' ? `Save ${plural(count, 'hint', 'hints')}` : `Save ${plural(count, 'change', 'changes')}`
    saveButton.disabled = !count
  }
  function drawGroups() {
    reviewGroups({ box: groupsBox, prefix: PREFIX, groups: review.kind === 'hints' ? HINT_GROUPS : LINE_GROUPS, entries: review.rows, rowBody,
      onTick: () => updateSave() })
    saveButton.hidden = !review.rows.some(row => row.group !== 'unusable')
    updateSave()
    steps[3].summary.textContent = review.kind === 'hints' ? `${plural(review.rows.length, 'hint', 'hints')} to look at`
      : `${plural(review.rows.length, 'change', 'changes')} to look at`
  }

  // Lines drop off the waiting list once they are checked in every
  // language they wait in, here or in the vocabulary editor. Until the
  // page's hints have loaded, nobody can tell, so the list stays.
  async function prune() {
    if (app.hintsReady && !await app.hintsReady().catch(() => false)) return false
    const before = data.waiting.length
    data = pruneWaiting(data, item => app.waitsIn(item.id).some(code => code in item.hints))
    if (data.waiting.length === before) return false
    writeData()
    return true
  }

  saveButton.addEventListener('click', async () => {
    if (!review || !tickedRows().length) return
    const { rows, found } = review
    const chosen = tickedRows()
    const checkingHints = review.kind === 'hints'
    frame.setBusy(true)
    let result
    try {
      result = await (checkingHints ? app.saveHints(chosen) : app.save(chosen))
    } catch (error) {
      frame.setBusy(false)
      setStatus(error.message || 'Could not save the changes.')
      return
    }
    frame.setBusy(false)
    let message
    let offerHintCheck = false
    if (checkingHints) {
      await prune()
      message = `Checked hints for ${plural(new Set(chosen.map(row => row.id)).size, 'line', 'lines')} on this device. Press Sync to send them to GitHub.`
    } else {
      finishPart(found, rows.filter(row => !row.ticked && row.group !== 'unusable').flatMap(rowIds))
      lastWaiting = result?.waiting || []
      data = addWaiting(data, lastWaiting)
      writeData()
      offerHintCheck = lastWaiting.length > 0
      message = `Saved ${plural(chosen.length, 'change', 'changes')} on this device. Press Sync to send them to GitHub.` +
        (offerHintCheck ? ` ${plural(lastWaiting.length, 'line', 'lines')} got a new English hint, so their hints in other languages need checking.` : '')
    }
    vocabulary = app.vocabulary()
    categories = updateCategories(vocabulary)
    if (!categories.includes(category)) category = categories[0] || ''
    clearAnswer()
    resetHandOver()
    redraw()
    // With every line checked, Update is back on Lines.
    openStep(checkingHints && !data.waiting.length ? 1 : 2)
    hintCheckButton.hidden = !offerHintCheck
    setStatus(message)
  })

  function refresh() {
    data = readUpdateProgress(app.store, app.progressKey)
    prune().then(changed => { if (changed) redraw() })
    vocabulary = app.vocabulary()
    categories = updateCategories(vocabulary)
    if (!categories.includes(category)) category = categories[0] || ''
    redraw()
  }

  refresh()
  openStep(kind === 'lines' && compute().plan?.current?.handedOut ? 2 : 1)
  return { refresh }
}
