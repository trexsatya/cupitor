// Notation panel: shows a clip's MusicXML score and moves a playhead along it
// as the video plays. The panel owns only its own element; the host wires it to
// the video and saves the card when the timing changes.
import { createMusicRenderer } from '../music-render.js'
import { playedBars, positionAt, addMark, readTempo, DEFAULT_BPM } from './clip-notation.js'

const OSMD_SRC = '/vendor/opensheetmusicdisplay.min.js'
const NUDGE = 0.05
const LOAD_MSG = "Couldn't load the sheet music viewer. Check your connection."
const RENDER_MSG = "This score couldn't be shown."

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

function button(doc, cls, text, title) {
  const b = doc.createElement('button')
  b.type = 'button'
  b.className = cls
  b.textContent = text
  if (title) b.title = title
  return b
}

export function createNotationPanel(el, {
  getVideoTime, seekVideo, onTimingChange,
  loadLibrary = loadNotationLibrary, makeRenderer = createMusicRenderer,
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
  const score = doc.createElement('div'); score.className = 'notation-score'
  const controls = doc.createElement('div'); controls.className = 'notation-controls'; controls.hidden = true
  const bar1 = button(doc, 'notation-bar1', 'Bar 1 starts here')
  const back = button(doc, 'notation-nudge-back', '−0.05 s')
  const fwd = button(doc, 'notation-nudge-fwd', '+0.05 s')
  const tap = button(doc, 'notation-tap', 'Tap bar', 'Mark where a bar starts (key B)')
  const clear = button(doc, 'notation-clear', 'Clear marks')
  const tempoLabel = doc.createElement('label'); tempoLabel.className = 'notation-tempo-label'
  tempoLabel.append('Tempo ')
  const tempo = doc.createElement('input'); tempo.type = 'number'; tempo.className = 'notation-tempo'
  tempo.min = '20'; tempo.max = '300'; tempo.step = '1'
  tempoLabel.append(tempo)
  controls.append(bar1, back, fwd, tap, clear, tempoLabel)
  el.append(msg, empty, score, controls)

  let card = null, xml = '', timing = null, bars = []
  let renderer = null, ready = false, child = null, token = 0, destroyed = false
  let lastKey = null

  const time = () => { const t = Number(getVideoTime && getVideoTime()); return Number.isFinite(t) ? t : NaN }
  const setMsg = (text) => { msg.hidden = !text; msgText.textContent = text || ''; retry.hidden = text !== LOAD_MSG }
  const dropRenderer = () => {
    ready = false; renderer = null; lastKey = null
    if (child) { child.remove(); child = null }
  }
  const commit = (next) => {
    timing = next; lastKey = null
    if (card && card.notation) card.notation.timing = next
    if (onTimingChange) onTimingChange(next)
  }

  async function render() {
    const mine = ++token
    dropRenderer()
    setMsg('')
    try { await loadLibrary() } catch (_) { if (mine === token) setMsg(LOAD_MSG); return }
    if (mine !== token || destroyed) return
    try {
      const host = doc.createElement('div'); host.className = 'notation-score-inner'
      score.appendChild(host)
      child = host
      const r = makeRenderer(host)
      await r.loadDetail({ format: 'musicxml', source: xml, meta: {} })
      if (mine !== token || destroyed) { host.remove(); return }
      try { r.applyResponsiveZoom(score.clientWidth || el.clientWidth || 600) } catch (_) {}
      renderer = r; ready = true
      r.hideCursor()
    } catch (_) {
      if (mine === token) { dropRenderer(); setMsg(RENDER_MSG) }
    }
  }

  function show(next) {
    card = next || null
    el.hidden = false
    const n = card && card.notation
    if (!n || typeof n.xml !== 'string' || !n.xml) {
      token++; dropRenderer(); xml = ''; bars = []; timing = null
      setMsg(''); empty.hidden = false; controls.hidden = true
      return
    }
    empty.hidden = true; controls.hidden = false
    const base = n.timing || {}
    const fallbackBpm = readTempo(n.xml) || DEFAULT_BPM
    timing = {
      anchor: Number.isFinite(base.anchor) ? base.anchor : null,
      bpm: base.bpm > 0 ? base.bpm : fallbackBpm,
      marks: Array.isArray(base.marks) ? base.marks : [],
    }
    tempo.value = String(timing.bpm)
    if (n.xml === xml && (ready || msg.hidden === false)) return
    xml = n.xml
    try { bars = playedBars(xml) } catch (_) { bars = [] }
    render()
  }

  function hide() { el.hidden = true; if (renderer) { try { renderer.hideCursor() } catch (_) {} } lastKey = null }

  function followScroll() {
    const cur = child && child.querySelector('[id^="cursorImg"]')
    if (!cur || !cur.getBoundingClientRect) return
    const box = score.getBoundingClientRect(), r = cur.getBoundingClientRect()
    if (r.top < box.top) score.scrollTop -= box.top - r.top + 8
    else if (r.bottom > box.bottom) score.scrollTop += r.bottom - box.bottom + 8
  }

  function tick() {
    if (!ready || !renderer || el.hidden || !timing) return
    const t = time()
    const pos = Number.isFinite(t) ? positionAt(timing, bars, t) : null
    const key = pos ? String(pos.cursorBeat) : 'none'
    if (key === lastKey) return
    lastKey = key
    try {
      if (pos) { renderer.showCursorAtBeat(pos.cursorBeat); followScroll() } else renderer.hideCursor()
    } catch (_) {}
  }

  function setAnchor() {
    const t = time()
    if (!timing || !Number.isFinite(t)) return
    commit({ ...timing, anchor: t })
  }
  function nudge(d) {
    if (!timing || !Number.isFinite(timing.anchor)) return
    commit({ ...timing, anchor: Math.max(0, Math.round((timing.anchor + d) * 1000) / 1000) })
  }
  function tapBar() {
    const t = time()
    if (!timing || !Number.isFinite(t) || !bars.length) return false
    commit(addMark(timing, bars, t))
    return true
  }

  bar1.addEventListener('click', setAnchor)
  back.addEventListener('click', () => nudge(-NUDGE))
  fwd.addEventListener('click', () => nudge(NUDGE))
  tap.addEventListener('click', tapBar)
  clear.addEventListener('click', () => { if (timing) commit({ ...timing, marks: [] }) })
  tempo.addEventListener('change', () => {
    const v = parseFloat(tempo.value)
    if (!timing) return
    if (!(v > 0)) { tempo.value = String(timing.bpm); return }
    commit({ ...timing, bpm: v })
  })
  retry.addEventListener('click', () => { if (xml) render() })

  function destroy() {
    destroyed = true; token++
    dropRenderer()
    el.innerHTML = ''
    el.hidden = true
  }

  el.hidden = true
  return { show, hide, tick, tapBar, destroy, isVisible: () => !el.hidden && !!timing, seekVideo }
}
