// "Make a playlist from media with AI": one dialog in four steps. 1 Media (the
// link, the title and the subtitles), 2 Copy prompt, 3 Paste reply, 4 Preview
// and import. Only the open step's controls can be used. Where the learner is
// stays in a draft on this device, so leaving for the AI app and coming back,
// even after a reload, continues at the same step.
import { ExchangeError } from './ai-exchange.js'
import { MAX_FILE_BYTES, readFileText } from './ask-ai.js'
import { button, element, plural } from './ai-steps.js'
import {
  DIALOG_TITLE, LEVELS, buildPlan, buildPrompt, clearDraft, compactCues, countCards, countDropped, cuesDuration, defaultTitle,
  detectMedia, droppedProblems, importPlan, lineProblems, loadDraft, loadLastDraft, parseCompact, parseCues, planConflicts, pruneLegacyDrafts, reviewParts,
  languageCheck, languageLocales, saveDraft, splitCues, summaryText, timeLabel, upgradeMedia,
} from './ai-media-playlist.js'
import { hasCorrections, lineHtml } from './clip-lines.js'

export const MEDIA_DIALOG_ID = 'mediaPlaylistDialog'
const STEPS = ['Media', 'Copy prompt', 'Paste reply', 'Preview & import']
const AI_SITES = [['ChatGPT', 'https://chatgpt.com/'], ['Claude', 'https://claude.ai/new'], ['Gemini', 'https://gemini.google.com/app']]
const LONG_PROMPT = 30000
const SAVE_DELAY_MS = 500

// `app`: { language(), replyLanguage(), learning() → {name, code}, replyCode(), localeOf(languageName) → locale or '', localSongs(), copyText(text), saveFile(text, name, type) | null,
//   store, draftKey, legacyDraftStart, playlists(), newId(), ensureFolder(path), removePlaylist(name) → boolean,
//   renamePlaylist(from, to) → boolean, createPlaylist(name, {folder}) → boolean, save(name, {added}),
//   openFolder(path), playClip(media, card), practise(name), confirm(message) }
// `initial`: the media on screen, { link, title, cues, localId }: `cues` are
// its subtitles when the app already has them, `localId` names a local file
// that has no link. Without `initial` (the Playlists button) the draft saved
// last is continued; with it only that media's own draft is.
export function openMediaPlaylistDialog({ app, initial = null }) {
  document.getElementById(MEDIA_DIALOG_ID)?.close()
  const key = app.draftKey
  pruneLegacyDrafts(app.store, app.legacyDraftStart)
  const seed = initial || {}
  const detect = link => detectMedia(link, { localSongs: app.localSongs() })
  const blank = () => ({ link: seed.link || '', title: seed.title || '', step: 1, part: 0, source: seed.cues ? 'loaded' : '',
    fileName: '', cues: seed.cues || [], replies: [], unticked: new Set(), useOriginal: new Set(), review: null, parts: [], imported: null })
  let state = blank()
  let resumed = false, resumeNote = ''

  const restore = draft => {
    if (!draft) return
    const cues = draft.cues ? parseCompact(draft.cues) : (seed.cues || [])
    if (!cues.length && draft.step > 1) resumeNote = 'Your subtitles were too big to keep on this device. Add them again.'
    state = { ...blank(), link: draft.link, title: draft.title, step: cues.length ? draft.step : 1, part: draft.part, source: !cues.length ? '' : draft.cues ? draft.source : 'loaded',
      fileName: draft.fileName, cues, replies: draft.replies, unticked: new Set(draft.unticked), useOriginal: new Set(draft.originals) }
    resumed = state.step > 1
  }
  const startMedia = seed.link ? detect(seed.link) : null
  const startId = seed.localId || (startMedia && startMedia.ok ? startMedia.url : '')
  const found = initial ? (startId ? loadDraft(app.store, key, startId) : null) : loadLastDraft(app.store, key)
  restore(found)
  if (startMedia && startMedia.ok && !resumed && state.link === seed.link) state.link = startMedia.url

  // A web link without a media-file extension is loaded once, to see whether it is a media file after all.
  const probes = new Map(), probing = new Set()
  const media = () => { const base = detect(state.link); return base.ok ? upgradeMedia(base, probes.get(base.url)) : base }
  function probeLink() {
    const base = detect(state.link)
    if (!app.probeMedia || !base.ok || base.kind !== 'link' || probes.has(base.url) || probing.has(base.url)) return
    probing.add(base.url)
    renderMedia()
    Promise.resolve(app.probeMedia(base.url)).catch(() => '').then(type => {
      probing.delete(base.url)
      probes.set(base.url, type || '')
      if (!dialog.isConnected) return
      renderMedia()
      updateNext()
      if (type) persist()
    })
  }
  const parts = () => state.cues.length ? splitCues(state.cues) : []
  // A local file without a link keeps its own id, whatever link is typed later.
  const lockedId = seed.localId || (found && found.id.startsWith('file:') ? found.id : '')
  const draftId = () => lockedId || (media().ok ? media().url : '')
  let timer = null, warned = false
  // Saved at committed moments (a step, a file, a link or title entered, a
  // tick), and shortly after the reply box changes.
  const persist = () => {
    clearTimeout(timer)
    timer = null
    const id = draftId()
    if (!id || state.imported) return
    const result = saveDraft(app.store, key, { id, link: state.link, title: state.title, step: state.step, part: state.part,
      source: state.source, fileName: state.fileName, cues: compactCues(state.cues), replies: state.replies, unticked: [...state.unticked], originals: [...state.useOriginal] })
    if (!warned && (!result.ok || result.withoutSubtitles)) {
      warned = true
      say(result.ok ? 'This device has little room: if you leave, the subtitles will need adding again.'
        : 'This device has no room to keep your place. Your work stays here while this window is open.')
    }
  }
  const persistSoon = () => { clearTimeout(timer); timer = setTimeout(persist, SAVE_DELAY_MS) }
  // Leaving the page, or the app going to the background, saves at once.
  const leaving = () => { if (document.visibilityState !== 'visible' || !dialog.isConnected) persist() }
  window.addEventListener('pagehide', persist)
  document.addEventListener('visibilitychange', leaving)

  // --- The frame ---
  const dialog = element('dialog', '', 'ai-exchange ask-ai amp')
  dialog.id = MEDIA_DIALOG_ID
  dialog.setAttribute('aria-labelledby', 'ampTitle')
  dialog.addEventListener('close', () => {
    persist()
    window.removeEventListener('pagehide', persist)
    document.removeEventListener('visibilitychange', leaving)
    dialog.remove()
  })
  const heading = element('h2', DIALOG_TITLE)
  heading.id = 'ampTitle'
  const closeIcon = element('button', '✕', 'ai-exchange-close amp-close')
  closeIcon.type = 'button'
  closeIcon.setAttribute('aria-label', 'Close')
  closeIcon.addEventListener('click', () => dialog.close())
  const header = element('div', '', 'ai-exchange-header')
  header.append(heading, closeIcon)

  const indicator = element('ol', '', 'amp-steps')
  indicator.setAttribute('aria-label', 'Steps')
  const markers = STEPS.map((title, i) => {
    const item = element('li', '', 'amp-step')
    item.dataset.step = String(i + 1)
    item.append(element('span', String(i + 1), 'amp-step-n'), element('span', title, 'amp-step-t'))
    indicator.append(item)
    return item
  })
  const status = element('p', '', 'ai-exchange-status amp-status')
  status.setAttribute('role', 'status')
  const say = text => { status.textContent = text || '' }
  const panels = STEPS.map((_, i) => {
    const panel = element('section', '', 'amp-panel')
    panel.dataset.step = String(i + 1)
    panel.setAttribute('aria-label', STEPS[i])
    return panel
  })
  const restart = button('Start over', 'amp-restart')
  const back = button('Back', 'amp-back')
  const next = button('Next', 'amp-next')
  const actions = element('div', '', 'ai-exchange-actions amp-actions')
  actions.append(restart, back, next)

  // --- Step 1: media ---
  const urlInput = element('input', '', 'amp-url')
  urlInput.type = 'url'
  urlInput.inputMode = 'url'
  urlInput.autocomplete = 'off'
  urlInput.spellcheck = false
  urlInput.placeholder = 'https://www.youtube.com/watch?v=…'
  urlInput.setAttribute('aria-label', 'Link to the media')
  const kindLine = element('p', '', 'ai-exchange-help amp-kind')
  const titleInput = element('input', '', 'amp-title')
  titleInput.type = 'text'
  titleInput.autocomplete = 'off'
  titleInput.setAttribute('aria-label', 'Title of the media')
  const field = (label, control, note) => {
    const node = element('label', '', 'ai-exchange-field')
    node.append(element('span', label), control)
    if (note) node.append(note)
    return node
  }
  const loadedRow = element('div', '', 'amp-loaded')
  const loadedText = element('span', '', 'amp-loaded-text')
  const otherButton = button('Use another SRT', 'amp-other')
  loadedRow.append(loadedText, otherButton)
  const fileInput = element('input', '', 'amp-file')
  fileInput.type = 'file'
  fileInput.accept = '.srt,.txt,text/plain,application/x-subrip'
  fileInput.hidden = true
  const fileButton = button('Choose SRT file…', 'amp-file-button')
  const drop = element('div', 'or drop the SRT file here', 'amp-drop')
  const srtPaste = element('textarea', '', 'amp-srt')
  srtPaste.rows = 4
  srtPaste.spellcheck = false
  srtPaste.placeholder = '…or paste the SRT text here'
  srtPaste.setAttribute('aria-label', 'Paste the SRT text')
  const usePasted = button('Use pasted SRT', 'amp-use-pasted')
  const picker = element('div', '', 'amp-picker')
  picker.append(fileInput, fileButton, drop, srtPaste, usePasted)
  const cuesInfo = element('p', '', 'ai-exchange-help amp-cues-info')
  panels[0].append(
    element('p', 'Give the link to the media and its subtitles (an SRT file). The AI reads the subtitles and picks the useful points, with the moment each is said.', 'ai-exchange-help'),
    field('Link (YouTube, Spotify or any web link)', urlInput, kindLine), field('Title (optional)', titleInput),
    element('h3', 'Subtitles', 'amp-heading'), loadedRow, picker, cuesInfo)

  // --- Step 2: copy the prompt ---
  const partsRow = element('div', '', 'amp-parts')
  partsRow.setAttribute('role', 'group')
  partsRow.setAttribute('aria-label', 'Parts')
  const partNote = element('p', '', 'ai-exchange-help amp-part-note')
  const askNote = element('p', 'The AI will first ask which language(s) you want the cards in — answer it, then paste its JSON reply here.', 'ai-exchange-help amp-ask-note')
  const promptBox = element('textarea', '', 'ask-ai-prompt amp-prompt')
  promptBox.readOnly = true
  promptBox.rows = 8
  promptBox.setAttribute('aria-label', 'Prompt for your AI chat')
  const copyButton = button('Copy prompt', 'amp-copy')
  const shareButton = button('Share', 'amp-share')
  shareButton.hidden = typeof navigator.share !== 'function'
  const downloadButton = button('Download .txt', 'amp-download')
  downloadButton.hidden = typeof app.saveFile !== 'function'
  const copyRow = element('div', '', 'ai-exchange-copy-row amp-copy-row')
  copyRow.append(copyButton, shareButton, downloadButton)
  const sites = element('p', 'Open your AI chat: ', 'amp-sites')
  for (const [name, href] of AI_SITES) {
    const link = element('a', name, 'amp-site')
    link.href = href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    sites.append(link, ' ')
  }
  const longNote = element('p', 'This prompt is long. If pasting it does not work, download it as a file and attach the file in your AI chat.', 'ai-exchange-help amp-long')
  panels[1].append(partsRow, partNote, askNote, promptBox, copyRow, sites, longNote)

  // --- Step 3: paste the reply ---
  const replyPartsRow = element('div', '', 'amp-parts amp-reply-parts')
  replyPartsRow.setAttribute('role', 'group')
  replyPartsRow.setAttribute('aria-label', 'Parts')
  const replyNote = element('p', '', 'ai-exchange-help amp-reply-note')
  const replyBox = element('textarea', '', 'amp-reply')
  replyBox.rows = 8
  replyBox.spellcheck = false
  replyBox.setAttribute('aria-label', "The AI's reply")
  const replyFile = element('input', '', 'amp-reply-file')
  replyFile.type = 'file'
  replyFile.accept = '.json,application/json,.txt,text/plain'
  replyFile.hidden = true
  const replyFileButton = button('Import file…', 'amp-reply-file-button')
  const checkButton = button('Check reply', 'amp-check')
  const replyRow = element('div', '', 'ai-exchange-copy-row')
  replyRow.append(checkButton, replyFileButton)
  panels[2].append(replyPartsRow, replyNote, replyBox, replyFile, replyRow)

  // --- Step 4: preview and import ---
  const folderInput = element('input', '', 'amp-folder')
  folderInput.type = 'text'
  folderInput.autocomplete = 'off'
  folderInput.setAttribute('aria-label', 'Folder name')
  const problems = element('ul', '', 'amp-problems')
  const previewTotals = element('p', '', 'ai-exchange-help amp-totals')
  // What the AI says about the languages, against what the app expects.
  const langBox = element('div', '', 'amp-lang')
  const langContinue = button('Continue anyway', 'amp-lang-continue')
  const levelsBox = element('div', '', 'amp-levels')
  const replaceNote = element('p', '', 'ai-exchange-warnings amp-replace')
  const importButton = button('Create playlists', 'amp-import')
  const done = element('div', '', 'amp-done')
  done.hidden = true
  const preview = element('div', '', 'amp-preview')
  preview.append(field('Folder name', folderInput), problems, langBox, previewTotals, levelsBox, replaceNote, importButton)
  panels[3].append(preview, done)

  dialog.append(header, indicator, ...panels, status, actions)

  // --- Rendering ---
  function renderMedia() {
    const found = media()
    kindLine.textContent = found.ok ? (probing.has(found.url) ? 'Checking the link…' : found.label) : (urlInput.value.trim() ? found.reason : '')
    kindLine.classList.toggle('amp-bad', !found.ok && !!urlInput.value.trim())
    titleInput.placeholder = defaultTitle({ fileName: state.fileName, media: found }) || 'Name of the media'
    const loaded = state.source === 'loaded' && state.cues.length > 0
    loadedRow.hidden = !loaded
    picker.hidden = loaded
    loadedText.textContent = loaded ? `Using the subtitles already ${seed.cuesLabel || 'loaded'} (${plural(state.cues.length, 'line', 'lines')})` : ''
    const total = parts().length
    cuesInfo.textContent = state.cues.length
      ? `${loaded ? '' : `${state.fileName || 'Pasted SRT'}: `}${plural(state.cues.length, 'line', 'lines')}, ${timeLabel(cuesDuration(state.cues))} long.` +
        (total > 1 ? ` Too long for one message: the prompt is sent in ${total} parts.` : '')
      : 'No subtitles yet.'
  }

  const tick = ok => (ok ? '✓ ' : '')
  function renderPartButtons(row, onPick) {
    row.replaceChildren()
    const list = parts()
    row.hidden = list.length < 2
    list.forEach((part, i) => {
      const chip = button(`${tick(state.parts[i] && state.parts[i].ok)}Part ${i + 1} of ${list.length}`, 'amp-part')
      chip.setAttribute('aria-pressed', String(i === state.part))
      chip.addEventListener('click', () => { state.part = i; persist(); onPick() })
      row.append(chip)
    })
  }

  // The first usable reply tells the later parts which card languages to use.
  const firstReview = () => state.review && state.parts.some(part => part.ok) ? state.review : null

  function renderPrompt() {
    const list = parts()
    const part = list[Math.min(state.part, list.length - 1)]
    if (!part) return
    const found = media()
    renderPartButtons(partsRow, renderPrompt)
    partNote.hidden = list.length < 2
    partNote.textContent = `Part ${part.index + 1} of ${list.length} covers ${timeLabel(part.from)}–${timeLabel(part.to)}. Send each part in a new message, and paste each reply in the next step.`
    promptBox.value = buildPrompt({ media: found, title: state.title || defaultTitle({ fileName: state.fileName, media: found }),
      language: app.language(), replyLanguage: app.replyLanguage(), part, durationSeconds: part.to - part.from, chosen: firstReview() })
    promptBox.scrollTop = 0
    longNote.hidden = promptBox.value.length < LONG_PROMPT
    copyButton.textContent = 'Copy prompt'
    copyButton.classList.remove('amp-done-copy')
  }

  function renderReply() {
    const list = parts()
    renderPartButtons(replyPartsRow, renderReply)
    const expect = "Answer the AI's question about the card languages in the chat first. "
    replyNote.textContent = expect + (list.length > 1
      ? `Then paste the AI's reply for part ${state.part + 1} of ${list.length}. A reply that is not valid is not kept: paste it again.`
      : "Then paste its whole reply, including the JSON block.")
    replyBox.value = state.replies[state.part] || ''
  }

  const levelCards = level => state.review.levels[level.key]
  const ticked = () => LEVELS.reduce((sum, level) => sum + levelCards(level).filter(card => !state.unticked.has(card.id)).length, 0)
  const chosenTitle = () => folderInput.value.trim() || state.title || state.review.title || defaultTitle({ fileName: state.fileName, media: media() })

  const locales = () => languageLocales({ review: state.review, localeOf: app.localeOf })
  const languageNotices = () => languageCheck({ review: state.review, learning: app.learning(), reply: { name: app.replyLanguage().name, code: app.replyCode() } })
  // A language mismatch needs a choice (Continue anyway) before Create.
  let languageAccepted = false

  function currentPlan() {
    return buildPlan({ media: media(), title: chosenTitle(), review: state.review, unticked: state.unticked, useOriginal: state.useOriginal, newId: app.newId,
      frontLocale: locales().front, backLocale: locales().back, linesLocale: locales().lines, localeOf: app.localeOf })
  }

  function renderImportState() {
    const count = ticked()
    importButton.disabled = count === 0 || (state.review && languageNotices().mismatches.length > 0 && !languageAccepted)
    importButton.textContent = count ? `Create playlists (${plural(count, 'card', 'cards')})` : 'Tick at least one card'
    const { replace: taken, blocked } = count ? planConflicts(app.playlists(), currentPlan()) : { replace: [], blocked: [] }
    replaceNote.hidden = taken.length + blocked.length === 0
    replaceNote.textContent = blocked.length
      ? `A playlist called "${blocked[0]}" is already in the app and was not made from this media. Choose another folder name.`
      : taken.length
        ? `${plural(taken.length, 'playlist', 'playlists')} from an earlier import of this media ${taken.length === 1 ? 'is' : 'are'} already here. Importing replaces ${taken.length === 1 ? 'it' : 'them'}.`
        : ''
    if (blocked.length) importButton.disabled = true
    else if (taken.length) importButton.textContent = `Replace and create playlists (${plural(count, 'card', 'cards')})`
    for (const level of LEVELS) {
      const section = levelsBox.querySelector(`[data-level="${level.key}"]`)
      if (!section) continue
      const cards = levelCards(level), on = cards.filter(card => !state.unticked.has(card.id)).length
      const box = section.querySelector('.amp-level-check')
      box.checked = on === cards.length
      box.indeterminate = on > 0 && on < cards.length
      section.querySelector('.amp-level-count').textContent = `${on} of ${cards.length}`
    }
  }

  // The card's subtitle lines, in the media's language: two lines on a phone with
  // "more", corrected words marked (tap one to see what the subtitles said), and
  // a choice to keep the subtitles' own text.
  function linesBlock(card) {
    const wrap = element('div', '', 'amp-lines')
    const body = element('div', '', 'amp-lines-body')
    const note = element('p', '', 'amp-fix-note')
    note.hidden = true
    const draw = () => {
      body.replaceChildren()
      const original = state.useOriginal.has(card.id)
      for (const line of card.lines) {
        const row = element('div', '', 'clip-line')
        const locale = line.language && app.localeOf(line.language)
        if (locale) row.lang = locale
        row.innerHTML = lineHtml(original && line.original ? { text: line.original } : line)
        body.append(row)
      }
      note.hidden = true
    }
    body.addEventListener('click', event => {
      const mark = event.target.closest && event.target.closest('.clip-fix')
      if (!mark) return
      note.textContent = mark.title
      note.hidden = false
    })
    draw()
    wrap.append(body, note)
    // "more" shows while the lines are cut short: a few lines, or one long line that wraps over more than two.
    const more = button('more', 'amp-more')
    more.setAttribute('aria-expanded', 'false')
    more.hidden = card.lines.length <= 2
    const overflows = () => body.scrollHeight > body.clientHeight + 1
    const fit = () => { if (!body.classList.contains('amp-lines-open')) more.hidden = card.lines.length <= 2 && !overflows() }
    more.addEventListener('click', () => {
      const open = body.classList.toggle('amp-lines-open')
      more.textContent = open ? 'less' : 'more'
      more.setAttribute('aria-expanded', String(open))
    })
    wrap.append(more)
    if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(body)
    if (hasCorrections(card.lines)) {
      const label = element('label', '', 'amp-orig-label')
      const box = element('input', '', 'amp-orig')
      box.type = 'checkbox'
      box.checked = state.useOriginal.has(card.id)
      box.addEventListener('change', () => {
        if (box.checked) state.useOriginal.add(card.id)
        else state.useOriginal.delete(card.id)
        draw()
        persist()
      })
      label.append(box, ' Use the original subtitles')
      wrap.append(label)
    }
    return wrap
  }

  function renderPreview() {
    done.hidden = true
    preview.hidden = false
    levelsBox.replaceChildren()
    problems.replaceChildren()
    const review = state.review
    if (!review) {
      previewTotals.textContent = 'There are no cards yet. Go back and paste the AI\'s reply.'
      importButton.disabled = true
      replaceNote.hidden = true
      return
    }
    if (!folderInput.value) folderInput.value = state.title || review.title || defaultTitle({ fileName: state.fileName, media: media() })
    const notes = [...droppedProblems(review), ...lineProblems(review)]
    state.parts.forEach((part, i) => {
      if (part.error) notes.push(part.error)
      else if (part.empty && state.parts.length > 1) notes.push(`Part ${i + 1} has no reply yet.`)
    })
    for (const text of notes) problems.append(element('li', text, 'amp-problem'))
    langBox.replaceChildren()
    const { mismatches, notes: languageNotes } = languageNotices()
    for (const text of mismatches) langBox.append(element('p', text, 'amp-lang-mismatch'))
    for (const text of languageNotes) langBox.append(element('p', text, 'amp-lang-note'))
    if (mismatches.length && !languageAccepted) {
      const row = element('div', '', 'ai-exchange-copy-row')
      row.append(langContinue)
      langBox.append(row)
    }
    previewTotals.textContent = `${plural(countCards(review), 'card', 'cards')} found` +
      (countDropped(review) ? `, ${countDropped(review)} skipped` : '') + '. Untick any you do not want.'
    for (const level of LEVELS) {
      const cards = levelCards(level)
      if (!cards.length) continue
      const section = element('section', '', 'amp-level')
      section.dataset.level = level.key
      const head = element('label', '', 'amp-level-head')
      const levelBox = element('input', '', 'amp-level-check')
      levelBox.type = 'checkbox'
      levelBox.setAttribute('aria-label', `All ${level.suffix} cards`)
      head.append(levelBox, element('strong', level.suffix), element('span', '', 'amp-level-count'))
      const list = element('ul', '', 'amp-cards')
      levelBox.addEventListener('change', () => {
        for (const card of cards) {
          if (levelBox.checked) state.unticked.delete(card.id)
          else state.unticked.add(card.id)
        }
        for (const input of list.querySelectorAll('.amp-card-check')) input.checked = levelBox.checked
        persist()
        renderImportState()
      })
      for (const card of cards) {
        const item = element('li', '', 'amp-card')
        item.dataset.kind = card.kind
        const box = element('input', '', 'amp-card-check')
        box.type = 'checkbox'
        box.checked = !state.unticked.has(card.id)
        box.setAttribute('aria-label', `Use: ${card.source}`)
        box.addEventListener('change', () => {
          if (box.checked) state.unticked.delete(card.id)
          else state.unticked.add(card.id)
          persist()
          renderImportState()
        })
        const text = element('div', '', 'amp-card-text')
        const front = element('span', card.source, 'amp-card-front')
        front.lang = locales().front
        text.append(front)
        if (card.target) {
          const back = element('span', card.target, 'amp-card-back')
          back.lang = locales().back
          text.append(back)
        }
        text.append(element('span', `${timeLabel(card.start)}–${timeLabel(card.end)}`, 'amp-card-time'))
        if (card.lines && card.lines.length) text.append(linesBlock(card))
        const play = button('▶', 'amp-play')
        play.setAttribute('aria-label', `Play the clip: ${card.source}`)
        play.addEventListener('click', () => {
          persist()
          dialog.close()
          app.playClip(media(), card)
        })
        item.append(box, text, play)
        list.append(item)
      }
      section.append(head, list)
      levelsBox.append(section)
    }
    renderImportState()
  }

  function renderStep() {
    const step = state.step
    panels.forEach((panel, i) => { panel.hidden = i + 1 !== step })
    markers.forEach((marker, i) => {
      const mark = state.imported || i + 1 < step ? 'done' : i + 1 === step ? 'current' : 'todo'
      marker.dataset.state = mark
      if (mark === 'current') marker.setAttribute('aria-current', 'step')
      else marker.removeAttribute('aria-current')
    })
    back.hidden = step === 1 || !!state.imported
    next.hidden = step === 4
    const last = state.part >= parts().length - 1
    next.textContent = step === 1 ? 'Next: copy the prompt' : step === 2 ? 'Next: paste the reply' : last ? 'Next: preview' : 'Next part'
    restart.hidden = !media().ok && !state.cues.length && !state.replies.some(Boolean)
    if (step === 1) renderMedia()
    if (step === 2) renderPrompt()
    if (step === 3) renderReply()
    if (step === 4 && !state.imported) renderPreview()
    updateNext()
  }

  function updateNext() {
    if (state.step === 1) next.disabled = !(media().ok && state.cues.length)
    else if (state.step === 3) next.disabled = !(state.parts[state.part] && state.parts[state.part].ok)
    else next.disabled = false
  }

  function go(step, message) {
    state.step = step
    if (step >= 3 && state.cues.length) check()
    say(message || '')
    persist()
    renderStep()
    dialog.scrollTo?.(0, 0)
  }

  // --- Checking replies ---
  function check() {
    const { parts: results, merged } = reviewParts(state.replies, { language: app.language(), cues: state.cues, total: Math.max(1, parts().length) })
    state.parts = results
    state.review = merged
    languageAccepted = false
    // Ticks belong to cards by id: those of cards no reply holds any more go.
    if (merged) {
      const present = new Set(LEVELS.flatMap(level => merged.levels[level.key].map(card => card.id)))
      state.unticked = new Set([...state.unticked].filter(id => present.has(id)))
      state.useOriginal = new Set([...state.useOriginal].filter(id => present.has(id)))
    }
    return results
  }

  // --- Events ---
  function setCues(cues, source, fileName) {
    if (!cues.length) {
      say('No subtitle lines found in that file. Use an SRT file with times and text.')
      return false
    }
    // Other subtitles mean other parts: earlier replies no longer fit.
    if (compactCues(cues) !== compactCues(state.cues)) { state.replies = []; state.parts = []; state.review = null; state.part = 0; state.unticked = new Set() }
    Object.assign(state, { cues, source, fileName })
    say('')
    persist()
    renderMedia()
    updateNext()
    return true
  }

  urlInput.addEventListener('input', () => {
    const found = detect(urlInput.value)
    // Subtitles the app held for the media on screen belong to that link only.
    if (state.source === 'loaded' && seed.link && !(found.ok && detect(seed.link).url === found.url)) {
      state.source = ''
      state.cues = []
    }
    state.link = urlInput.value.trim()
    renderMedia()
    updateNext()
  })
  urlInput.addEventListener('change', () => { persist(); probeLink() })
  titleInput.addEventListener('input', () => { state.title = titleInput.value.trim(); renderMedia() })
  titleInput.addEventListener('change', persist)
  otherButton.addEventListener('click', () => { state.source = ''; state.cues = []; say(''); renderMedia(); updateNext() })
  fileButton.addEventListener('click', () => fileInput.click())
  async function readSrtFile(file) {
    if (!file) return
    if (file.size > MAX_FILE_BYTES) { say('The file is too big (over 2 MB).'); return }
    try { setCues(parseCues(await readFileText(file)), 'file', file.name) } catch (error) { say(error.message) }
  }
  fileInput.addEventListener('change', async () => { await readSrtFile((fileInput.files || [])[0]); fileInput.value = '' })
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.add('amp-drop-over') })
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, event => { event.preventDefault(); drop.classList.remove('amp-drop-over') })
  drop.addEventListener('drop', event => readSrtFile((event.dataTransfer && event.dataTransfer.files || [])[0]))
  usePasted.addEventListener('click', () => {
    if (setCues(parseCues(srtPaste.value), 'paste', '')) srtPaste.value = ''
  })

  copyButton.addEventListener('click', async () => {
    const copied = await app.copyText(promptBox.value)
    if (!copied) {
      promptBox.focus()
      promptBox.select()
    }
    copyButton.textContent = copied ? 'Copied ✓' : 'Copy prompt'
    copyButton.classList.toggle('amp-done-copy', !!copied)
    say(copied ? 'Copied. Open your AI chat, paste it, then come back for the reply.' : 'Your browser blocked copying. The prompt is selected: copy it.')
  })
  shareButton.addEventListener('click', async () => {
    try {
      await navigator.share({ title: state.title || DIALOG_TITLE, text: promptBox.value })
    } catch (error) {
      if (error && error.name !== 'AbortError') say('Sharing did not work. Use Copy prompt instead.')
    }
  })
  downloadButton.addEventListener('click', () => {
    const list = parts()
    const name = `${(state.title || 'media').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').slice(0, 40)} - prompt${list.length > 1 ? ` part ${state.part + 1}` : ''}.txt`
    app.saveFile(promptBox.value, name, 'text/plain')
    say(`Saved "${name}". Attach it in your AI chat.`)
  })

  replyBox.addEventListener('input', () => {
    state.replies[state.part] = replyBox.value
    if (state.parts[state.part]) state.parts[state.part] = { ok: false, empty: !replyBox.value.trim() }
    persistSoon()
    updateNext()
  })
  async function checkReply() {
    state.replies[state.part] = replyBox.value
    if (!replyBox.value.trim()) { say("Paste the AI's reply first."); return }
    const results = check()
    persist()
    const mine = results[state.part]
    renderPartButtons(replyPartsRow, renderReply)
    say(mine.ok ? `The reply is usable: ${plural(mine.cards, 'card', 'cards')}.` : mine.error)
    updateNext()
  }
  checkButton.addEventListener('click', checkReply)
  replyFileButton.addEventListener('click', () => replyFile.click())
  replyFile.addEventListener('change', async () => {
    const [file] = replyFile.files || []
    replyFile.value = ''
    if (!file) return
    if (file.size > MAX_FILE_BYTES) { say('The file is too big (over 2 MB).'); return }
    try { replyBox.value = await readFileText(file) } catch (error) { say(error.message); return }
    await checkReply()
  })

  back.addEventListener('click', () => {
    if (state.step === 3) go(2)
    else if (state.step === 2) go(1)
    else if (state.step === 4) { state.part = Math.max(0, parts().length - 1); go(3) }
  })
  next.addEventListener('click', () => {
    if (state.step === 1) {
      if (!state.title && titleInput.value.trim()) state.title = titleInput.value.trim()
      state.part = 0
      go(2)
    } else if (state.step === 2) go(3)
    else if (state.step === 3) {
      if (state.part < parts().length - 1) { state.part += 1; go(2) } else go(4)
    }
  })
  restart.addEventListener('click', () => {
    if (state.replies.some(Boolean) && !app.confirm('Start over? The replies you pasted are cleared.')) return
    clearDraft(app.store, key, draftId())
    state = blank()
    urlInput.value = state.link
    titleInput.value = state.title
    replyBox.value = ''
    folderInput.value = ''
    go(1, 'Started over.')
  })

  folderInput.addEventListener('input', () => { renderImportState() })
  langContinue.addEventListener('click', () => { languageAccepted = true; renderPreview() })
  importButton.addEventListener('click', () => {
    const plan = currentPlan()
    const { replace: taken } = planConflicts(app.playlists(), plan)
    if (taken.length && !app.confirm(`Replace ${taken.map(name => `"${name}"`).join(', ')}? The earlier cards in ${taken.length === 1 ? 'it' : 'them'} are removed.`)) return
    let summary
    try {
      summary = importPlan(app, plan, { replace: taken.length > 0 })
    } catch (error) {
      say(error instanceof ExchangeError ? error.message : 'Could not create the playlists.')
      return
    }
    state.title = plan.folder
    state.imported = summary
    clearDraft(app.store, key, draftId())
    app.openFolder(summary.folder)
    renderDone(summary)
  })

  function renderDone(summary) {
    preview.hidden = true
    done.hidden = false
    done.replaceChildren()
    const dropped = state.review ? countDropped(state.review) : 0
    const message = element('p', summaryText(summary, dropped), 'amp-summary')
    const first = summary.created[0]
    const level = first && LEVELS.find(item => item.key === first.level)
    const row = element('div', '', 'ai-exchange-copy-row')
    if (first) {
      const practise = button(`Practise ${level.suffix} now`, 'amp-practise')
      practise.addEventListener('click', () => { dialog.close(); app.practise(first.name) })
      row.append(practise)
    }
    const open = button('Open the folder', 'amp-open-folder')
    open.addEventListener('click', () => { dialog.close(); app.openFolder(summary.folder, { show: true }) })
    row.append(open)
    done.append(message, row)
    say('')
    renderStep()
  }

  // --- Open ---
  urlInput.value = state.link
  titleInput.value = state.title
  folderInput.value = ''
  if (state.step >= 3 && state.cues.length) check()
  if (state.step === 4 && !state.review) state.step = 3
  document.body.append(dialog)
  dialog.showModal()
  renderStep()
  probeLink()
  if (resumeNote) say(resumeNote)
  else if (resumed) say(`Welcome back. Continuing at step ${state.step}: ${STEPS[state.step - 1]}.`)
  return dialog
}
