// "Update" in Ask AI to write vocabulary: four steps inside the Ask AI
// dialog. Choose a category and what the AI should do, give it one part of
// the category (with the lines elsewhere that repeat their forms), bring its
// answer back, check and save. Saving goes through the page like any
// vocabulary edit; progress lives on this device.
import { openPart, planParts, setPartStatus, SKIPPED_CATEGORIES, startRound } from './ai-hints-parts.js'
import { answerControls, button, element, field, handOverControls, option, plural, reviewGroups, stepSections } from './ai-steps.js'
import { exportVocabularyUpdate, readVocabularyAnswer, vocabularyUpdateMessage } from './ai-vocabulary-exchange.js'
import { addWaiting, DEFAULT_PART_SIZE, findUpdateExport, JOBS, offeredLines, PART_SIZES, progressScope, readUpdateProgress, recordUpdateExport,
  relatedLines, restartCategory, shortIds, updateCategories, writeUpdateProgress } from './ai-vocabulary-parts.js'
import { reviewVocabularyUpdate } from './ai-vocabulary-review.js'
import { vocabularyEntries } from './vocabulary-entries.js'

const PREFIX = 'ai-vocabulary-update'
// [group, title, hint, starts open]
const GROUPS = [
  ['changed', 'Changed lines', '', false],
  ['moved', 'Moved lines', '', false],
  ['merged', 'Merged lines', '', true],
  ['split', 'Split lines', '', true],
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
  let review = null // { rows, found }
  const canSave = typeof app.saveFile === 'function'

  container.classList.add('ai-steps', PREFIX)
  const frame = stepSections({ dialog, prefix: PREFIX, titles: TITLES })
  const { steps, openStep, setStatus, progressLine } = frame
  container.append(...frame.nodes)

  // Step 1
  const kinds = element('div', '', `${PREFIX}-kinds`)
  kinds.hidden = true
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
  steps[0].body.append(kinds, linesBox)

  // Step 2
  const tickOne = element('p', 'Tick at least one thing for the AI to do.', `${PREFIX}-note ${PREFIX}-tick-one`)
  const doneNote = element('p', '', `${PREFIX}-note ${PREFIX}-done`)
  const againButton = button('', `${PREFIX}-again ai-steps-wide`)
  const { row: actions, download: downloadButton, copy: copyButton, message: messageButton, skip: skipButton, messageBox, copyBox } =
    handOverControls({ prefix: PREFIX, canSave })
  steps[1].body.append(tickOne, doneNote, againButton, actions, messageBox, copyBox)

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

  const writeData = () => writeUpdateProgress(app.store, app.progressKey, data)
  const remember = () => {
    data.last = { ...data.last, category, size }
    if (jobs.length) data.last.jobs = [...jobs]
    else delete data.last.jobs
    writeData()
  }

  function compute() {
    const lines = offeredLines(vocabulary, category)
    const key = progressScope('lines', category)
    const sp = data.scopes[key] || { round: 0, parts: [] }
    const plan = category ? planParts(lines, sp, { size, mode: 'all', hasHints: () => false }) : null
    return { lines, key, sp, plan }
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

  function drawStep2() {
    const { sp, plan } = compute()
    const current = plan?.current || null
    tickOne.hidden = jobs.length > 0 || !categories.length
    doneNote.hidden = againButton.hidden = true
    let canHandOver = jobs.length > 0 && !!current
    if (plan && !current) {
      const handedOut = new Set(sp.parts.flatMap(part => part.keys)).size
      doneNote.textContent = `Done: the AI has looked at all ${plural(handedOut, 'line', 'lines')} in ${category}.`
      doneNote.hidden = false
      if (plan.again.length) {
        againButton.textContent = plan.again.length === 1 ? 'Try that line again' : `Try those ${plan.again.length} again`
        againButton.hidden = false
      }
    }
    actions.hidden = messageBox.hidden = !canHandOver
    if (!canHandOver) copyBox.hidden = true
    messageBox.value = vocabularyUpdateMessage({ category, copied: !canSave })
    steps[1].title.textContent = current ? `Give part ${current.number} of ${plan.total} to your AI` : 'Give it to your AI'
    steps[1].summary.textContent = current?.handedOut ? `Part ${current.number} of ${plan.total} ${canSave ? 'downloaded' : 'copied'}` : ''
    progressLine.textContent = plan ? `${category} · ${plan.saved} of ${plural(plan.total, 'part', 'parts')} saved` : ''
    restartButton.disabled = !data.scopes[progressScope('lines', category)] && !data.exports.some(entry => entry.kind === 'lines' && entry.category === category)
  }

  function redraw() {
    drawStep1()
    drawStep2()
  }

  // Any change in step 1 empties steps 3 and 4 and redraws step 2.
  function stepOneChanged() {
    remember()
    clearAnswer()
    setStatus('')
    copyBox.hidden = true
    hintCheckButton.hidden = true
    redraw()
  }
  for (const job of JOBS) {
    jobInputs[job].addEventListener('change', () => {
      jobs = JOBS.filter(name => jobInputs[name].checked)
      stepOneChanged()
    })
  }
  categorySelect.addEventListener('change', () => { category = categorySelect.value; stepOneChanged() })
  sizeSelect.addEventListener('change', () => { size = Number(sizeSelect.value) || DEFAULT_PART_SIZE; stepOneChanged() })
  restartButton.addEventListener('click', () => {
    if (!window.confirm(`Start ${category} from the beginning? Changes you saved stay.`)) return
    data = restartCategory(data, category)
    stepOneChanged()
  })

  // Step 2: each hand-over is the part as the vocabulary is now.
  async function handOver(copied) {
    const { lines, key, sp, plan } = compute()
    if (!jobs.length || !plan?.current) return
    const byId = new Map(lines.map(line => [line.id, line]))
    const part = plan.current.keys.map(id => byId.get(id)).filter(Boolean)
    const shorts = shortIds([...ownLines(vocabulary).keys()])
    const file = exportVocabularyUpdate({ language: app.studyLanguage, category, jobs, request: requestInput.value, part: plan.current.number,
      parts: plan.total, lines: part, related: relatedLines(vocabulary, part), categories: moveTargets(vocabulary), shortIdOf: id => shorts.get(id) })
    copyBox.hidden = true
    copyBox.value = ''
    if (copied) {
      const body = `${vocabularyUpdateMessage({ category, copied: true })}\n\n${file.text}`
      copyBox.value = body
      const ok = await app.copyText(body)
      copyBox.hidden = !!ok
      setStatus(ok ? 'Copied. Paste it into your AI chat.' : 'Your browser blocked copying. Select the text below and copy it.')
    } else {
      try {
        app.saveFile(file.text, file.fileName)
      } catch (error) {
        setStatus(error.message || 'Could not save the file.')
        return
      }
      setStatus(`Saved "${file.fileName}". Attach it in your AI chat with the message above.`)
    }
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
    copyBox.hidden = true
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

  async function checkAnswer() {
    if (!answerBox.value.trim()) {
      setStatus("Paste the AI's answer or import its file first.")
      return
    }
    clearResult()
    let rows, found
    try {
      const answer = readVocabularyAnswer(answerBox.value, { language: app.studyLanguage })
      if (answer.kind === 'hints') {
        setStatus('This is the answer for the hints check. Choose Hints in step 1 first.')
        return
      }
      vocabulary = app.vocabulary()
      const current = ownLines(vocabulary)
      found = findUpdateExport(data, answer.exportId)
      if (found?.entry.kind !== 'lines') found = null
      const { scope } = answer
      const wanted = found ? { jobs: found.entry.jobs, category: found.entry.category } : {
        jobs: Array.isArray(scope.jobs) && scope.jobs.some(job => JOBS.includes(job)) ? JOBS.filter(job => scope.jobs.includes(job)) : [...JOBS],
        category: typeof scope.category === 'string' ? scope.category : '',
      }
      rows = reviewVocabularyUpdate({ answer, current, snapshot: found ? found.snapshot : null, ids: [...current.keys()], category: wanted.category,
        jobs: wanted.jobs, categories: moveTargets(vocabulary), notes: app.notes })
    } catch (error) {
      setStatus(error.message || "Could not read the AI's answer.")
      return
    }
    review = { rows, found }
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
    if (row.kind === 'change') kept(row)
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
    saveButton.textContent = `Save ${plural(count, 'change', 'changes')}`
    saveButton.disabled = !count
  }
  function drawGroups() {
    reviewGroups({ box: groupsBox, prefix: PREFIX, groups: GROUPS, entries: review.rows, rowBody, onTick: () => updateSave() })
    saveButton.hidden = !review.rows.some(row => row.group !== 'unusable')
    updateSave()
    steps[3].summary.textContent = `${plural(review.rows.length, 'change', 'changes')} to look at`
  }

  saveButton.addEventListener('click', async () => {
    if (!review || !tickedRows().length) return
    const { rows, found } = review
    const chosen = tickedRows()
    frame.setBusy(true)
    let result
    try {
      result = await app.save(chosen)
    } catch (error) {
      frame.setBusy(false)
      setStatus(error.message || 'Could not save the changes.')
      return
    }
    frame.setBusy(false)
    finishPart(found, rows.filter(row => !row.ticked && row.group !== 'unusable').flatMap(rowIds))
    const waiting = result?.waiting || []
    data = addWaiting(data, waiting)
    writeData()
    vocabulary = app.vocabulary()
    categories = updateCategories(vocabulary)
    if (!categories.includes(category)) category = categories[0] || ''
    clearAnswer()
    copyBox.hidden = true
    redraw()
    openStep(2)
    hintCheckButton.hidden = !waiting.length
    setStatus(`Saved ${plural(chosen.length, 'change', 'changes')} on this device. Press Sync vocabulary to send them to GitHub.` +
      (waiting.length ? ` ${plural(waiting.length, 'line', 'lines')} got a new English hint, so their hints in other languages need checking.` : ''))
  })

  function refresh() {
    data = readUpdateProgress(app.store, app.progressKey)
    vocabulary = app.vocabulary()
    categories = updateCategories(vocabulary)
    if (!categories.includes(category)) category = categories[0] || ''
    redraw()
  }

  redraw()
  openStep(compute().plan?.current?.handedOut ? 2 : 1)
  return { refresh }
}
