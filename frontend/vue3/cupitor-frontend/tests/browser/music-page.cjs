// Shared by the music browser tests: the real language page in the Music
// subject, a stub YouTube player, and helpers that open a music clip in
// Practice. Pointer input in tests must be real (page.mouse / locator.click).
const { serveFixtures } = require('./language-dialogs.cjs')

const pitched = (step, octave, duration) => `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><type>quarter</type></note>`
const bar = (n, steps, attrs = '') => `<measure number="${n}">${attrs}${steps.map(s => pitched(s, 4, 1)).join('')}</measure>`
const scoreXml = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">`
  + bar(1, ['C', 'D', 'E', 'F'], '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>')
  + Array.from({ length: 23 }, (_, i) => bar(i + 2, [['G', 'A', 'B', 'C'], ['C', 'E', 'G', 'E'], ['F', 'A', 'C', 'A']][i % 3])).join('') + `</part></score-partwise>`

const chordSrt = '1\n00:00:01,000 --> 00:00:03,000\nC\n\n2\n00:00:03,000 --> 00:00:05,000\nG\n\n3\n00:00:05,000 --> 00:00:07,000\nAm\n\n4\n00:00:07,000 --> 00:00:09,000\nF\n'

async function serveMusic(route) {
  const url = new URL(route.request().url())
  if (url.pathname.endsWith('.music.srt')) return route.fulfill({ body: chordSrt, contentType: 'text/plain' })
  if (url.pathname.includes('/vendor/') || url.pathname.endsWith('.map')) return serveFixtures(route)
  return serveFixtures(route)
}

// `init` is [fn, arg], run before the page's own scripts (a fake AudioBridge, say).
async function openMusicPage(browser, { width = 1641, height = 941, query = '', signedIn = false, mobile = false, init = null } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  page.setDefaultTimeout(15000)
  await page.route('**/*', serveMusic)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  if (init) await page.addInitScript(init[0], init[1])
  if (signedIn) await page.addInitScript(() => localStorage.setItem('cupitor:account', JSON.stringify({ login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null })))
  await page.goto('http://127.0.0.1:3000/language.html?lang=music' + query, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await stubYoutube(page)
  return { page, errors }
}

// The stub YouTube player: window.__yt holds its id, time, state and mute.
async function stubYoutube(page) {
  await page.evaluate(() => {
    const s = window.__yt = { id: '', time: 0, state: 2, muted: false }
    // A playing YouTube clock moves forward (here at 1/20 speed, so clips do not reach their end); requirePlaying confirmation relies on that. A test that needs an exact
    // reading at a known moment sets __yt.hold.
    const playingClock = (read, state) => { let key, at; return () => { const t = read(), k = t + ':' + state(); if (k !== key) { key = k; at = Date.now() } return t + (state() === 1 && !s.hold ? (Date.now() - at) / 20000 : 0) } }
    window.ytPlayer = {
      mute: () => { s.muted = true }, unMute: () => { s.muted = false }, isMuted: () => s.muted,
      pauseVideo: () => { s.state = 2 }, playVideo: () => { s.state = 1 },
      cueVideoById: v => { s.id = v.videoId; s.time = v.startSeconds || 0; s.state = 5 },
      loadVideoById: v => { s.id = typeof v === 'string' ? v : v.videoId; s.time = v.startSeconds || 0; s.state = 1 },
      seekTo: t => { s.time = t }, getCurrentTime: playingClock(() => s.time, () => s.state), getPlayerState: () => s.state,
      getVideoData: () => ({ video_id: s.id }), getVideoUrl: () => 'https://youtube.com/watch?v=' + s.id,
      getIframe: () => document.getElementById('youtubePlayer'), getDuration: () => 600,
      getAvailablePlaybackRates: () => [0.5, 0.75, 1], getPlaybackRate: () => 1, setPlaybackRate: () => {}, addEventListener: () => {}
    }
    window.ytPlayerReady = true
  })
}

// A playlist with one music clip that carries a score, opened in Practice.
async function openMusicClipPractice(page, xmlOverride, timing = { anchor: 1, bpm: 60, marks: [] }) {
  await page.evaluate(([xml, timing]) => {
    const rec = { items: { Manual: { Card: [{ manual: true, id: 'mc-music-1', source: 'C G Am F', target: '', enabled: true,
      mediaUrl: 'https://www.youtube.com/watch?v=musicSong01', mediaKind: 'youtube', mediaVideoId: 'musicSong01',
      startTimestamp: 1, endTimestamp: 9,
      notation: { xml, source: { kind: 'file', name: 'study.musicxml' }, timing } }] } } }
    window._recordings['Songs'] = rec
    const queue = rec.items.Manual.Card.map((it, i) => ({ ...it, _recName: 'Songs', _st: 'Manual', _w: 'Card', _idx: i }))
    window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
  }, [xmlOverride || scoreXml, timing])
  await page.locator('#practiceMode .practice-notation .notation-menu-btn').waitFor()
}

// A fake GitHub for a song's files (score, chord track, index.json): reads
// come from window.__repo.files and commits call getContent with each file as
// it is there now, like the real one. A commit that changes nothing is not a
// commit. window.__repo.commits lists every file written or deleted (a delete
// has `deleted: true`); .batches the paths of each commit. A file with
// `delete: true` is removed when present and skipped when absent; its
// `check(current)` runs first. Setting
// window.__repo.failNext makes the next commit throw once.
async function fakeScoreRepo(page, initial = {}) {
  await page.evaluate(files => {
    window.__repo = { files: { ...files }, commits: [], batches: [] }
    const real = window.GitHubUtils.getFile.bind(window.GitHubUtils)
    window.GitHubUtils.getFile = async (o, r, path, ...rest) => {
      if (!/\.notation\.json$|\/index\.json$|\.srt$/.test(path)) return real(o, r, path, ...rest)
      if (!(path in window.__repo.files)) throw new Error('GitHub API error 404: Not Found')
      return { content: window.__repo.files[path], sha: 'x' }
    }
    window.GitHubUtils.commitMultipleFiles = async o => {
      if (window.__repo.failNext) { window.__repo.failNext = false; throw new Error('GitHub API error 502: Bad Gateway') }
      const written = []
      for (const f of o.files) {
        if (f.delete) {
          if (f.check) await f.check(f.path in window.__repo.files ? window.__repo.files[f.path] : null)
          if (!(f.path in window.__repo.files)) continue
          delete window.__repo.files[f.path]
          window.__repo.commits.push({ path: f.path, at: Date.now(), deleted: true })
          written.push(f.path)
          continue
        }
        const current = f.path in window.__repo.files ? window.__repo.files[f.path] : null
        const text = await f.getContent(current)
        if (text == null || text === current) continue
        window.__repo.files[f.path] = text
        let json = null
        if (f.path.endsWith('.json')) { try { json = JSON.parse(text) } catch (_) {} }
        window.__repo.commits.push({ path: f.path, at: Date.now(), json })
        written.push(f.path)
      }
      if (!written.length) return { committed: false, reason: 'no-changes' }
      window.__repo.batches.push(written)
      return { committed: true }
    }
  }, initial)
}

// A silent 16-bit mono PCM WAV of the given length, for setInputFiles.
function makeWav(seconds = 2, rate = 8000) {
  const n = seconds * rate, b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  return b
}

// Serves music.html with one piece, for tests of the music app itself.
function serveMusicApp(xml) {
  const detail = { format: 'musicxml', source: xml, voices: [], meta: { id: 'moon-eighths', title: 'Eighths', tempo: 90 } }
  const fs = require('node:fs'), path = require('node:path')
  const root = path.resolve(__dirname, '../..', process.env.CUPITOR_TEST_ASSETS || 'public')
  return async route => {
    const url = new URL(route.request().url())
    if (url.hostname === '127.0.0.1') {
      const file = path.resolve(root, '.' + decodeURIComponent(url.pathname))
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' })
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.woff': 'font/woff', '.woff2': 'font/woff2' }
      return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' })
    }
    if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' })
    if (url.pathname.endsWith('/western/index.json')) return route.fulfill({ json: [{ id: detail.meta.id, title: detail.meta.title, tags: [] }] })
    if (url.pathname.endsWith('/details/moon-eighths.json')) return route.fulfill({ json: detail })
    if (route.request().resourceType() === 'script') return route.fulfill({ body: '', contentType: 'application/javascript' })
    return route.fulfill({ json: [] })
  }
}

// The Library starts in read mode; this shows its editing controls.
async function enterLibraryEdit(page) {
  const toggle = page.locator('#libEditBtn')
  if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click()
}

// The score panel: its sync bar and its ⋯ menu are closed until opened; Sync score is an item of the menu. `panel` is a selector or a locator.
const inPanel = (page, panel) => (typeof panel === 'string' ? page.locator(panel) : panel)
async function openSyncBar(page, panel) {
  const p = inPanel(page, panel)
  const bar = p.locator('.notation-syncbar')
  if (!(await bar.isVisible())) await clickInScoreMenu(page, panel, '.notation-sync-toggle')
  await bar.waitFor({ state: 'visible' })
}
// Sync score, Note names and Clip bars only are items of the ⋯ menu: open it, then click the item (the menu closes).
async function clickInScoreMenu(page, panel, item) {
  await openScoreMenu(page, panel)
  await inPanel(page, panel).locator(item).click()
}
async function openScoreMenu(page, panel) {
  const p = inPanel(page, panel)
  const list = p.locator('.notation-menu-list')
  await p.locator('.notation-menu-btn').waitFor({ state: 'visible' })
  if (!(await list.isVisible())) await p.locator('.notation-menu-btn').click()
  await list.waitFor({ state: 'visible' })
}

// With the sync bar open: the score keeps 60 px on screen, Done is in view, the panel does not scroll,
// and the ⋯ menu opens and an item takes a real click.
async function assertSyncFits(page, panel, at, { twoSteps = false } = {}) {
  const assert = require('node:assert/strict')
  await openSyncBar(page, panel)
  const m = await page.evaluate(sel => {
    const p = document.querySelector(sel), r = x => p.querySelector(x).getBoundingClientRect()
    const sc = r('.notation-score'), d = r('.notation-sync-done')
    const box = r('.notation-steps'), steps = [...p.querySelectorAll('.notation-step')].map(x => x.getBoundingClientRect())
    const inside = x => x.top >= box.top - 1 && x.bottom <= box.bottom + 1
    return { fullSteps: steps.filter(inside).length, first2: steps.slice(0, 2).every(inside), sh: sc.height, st: sc.top, sb: sc.bottom, dt: d.top, db: d.bottom, ph: innerHeight, scroll: p.scrollHeight - p.clientHeight }
  }, typeof panel === 'string' ? panel : await panel.evaluate(el => '#' + el.id))
  assert(m.sh >= 60 && m.st >= 0 && m.sb <= m.ph + 1, `${at}: the score keeps 60 px on screen ${JSON.stringify(m)}`)
  assert(m.fullSteps >= 1, `${at}: a whole step is visible ${JSON.stringify(m)}`)
  if (twoSteps) assert(m.first2, `${at}: the first two steps are visible without scrolling ${JSON.stringify(m)}`)
  assert(m.dt >= 0 && m.db <= m.ph + 1, `${at}: Done is in view ${JSON.stringify(m)}`)
  assert(m.scroll <= 1, `${at}: the panel does not scroll ${JSON.stringify(m)}`)
  await openScoreMenu(page, panel)
  await (typeof panel === 'string' ? page.locator(panel) : panel).locator('.notation-change').click()
  const P = typeof panel === 'string' ? page.locator(panel) : panel
  await P.locator('.notation-change-box').waitFor({ state: 'visible' })
  await openScoreMenu(page, panel)
  await P.locator('.notation-change').click()
  await P.locator('.notation-change-box').waitFor({ state: 'hidden' })
}

// The song view's chord edit bar and ⋯ menu: opened only when closed.
async function openChordEdit(page) {
  const toggle = page.locator('#chordEditToggle')
  await toggle.waitFor({ state: 'visible' })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await page.locator('#chordEditBar').waitFor({ state: 'visible' })
}
async function openChordMenu(page) {
  const menu = page.locator('#chordMenu')
  if (!(await menu.evaluate(e => e.open))) await menu.locator('summary').click()
  await page.locator('#exportChordsBtn').waitFor({ state: 'visible' })
}

// Opens a playback bar menu ('seg' = Bars, 'view', 'play' = Playback, 'media') unless it is already open.
async function openMenu(page, name) {
  const button = page.locator('#' + name + 'MenuBtn')
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await page.locator('#' + name + 'Menu').waitFor({ state: 'visible' })
}

// Ticks or unticks a tick box of the Fretboard strip's dots menu (All fingerings, On sheet, ...) and closes the menu.
async function setFbOption(page, id, on) {
  await openFbMenu(page, 'More')
  await page.locator('#' + id).setChecked(on)
  await page.keyboard.press('Escape')
  await page.locator('#fbMoreMenu').waitFor({ state: 'hidden' })
}
// Opens the Fretboard strip's dots menu ('More') unless it is already open.
async function openFbMenu(page, name) {
  const button = page.locator('#fb' + name + 'MenuBtn')
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await page.locator('#fb' + name + 'Menu').waitFor({ state: 'visible' })
}

// Opens a Tools drawer tab ('chords', 'motifs', 'phrases', 'rhythm', 'script', 'variations') unless it is already open.
const DRAWER_TABS = { chords: 'chordsTabBtn', motifs: 'tagPanelBtn', phrases: 'phrasePanelBtn', rhythm: 'rhythmPanelBtn', script: 'scriptPanelBtn', variations: 'variationsTabBtn' }
async function openDrawerTab(page, name) {
  const tab = page.locator('#' + DRAWER_TABS[name])
  if (!(await page.locator('#toolDrawer').isVisible())) await page.locator('#toolsBtn').click()
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
  await page.locator('#toolDrawer [role=tabpanel]:visible').first().waitFor()
}

module.exports = { enterLibraryEdit, openMenu, openFbMenu, setFbOption, openDrawerTab, openChordEdit, openChordMenu, assertSyncFits, openSyncBar, openScoreMenu, clickInScoreMenu, stubYoutube, serveMusicApp, fakeScoreRepo, makeWav, openMusicPage, openMusicClipPractice, scoreXml, chordSrt, serveMusic }
