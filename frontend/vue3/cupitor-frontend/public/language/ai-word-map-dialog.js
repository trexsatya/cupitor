// The "Edit with AI" window for word maps. Four steps: choose what the AI
// should do, give it the open map (and, when growing, a part of a vocabulary
// category), bring its answer back, check and apply. Applying changes the
// open map as one undo step; Save map keeps it. Progress lives on this device.
import { openPart, planParts, setPartStatus, startRound } from './ai-hints-parts.js'
import { answerControls, button, element, field, handOverControls, option, plural, reviewGroups, stepsWindow } from './ai-steps.js'
import { exportWordMap, otherMapMessage, readWordMapAnswer, wordMapMessage } from './ai-word-map-exchange.js'
import { DEFAULT_NEW_WORDS, JOBS, MAP_PART_SIZE, NEW_WORD_LIMITS, findMapExport, mapCategories, mapMaterial, materialItems, progressScope,
  readMapProgress, recordMapExport, restartMap, writeMapProgress } from './ai-word-map-parts.js'
import { applyWordMapChanges, reviewWordMap, settleTicks } from './ai-word-map-review.js'
import { makeSearchable } from './searchable-select.js'

const DIALOG_ID = 'aiWordMapDialog'
const PREFIX = 'ai-word-map'
// [group, title, hint, starts open]
const GROUPS = [
  ['newWords', 'New words', '', false],
  ['changedWords', 'Changed words', '', false],
  ['removedWords', 'Words to remove', 'Their connections go with them. Untick any you want to keep.', true],
  ['newLinks', 'New connections', '', false],
  ['changedLinks', 'Changed connections', '', false],
  ['removedLinks', 'Connections to remove', 'Untick any you want to keep.', true],
  ['layout', 'Layout', '', false],
  ['check', 'Please check', '', true],
  ['unusable', "Couldn't use", '', false],
]
const JOB_LABELS = { grow: 'Grow it with words from', fix: 'Fix notes and connections', images: 'Add images and lookups', tidy: 'Tidy the layout' }
const JOB_SHORT = { fix: 'Fix', images: 'Images and lookups', tidy: 'Layout' }
const FIELD_LABELS = {
  word: 'Text', note: 'Note', lookup: 'Lookup', images: 'Images', shape: 'Shape', color: 'Colour', textColor: 'Text colour',
  relation: 'Relation', label: 'Label', source: 'Source', arrows: 'Arrows', lineStyle: 'Line', uncertain: 'Not sure',
}
const COULD_NOT_APPLY = 'Could not apply the changes. Close this window, finish what you are doing in the map, and try again.'

function shown(value) {
  if (Array.isArray(value)) return plural(value.length, 'image', 'images')
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  const text = String(value ?? '').trim()
  return text || '(none)'
}

function scopeMapId(key) {
  try {
    return JSON.parse(key)[0]
  } catch {
    return null
  }
}

export function openAiWordMapDialog(app) {
  document.getElementById(DIALOG_ID)?.close()
  let data = readMapProgress(app.store, app.progressKey)
  const { id: mapId, name: mapName } = app.map()
  const categories = mapCategories(app.vocabulary())
  const last = data.last[mapId]
  let jobs = last ? [...last.jobs] : ['grow', 'fix']
  let category = last && categories.includes(last.category) ? last.category : categories[0] || ''
  let maxNewWords = last ? last.maxNewWords : DEFAULT_NEW_WORDS
  if (!categories.length) jobs = jobs.filter(job => job !== 'grow')
  let review = null // { rows, found, exportId }
  let handedOver = false
  const canSave = typeof app.saveFile === 'function'
  const growing = () => jobs.includes('grow') && !!category

  const titles = ['What should the AI do?', 'Give it to your AI', "Bring back the AI's answer", 'Check and apply']
  const frame = stepsWindow({ id: DIALOG_ID, prefix: PREFIX, heading: `Edit "${mapName}" with AI`, titles })
  const { dialog, steps, openStep, setStatus, progressLine } = frame

  // Step 1
  const jobList = element('div', '', 'ai-word-map-jobs')
  const jobInputs = {}
  for (const job of JOBS) {
    const input = element('input')
    input.type = 'checkbox'
    input.name = 'ai-word-map-job'
    input.value = job
    jobInputs[job] = input
    const label = element('label', '', 'ai-word-map-job-label')
    label.append(input, element('span', JOB_LABELS[job]))
    const row = element('div', '', `ai-word-map-job ai-word-map-${job}`)
    row.append(label)
    jobList.append(row)
  }
  const categorySelect = element('select', '', 'ai-word-map-category')
  categorySelect.setAttribute('aria-label', 'Category to grow from')
  categorySelect.append(...categories.map(name => option(name, name)))
  const limitSelect = element('select', '', 'ai-word-map-limit')
  limitSelect.setAttribute('aria-label', 'Most new words')
  limitSelect.append(...NEW_WORD_LIMITS.map(limit => option(String(limit), String(limit))))
  const limitLine = element('span', '', 'ai-word-map-limit-line')
  limitLine.append(element('span', 'At most'), limitSelect, element('span', 'new words'))
  $grow().append(categorySelect, limitLine)
  const noCategories = element('p', 'Your vocabulary has no categories to grow from.', 'ai-word-map-note ai-word-map-no-categories')
  noCategories.hidden = categories.length > 0
  const splitLine = element('p', '', 'ai-word-map-split')
  const requestInput = element('input', '', 'ai-word-map-request')
  requestInput.type = 'text'
  requestInput.maxLength = 500
  const restartButton = button('Start from the beginning', 'ai-word-map-restart ai-steps-wide')
  const more = element('details', '', 'ai-word-map-more')
  more.append(element('summary', 'More options'), restartButton)
  steps[0].body.append(jobList, noCategories, splitLine, field('Anything else?', requestInput), more)
  function $grow() { return jobList.querySelector('.ai-word-map-grow') }
  const requestText = () => requestInput.value.trim()

  // Step 2
  const tickOne = element('p', 'Tick at least one thing for the AI to do, or say what you want under "Anything else?".',
    'ai-word-map-note ai-word-map-tick-one')
  const doneNote = element('p', '', 'ai-word-map-note ai-word-map-done')
  const untickGrow = element('p', 'To have the AI work on the map without new words, untick "Grow it with words from" in step 1.',
    'ai-word-map-note ai-word-map-untick-grow')
  const againButton = button('', 'ai-word-map-again ai-steps-wide')
  const { box: handOverBox, download: downloadButton, copy: copyButton, message: messageButton, skip: skipButton, messageBox, copyBox, reset: resetHandOver, copied: copiedHandOver, setSingleFile } =
    handOverControls({ prefix: PREFIX, canSave })
  messageBox.value = wordMapMessage({ mapName, copied: !canSave })
  steps[1].body.append(tickOne, doneNote, untickGrow, againButton, handOverBox)

  // Step 3
  const { fileInput, answerBox, row: answerRow, note: answerNote } = answerControls({ prefix: PREFIX, setStatus, onCheck: checkAnswer })
  steps[2].body.append(fileInput, answerBox, answerRow, answerNote)

  // Step 4
  const groupsBox = element('div', '', 'ai-steps-groups ai-word-map-groups')
  const applyButton = button('', 'ai-word-map-apply ai-steps-wide')
  applyButton.hidden = true
  steps[3].body.append(groupsBox, applyButton)

  const writeData = () => writeMapProgress(app.store, app.progressKey, data)

  function compute() {
    const map = app.map()
    if (!growing()) return { map, material: [], key: null, sp: null, plan: null }
    const material = mapMaterial(app.vocabulary(), category, map)
    const key = progressScope(mapId, category)
    const sp = data.scopes[key] || { round: 0, parts: [] }
    const plan = planParts(material, sp, { size: MAP_PART_SIZE, mode: 'all', hasHints: () => false })
    return { map, material, key, sp, plan }
  }

  // The result of "Check the answer"; the answer text stays.
  function clearResult() {
    review = null
    answerNote.textContent = ''
    groupsBox.replaceChildren()
    applyButton.hidden = true
    steps[3].summary.textContent = ''
  }

  function clearAnswer() {
    clearResult()
    answerBox.value = ''
    fileInput.value = ''
    steps[2].summary.textContent = ''
  }

  function drawStep1() {
    for (const job of JOBS) jobInputs[job].checked = jobs.includes(job)
    jobInputs.grow.disabled = !categories.length
    categorySelect.value = category
    limitSelect.value = String(maxNewWords)
    categorySelect.disabled = limitSelect.disabled = !growing()
    const { material, plan } = compute()
    splitLine.hidden = !growing()
    if (growing()) {
      splitLine.textContent = material.length
        ? `The AI gets ${category}'s ${plural(material.length, 'word', 'words')} in ${plural(plan.total, 'part', 'parts')} of up to ${MAP_PART_SIZE}.`
        : `Every word in ${category} is already in this map.`
    }
    steps[0].summary.textContent = [growing() ? `Grow from ${category}` : '', ...jobs.filter(job => job !== 'grow').map(job => JOB_SHORT[job]),
      requestText() ? 'Your request' : ''].filter(Boolean).join(' · ')
  }

  function drawStep2() {
    const { material, sp, plan } = compute()
    const current = plan?.current || null
    // A ticked job or the learner's own request is something to do.
    const anything = jobs.length > 0 || !!requestText()
    tickOne.hidden = anything
    doneNote.hidden = againButton.hidden = untickGrow.hidden = true
    let canHandOver = anything
    if (growing() && !current) {
      canHandOver = false
      const handedOut = new Set(sp.parts.flatMap(part => part.keys)).size
      doneNote.textContent = handedOut
        ? `Done: the AI has looked at all ${plural(handedOut, 'word', 'words')} in ${category}.`
        : `Every word in ${category} is already in this map.`
      doneNote.hidden = false
      untickGrow.hidden = !jobs.some(job => job !== 'grow')
      if (plan.again.length) {
        againButton.textContent = plan.again.length === 1 ? 'Try that word again' : `Try those ${plan.again.length} again`
        againButton.hidden = false
      }
    }
    handOverBox.hidden = !canHandOver
    if (!canHandOver) resetHandOver()
    skipButton.hidden = !growing() || plan.total < 2
    setSingleFile(!growing())
    steps[1].title.textContent = current ? `Give part ${current.number} of ${plan.total} to your AI` : 'Give it to your AI'
    const done = canSave ? 'downloaded' : 'copied'
    steps[1].summary.textContent = current?.handedOut ? `Part ${current.number} of ${plan.total} ${done}`
      : !growing() && handedOver ? (canSave ? 'Downloaded' : 'Copied') : ''
    progressLine.textContent = growing() ? `${mapName} · ${category} · ${plan.saved} of ${plural(plan.total, 'part', 'parts')} done` : mapName
    restartButton.disabled = !Object.keys(data.scopes).some(key => scopeMapId(key) === mapId) && !data.exports.some(entry => entry.mapId === mapId)
  }

  function redraw() {
    drawStep1()
    drawStep2()
  }

  // Any change in step 1 empties steps 3 and 4 and redraws step 2.
  function stepOneChanged() {
    data.last[mapId] = { jobs: [...jobs], category, maxNewWords }
    writeData()
    clearAnswer()
    setStatus('')
    resetHandOver()
    redraw()
  }
  for (const job of JOBS) {
    jobInputs[job].addEventListener('change', () => {
      const ticked = new Set(JOBS.filter(name => jobInputs[name].checked))
      jobs = JOBS.filter(name => ticked.has(name))
      stepOneChanged()
    })
  }
  categorySelect.addEventListener('change', () => { category = categorySelect.value; stepOneChanged() })
  limitSelect.addEventListener('change', () => { maxNewWords = Number(limitSelect.value) || DEFAULT_NEW_WORDS; stepOneChanged() })
  requestInput.addEventListener('input', redraw)
  restartButton.addEventListener('click', () => {
    if (!window.confirm(`Start "${mapName}" from the beginning? Changes you applied stay.`)) return
    data = restartMap(data, mapId)
    stepOneChanged()
  })

  // Step 2. Every hand-over is a fresh download of the map as it is now.
  async function handOver(copied) {
    if (!jobs.length && !requestText()) return
    const { map, material, key, sp, plan } = compute()
    let part = 0
    let parts = 0
    let lines = []
    if (growing()) {
      if (!plan.current) return
      part = plan.current.number
      parts = plan.total
      const inMaterial = new Set(material.map(item => item.key))
      lines = plan.current.keys.filter(line => inMaterial.has(line))
    }
    const file = exportWordMap({ language: app.studyLanguage, replyLanguage: app.replyLanguage?.(), map, jobs, category, maxNewWords, request: requestInput.value, part, parts,
      material: lines })
    resetHandOver()
    copyBox.value = ''
    if (copied) {
      const text = `${wordMapMessage({ mapName, copied: true })}\n\n${file.text}`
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
    if (growing()) data.scopes[key] = openPart(sp, plan.current)
    data = recordMapExport(data, { exportId: file.exportId, mapId, mapName, category: growing() ? category : '', part, jobs: [...jobs], maxNewWords,
      request: !!requestText(), items: file.items })
    writeData()
    handedOver = true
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
  function finishPart(found) {
    const progress = found?.part && data.scopes[found.scopeKey]
    if (!progress) return
    data.scopes[found.scopeKey] = setPartStatus(progress, found.part, 'saved', { retry: [] })
    writeData()
  }

  async function checkAnswer() {
    if (!answerBox.value.trim()) {
      setStatus("Paste the AI's answer or import its file first.")
      return
    }
    clearResult()
    let rows, found, answer
    try {
      answer = readWordMapAnswer(answerBox.value, { language: app.studyLanguage })
      const map = app.map()
      found = findMapExport(data, answer.exportId)
      const refusal = otherMapMessage({ found, scopeMap: answer.scope.map, map })
      if (refusal) {
        setStatus(refusal)
        return
      }
      let wanted
      if (found) {
        const { entry } = found
        wanted = { jobs: entry.jobs, maxNewWords: entry.maxNewWords, category: entry.category, material: found.part ? materialItems(found.part.keys) : null,
          request: !!entry.request }
      } else {
        const { scope } = answer
        const known = Array.isArray(scope.jobs) ? JOBS.filter(job => scope.jobs.includes(job)) : []
        const named = typeof scope.category === 'string' ? scope.category : ''
        const lines = named ? app.vocabulary()[named] : null
        wanted = { jobs: known.length ? known : [...JOBS], maxNewWords: Number.isFinite(scope.maxNewWords) && scope.maxNewWords > 0 ? scope.maxNewWords : DEFAULT_NEW_WORDS,
          category: named, material: Array.isArray(lines) ? materialItems(lines) : null,
          request: typeof scope.request === 'string' && !!scope.request.trim() }
      }
      rows = reviewWordMap({ answer, map, snapshot: found ? found.snapshot : null, exportId: answer.exportId, jobs: wanted.jobs,
        maxNewWords: wanted.maxNewWords, material: wanted.material, categoryName: wanted.category, request: wanted.request })
    } catch (error) {
      setStatus(error.message || "Could not read the AI's answer.")
      return
    }
    review = { rows, found, exportId: answer.exportId }
    answerNote.textContent = found?.part ? `This is the answer for part ${found.part.number}.` : ''
    steps[2].summary.textContent = found?.part ? `Answer for part ${found.part.number}` : 'Answer read'
    if (!rows.length) {
      // Nothing to apply, but the part is done: don't leave Skip as the only way on.
      if (found) {
        finishPart(found)
        clearAnswer()
        redraw()
        openStep(2)
      }
      setStatus("The AI didn't change anything in this map.")
      return
    }
    drawGroups()
    if (rows.every(row => row.group === 'unusable')) {
      setStatus("None of the AI's answer could be used. Give the AI the file again.")
      return
    }
    setStatus('')
    openStep(4)
  }

  // Step 4
  function rowBody(row) {
    const body = element('span', '', 'ai-exchange-body')
    const line = (content, className = 'ai-exchange-line') => {
      const node = element('span', content, className)
      node.dir = 'auto'
      body.append(node)
    }
    if (row.kind === 'layout') {
      line(`Move ${plural(row.moves.length, 'word', 'words')}${row.kept ? ` · ${row.kept} you moved stay where they are` : ''}`)
    } else if (row.kind === 'edge') {
      const relation = row.fields?.relation ?? row.before?.relation
      line(`${row.ends[0] || '?'} → ${row.ends[1] || '?'}${row.op !== 'change' && relation ? ` (${relation})` : ''}`)
    } else line(row.word || '?')
    if (row.op === 'change' && row.fields) {
      for (const [name, value] of Object.entries(row.fields)) line(`${FIELD_LABELS[name] || name}: ${shown(row.before?.[name])} → ${shown(value)}`)
    }
    if (row.kind === 'node' && row.op === 'add' && row.fields?.note) line(`Note: ${row.fields.note}`)
    if (row.kind === 'node' && row.op === 'remove' && row.connections) {
      line(row.connections === 1 ? 'Its 1 connection goes with it.' : `Its ${row.connections} connections go with it.`)
    }
    if (row.reason) body.append(element('span', row.reason, 'ai-exchange-note'))
    return body
  }

  const tickedCount = () => review.rows.filter(row => row.ticked && row.group !== 'unusable').length
  function updateApply() {
    const count = tickedCount()
    applyButton.textContent = `Apply ${plural(count, 'change', 'changes')}`
    applyButton.disabled = !count
  }

  function drawGroups() {
    reviewGroups({ box: groupsBox, prefix: PREFIX, groups: GROUPS, entries: review.rows, rowBody,
      onTick: row => { settleTicks(review.rows, row); updateApply() } })
    applyButton.hidden = false
    updateApply()
    steps[3].summary.textContent = `${plural(review.rows.length, 'change', 'changes')} to look at`
  }

  applyButton.addEventListener('click', () => {
    if (!review || !tickedCount()) return
    const { rows, found, exportId } = review
    const count = tickedCount()
    let next
    try {
      next = applyWordMapChanges(app.map(), rows, { exportId })
    } catch (error) {
      setStatus(error.message || COULD_NOT_APPLY)
      return
    }
    if (!app.apply(next)) {
      setStatus(COULD_NOT_APPLY)
      return
    }
    finishPart(found)
    clearAnswer()
    resetHandOver()
    redraw()
    openStep(2)
    setStatus(`Applied ${plural(count, 'change', 'changes')} to "${mapName}". Press Save map to keep them, then Sync.`)
  })

  redraw()
  openStep(1)
  // Vocabulary categories: as many as the learner made.
  makeSearchable(categorySelect)
  document.body.append(dialog)
  dialog.showModal()
  if (compute().plan?.current?.handedOut) openStep(2)
  return dialog
}
