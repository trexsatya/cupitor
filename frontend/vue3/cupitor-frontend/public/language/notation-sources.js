// Where a clip's notation comes from: a MusicXML file the learner picks, or a
// run of bars cut from a piece in the music library. Everything here checks the
// score before it is handed back; the panel renders it once more before saving.
import { checkMusicXml, readTempo, DEFAULT_BPM } from './clip-notation.js'
import { extractSegmentXml } from '../music-embellish-xml.js'
import { getMusicResourceUrl, loadIndex as loadMusicIndex } from '../music-index.js'

const LOAD_PIECE_MSG = "Couldn't load that piece."

function timingFor(xml) {
  return { anchor: null, bpm: readTempo(xml) ?? DEFAULT_BPM, marks: [] }
}

export function notationFromFile(name, text) {
  const check = checkMusicXml(text)
  if (!check.ok) return check
  return { ok: true, notation: { xml: text, source: { kind: 'import', name: String(name || '') }, timing: timingFor(text) } }
}

const defaultFetchJson = (url) => fetch(url).then((r) => {
  if (!r.ok) throw new Error('HTTP ' + r.status)
  return r.json()
})

function barCount(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const part = doc.getElementsByTagName('part')[0]
  return part ? part.getElementsByTagName('measure').length : 0
}

export async function notationFromPiece({ system, pieceId, title, from, to, fetchJson = defaultFetchJson }) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
    return { ok: false, error: 'Choose a first and last bar, like 1 to 4.' }
  }
  let detail
  try { detail = await fetchJson(`${getMusicResourceUrl(system)}/details/${encodeURIComponent(pieceId)}.json`) } catch (_) {
    return { ok: false, error: LOAD_PIECE_MSG }
  }
  if (!detail || detail.format !== 'musicxml' || typeof detail.source !== 'string' || !detail.source) {
    return { ok: false, error: "This piece has no score to take bars from." }
  }
  let xml
  try {
    if (to > barCount(detail.source)) return { ok: false, error: `That piece has only ${barCount(detail.source)} bars.` }
    xml = extractSegmentXml(detail.source, [from, to])
  } catch (_) { return { ok: false, error: "Couldn't cut those bars from the piece." } }
  const check = checkMusicXml(xml)
  if (!check.ok) return check
  const source = { kind: 'piece', system, piece: pieceId, title: title || (detail.meta && detail.meta.title) || pieceId, bars: [from, to] }
  return { ok: true, notation: { xml, source, timing: timingFor(xml) } }
}

// Returns a copy of the card with the new notation. The old bar 1 and marks
// stay only when asked to, and only if there was notation before.
export function replaceNotation(card, notation, { keepTiming } = {}) {
  const old = card && card.notation
  const timing = keepTiming && old && old.timing ? old.timing : notation.timing
  return { ...card, notation: { ...notation, timing } }
}

export function openInScoreUrl(source) {
  if (!source || source.kind !== 'piece' || !source.piece) return null
  const bars = Array.isArray(source.bars) ? `&bars=${source.bars[0]}-${source.bars[1]}` : ''
  return `music.html?system=${encodeURIComponent(source.system || 'western')}&piece=${encodeURIComponent(source.piece)}${bars}`
}

// The source buttons. `accept(notation)` resolves {ok, error}; it is the
// panel's job to render, ask about timing, and save.
export function createSourceControls(doc, { accept, loadIndex = loadMusicIndex, fetchJson } = {}) {
  const root = doc.createElement('div'); root.className = 'notation-source-controls'
  const mk = (tag, cls, text) => { const e = doc.createElement(tag); e.className = cls; if (text) e.textContent = text; return e }
  const status = mk('div', 'notation-source-msg'); status.hidden = true
  const say = (t) => { status.textContent = t || ''; status.hidden = !t }

  const importBtn = mk('button', 'notation-import', 'Import score…'); importBtn.type = 'button'
  const file = doc.createElement('input'); file.type = 'file'; file.accept = '.musicxml,.xml'; file.hidden = true
  const libBtn = mk('button', 'notation-library-open', 'Bars from the music library…'); libBtn.type = 'button'

  const lib = mk('div', 'notation-library'); lib.hidden = true
  const system = mk('select', 'notation-lib-system')
  for (const s of ['western', 'sargam']) { const o = doc.createElement('option'); o.value = s; o.textContent = s; system.append(o) }
  const search = mk('input', 'notation-lib-search'); search.type = 'search'; search.placeholder = 'Search by title'
  const results = mk('div', 'notation-lib-results')
  const range = mk('div', 'notation-lib-range')
  const from = mk('input', 'notation-lib-from'); from.type = 'number'; from.min = '1'; from.value = '1'
  const to = mk('input', 'notation-lib-to'); to.type = 'number'; to.min = '1'; to.value = '4'
  const use = mk('button', 'notation-lib-use', 'Use these bars'); use.type = 'button'; use.disabled = true
  range.append('Bars (counted from the first bar in the file; a pickup is bar 1) ', from, ' to ', to, ' ', use)
  lib.append(system, search, results, range)
  root.append(status, importBtn, file, libBtn, lib)

  let index = [], picked = null, loadedFor = null, seq = 0, busy = false, failed = false
  const run = async (p) => {
    say('')
    busy = true; use.disabled = true; importBtn.disabled = true
    let r
    try { r = await p } catch (_) { r = { ok: false, error: "That didn't work. Try again." } }
    busy = false; importBtn.disabled = false; use.disabled = !picked
    if (!r.ok) { say(r.error); return }
    lib.hidden = true
  }
  const deliver = async (r) => (r.ok ? accept(r.notation) : r)

  importBtn.addEventListener('click', () => { file.value = ''; file.click() })
  file.addEventListener('change', () => {
    const f = file.files && file.files[0]
    if (!f) return
    run((async () => {
      if (f.size > 4 * 1024 * 1024) return { ok: false, error: 'This score is larger than 200 KB.' }
      const text = await f.text()
      return deliver(notationFromFile(f.name, text))
    })())
  })

  function drawResults() {
    results.innerHTML = ''
    const q = search.value.trim().toLowerCase()
    const hits = index.filter((e) => e.format === 'musicxml').filter((e) => !q || String(e.title || e.id).toLowerCase().includes(q)).slice(0, 20)
    for (const e of hits) {
      const b = mk('button', 'notation-lib-result', e.title || e.id); b.type = 'button'
      if (picked && picked.id === e.id) b.classList.add('selected')
      b.addEventListener('click', () => { picked = e; use.disabled = false; drawResults() })
      results.append(b)
    }
    if (!hits.length) {
      if (failed) {
        const b = mk('button', 'notation-lib-retry', 'Try again'); b.type = 'button'
        b.addEventListener('click', () => { say(''); loadSystem() })
        results.append(b)
      } else results.append(mk('div', 'notation-lib-none', loadedFor ? 'No pieces found.' : 'Loading…'))
    }
  }
  async function loadSystem() {
    const mine = ++seq, sys = system.value
    index = []; picked = null; use.disabled = true; loadedFor = null; failed = false; drawResults()
    // loadIndex gives [] on an HTTP error, so an empty list counts as a failed load.
    try { const list = await loadIndex(sys); if (mine === seq) index = Array.isArray(list) ? list : [] } catch (_) {}
    if (mine !== seq) return
    if (index.length) loadedFor = sys
    else { failed = true; say("Couldn't load the music library.") }
    drawResults()
  }
  libBtn.addEventListener('click', () => { lib.hidden = !lib.hidden; if (!lib.hidden && loadedFor !== system.value) { say(''); loadSystem() } })
  system.addEventListener('change', loadSystem)
  search.addEventListener('input', drawResults)
  use.addEventListener('click', () => {
    if (!picked || busy) return
    run(notationFromPiece({
      system: system.value, pieceId: picked.id, title: picked.title,
      from: parseInt(from.value, 10), to: parseInt(to.value, 10), fetchJson,
    }).then(deliver))
  })
  return { el: root, say }
}
