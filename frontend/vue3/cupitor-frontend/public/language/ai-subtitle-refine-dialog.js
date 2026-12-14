// The "Refine with AI" window. Four steps: see what the AI will look at, give
// those subtitle lines to an AI, bring its corrections back, check and keep.
// Used for one Practice card or for a whole playlist. Kept lines are queued as
// subtitle edits on this device, and Sync sends them.
import { findExportSnapshot, rememberExport } from './ai-exchange.js'
import { exportRefinePart, keptMessage, parseLineId, partClipLineCount, partLineCount, planRefineParts, readRefineAnswer, refineMessage, reviewRefine,
  skippedSummary } from './ai-subtitle-refine.js'
import { answerControls, button, element, field, handOverControls, option, plural, reviewGroups, stepsWindow } from './ai-steps.js'

const DIALOG_ID = 'aiSubtitleRefineDialog'
const PREFIX = 'ai-refine'
// [group, title, hint, starts open]
const GROUPS = [
  ['changed', 'Corrected lines', 'Untick any line you want to leave as it is.', true],
  ['unusable', "Couldn't use", '', false],
]

// `app` provides: language, languageName, scopeName, load(), current(link, index),
// isReadOnly(link), keep(link, index, text), done(), store, snapshotKey, saveFile, copyText,
// and optionally prepare(links), which makes those videos' lines readable before an answer is checked.
// load() gives { videos, readOnlyVideos, missingClips, gap }: see planRefineParts for videos and gap.
// With `choices` (playlist names), step 1 offers them, scopeName is the one
// shown first, and load(name) reads the chosen playlist.
export function openAiSubtitleRefineDialog(app) {
  document.getElementById(DIALOG_ID)?.close()
  const canSave = typeof app.saveFile === 'function'
  const choices = Array.isArray(app.choices) && app.choices.length ? app.choices : null
  let scope = app.scopeName
  let loads = 0 // the latest load wins
  let parts = []
  const finished = new Set() // numbers of the parts that are kept or skipped
  let readOnlyVideos = 0
  let missingClips = 0
  const partOfExport = new Map() // export id -> number of the part it was made from
  const planned = new Map() // line id -> { text, context } as planned in this window
  let ready = false
  let handedOut = null // number of the part given to the AI last
  let review = null // { entries, number }

  const titles = ['What will the AI fix?', 'Give the lines to your AI', "Bring back the AI's answer", 'Check and keep']
  const frame = stepsWindow({ id: DIALOG_ID, prefix: PREFIX, heading: 'Refine with AI', titles })
  const { dialog, steps, openStep, setStatus, progressLine, setBusy } = frame

  // Step 1
  const scopeLine = element('p', '', 'ai-refine-scope')
  const countLine = element('p', '', 'ai-refine-count')
  const readOnlyLine = element('p', '', 'ai-refine-readonly')
  const missingLine = element('p', '', 'ai-refine-missing')
  const playlistSelect = element('select', '', 'ai-refine-playlist')
  if (choices) {
    playlistSelect.append(...choices.map(name => option(name, name)))
    playlistSelect.value = scope
    playlistSelect.addEventListener('change', () => start(playlistSelect.value))
    scopeLine.hidden = true
    steps[0].body.append(field('Playlist', playlistSelect))
  }
  steps[0].body.append(scopeLine, countLine, readOnlyLine, missingLine)

  // Step 2
  const note = element('p', '', 'ai-refine-note')
  const { box: handOverBox, download: downloadButton, copy: copyButton, message: messageButton, skip: skipButton, messageBox, copyBox, reset: resetHandOver, copied: copiedHandOver } =
    handOverControls({ prefix: PREFIX, canSave })
  steps[1].body.append(note, handOverBox)

  // Step 3
  const { fileInput, fileButton, answerBox, checkButton, row: answerRow, note: answerNote } =
    answerControls({ prefix: PREFIX, setStatus, onCheck: checkAnswer })
  steps[2].body.append(fileInput, answerBox, answerRow, answerNote)

  // Step 4
  const groupsBox = element('div', '', 'ai-steps-groups ai-refine-groups')
  const keepButton = button('', 'ai-refine-keep ai-steps-wide')
  const cancelButton = button('Cancel', 'ai-refine-cancel ai-steps-wide')
  keepButton.hidden = cancelButton.hidden = true
  const keepRow = element('div', '', 'ai-exchange-copy-row')
  keepRow.append(keepButton, cancelButton)
  steps[3].body.append(groupsBox, keepRow)

  const currentPart = () => parts.find(part => !finished.has(part.number)) || null

  function clearResult() {
    review = null
    answerNote.replaceChildren()
    groupsBox.replaceChildren()
    keepButton.hidden = cancelButton.hidden = true
    steps[3].summary.textContent = ''
  }

  function clearAnswer() {
    clearResult()
    answerBox.value = ''
    fileInput.value = ''
    steps[2].summary.textContent = ''
  }

  function draw() {
    scopeLine.textContent = `From: ${scope}`
    readOnlyLine.hidden = !readOnlyVideos
    readOnlyLine.textContent = readOnlyVideos
      ? `${plural(readOnlyVideos, 'video is', 'videos are')} from another user's library and read-only, so ${readOnlyVideos === 1 ? 'it is' : 'they are'} left out.`
      : ''
    missingLine.hidden = !missingClips
    missingLine.textContent = missingClips
      ? `${plural(missingClips, 'clip was', 'clips were')} left out because ${missingClips === 1 ? 'its' : 'their'} subtitle line could not be found.`
      : ''
    checkButton.disabled = fileButton.disabled = !ready
    if (!ready) {
      countLine.textContent = 'Loading subtitles…'
      handOverBox.hidden = note.hidden = true
      steps[0].summary.textContent = ''
      return
    }
    const clipLines = parts.reduce((sum, part) => sum + partClipLineCount(part), 0)
    const everyLine = parts.reduce((sum, part) => sum + partLineCount(part), 0)
    countLine.textContent = parts.length
      ? `${plural(clipLines, 'line', 'lines')} to look at, with ${plural(everyLine - clipLines, 'line', 'lines')} around them to help the AI. The AI gets them in ${plural(parts.length, 'part', 'parts')}.`
      : `There are no ${app.languageName} subtitle lines to refine here.`
    steps[0].summary.textContent = parts.length ? `${scope} · ${plural(clipLines, 'line', 'lines')}` : ''
    const part = currentPart()
    steps[1].title.textContent = part ? `Give part ${part.number} of ${parts.length} to your AI` : 'Give the lines to your AI'
    steps[1].summary.textContent = part && handedOut === part.number ? `Part ${part.number} of ${parts.length} ${canSave ? 'downloaded' : 'copied'}` : ''
    handOverBox.hidden = !part
    skipButton.hidden = !part || parts.length < 2
    note.hidden = !!part || !parts.length
    note.textContent = parts.length && !part ? 'Done: the AI has looked at every part.' : ''
    messageBox.value = refineMessage({ copied: !canSave })
    progressLine.textContent = parts.length ? `${scope} · ${finished.size} of ${plural(parts.length, 'part', 'parts')} done` : ''
  }

  // Every hand-over is a fresh export of the part.
  async function handOver(copied) {
    const part = currentPart()
    if (!ready || !part) return
    const file = exportRefinePart({ language: app.language, languageName: app.languageName, replyLanguage: app.replyLanguage?.(), scopeName: scope, part, total: parts.length })
    resetHandOver()
    copyBox.value = ''
    if (copied) {
      const text = `${refineMessage({ copied: true })}\n\n${file.text}`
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
    rememberExport(app.store, app.snapshotKey, { exportId: file.exportId, type: 'subtitle-refine', items: file.items })
    handedOut = part.number
    partOfExport.set(file.exportId, part.number)
    // Step 2 stays open: its message and copy box are still needed.
    draw()
    openStep(2)
  }
  downloadButton.addEventListener('click', () => handOver(false))
  copyButton.addEventListener('click', () => handOver(true))
  messageButton.addEventListener('click', async () => {
    const ok = await app.copyText(messageBox.value)
    setStatus(ok ? 'Copied the message.' : 'Your browser blocked copying. Select the message and copy it.')
  })
  skipButton.addEventListener('click', () => {
    const part = currentPart()
    if (!ready || !part) return
    finished.add(part.number)
    resetHandOver()
    setStatus('')
    draw()
  })

  async function checkAnswer() {
    if (!ready) return
    if (!answerBox.value.trim()) {
      setStatus("Paste the AI's answer or import its file first.")
      return
    }
    clearResult()
    let parsed
    try {
      parsed = readRefineAnswer(answerBox.value, { language: app.language })
    } catch (error) {
      setStatus(error.message || "Could not read the AI's answer.")
      return
    }
    // The lines the answer names must be readable before they are compared.
    if (app.prepare) await app.prepare([...new Set(parsed.rows.map(row => parseLineId(row && row.id)?.link).filter(Boolean))])
    // What the lines said when handed out: the stored file, else the parts of this window.
    const snapshot = new Map([...planned, ...(findExportSnapshot(app.store, app.snapshotKey, parsed.exportId) || [])])
    const result = reviewRefine({ rows: parsed.rows, current: app.current, snapshot, isReadOnly: app.isReadOnly })
    // The part this answer is for: the one its export id was made from, else the number the AI echoed, else the one given last.
    const echoed = parts.some(part => part.number === parsed.part) ? parsed.part : handedOut
    const number = partOfExport.get(parsed.exportId) ?? echoed
    steps[2].summary.textContent = 'Answer read'
    if (!result.entries.length) {
      if (number != null) finished.add(number)
      const reasons = skippedSummary(result.skipped)
      clearAnswer()
      draw()
      setStatus(reasons.length ? "None of the AI's lines could be used." : "The AI didn't change anything in this part.")
      answerNote.append(...reasons.map(sentence => element('span', sentence, 'ai-exchange-note')))
      return
    }
    review = { entries: [], number }
    drawGroups(result)
    setStatus('')
    openStep(4)
  }

  function rowBody(entry) {
    const body = element('span', '', 'ai-exchange-body')
    if (entry.group === 'unusable') {
      body.append(element('span', entry.after ?? '', 'ai-exchange-line'), element('span', entry.reason, 'ai-exchange-note'))
      return body
    }
    const before = element('span', entry.before, 'ai-exchange-line ai-refine-before')
    const after = element('span', `→ ${entry.after}`, 'ai-exchange-line ai-refine-after')
    before.dir = after.dir = 'auto'
    body.append(before, after)
    return body
  }

  const tickedEntries = () => review.entries.filter(entry => entry.ticked && entry.group === 'changed')
  function updateKeep() {
    const count = tickedEntries().length
    keepButton.textContent = `Keep ${plural(count, 'ticked line', 'ticked lines')}`
    keepButton.disabled = frame.isBusy() || !count
  }

  function drawGroups({ entries, skipped }) {
    review.entries = [...entries.map(entry => ({ ...entry, group: 'changed' })), ...skipped.map(item => ({ ...item, group: 'unusable', ticked: false }))]
    reviewGroups({ box: groupsBox, prefix: PREFIX, groups: GROUPS, entries: review.entries, rowBody, onTick: updateKeep })
    keepButton.hidden = cancelButton.hidden = false
    updateKeep()
    steps[3].summary.textContent = `${plural(entries.length, 'line', 'lines')} to look at`
  }

  cancelButton.addEventListener('click', () => {
    clearResult()
    setStatus('')
    openStep(3)
  })

  keepButton.addEventListener('click', async () => {
    if (frame.isBusy() || !review || !tickedEntries().length) return
    const chosen = tickedEntries()
    const { number } = review
    setBusy(true)
    setStatus('Saving…')
    let kept = 0
    let failed = 0
    for (const entry of chosen) {
      try {
        await app.keep(entry.link, entry.index, entry.after)
        kept++
      } catch (error) {
        failed++
        console.warn('refine: could not keep a line', error)
      }
    }
    setBusy(false)
    if (kept) app.done()
    // A part with a line that could not be saved stays open.
    if (kept && !failed && number != null) finished.add(number)
    clearAnswer()
    resetHandOver()
    draw()
    openStep(2)
    setStatus(keptMessage(kept, failed))
  })

  openStep(1)
  document.body.append(dialog)
  dialog.showModal()
  start(scope)
  return dialog

  // Plans the parts for `name` from scratch. A playlist chosen while another
  // loads replaces it.
  function start(name) {
    const run = ++loads
    scope = name
    parts = []
    finished.clear()
    partOfExport.clear()
    planned.clear()
    readOnlyVideos = missingClips = 0
    handedOut = null
    ready = false
    resetHandOver()
    clearAnswer()
    setStatus('')
    draw()
    openStep(1)
    Promise.resolve().then(() => app.load(name)).then(result => {
      if (run !== loads) return
      parts = planRefineParts(result.videos, { gap: result.gap })
      for (const part of parts) {
        for (const video of part.videos) for (const line of video.lines) planned.set(line.id, { text: line.text, context: !!line.context })
      }
      readOnlyVideos = result.readOnlyVideos || 0
      missingClips = result.missingClips || 0
      ready = true
      draw()
      if (parts.length && !choices) openStep(2)
    }, error => {
      if (run !== loads) return
      setStatus(error.message || 'Could not load the subtitles.')
      countLine.textContent = ''
    })
  }
}
