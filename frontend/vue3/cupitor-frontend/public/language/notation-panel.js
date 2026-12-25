// Notation panel: shows a clip's MusicXML score and moves a playhead along it
// as the video plays. The panel owns only its own element; the host wires it to
// the video and saves the card when the timing changes.
import { createMusicRenderer, clampSheetZoom, stepSheetZoom, readSheetZoom, writeSheetZoom, wheelZoomSteps, SHEET_ZOOM_MIN, SHEET_ZOOM_MAX } from '../music-render.js'
import { createMusicPlayer, buildScheduleFromMusicXml } from '../music-player.js'
import { createSourceControls, replaceNotation, openInScoreUrl } from './notation-sources.js'
import {
  playedBars, positionAt, beatClicks, clipLinesToDuration, takeTap, syncAtBeat, syncPoints, removeSyncPoint, addSyncPoint, syncAtTempo, moveSyncPoint, syncPointTime, setBarOne, nearestBeat, nearestPass, passesOf, paceUpTo, ordinal, placeText, readTempo, noteOnsets, landingBeat, beatStep, countedBeats, barStartTimes, chordLinesFromScore, DEFAULT_BPM, cardFitsSync, clipBarRange,
} from './clip-notation.js'
import { createMetronome, downbeatAlignment, loadMetronomeVolume, saveMetronomeVolume } from '../music-metronome.js'
import { formatChordStart } from './chord-track.js'
import { RECORDINGS_PART_BYTES } from './recordings-store.js'

const OSMD_SRC = '/vendor/opensheetmusicdisplay.min.js'
const TONE_SRC = '/vendor/tone.js'
const NUDGE = 0.05
// A song sought to a note can stop a hair before it; the cursor still shows that note.
const SEEK_SLACK = 0.02
// Height of the beat counts under a line of music, in px.
const COUNTS_PX = 30
const NARROW_PX = 640
const MAX_CACHED = 3
const MIN_BPM = 20
const MAX_BPM = 300
const LOAD_MSG = "Couldn't load the sheet music viewer. Check your connection."
const RENDER_MSG = "This score couldn't be shown."
const TONE_MSG = "Couldn't load the sound player."
const TAP_MSG = 'Tap ▶ (Play notation) again to start the sound.'
const METRONOME_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l4 18H5z"/><path d="M12 17l5-11"/><path d="M7 14h10"/></svg>'
const EMPTY_MSG = 'This score has no notes to play.'
const FILL_NO_ANCHOR = 'Set bar 1 first.'
const FILL_TOO_EARLY = 'This clip starts before the last chord. Chords are only added after it.'
const FILL_NO_TRACK = "Couldn't read the chord track."
const FILL_NONE = 'No chords found in this score.'
const REMOVE_MSG = 'Remove this notation? Its bar 1, bar marks and tempo are removed too.'
const SYNC_SIZE_MSG = 'This score makes the card too big to sync. Use a smaller score or fewer bars.'
const METRO_TIMER_MS = 25
const METRO_AHEAD = 0.15
const NOTE_NAMES_KEY = 'cupitor:notationNoteNames'
const CLIP_BARS_KEY = 'cupitor:notationClipBars'
// Play notation stops just before the next bar's first note.
const BAR_END_SLACK = 1e-3
// Note names are sized per staff line to fit between the notes, in screen px.
const NOTE_NAME_FIT = { maxPx: 11.5, minPx: 8 }
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

let _loading = null
export function loadNotationLibrary(win = window) {
  if (win.opensheetmusicdisplay) return Promise.resolve()
  if (_loading) return _loading
  _loading = new Promise((resolve, reject) => {
    const doc = win.document
    const sc = doc.createElement('script')
    sc.src = OSMD_SRC
    sc.onload = () => win.opensheetmusicdisplay ? resolve() : reject(new Error('Sheet music viewer did not load'))
    sc.onerror = () => reject(new Error('Could not download the sheet music viewer'))
    doc.head.appendChild(sc)
  }).catch((e) => { _loading = null; throw e })
  return _loading
}

let _loadingTone = null
export function loadToneLibrary(win = window) {
  if (win.Tone) return Promise.resolve()
  if (_loadingTone) return _loadingTone
  _loadingTone = new Promise((resolve, reject) => {
    const doc = win.document
    const sc = doc.createElement('script')
    sc.src = TONE_SRC
    sc.onload = () => win.Tone ? resolve() : reject(new Error('Sound player did not load'))
    sc.onerror = () => reject(new Error('Could not download the sound player'))
    doc.head.appendChild(sc)
  }).catch((e) => { _loadingTone = null; throw e })
  return _loadingTone
}

let _panelSeq = 0
function button(doc, cls, text, title) {
  const b = doc.createElement('button')
  b.type = 'button'
  b.className = cls
  b.textContent = text
  if (title) b.title = title
  return b
}

export function createNotationPanel(el, {
  getVideoTime, seekVideo, onTimingChange, onNotationChange, getChordFloor, saveChordLines, canEdit, getVideoDuration,
  confirm: ask = (m) => (el.ownerDocument.defaultView || window).confirm(m), loadIndex, fetchJson,
  loadLibrary = loadNotationLibrary, makeRenderer = createMusicRenderer,
  pauseVideo, muteVideo, loadTone = loadToneLibrary, makePlayer = createMusicPlayer, buildSchedule = buildScheduleFromMusicXml,
  resumeAudio = () => { const T = el.ownerDocument.defaultView && el.ownerDocument.defaultView.Tone; if (T && typeof T.start === 'function') return T.start() },
  audioRunning = () => {
    const T = el.ownerDocument.defaultView && el.ownerDocument.defaultView.Tone
    try { const c = T && (T.context || (T.getContext && T.getContext())); return !c || !c.state || c.state === 'running' } catch (_) { return true }
  },
  isVideoPlaying = () => false, getPlaybackRate = () => 1, makeMetronome = (opts) => createMetronome(opts),
  now = () => el.ownerDocument.defaultView.Tone.immediate(),
  setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = (id) => clearInterval(id),
  audioCheckMs = 1500, syncLimitBytes = RECORDINGS_PART_BYTES,
  ResizeObserver: RO = el.ownerDocument.defaultView && el.ownerDocument.defaultView.ResizeObserver,
  clipBars = false, // offer "Clip bars only": the score shows just the bars the card's clip plays
} = {}) {
  const doc = el.ownerDocument
  el.classList.add('notation-panel')
  el.innerHTML = ''
  const msg = doc.createElement('div'); msg.className = 'notation-msg'; msg.hidden = true
  const msgText = doc.createElement('span'); msgText.className = 'notation-msg-text'
  const retry = button(doc, 'notation-retry', 'Retry')
  msg.append(msgText, retry)
  const empty = doc.createElement('div'); empty.className = 'notation-empty'; empty.hidden = true
  const emptyText = doc.createElement('div'); emptyText.className = 'notation-empty-text'; emptyText.textContent = 'No notation yet'
  const sources = doc.createElement('div'); sources.className = 'notation-sources'
  empty.append(emptyText, sources)
  const emptyControls = createSourceControls(doc, { accept: (n) => accept(n), loadIndex, fetchJson })
  sources.append(emptyControls.el)
  const score = doc.createElement('div'); score.className = 'notation-score'
  const controls = doc.createElement('div'); controls.className = 'notation-controls'; controls.hidden = true
  const bar1 = button(doc, 'notation-bar1', 'Bar 1 starts here', 'Bar 1 of the score is heard now')
  const back = button(doc, 'notation-nudge-back', '−0.05 s')
  const fwd = button(doc, 'notation-nudge-fwd', '+0.05 s')
  // The readout between the nudge buttons says which point they move, and where it is.
  const nudgeBox = doc.createElement('span'); nudgeBox.className = 'notation-nudge'
  const point = doc.createElement('span'); point.className = 'notation-point'
  const removePt = button(doc, 'notation-remove-point', 'Remove', 'Remove the point shown here. Bar 1 stays.')
  nudgeBox.append(back, point, fwd, removePt)
  const syncBox = doc.createElement('span'); syncBox.className = 'notation-sync'
  const numberField = (cls, text, min) => {
    const label = doc.createElement('label')
    const input = doc.createElement('input'); input.type = 'number'; input.className = cls; input.min = min; input.step = 'any'
    label.append(text + ' ', input)
    syncBox.append(label)
    return input
  }
  const syncBar = numberField('notation-sync-bar', 'Bar', '0')
  const syncBeat = numberField('notation-sync-beat', 'beat', '1')
  // A repeated bar also says which time through. Hidden for a bar played once.
  const syncPass = doc.createElement('select'); syncPass.className = 'notation-sync-pass'; syncPass.hidden = true
  syncPass.setAttribute('aria-label', 'Which time through')
  syncBox.append(syncPass)
  const syncBtn = button(doc, 'notation-sync-here', 'Sync here', 'This bar and beat is heard now')
  // For a stretch at a known tempo before a hold or a change: no need to find the moment by ear.
  const keepTempoBtn = button(doc, 'notation-keep-tempo', 'Keep tempo up to here', 'Put this bar and beat where the tempo puts it, counted from the point before it')
  // What the two "here" buttons will use: the player's position now.
  const nowReadout = () => { const n = doc.createElement('span'); n.className = 'notation-now'; return n }
  const bar1Now = nowReadout(), syncNow = nowReadout()
  bar1Now.textContent = syncNow.textContent = 'player at —'
  syncBox.append(syncBtn, syncNow, keepTempoBtn)
  const syncNote = doc.createElement('span'); syncNote.className = 'notation-sync-note'; syncNote.hidden = true
  syncNote.setAttribute('role', 'status')
  const tap = button(doc, 'notation-tap', 'Tap bar', 'Tap each bar start while the song plays (key B)')
  const undo = button(doc, 'notation-undo-tap', 'Undo tap', 'Take back the last tap (Backspace)')
  undo.disabled = true
  const clear = button(doc, 'notation-clear', 'Clear marks', 'Remove the tapped bars and synced beats. Bar 1 and the tempo stay.')
  const tempoLabel = doc.createElement('label'); tempoLabel.className = 'notation-tempo-label'
  tempoLabel.append('Tempo ')
  const tempo = doc.createElement('input'); tempo.type = 'number'; tempo.className = 'notation-tempo'
  tempo.min = '20'; tempo.max = '300'; tempo.step = 'any'
  tempoLabel.append(tempo)
  // Play, Metronome and Mute video show an icon; their name is the tooltip and the name read aloud.
  const playBtn = button(doc, 'notation-play', '')
  const showPlay = (on) => {
    playBtn.textContent = on ? '⏹' : '▶'
    playBtn.setAttribute('aria-label', on ? 'Stop' : 'Play notation')
    playBtn.title = on ? 'Stop' : 'Play notation: the score by itself, from its start, at its own tempo'
  }
  showPlay(false)
  const iconToggle = (cls, name, title, iconHtml) => {
    const label = doc.createElement('label'); label.className = `${cls}-label notation-icon-toggle`; label.title = title
    const box = doc.createElement('input'); box.type = 'checkbox'; box.className = cls; box.setAttribute('aria-label', name)
    const icon = doc.createElement('span'); icon.className = 'notation-icon'; icon.setAttribute('aria-hidden', 'true'); icon.innerHTML = iconHtml
    label.append(box, icon)
    return [label, box]
  }
  const [muteLabel, muteBox] = iconToggle('notation-mute', 'Mute video', 'Mute video while the notation plays', '')
  const namesLabel = doc.createElement('label'); namesLabel.className = 'notation-names-label'
  const namesBox = doc.createElement('input'); namesBox.type = 'checkbox'; namesBox.className = 'notation-names'
  namesLabel.append(namesBox, ' Note names')
  // Zoom: smaller, the level (press for 100%), larger.
  const zoomRow = doc.createElement('span'); zoomRow.className = 'notation-zoom'
  zoomRow.setAttribute('role', 'group'); zoomRow.setAttribute('aria-label', 'Score zoom')
  const zoomOut = button(doc, 'notation-zoom-out', '−', 'Make the score smaller (Ctrl or Cmd + wheel)')
  zoomOut.setAttribute('aria-label', 'Make the score smaller')
  const zoomReset = button(doc, 'notation-zoom-reset', '100%', 'Score zoom. Press for 100%')
  const zoomIn = button(doc, 'notation-zoom-in', '+', 'Make the score larger (Ctrl or Cmd + wheel)')
  zoomIn.setAttribute('aria-label', 'Make the score larger')
  const zoomText = doc.createElement('span'); zoomText.className = 'notation-zoom-text'; zoomText.textContent = 'Zoom'
  zoomRow.append(zoomText, zoomOut, zoomReset, zoomIn)
  const clipLabel = doc.createElement('label'); clipLabel.className = 'notation-clip-bars-label'; clipLabel.hidden = true
  const clipBox = doc.createElement('input'); clipBox.type = 'checkbox'; clipBox.className = 'notation-clip-bars'
  clipLabel.title = 'Show only the bars this clip plays'
  clipLabel.append(clipBox, ' Clip bars only')
  const noteSyncLabel = doc.createElement('label'); noteSyncLabel.className = 'notation-note-sync-label'
  const noteSyncBox = doc.createElement('input'); noteSyncBox.type = 'checkbox'; noteSyncBox.className = 'notation-note-sync'
  noteSyncLabel.title = 'Click a note in the score: that note is heard now'
  noteSyncLabel.append(noteSyncBox, ' Sync on note click')
  const [metroLabel, metroBox] = iconToggle('notation-metro', 'Metronome', 'Metronome', METRONOME_ICON)
  const metroVolLabel = doc.createElement('label'); metroVolLabel.className = 'notation-metro-vol-label'
  const metroVol = doc.createElement('input'); metroVol.type = 'range'; metroVol.className = 'notation-metro-vol'
  metroVol.min = '0'; metroVol.max = '100'; metroVol.step = '1'; metroVol.value = String(loadMetronomeVolume())
  metroVolLabel.append('Click volume ', metroVol)
  const change = button(doc, 'notation-change', 'Change notation…')
  const remove = button(doc, 'notation-remove', 'Remove notation')
  const fillBtn = button(doc, 'notation-fill', 'Fill chords from score')
  fillBtn.hidden = !(getChordFloor && saveChordLines)
  const fillNote = doc.createElement('span'); fillNote.className = 'notation-fill-note'; fillNote.hidden = true
  const openScore = doc.createElement('a'); openScore.className = 'notation-open-score'; openScore.textContent = 'Open in score'
  openScore.target = '_blank'; openScore.rel = 'noopener'; openScore.hidden = true
  // The row under the score: what is used while practising. View choices, syncing and score management are in the menu.
  const row = doc.createElement('div'); row.className = 'notation-row'
  metroVolLabel.hidden = true
  const menu = doc.createElement('details'); menu.className = 'notation-menu'
  const menuBtn = doc.createElement('summary'); menuBtn.className = 'notation-menu-btn'
  menuBtn.textContent = '⋯'; menuBtn.setAttribute('aria-label', 'Score menu')
  const menuList = doc.createElement('div'); menuList.className = 'notation-menu-list'
  const syncToggle = button(doc, 'notation-sync-toggle', 'Sync score', 'Set when the bars of the score are heard')
  syncToggle.setAttribute('aria-expanded', 'false')
  menuList.append(namesLabel, clipLabel, zoomRow, syncToggle, change, fillBtn, openScore, remove)
  menu.append(menuBtn, menuList)
  row.append(playBtn, metroLabel, metroVolLabel, muteLabel, menu)
  // The sync bar: the steps of syncing in the order they are done.
  const syncbar = doc.createElement('div'); syncbar.className = 'notation-syncbar'; syncbar.hidden = true
  syncbar.id = `notation-syncbar-${++_panelSeq}`; syncToggle.setAttribute('aria-controls', syncbar.id)
  const step = (label, ...nodes) => {
    const g = doc.createElement('div'); g.className = 'notation-step'
    const l = doc.createElement('span'); l.className = 'notation-step-label'; l.textContent = label
    const body = doc.createElement('div'); body.className = 'notation-step-body'
    body.append(...nodes)
    g.append(l, body)
    return g
  }
  const syncDone = button(doc, 'notation-sync-done', 'Done')
  const syncFoot = doc.createElement('div'); syncFoot.className = 'notation-syncbar-foot'
  syncFoot.append(syncNote, syncDone)
  const steps = doc.createElement('div'); steps.className = 'notation-steps'
  steps.append(step('Start', bar1, bar1Now), step('Mark bars', tap, undo, syncBox, noteSyncLabel), step('Fix', nudgeBox, tempoLabel, clear))
  syncbar.append(steps, syncFoot)
  controls.append(row, syncbar, fillNote)
  const changeBox = doc.createElement('div'); changeBox.className = 'notation-change-box'; changeBox.hidden = true
  const changeControls = createSourceControls(doc, { accept: (n) => accept(n), loadIndex, fetchJson })
  changeBox.append(changeControls.el)
  const fillBox = doc.createElement('div'); fillBox.className = 'notation-fill-box'; fillBox.hidden = true
  const fillList = doc.createElement('ul'); fillList.className = 'notation-fill-list'
  const fillErr = doc.createElement('div'); fillErr.className = 'notation-fill-error'; fillErr.hidden = true
  const fillSave = button(doc, 'notation-fill-save', 'Save')
  const fillCancel = button(doc, 'notation-fill-cancel', 'Cancel')
  fillBox.append(fillList, fillErr, fillSave, fillCancel)
  el.append(msg, empty, score, controls, fillBox, changeBox)
  // One marker per sync point, over its bar in the score.
  const markLayer = doc.createElement('div'); markLayer.className = 'notation-marks'

  let card = null, xml = '', timing = null, bars = [], onsets = [], grid = []
  // One renderer per score, kept for the last MAX_CACHED scores. A renderer
  // adds window listeners it never removes, so reusing beats rebuilding.
  const cache = new Map()
  let renderer = null, ready = false, token = 0, destroyed = false
  let loading = false
  // Note names are one choice for the device, shared by every panel.
  const store = () => { try { return (doc.defaultView || window).localStorage } catch (_) { return null } }
  const readNames = () => { const st = store(); try { return !!st && st.getItem(NOTE_NAMES_KEY) === '1' } catch (_) { return false } }
  let noteNames = readNames()
  namesBox.checked = noteNames
  // Clip bars only is on until the learner turns it off; one choice for the device.
  const readClipBars = () => { const st = store(); try { return !st || st.getItem(CLIP_BARS_KEY) !== '0' } catch (_) { return true } }
  clipBox.checked = readClipBars()
  // The bars the card's clip plays, when the panel offers it and the score is synced; else null (the whole score).
  const clipTime = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v))
  const clipRange = () => (clipBars && card && timing && bars.length ? clipBarRange(timing, bars, clipTime(card.startTimestamp), clipTime(card.endTimestamp)) : null)
  // The range the score on screen is drawn with (null: all of it).
  let shown = null
  // Draws the score with the bars wanted now. Every cached renderer keeps the range it was last drawn with.
  // While the sync bar is open the whole score shows: the points that say which bars the clip plays are being set.
  function applyView() {
    const want = clipRange()
    clipLabel.hidden = !want
    clipBox.disabled = syncOpen
    const range = want && clipBox.checked && !syncOpen ? want : null
    const e = cache.get(xml)
    if (!ready || !renderer || !e || e.state !== 'ready') { shown = null; return }
    const key = range ? `${range.first}-${range.last}` : 'full'
    if ((e.view || 'full') !== key) {
      try {
        if (range && typeof e.r.showBars === 'function') e.r.showBars(range.first, range.last)
        else if (!range && typeof e.r.showFull === 'function') e.r.showFull()
        else return
        e.view = key; lastKey = null
        relayout(e)
        refreshNames(e)
        scheduleMarks()
      } catch (_) { return }
    }
    shown = range && e.view === key ? range : null
  }
  // The room above the score for its labels decides how much the Practice
  // divider must leave open, so the page re-checks it when that changes.
  const namesFitChanged = () => { el.dispatchEvent(new CustomEvent('notation-names-fit', { bubbles: true })); scheduleMarks() }
  // A cached renderer is brought in line when it is shown again. The renderer
  // sizes the labels itself; a score that was hidden when it last drew them
  // is measured again now that it is shown.
  function applyNames(e) {
    if (!e || e.state !== 'ready' || typeof e.r.setNoteNames !== 'function') return
    if (!!e.names !== noteNames) {
      try { e.r.setNoteNames(noteNames); e.names = noteNames; lastKey = null } catch (_) {}
      namesFitChanged()
    } else if (e.names) refreshNames(e)
  }
  function refreshNames(e) {
    if (e && e.state === 'ready' && e.names && typeof e.r.refreshNoteNames === 'function') { try { e.r.refreshNoteNames() } catch (_) {} }
  }
  // The zoom level is one choice for the device, shared by every panel and by the music app's sheet.
  let zoom = readSheetZoom(store())
  function showZoom() {
    const pct = Math.round(zoom * 100) + '%'
    zoomReset.textContent = pct
    zoomReset.setAttribute('aria-label', `Score zoom ${pct}. Press for 100%`)
    zoomOut.disabled = zoom <= SHEET_ZOOM_MIN
    zoomIn.disabled = zoom >= SHEET_ZOOM_MAX
  }
  showZoom()
  // The score shown is laid out again now; a score that is hidden or still loading keeps the level
  // and is laid out when it is next shown (see relayout).
  function setZoom(level, { save = true } = {}) {
    const next = clampSheetZoom(level)
    if (next === zoom) return
    zoom = next
    const shown = cache.get(xml)
    cache.forEach((e) => {
      if (typeof e.r.setUserZoom !== 'function') return
      const now = e === shown && e.state === 'ready' && e.host.clientWidth > 0
      try { e.r.setUserZoom(zoom, { redraw: now }) } catch (_) {}
      if (!now) e.laidW = 0
    })
    if (save) writeSheetZoom(store(), zoom)
    showZoom()
    refreshNames(shown)
    scheduleMarks()
  }
  function syncZoom() {
    const z = readSheetZoom(store())
    if (z !== zoom) setZoom(z, { save: false })
  }
  function syncNames() {
    const on = readNames()
    if (on !== noteNames) { noteNames = on; namesBox.checked = on }
  }
  let lastKey = null
  // The bar and beat boxes follow the song until the learner types in them.
  // `synced` is the point set last, when that is not Bar 1; the nudge buttons move it.
  let syncTyped = false, passChosen = false, synced = null, syncedAt = null
  // The take being tapped (see takeTap), and what each of its taps replaced, for Backspace.
  // `own` is the timing this panel set last; any other timing shown ends the take.
  let take = null, takeUndo = [], own = null
  const endTake = () => { take = null; takeUndo = []; undo.disabled = true }
  // The sync bar is open for the card shown until Done or another card. Taps,
  // keys and note clicks sync only while it is open.
  let syncOpen = false
  const isEditable = () => !canEdit || !!canEdit()
  // Opening or closing the bar redraws a clip view, so playback stops first: its schedule and
  // cursor belong to the bars drawn when it started. `redraw: false` is for callers that hide
  // the panel or change the card; they draw the score themselves afterwards.
  function setSyncOpen(open, { redraw = true } = {}) {
    open = open && isEditable()
    if (!open && syncOpen) endTake()
    const changed = open !== syncOpen
    syncOpen = open
    syncbar.hidden = !open
    el.classList.toggle('notation-syncing', open)
    if (changed) el.dispatchEvent(new CustomEvent('notation-sync-toggle', { bubbles: true, detail: { open } }))
    syncToggle.setAttribute('aria-expanded', open ? 'true' : 'false')
    syncToggle.classList.toggle('notation-sync-on', open)
    if (changed && redraw) {
      if (clipRange() && clipBox.checked) stopPlayback()
      applyView()
      tick()
    }
  }

  const time = () => {
    try { const t = Number(getVideoTime && getVideoTime()); return Number.isFinite(t) ? t : NaN } catch (_) { return NaN }
  }
  const setMsg = (text) => { msg.hidden = !text; msgText.textContent = text || ''; retry.hidden = text !== LOAD_MSG }
  const deactivate = () => {
    ready = false; renderer = null; lastKey = null
    cache.forEach((e) => { e.host.hidden = true })
  }
  // Each entry records the width of its own host (the box the score is drawn
  // in) right after a layout. The host measures 0 while it or any ancestor is
  // hidden, so a score laid out while hidden records 0. Whenever the host has a
  // real width that differs from the recorded one, lay the score out again.
  // A layout that throws records nothing, so the next trigger retries.
  function layout(e, w) {
    try { e.r.applyResponsiveZoom(w); e.laidW = e.host.clientWidth } catch (_) {}
  }
  function relayout(e) {
    if (!e || e.state !== 'ready') return
    const w = e.host.clientWidth
    if (w > 0 && w !== e.laidW) layout(e, w)
  }
  // An evicted renderer has no destroy: its container is removed so it can be
  // collected, but any window listeners it added stay until the page closes.
  const discard = (e) => {
    if (cache.get(e.key) === e) cache.delete(e.key)
    try { if (e.r && typeof e.r.destroy === 'function') e.r.destroy() } catch (_) {}
    e.host.remove()
  }
  function getEntry(key) {
    let e = cache.get(key)
    if (e) { cache.delete(key); cache.set(key, e); return e }
    const host = doc.createElement('div'); host.className = 'notation-score-inner'
    score.appendChild(host)
    let r
    try { r = makeRenderer(host, { onNoteClick }) } catch (err) { host.remove(); throw err }
    if (typeof r.setUserZoom === 'function') { try { r.setUserZoom(zoom) } catch (_) {} }
    if (typeof r.setNoteNameOptions === 'function') { try { r.setNoteNameOptions({ fit: NOTE_NAME_FIT, onFit: namesFitChanged }) } catch (_) {} }
    e = { key, host, r, state: 'loading' }
    cache.set(key, e)
    e.promise = Promise.resolve(r.loadDetail({ format: 'musicxml', source: key, meta: {} })).then(() => {
      layout(e, host.clientWidth || 600)
      e.state = 'ready'
      applyNames(e)
    }, (err) => { e.state = 'failed'; discard(e); throw err })
    e.promise.catch(() => {})
    for (const k of Array.from(cache.keys())) {
      if (cache.size <= MAX_CACHED) break
      if (k !== key) discard(cache.get(k))
    }
    return e
  }
  // The score plays on its own, from its start, at its own tempo; it does not
  // follow the video. While it plays the player moves the cursor and tick()
  // leaves it alone. Afterwards tick() takes over again.
  let player = null, playing = false, pending = false, starting = 0, releaseMute = null
  const setMute = () => {
    if (releaseMute) { try { releaseMute() } catch (_) {} releaseMute = null }
    if (playing && muteBox.checked && muteVideo) { try { releaseMute = muteVideo() } catch (_) {} }
  }
  // Metronome. Over the song it schedules the beats due in the next moment on
  // the audio clock (song time t maps to now() + (time - t)). Over Play
  // notation the steady metronome ticks with the player.
  let metro = null, metroTimer = null, scheduledUntil = null, lastT = null, noAnchorShown = false
  let playAudible = false, playStartBeat = 0
  const beatsPerMeasure = () => { const m = /<beats>\s*(\d+)\s*<\/beats>/.exec(xml); return m ? (parseInt(m[1], 10) || 4) : 4 }
  function startSteady() {
    if (!metro || !metroBox.checked || !playing || !playAudible || !timing) return
    const N = beatsPerMeasure()
    const a = downbeatAlignment(playStartBeat, renderer && renderer.anacrusisBeats ? renderer.anacrusisBeats() : N, N)
    try { metro.setTempo(timing.bpm); metro.setBeatsPerMeasure(N); metro.restart(a.phase, a.beatOffset) } catch (_) {}
  }
  function stopMetroTimer() {
    if (metroTimer !== null) { clearTimer(metroTimer); metroTimer = null }
    scheduledUntil = null; lastT = null
    if (noAnchorShown && msgText.textContent === FILL_NO_ANCHOR) setMsg('')
    noAnchorShown = false
  }
  function stopMetro() {
    stopMetroTimer()
    if (metro) { try { metro.stop() } catch (_) {} }
  }
  function metroTick() {
    if (!metro || !metroBox.checked || el.hidden || !timing) return
    // A minimized player hides its view without calling hide().
    if (!el.isConnected || !el.getClientRects().length) { scheduledUntil = null; lastT = null; return }
    if (playing || pending || !isVideoPlaying()) { scheduledUntil = null; lastT = null; return }
    const t = time()
    if (!Number.isFinite(t)) return
    if (!Number.isFinite(timing.anchor)) {
      if (!noAnchorShown) { noAnchorShown = true; setMsg(FILL_NO_ANCHOR) }
      return
    }
    if (noAnchorShown) { noAnchorShown = false; if (msgText.textContent === FILL_NO_ANCHOR) setMsg('') }
    if (scheduledUntil === null || t < lastT - 0.05 || t > scheduledUntil + 0.5) scheduledUntil = t
    let rate = 1
    try { const r = Number(getPlaybackRate()); if (Number.isFinite(r) && r > 0) rate = r } catch (_) {}
    if (!audioRunning()) { try { const r = resumeAudio(); if (r && r.catch) r.catch(() => {}) } catch (_) {} }
    const end = t + METRO_AHEAD * rate
    const win = doc.defaultView || window
    let base
    try { base = now() } catch (_) { return }
    for (const c of beatClicks(timing, bars, scheduledUntil, end)) {
      if (c.time < t - 1e-6) continue
      try { metro.scheduleClick(base + (c.time - t) / rate, c.accent) } catch (_) {}
      if (Array.isArray(win._notationMetronomeClicks)) win._notationMetronomeClicks.push({ time: c.time, accent: c.accent })
    }
    scheduledUntil = end; lastT = t
  }
  function startMetroTimer() {
    if (metroTimer === null && metro && metroBox.checked && !el.hidden) metroTimer = setTimer(metroTick, METRO_TIMER_MS)
  }
  let metroSeq = 0
  async function metroChanged() {
    const mine = ++metroSeq
    metroVolLabel.hidden = !metroBox.checked
    if (!metroBox.checked) { stopMetro(); return }
    // Inside the tick, so iOS lets the audio context start.
    try { const r = resumeAudio(); if (r && r.catch) r.catch(() => {}) } catch (_) {}
    if (!metro) {
      try {
        await loadTone()
        if (destroyed || mine !== metroSeq || !metroBox.checked) return
        metro = makeMetronome({ Tone: (doc.defaultView || window).Tone })
        metro.setVolume(Number(metroVol.value))
      } catch (_) { if (mine === metroSeq) { metro = null; metroBox.checked = false; metroVolLabel.hidden = true; setMsg(TONE_MSG) } return }
    }
    if (playing) startSteady(); else startMetroTimer()
  }
  function metroOff() { metroSeq++; metroBox.checked = false; metroVolLabel.hidden = true; stopMetro() }

  function finishPlayback() {
    starting++
    playing = false; pending = false; lastKey = null; playAudible = false
    if (metro) { try { metro.stop() } catch (_) {} }
    startMetroTimer()
    showPlay(false)
    setMute()
    tick()
  }
  function stopPlayback() {
    if (!playing && !pending) return
    const was = playing
    if (was && player) { try { player.stop() } catch (_) {} }
    finishPlayback()
  }
  async function startPlayback() {
    if (!ready || !renderer || !timing || !xml) return
    const mine = ++starting
    pending = true
    const myXml = xml
    // Inside the tap, so iOS lets the audio context start.
    try { const r = resumeAudio(); if (r && r.catch) r.catch(() => {}) } catch (_) {}
    if (msg.hidden === false && msgText.textContent !== LOAD_MSG) setMsg('')
    if (pauseVideo) { try { pauseVideo() } catch (_) {} }
    try { await loadTone() } catch (_) { if (mine === starting) { pending = false; setMsg(TONE_MSG) } return }
    if (mine !== starting || destroyed || xml !== myXml) return
    let schedule
    const part = shown ? { fromBeat: shown.fromBeat, toBeat: shown.toBeat - BAR_END_SLACK } : {}
    try { schedule = buildSchedule(myXml, { tempo: timing.bpm, ...part }) } catch (_) { schedule = [] }
    if (!schedule || !schedule.length) { pending = false; setMsg(EMPTY_MSG); return }
    try {
      if (!player) {
        player = makePlayer({
          getCursor: () => renderer && renderer.osmd && renderer.osmd.cursor, onEnd: () => { if (playing) finishPlayback() }, onCursorMove: followScroll,
          // The cursor steps on every counted beat here too, not only on notes.
          beatsBetween: (a, b, ownBar) => {
            const bar = ownBar && bars.find((x) => a >= x.startBeat - 1e-6 && a < x.startBeat + x.beats - 1e-6)
            const upTo = bar ? Math.min(b, bar.startBeat + bar.beats) : b
            return grid.filter((g) => g > a && g < upTo)
          },
          onBeat: (beat) => { if (renderer && renderer.stepCursorBetween) renderer.stepCursorBetween(beat) },
          secondsPerBeat: () => 60 / timing.bpm, // the tempo the schedule is built at
        })
      }
      player.setSchedule(schedule)
      playStartBeat = schedule[0].beat || 0
      playing = true; showPlay(true)
      setMute()
      // play() waits for the audio context to start and never returns if it
      // is not allowed to, so the check starts before it, not after.
      setTimeout(() => {
        if (mine !== starting || !playing || destroyed || audioRunning()) return
        try { player.stop() } catch (_) {}
        finishPlayback(); setMsg(TAP_MSG)
      }, audioCheckMs)
      await player.play()
    } catch (_) {
      if (mine === starting) { playing = false; finishPlayback(); setMsg(TONE_MSG) }
      return
    }
    if (mine === starting) {
      pending = false
      playAudible = true; stopMetroTimer(); startSteady()
    } else if (!playing) { try { player.stop() } catch (_) {} }
  }

  const commit = (next) => {
    timing = next; own = next; lastKey = null
    applyView()
    if (card && card.notation) card.notation.timing = next
    if (onTimingChange) onTimingChange(next)
    closeFill()
    refreshFill()
    showPoint()
    scheduleMarks()
  }

  // Fill chords from the score: offered only when bar 1 is set and the clip
  // starts at or after the end of the chord track. Always checked fresh.
  let fillSeq = 0, fillLines = null, saving = false
  async function fillState() {
    if (!timing || !Number.isFinite(timing.anchor) || !bars.length) return { ok: false, why: FILL_NO_ANCHOR }
    let floor
    try { floor = Number(await getChordFloor(card)) } catch (_) { return { ok: false, why: FILL_NO_TRACK } }
    if (!Number.isFinite(floor)) return { ok: false, why: FILL_NO_TRACK }
    const first = barStartTimes(timing, bars)[0]
    if (!(first >= floor)) return { ok: false, why: FILL_TOO_EARLY }
    return { ok: true }
  }
  function closeFill() { fillSeq++; fillLines = null; fillBox.hidden = true; fillErr.hidden = true; fillList.innerHTML = '' }
  async function refreshFill() {
    if (!getChordFloor || !saveChordLines) return
    const mine = ++fillSeq
    const st = await fillState()
    if (mine !== fillSeq || destroyed) return
    fillBtn.disabled = !st.ok
    fillBtn.title = st.ok ? 'Add the score\'s chords to this song\'s chord track' : st.why
  }
  async function openFill() {
    if (fillBtn.disabled || saving) return
    const mine = ++fillSeq
    const st = await fillState()
    if (mine !== fillSeq || destroyed) return
    fillBtn.disabled = !st.ok; fillBtn.title = st.ok ? fillBtn.title : st.why
    if (!st.ok) return
    let lines
    try { lines = chordLinesFromScore(xml, timing, bars) } catch (_) { lines = [] }
    try { lines = clipLinesToDuration(lines, getVideoDuration && getVideoDuration(card)) } catch (_) {}
    fillNote.hidden = true
    if (!lines.length) { fillNote.textContent = FILL_NONE; fillNote.hidden = false; return }
    fillLines = lines
    fillList.innerHTML = ''
    for (const l of lines) {
      const li = doc.createElement('li')
      const t = doc.createElement('span'); t.className = 'notation-fill-time'; t.textContent = mmss(l.start)
      const c = doc.createElement('span'); c.className = 'notation-fill-chord'; c.textContent = l.text
      li.append(t, ' ', c)
      fillList.appendChild(li)
    }
    fillErr.hidden = true; fillSave.disabled = false; fillBox.hidden = false
  }
  async function doFillSave() {
    if (!fillLines || saving) return
    const lines = fillLines
    saving = true; fillSave.disabled = true; fillErr.hidden = true
    let ok = false, reason = ''
    try { ok = !!(await saveChordLines(card, lines.map((l) => ({ start: l.start, end: l.end, text: l.text })))) } catch (e) { reason = (e && e.message) || '' }
    saving = false
    if (destroyed) return
    if (ok) {
      closeFill()
      fillNote.textContent = `Added ${lines.length} ${lines.length === 1 ? 'chord' : 'chords'}. Press Save changes in the song player to save them.`; fillNote.hidden = false
      refreshFill()
    } else {
      fillSave.disabled = false
      const text = "Couldn't save the chords. " + (reason || 'Try again.')
      fillErr.textContent = text; fillErr.hidden = false
      if (fillBox.hidden) { fillNote.textContent = text; fillNote.hidden = false }
    }
  }

  async function render() {
    const mine = ++token
    const key = xml
    deactivate()
    setMsg('')
    loading = true
    try {
      if (!cache.has(key)) {
        try { await loadLibrary() } catch (_) { if (mine === token) setMsg(LOAD_MSG); return }
        if (mine !== token || destroyed) return
      }
      const entry = getEntry(key)
      await entry.promise
      if (mine !== token || destroyed) return
      cache.forEach((e) => { e.host.hidden = e !== entry })
      relayout(entry)
      renderer = entry.r; ready = true; lastKey = null
      applyNames(entry)
      applyView()
      try { renderer.hideCursor() } catch (_) {}
      scheduleMarks()
    } catch (_) {
      if (mine === token) setMsg(RENDER_MSG)
    } finally {
      if (mine === token) loading = false
    }
  }

  // A new score is drawn once before it is kept. A score that fails to draw
  // leaves the card as it was.
  async function accept(notation) {
    const c = card
    if (!c) return { ok: false, error: 'Open a clip first.' }
    // Sync refuses a card over its part size, so such a score is not kept.
    if (!cardFitsSync(replaceNotation(c, notation, { keepTiming: true }), syncLimitBytes)) return { ok: false, error: SYNC_SIZE_MSG }
    try { await loadLibrary() } catch (_) { return { ok: false, error: LOAD_MSG } }
    if (destroyed) return { ok: false, error: RENDER_MSG }
    try {
      const entry = getEntry(notation.xml)
      if (notation.xml !== xml) entry.host.hidden = true
      await entry.promise
    } catch (_) { return { ok: false, error: RENDER_MSG } }
    if (card !== c) return { ok: false, error: 'This clip changed. Try again.' }
    const keepTiming = !!(c.notation && c.notation.xml) && !!ask('Keep the current bar 1 and bar marks?')
    c.notation = replaceNotation(c, notation, { keepTiming }).notation
    changeBox.hidden = true
    if (onNotationChange) onNotationChange(c.notation)
    show(c)
    return { ok: true }
  }

  // Takes the score off the card, with its bar 1, bar marks and tempo.
  function removeNotation() {
    const c = card
    if (!c || !c.notation || !ask(REMOVE_MSG)) return
    delete c.notation
    metroOff()
    if (onNotationChange) onNotationChange(null)
    show(c)
  }

  // Where the browser has popovers the list shows in the top layer, above every other box of the page.
  const popover = typeof menuList.showPopover === 'function'
  if (popover) menuList.setAttribute('popover', 'manual')
  // After a choice made by keyboard, focus goes back to the button, so the keyboard stays in the panel.
  // After a press of the mouse or a finger it is left to the page, whose keys (Space plays) then work.
  let menuByPointer = false
  menu.addEventListener('pointerdown', () => { menuByPointer = true })
  menu.addEventListener('keydown', () => { menuByPointer = false })
  const closeMenu = () => {
    const focusBack = menu.open && !menuByPointer && menuList.contains(doc.activeElement)
    if (popover) { try { if (menuList.matches(':popover-open')) menuList.hidePopover() } catch (_) {} }
    menu.open = false
    if (focusBack) menuBtn.focus()
    else if (menuByPointer && menu.contains(doc.activeElement)) doc.activeElement.blur()
  }
  const win0 = doc.defaultView
  // A width of 0 (panel hidden) keeps the current state.
  function syncNarrow() {
    const w = score.clientWidth || score.getBoundingClientRect().width
    if (w > 0) el.classList.toggle('notation-narrow', w < NARROW_PX)
  }

  function show(next) {
    // Practice may pass a fresh copy of the same card; its notation is shared.
    const sameCard = next === card || (!!next && !!card && !!next.notation && next.notation === card.notation)
    if (!sameCard) { endTake(); resetSync(); setSyncOpen(false, { redraw: false }); stopPlayback(); closeFill(); fillNote.hidden = true; metroOff(); closeMenu() }
    card = next || null
    el.hidden = false
    syncNarrow()
    startMetroTimer()
    syncNames()
    syncZoom()
    clipBox.checked = readClipBars()
    // A score the learner may not change (another user's song) keeps only the
    // controls that read: the score, Play notation and Mute.
    const editable = isEditable()
    if (!editable) setSyncOpen(false)
    for (const node of [syncToggle, bar1, syncBox, nudgeBox, noteSyncLabel, tap, undo, clear, tempoLabel, change, remove, sources]) node.hidden = !editable
    if (!editable) noteSyncBox.checked = false
    fillBtn.hidden = !(getChordFloor && saveChordLines && editable)
    if (!editable) { changeBox.hidden = true; syncNote.hidden = true }
    const n = card && card.notation
    openScore.hidden = true
    if (!n || typeof n.xml !== 'string' || !n.xml) {
      setSyncOpen(false, { redraw: false }); stopPlayback(); token++; deactivate(); xml = ''; bars = []; onsets = []; grid = []; timing = null
      setMsg(''); empty.hidden = false; controls.hidden = true; changeBox.hidden = true; closeFill()
      return
    }
    empty.hidden = true; controls.hidden = false
    if (msgText.textContent === TONE_MSG || msgText.textContent === TAP_MSG) setMsg('')
    Promise.resolve().then(() => loadTone()).catch(() => {})
    const href = openInScoreUrl(n.source)
    openScore.hidden = !href
    if (href) openScore.href = href
    const base = n.timing || {}
    if (base !== own || n.xml !== xml) endTake()
    const scoreBpm = readTempo(n.xml)
    const fallbackBpm = scoreBpm >= MIN_BPM && scoreBpm <= MAX_BPM ? scoreBpm : DEFAULT_BPM
    const okBpm = Number.isFinite(base.bpm) && base.bpm >= MIN_BPM && base.bpm <= MAX_BPM
    timing = {
      anchor: Number.isFinite(base.anchor) ? base.anchor : null,
      bpm: okBpm ? base.bpm : fallbackBpm,
      marks: Array.isArray(base.marks) ? base.marks : [],
    }
    tempo.value = String(timing.bpm)
    checkSynced()
    showPoint()
    clipLabel.hidden = !clipRange()
    if (n.xml !== xml) { resetSync(); stopPlayback(); closeFill(); fillNote.hidden = true }
    if (n.xml === xml && (ready || loading || msg.hidden === false)) { relayout(cache.get(xml)); applyNames(cache.get(xml)); applyView(); refreshFill(); scheduleMarks(); return }
    xml = n.xml
    try { bars = playedBars(xml) } catch (_) { bars = [] }
    try { onsets = noteOnsets(xml) } catch (_) { onsets = [] }
    grid = countedBeats(bars)
    refreshFill()
    render()
  }

  function hide() { el.hidden = true; closeMenu(); setSyncOpen(false, { redraw: false }); endTake(); closeFill(); stopPlayback(); stopMetro(); if (renderer) { try { renderer.hideCursor() } catch (_) {} } lastKey = null }

  function followScroll() {
    const host = cache.get(xml) && cache.get(xml).host
    const cur = host && host.querySelector('[id^="cursorImg"]')
    if (!cur || !cur.getBoundingClientRect) return
    const box = score.getBoundingClientRect(), r = cur.getBoundingClientRect()
    // Keep the most that fits in view: the whole line of music with its high and
    // low notes, else the bar played now, else the cursor with even room around it.
    const mid = (r.top + r.bottom) / 2, x = (r.left + r.right) / 2
    const line = Array.from(host.querySelectorAll('.vf-measure'), (m) => m.getBoundingClientRect()).filter((b) => b.top <= mid && b.bottom >= mid)
    const span = (list) => ({ top: Math.min(r.top, ...list.map((b) => b.top)), bottom: Math.max(r.bottom, ...list.map((b) => b.bottom)) })
    const even = Math.max(0, box.height - r.height) / 2
    let { top, bottom } = [span(line), span(line.filter((b) => b.left <= x && b.right >= x))].find((v) => v.bottom - v.top <= box.height) ||
      { top: r.top - even, bottom: r.bottom + even }
    bottom += Math.max(0, Math.min(box.height - (bottom - top), COUNTS_PX)) // the beat counts too, when there is room
    if (top < box.top - 1) score.scrollTop -= box.top - top
    else if (bottom > box.bottom + 1 && bottom - top <= box.height + 1) score.scrollTop += bottom - box.bottom
  }

  function tick() {
    if (!ready || !renderer || el.hidden || !timing || playing) return
    const t = time()
    let pos = Number.isFinite(t) ? positionAt(timing, bars, t + SEEK_SLACK) : null
    // A bar that is not drawn has no place for the cursor.
    if (pos && shown && !(bars[pos.played].written >= shown.first && bars[pos.played].written <= shown.last)) pos = null
    showSyncPlace(t)
    const here = `player at ${Number.isFinite(t) ? formatChordStart(t) : '—'}`
    for (const n of [bar1Now, syncNow]) if (n.textContent !== here) n.textContent = here
    // The cursor steps on every note and every counted beat. Walk it only when it would land somewhere new.
    const landing = pos ? Math.max(landingBeat(onsets, pos.cursorBeat), beatStep(bars, pos)) : null
    const key = pos ? String(landing) : 'none'
    if (key === lastKey) return
    lastKey = key
    try {
      if (pos) { renderer.showCursorBetween(landing); followScroll() } else renderer.hideCursor()
    } catch (_) {}
  }

  // Every timing control answers here: what it did, or (`refused`) why it did nothing.
  function syncSaid(text, refused = false) {
    syncNote.textContent = text; syncNote.hidden = !text
    syncNote.classList.toggle('notation-refused', refused)
    if (text) flash(syncNote)
  }
  function flash(node) {
    node.classList.remove('notation-flash')
    void node.offsetWidth // restarts the animation
    node.classList.add('notation-flash')
  }
  const pointName = (at) => (!at || (at.bar === 0 && !at.beat) ? 'Bar 1' : placeText(bars, at, { beat: false }))
  // The nudge buttons move the point set last: Bar 1, a tapped bar or a synced beat.
  function setSynced(at) {
    synced = at && (at.bar || at.beat) ? at : null
    syncedAt = synced ? syncPointTime(timing, bars, synced) : null
    showPoint()
    scheduleMarks()
  }
  function showPoint() {
    const at = synced ? syncedAt : timing && timing.anchor
    const set = Number.isFinite(at)
    const text = set ? `${pointName(synced)} at ${formatChordStart(at)}` : 'Bar 1 not set'
    back.disabled = fwd.disabled = !set
    removePt.disabled = !synced
    removePt.title = synced ? `Remove ${pointName(synced)}. Bar 1 stays.` : 'Choose a point in the score first. Bar 1 stays.'
    removePt.setAttribute('aria-label', synced ? `Remove ${pointName(synced)}` : 'Remove point')
    back.title = `${pointName(synced)} 0.05 s earlier`
    fwd.title = `${pointName(synced)} 0.05 s later`
    if (point.textContent !== text) point.textContent = text
    const unsynced = !Number.isFinite(timing && timing.anchor)
    syncToggle.textContent = unsynced ? 'Sync score: not synced' : 'Sync score'
    syncToggle.classList.toggle('notation-unsynced', unsynced)
    menuBtn.setAttribute('aria-label', unsynced && !syncToggle.hidden ? 'Score menu, score not synced' : 'Score menu')
  }
  function resetSync() {
    syncTyped = false; passChosen = false
    syncBar.value = ''; syncBeat.value = ''; syncPass.hidden = true
    syncSaid('')
    setSynced(null)
  }
  // Discard, a reload or the clip's other panel can take the point away or move it.
  function checkSynced() { if (synced && syncPointTime(timing, bars, synced) !== syncedAt) { setSynced(null); syncSaid('') } }
  function showSyncPlace(t) {
    if (syncTyped) { showPass(parseFloat(syncBar.value), nearestPass(timing, bars, parseFloat(syncBar.value), t)); return }
    const at = Number.isFinite(t) ? nearestBeat(timing, bars, t) : null
    const bar = at ? String(at.number) : '', beat = at ? String(at.beat) : ''
    if (syncBar.value !== bar) syncBar.value = bar
    if (syncBeat.value !== beat) syncBeat.value = beat
    showPass(at && at.number, at && at.bar)
  }
  // Offers the times a repeated bar is played, on the one nearest to now until the learner picks.
  function showPass(number, nearest) {
    const passes = passesOf(bars, number)
    const key = passes.join()
    if (syncPass.dataset.passes !== key) {
      syncPass.dataset.passes = key; passChosen = false
      syncPass.replaceChildren(...passes.map((bar, i) => { const o = doc.createElement('option'); o.value = String(bar); o.textContent = `${ordinal(i + 1)} time`; return o }))
    }
    syncPass.hidden = passes.length < 2
    syncBox.classList.toggle('notation-repeats', new Set(bars.map((b) => b.number)).size < bars.length)
    if (!passChosen && nearest !== null && syncPass.value !== String(nearest)) syncPass.value = String(nearest)
  }
  // Keeps a changed point and says where it is now, or says why not.
  function keepPoint(r, verb = 'is now at', { wayOut = '', pace = false, after = '' } = {}) {
    if (!r.ok) { syncSaid(r.reason + wayOut, true); return false }
    // The last point also sets the tempo the score goes on at.
    const played = pace ? paceUpTo(r.timing, bars, r.at) : null
    const newTempo = played !== null && played >= MIN_BPM && played <= MAX_BPM && played !== r.timing.bpm
    commit(newTempo ? { ...r.timing, bpm: played } : r.timing)
    if (newTempo) tempo.value = String(played)
    setSynced(r.at)
    syncSaid(`${pointName(synced)} ${verb} ${formatChordStart(synced ? syncedAt : timing.anchor)}.${newTempo ? ` Tempo set to ${played}.` : ''}${after}`)
    tick() // the song may be paused; the cursor moves at once
    return true
  }
  function songTime() {
    const t = time()
    if (Number.isFinite(t)) return t
    syncSaid('Play the song first.', true)
    return null
  }
  // A number box reads as empty when its text is not a number.
  const unreadable = (input) => !!(input.validity && input.validity.badInput)
  function syncHere() {
    endTake()
    const t = songTime()
    if (!timing || t === null || !bars.length) return
    if (unreadable(syncBar) || unreadable(syncBeat)) { syncSaid('Type numbers only, such as 2 or 2.5.', true); return }
    if (!keepPoint(addSyncPoint(timing, bars, parseFloat(syncBar.value), syncBeat.value === '' ? null : parseFloat(syncBeat.value), t, onsets,
      passChosen ? Number(syncPass.value) : null), undefined, { pace: true })) return
    syncTyped = false; passChosen = false
    syncBar.blur(); syncBeat.blur()
    showSyncPlace(t)
  }

  // Keep tempo up to here: the typed bar and beat, at the tempo from the point before it.
  function keepTempo() {
    endTake()
    if (!timing || !bars.length) return
    if (unreadable(syncBar) || unreadable(syncBeat)) { syncSaid('Type numbers only, such as 2 or 2.5.', true); return }
    // A repeated bar uses the time through the list shows.
    const r = syncAtTempo(timing, bars, parseFloat(syncBar.value), syncBeat.value === '' ? null : parseFloat(syncBeat.value), onsets,
      syncPass.hidden ? null : Number(syncPass.value))
    if (!keepPoint(r, undefined, { after: r.ok ? ` Counted at tempo ${timing.bpm} from ${pointName(r.from)}.` : '' })) return
    // The typed bar and beat stay: the next step is often Sync here just after them.
    syncBar.blur(); syncBeat.blur()
  }

  const CLEAR_HINT = ' Clear marks removes the points.'
  function setAnchor() {
    endTake()
    const t = songTime()
    if (timing && t !== null) keepPoint(setBarOne(timing, bars, t), undefined, { wayOut: CLEAR_HINT })
  }
  function nudge(d) {
    if (!timing || !Number.isFinite(timing.anchor)) return
    endTake()
    checkSynced()
    if (synced) keepPoint(moveSyncPoint(timing, bars, synced, d), 'moved to')
    else keepPoint(setBarOne(timing, bars, Math.max(0, Math.round((timing.anchor + d) * 1000) / 1000)), 'moved to', { wayOut: CLEAR_HINT })
  }
  // Tap bar: the next bar of the take (see takeTap). A take ends when the song pauses.
  function tapBar() {
    if (!syncOpen || !timing || !bars.length) return false
    const t = songTime()
    if (t === null) return false
    if (take && !isVideoPlaying()) endTake()
    const before = timing, was = take
    const r = takeTap(timing, bars, take, t)
    if (!r.ok) { if (r.take === null) take = null; syncSaid(r.reason, true); return true }
    if (r.take.count === 1) takeUndo = []
    takeUndo.push({ timing: before, take: r.take.count === 1 ? null : was })
    take = r.take; undo.disabled = false
    const replaced = r.removed ? ` Replaced ${r.removed} ${r.removed === 1 ? 'point' : 'points'}.` : ''
    keepPoint({ ok: true, timing: r.timing, at: r.at }, undefined, { pace: true, after: ` Tap ${r.take.count}.${replaced} Backspace undoes it.` })
    return true
  }
  // Backspace: the take as it was before its last tap.
  function undoTap() {
    if (!syncOpen || !timing || !takeUndo.length) return false
    const s = takeUndo.pop()
    take = s.take; undo.disabled = !takeUndo.length
    commit(s.timing)
    tempo.value = String(s.timing.bpm)
    setSynced(take ? { bar: take.bar, beat: 0 } : null)
    syncSaid(take ? `Took back the last tap. ${pointName(synced)} at ${formatChordStart(take.t)} is the last one.` : 'Took back the tap.')
    tick()
    return true
  }
  // Sync on note click: the clicked note is heard at the song's time now.
  function onNoteClick(note) {
    if (!syncOpen || !noteSyncBox.checked || !timing || !bars.length || !note || !Number.isFinite(note.beats)) return false
    const t = songTime()
    if (t === null) return true
    endTake()
    keepPoint(syncAtBeat(timing, bars, note.beats, t, passChosen ? Number(syncPass.value) : null), undefined, { pace: true })
    syncTyped = false; passChosen = false
    return true
  }
  function selectPoint(at) {
    setSynced(at)
    const there = synced ? syncedAt : timing.anchor
    syncSaid(`${pointName(synced)} at ${formatChordStart(there)}. Move it with −0.05 s and +0.05 s${synced ? ', or Remove it' : ''}.`)
  }
  function removePoint() {
    if (!timing || !synced) return
    endTake()
    const name = pointName(synced)
    commit(removeSyncPoint(timing, synced))
    setSynced(null)
    syncSaid(`Removed ${name}.`)
    tick()
  }
  let marksQueued = false
  function scheduleMarks() {
    if (marksQueued) return
    marksQueued = true
    const w = doc.defaultView
    const run = () => { marksQueued = false; drawMarks() }
    if (w && typeof w.requestAnimationFrame === 'function') w.requestAnimationFrame(run); else setTimeout(run, 0)
  }
  function drawMarks() {
    markLayer.replaceChildren()
    const e = cache.get(xml)
    if (destroyed || !ready || !e || el.hidden || !timing || !bars.length) return
    if (markLayer.parentNode !== score) score.append(markLayer)
    let rects = []
    try { rects = typeof e.r.measureRects === 'function' ? e.r.measureRects() : [] } catch (_) {}
    if (!rects.length) return
    const box = score.getBoundingClientRect()
    const editable = !canEdit || !!canEdit()
    for (const q of syncPoints(timing, bars)) {
      const end = q.bar >= bars.length
      const p = end ? bars.length - 1 : q.bar, b = bars[p]
      if (shown && !(b.written >= shown.first && b.written <= shown.last)) continue
      const r = rects.find((x) => x.index === b.written)
      if (!r || !(r.right > r.left)) continue
      r.width = r.right - r.left
      const at = { bar: q.bar, beat: q.beat }
      const passes = passesOf(bars, b.number)
      const mark = doc.createElement('button'); mark.type = 'button'; mark.className = 'notation-mark'
      mark.textContent = passes.length > 1 && !end ? String(passes.indexOf(p) + 1) : ''
      mark.title = `${q.bar === 0 && !q.beat ? 'Bar 1' : placeText(bars, at)} at ${formatChordStart(q.t)}`
      mark.style.left = `${r.left - box.left + score.scrollLeft + ((end ? b.beats : q.beat) / b.beats) * r.width}px`
      mark.style.top = `${r.top - box.top + score.scrollTop}px`
      const on = synced ? synced.bar === q.bar && Math.abs((synced.beat || 0) - q.beat) < 1e-6 : q.bar === 0 && !q.beat
      mark.classList.toggle('notation-mark-on', on)
      mark.setAttribute('aria-pressed', String(on))
      mark.setAttribute('aria-label', `Sync point: ${mark.title}`)
      mark.disabled = !editable
      mark.addEventListener('click', (ev) => { ev.stopPropagation(); closeMenu(); setSyncOpen(true); selectPoint(at) })
      markLayer.append(mark)
    }
  }
  function clearMarks() {
    if (!timing) return
    if (!timing.marks.length) { syncSaid('There are no marks to clear.', true); return }
    const n = timing.marks.length
    endTake()
    commit({ ...timing, marks: [] })
    setSynced(null)
    syncSaid(`Removed ${n} ${n === 1 ? 'mark' : 'marks'}. Bar 1 and the tempo stay.`)
    tick()
  }

  syncToggle.addEventListener('click', () => setSyncOpen(!syncOpen))
  syncDone.addEventListener('click', () => { setSyncOpen(false); menuBtn.focus() })
  bar1.addEventListener('click', setAnchor)
  back.addEventListener('click', () => nudge(-NUDGE))
  fwd.addEventListener('click', () => nudge(NUDGE))
  tap.addEventListener('click', tapBar)
  undo.addEventListener('click', undoTap)
  clear.addEventListener('click', clearMarks)
  removePt.addEventListener('click', removePoint)
  syncBtn.addEventListener('click', syncHere)
  keepTempoBtn.addEventListener('click', keepTempo)
  // Picking a time through keeps the bar and beat as they are, like typing does.
  syncPass.addEventListener('change', () => { passChosen = true; syncTyped = true })
  for (const input of [syncBar, syncBeat]) {
    input.addEventListener('input', () => { syncTyped = !!(syncBar.value || syncBeat.value) || unreadable(syncBar) || unreadable(syncBeat); if (!syncTyped) passChosen = false; syncSaid(''); if (timing) showSyncPlace(time()) })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return
      if (e.key === 'Enter') { e.preventDefault(); syncHere() }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); syncTyped = false; passChosen = false; input.blur(); if (timing) showSyncPlace(time()) }
    })
  }
  tempo.addEventListener('change', () => {
    const v = parseFloat(tempo.value)
    if (!timing) return
    if (!(v >= MIN_BPM && v <= MAX_BPM)) { tempo.value = String(timing.bpm); syncSaid(`The tempo can be ${MIN_BPM} to ${MAX_BPM}.`, true); return }
    endTake()
    commit({ ...timing, bpm: v })
    syncSaid(`The tempo is now ${v}.`)
    tick()
  })
  playBtn.addEventListener('click', () => { if (playing || pending) stopPlayback(); else startPlayback() })
  muteBox.addEventListener('change', setMute)
  zoomOut.addEventListener('click', () => setZoom(stepSheetZoom(zoom, -1)))
  zoomIn.addEventListener('click', () => setZoom(stepSheetZoom(zoom, 1)))
  zoomReset.addEventListener('click', () => setZoom(1))
  const wheelSteps = wheelZoomSteps()
  score.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault() // the score zooms, not the page
    const step = wheelSteps(e)
    if (step) setZoom(stepSheetZoom(zoom, step))
  }, { passive: false })
  namesBox.addEventListener('change', () => {
    noteNames = namesBox.checked
    const st = store(); try { if (st) st.setItem(NOTE_NAMES_KEY, noteNames ? '1' : '0') } catch (_) {}
    applyNames(cache.get(xml))
    scheduleMarks()
  })
  clipBox.addEventListener('change', () => {
    const st = store(); try { if (st) st.setItem(CLIP_BARS_KEY, clipBox.checked ? '1' : '0') } catch (_) {}
    stopPlayback()
    applyView()
    tick()
  })
  metroBox.addEventListener('change', metroChanged)
  metroVol.addEventListener('input', () => { const v = saveMetronomeVolume(metroVol.value); if (metro) { try { metro.setVolume(v) } catch (_) {} } })
  fillBtn.addEventListener('click', openFill)
  fillSave.addEventListener('click', doFillSave)
  fillCancel.addEventListener('click', () => { if (!saving) closeFill() })
  const outside = (e) => { if (menu.open && !menu.contains(e.target)) closeMenu() }
  doc.addEventListener('click', outside)
  // The list is fixed to the window, so no scrolling box cuts it: under its button, or above it when
  // there is no room below, and always inside the window.
  function openMenu() {
    menu.open = true
    if (popover) { try { menuList.showPopover() } catch (_) {} }
    placeMenu()
  }
  function placeMenu() {
    const b = menuBtn.getBoundingClientRect()
    const w = menuList.offsetWidth, h = menuList.offsetHeight, vw = doc.documentElement.clientWidth, vh = win0.innerHeight, gap = 4, edge = 6
    const below = b.bottom + gap + h <= vh - edge
    menuList.style.left = `${Math.max(edge, Math.min(b.right - w, vw - w - edge))}px`
    menuList.style.top = `${below ? b.bottom + gap : Math.max(edge, b.top - gap - h)}px`
  }
  menuBtn.addEventListener('click', (e) => { e.preventDefault(); if (menu.open) closeMenu(); else openMenu() })
  // The button moves when something scrolls or the window changes size; the list follows it.
  // A list the page took out of the top layer (the panel was moved in the page) is closed.
  const moved = () => {
    if (!menu.open) return
    if (popover && !menuList.matches(':popover-open')) closeMenu(); else placeMenu()
  }
  win0.addEventListener('scroll', moved, true)
  win0.addEventListener('resize', moved)
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { e.preventDefault(); e.stopPropagation(); closeMenu(); menuBtn.focus() } })
  // A choice closes the list; the zoom buttons are pressed several times in a row, so they keep it open.
  menuList.addEventListener('click', (e) => { if (!zoomRow.contains(e.target)) closeMenu() })
  change.addEventListener('click', () => { changeBox.hidden = !changeBox.hidden })
  remove.addEventListener('click', removeNotation)
  retry.addEventListener('click', () => { if (xml) render() })
  // Un-hiding the panel (or a parent), minimize/restore and window resizes all
  // change the score box's size without calling show(); re-check widths then.
  const ro = typeof RO === 'function' ? new RO(() => { syncNarrow(); cache.forEach((e) => relayout(e)); refreshNames(cache.get(xml)); scheduleMarks(); if (ready && lastKey && lastKey !== 'none') followScroll() }) : null
  if (ro) ro.observe(score)

  function destroy() {
    destroyed = true; token++; fillSeq++
    setSyncOpen(false, { redraw: false })
    doc.removeEventListener('click', outside)
    win0.removeEventListener('scroll', moved, true)
    win0.removeEventListener('resize', moved)
    stopPlayback(); metroOff()
    if (metro) { try { metro.dispose() } catch (_) {} }
    if (ro) ro.disconnect()
    deactivate()
    Array.from(cache.values()).forEach(discard)
    el.innerHTML = ''
    el.hidden = true
  }

  el.hidden = true
  return { show, hide, tick, tapBar, undoTap, destroy, notice: (text) => setMsg(text), isVisible: () => !el.hidden && !!timing, isSyncOpen: () => syncOpen, seekVideo }
}
