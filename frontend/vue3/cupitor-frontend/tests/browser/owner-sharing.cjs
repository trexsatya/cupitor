// What the owner of a language shares with other learners.
// The owners come from cupitor-users config.json (served here by a route).
// Run with: node tests/browser/owner-sharing.cjs (optional: SCREENSHOT_DIR)
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')
const shots = process.env.SCREENSHOT_DIR || 'test-results/owner-sharing'
const HELP = /Hidden from other learners\. The files are still public\./

const BOB = { login: 'bob', name: 'Bob', repo: 'bob-data', branch: 'main' }
const ANNA = { login: 'anna', name: 'Anna', repo: 'anna-data', branch: 'main' }
const CONFIG_PATH = '/trexsatya/cupitor-users/main/config.json'
const json = body => ({ contentType: 'application/json', body: JSON.stringify(body) })

const playlist = (name, extra = {}) => ({ name, meta: { createdAt: 1, updatedAt: 1, ...extra }, hasItems: false, parts: [] })
const recordingsRoot = playlists => ({
  format: 'cupitor-recordings-v1',
  playlists,
  folders: {
    Private: { updatedAt: 1, deleted: false, shared: false },
    Open: { updatedAt: 1, deleted: false, shared: true },
  },
})
const mapPart = map => {
  const text = JSON.stringify(map, null, 2) + '\n'
  return { text, path: 'word-maps/' + crypto.createHash('sha256').update(text).digest('hex') + '.json' }
}
const node = (id, word, x, y) => ({ id, word, x, y })
const BOB_MAPS = [
  { version: 1, id: 'shown', name: 'Shown map', nodes: [node('a', 'hagel', 1000, 800)], edges: [] },
  { version: 1, id: 'secret', name: 'Secret map', shared: false, nodes: [node('a', 'snö', 1000, 800)], edges: [] },
]
const parts = BOB_MAPS.map(mapPart)
const mapsRoot = { format: 'cupitor-word-maps-v1', maps: BOB_MAPS.map((m, i) => ({ id: m.id, path: parts[i].path, ...(m.shared === false ? { shared: false } : {}) })) }

// Serves config.json with the given owners, and Bob's / Anna's public files.
async function routes(page, owners, requested = []) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.hostname === 'raw.githubusercontent.com') {
      requested.push(url.pathname)
      if (url.pathname === CONFIG_PATH) return route.fulfill(json({ owners }))
      const base = '/bob/bob-data/main/db/language/swedish/'
      if (url.pathname === base + 'recordings.json') {
        return route.fulfill(json(recordingsRoot([
          playlist('Plain list'),
          playlist('Shared list', { shared: true }),
          playlist('Secret list', { shared: false }),
          playlist('In hidden folder', { folder: 'Private', shared: true }),
          playlist('In open folder', { folder: 'Open' }),
        ])))
      }
      if (url.pathname === base + 'word-maps.json') return route.fulfill(json(mapsRoot))
      for (const part of parts) if (url.pathname === base + part.path) return route.fulfill({ contentType: 'application/json', body: part.text })
      if (url.pathname === '/anna/anna-data/main/db/language/german/recordings.json') {
        return route.fulfill(json({ format: 'cupitor-recordings-v1', playlists: [playlist('Deutsch eins'), playlist('Geheim', { shared: false })] }))
      }
      if (url.pathname.endsWith('/recordings.json') || url.pathname.endsWith('/word-maps.json')) return route.fulfill({ status: 404, body: '' })
    }
    return serveFixtures(route)
  })
}

// A first visit starts reading before config.json names the owners; the page then
// reloads, and a read cut off by that change reports it.
const staleBeforeReload = message => !/shared library or language changed/.test(message)
const account = record => page => page.addInitScript(rec => {
  window.dontConfirmOnRefresh = true
  localStorage.setItem('cupitor:account', JSON.stringify(rec))
}, record)

const readerAccount = { login: 'alice', repo: 'cupitor-data', branch: 'main', other: BOB, otherChosen: true }
const ownerAccount = { login: 'bob', repo: 'bob-data', branch: 'main', other: null, otherChosen: true }

async function open(page, query = '') {
  await page.goto('http://127.0.0.1:3000/language.html' + query, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(() => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await page.evaluate(() => import('/language/owners-sync.js').then(m => m.ownersReady()))
}
const browse = async page => {
  if (!await page.locator('#playlistBrowserPanel').evaluate(el => el.open)) await page.locator('#playlistBrowserPanel > summary').click()
}
const shot = (page, name) => { fs.mkdirSync(shots, { recursive: true }); return page.screenshot({ path: path.join(shots, name + '.png') }) }

// Given a reader and an owner who hid some playlists and word maps,
// when the reader opens Playlists and Word maps,
// then only shared things show, also not those inside a hidden folder.
async function reader(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 700, hasTouch: width < 700 })
  const errors = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  try {
    await account(readerAccount)(page)
    await routes(page, { swedish: BOB })
    await open(page)
    await page.waitForFunction(() => Object.values(window._recordings).some(p => p.readOnly))
    const names = await page.evaluate(() => Object.keys(window._recordings).filter(n => window._recordings[n].readOnly).sort())
    assert.deepEqual(names, ['In open folder', 'Plain list', 'Shared list'])
    assert.equal(await page.evaluate(async () => (await import('/language/account-state.js')).isOwnerHere(
      (await import('/language/account-state.js')).loadAccount())), false)
    await page.evaluate(() => window.openRecordingReviewDialog())
    const rows = await page.locator('.pl-playlist-row').evaluateAll(els => els.map(el => el.dataset.playlist).sort())
    assert.ok(!rows.includes('Secret list') && !rows.includes('In hidden folder'), rows.join())
    assert.equal(await page.locator('#playlistShared').count(), 0, 'a reader has no sharing switch')
    assert.equal(await page.locator('.pl-not-shared').count(), 0, 'a reader sees no badges')
    await shot(page, `reader-playlists-${width}`)
    if (width >= 700) {
      await page.evaluate(() => window.openWordMaps())
      const maps = page.locator('#wordMapsDialog')
      await page.waitForFunction(() => !!document.querySelector('#wordMapsDialog select optgroup[label="From Bob"]'))
      assert.deepEqual(await maps.locator('select optgroup[label="From Bob"] option').allTextContents(), ['Shown map'])
      assert.equal(await maps.locator('#wordMapShared').count(), 0)
      await shot(page, `reader-word-maps-${width}`)
    }
    assert.deepEqual(errors, [])
    console.log(`${width}px reader: hidden playlists, folders and word maps stay hidden`)
  } finally { await page.close() }
}

// Given the owner of Swedish,
// when they make a playlist, a folder and a word map,
// then each starts as Not shared, can be shared, and the choice survives a reload.
async function owner(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = [], alerts = []
  let promptAnswer = ''
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', d => { if (d.type() === 'prompt') d.accept(promptAnswer); else { if (d.type() === 'alert') alerts.push(d.message()); d.accept() } })
  try {
    const requested = []
    await account(ownerAccount)(page)
    await routes(page, { swedish: BOB }, requested)
    await open(page)
    assert.ok(requested.includes(CONFIG_PATH), 'the owners are asked for at start, though no other library is read')
    assert.equal(await page.evaluate(async () => {
      const s = await import('/language/account-state.js')
      return s.isOwnerHere(s.loadAccount())
    }), true)
    // Playlist.
    promptAnswer = 'Draft lesson'
    await page.evaluate(() => window.openRecordingReviewDialog())
    await page.locator('#playlistCreate').click()
    const box = page.locator('#playlistShared')
    await box.waitFor()
    assert.equal(await box.isChecked(), false, 'a new playlist starts as Not shared')
    assert.equal(await page.evaluate(() => window._recordings['Draft lesson'].shared), false)
    assert.match(await page.locator('.pl-share-row').first().innerText(), HELP)
    assert.equal(await page.locator('.pl-playlist-row[data-playlist="Draft lesson"] .pl-not-shared').count(), 1)
    await shot(page, 'owner-playlist-not-shared')
    await browse(page)
    await shot(page, 'owner-playlist-list')
    await browse(page)
    await shot(page, 'owner-playlist-list')
    // Folder: new folders start as Not shared; sharing it again shows in the badge.
    await browse(page)
    await page.locator('#playlistNewFolder').click()
    await page.getByLabel('Folder name', { exact: true }).fill('Drafts')
    const folderBox = page.locator('#folderShared')
    assert.equal(await folderBox.isChecked(), false)
    await shot(page, 'owner-folder-dialog')
    await page.getByRole('button', { name: 'Create folder', exact: true }).click()
    assert.equal(await page.locator('.pl-folder-list button[data-folder="Drafts"] .pl-not-shared').count(), 1)
    await browse(page)
    await page.locator('.pl-folder-list button[data-folder="*"]').click()
    await page.locator('.pl-playlist-row[data-playlist="Draft lesson"]').click()
    await page.locator('#playlistShared').check()
    assert.equal(await page.evaluate(() => window._recordings['Draft lesson'].shared), true)
    assert.equal(await page.locator('.pl-share-row small').count(), 0, 'help is for hidden items only')
    // Word map.
    await page.evaluate(() => window.openWordMaps())
    const maps = page.locator('#wordMapsDialog')
    await maps.waitFor()
    assert.equal(await maps.evaluate(el => el.hasUnsavedMap()), false, 'an untouched Word maps screen holds no unsaved work')
    await maps.getByRole('button', { name: 'More map actions' }).click()
    await maps.getByRole('button', { name: 'JSON', exact: true }).click()
    await maps.locator('textarea.wm-script').fill(JSON.stringify({ version: 1, name: 'Mina ord', nodes: [node('a', 'hagel', 1000, 800)], edges: [] }))
    await maps.getByRole('button', { name: 'Import as new map', exact: true }).click()
    await maps.getByRole('button', { name: 'Browse maps', exact: true }).click()
    const mapBox = maps.locator('#wordMapShared')
    assert.equal(await mapBox.isChecked(), false, 'a new word map starts as Not shared')
    assert.match(await maps.locator('.wm-folder-form').innerText(), HELP)
    await maps.getByRole('button', { name: 'Save map', exact: true }).click()
    await maps.locator('.wm-status').filter({ hasText: 'Saved' }).waitFor()
    await maps.locator('#wordMapLibrary .wm-library-map', { hasText: 'Mina ord' }).locator('.wm-not-shared').waitFor()
    await shot(page, 'owner-word-map-not-shared')
    await mapBox.check()
    assert.equal(await maps.locator('.wm-folder-form small.wm-share-help').isHidden(), true, 'help is for hidden maps only')
    await maps.getByRole('button', { name: 'Save map', exact: true }).click()
    const stored = () => page.evaluate(async () => {
      const { wordMapStorageKey, readSearchMaps } = await import('/language/word-map-search.js')
      const { userDataReady } = await import('/language/user-data.js')
      return readSearchMaps(wordMapStorageKey(), await userDataReady()).map(m => [m.name, m.shared])
    })
    for (let i = 0; i < 50 && JSON.stringify(await stored()) !== '[["Mina ord",true]]'; i++) await page.waitForTimeout(100)
    assert.deepEqual(await stored(), [['Mina ord', true]])
    await maps.getByRole('button', { name: 'Close', exact: true }).click()
    // Reload: the choices stay.
    await page.evaluate(() => window.cupitorUserData.flush())
    await page.reload({ waitUntil: 'networkidle' })
    await page.evaluate(() => import('/language/owners-sync.js').then(m => m.ownersReady()))
    assert.equal(await page.evaluate(() => window._recordings['Draft lesson'].shared), true)
    assert.deepEqual(await stored(), [['Mina ord', true]])
    await page.evaluate(() => window.openRecordingReviewDialog())
    assert.equal(await page.locator('.pl-folder-list button[data-folder="Drafts"] .pl-not-shared').count(), 1)
    // Sharing the folder again removes its badge.
    await browse(page)
    await page.locator('.pl-folder-pane').evaluate(el => { el.open = true })
    await page.locator('.pl-folder-list button[data-folder="Drafts"]').click()
    await page.getByRole('button', { name: 'Rename / move folder', exact: true }).click()
    await page.locator('#folderShared').check()
    await page.getByRole('button', { name: 'Save folder', exact: true }).click()
    assert.equal(await page.locator('.pl-folder-list button[data-folder="Drafts"] .pl-not-shared').count(), 0)
    assert.deepEqual(errors, [])
    assert.deepEqual(alerts, [])
    console.log('owner: new playlist, folder and word map start as Not shared; choices persist')
  } finally { await page.close() }
}

// Given someone who does not own the language,
// when they make a playlist, then no flag is written and no sharing switch shows.
async function nonOwner(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  const promptAnswer = 'My lesson'
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', d => d.type() === 'prompt' ? d.accept(promptAnswer) : d.accept())
  try {
    await account(readerAccount)(page)
    await routes(page, { swedish: BOB })
    await open(page)
    await page.evaluate(() => window.openRecordingReviewDialog())
    await page.locator('#playlistCreate').click()
    await browse(page)
    await page.locator('.pl-playlist-row[data-playlist="My lesson"]').waitFor()
    assert.equal(await page.evaluate(() => 'shared' in window._recordings['My lesson']), false)
    assert.equal(await page.locator('#playlistShared').count(), 0)
    await browse(page)
    await page.locator('#playlistNewFolder').click()
    assert.equal(await page.locator('#folderShared').count(), 0)
    assert.deepEqual(errors, [])
    console.log('non-owner: no sharing switch, no flag written')
  } finally { await page.close() }
}

// Given a device with no account record and no GitHub token (a first visit),
// when it opens the Swedish page,
// then it is a guest reading the owner's library: hidden playlists and word maps stay hidden.
async function visitor(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
    await routes(page, { swedish: BOB })
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => Object.values(window._recordings).some(p => p.readOnly), null, { timeout: 20000 })
    const state = await page.evaluate(async () => {
      const s = await import('/language/account-state.js')
      const a = s.loadAccount()
      return { legacy: !!a.legacy, login: a.login, other: a.other?.login, self: s.sources(a).self, owner: s.isOwnerHere(a) }
    })
    assert.deepEqual(state, { legacy: false, login: null, other: 'bob', self: null, owner: false })
    const names = await page.evaluate(() => Object.keys(window._recordings).filter(n => window._recordings[n].readOnly).sort())
    assert.deepEqual(names, ['In open folder', 'Plain list', 'Shared list'])
    await page.evaluate(() => window.openWordMaps())
    await page.waitForFunction(() => !!document.querySelector('#wordMapsDialog select optgroup[label="From Bob"]'))
    assert.deepEqual(await page.locator('#wordMapsDialog select optgroup[label="From Bob"] option').allTextContents(), ['Shown map'])
    await shot(page, 'visitor-word-maps')
    assert.deepEqual(errors.filter(staleBeforeReload), [])
    console.log('visitor: no account, no token: a guest; hidden playlists, folders and word maps stay hidden')
  } finally { await page.close() }
}

// Given a German page and a German owner in config.json,
// when a reader with no chosen library opens it,
// then that owner's repo is read, not the built-in owner's.
async function german(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = [], requested = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  try {
    await account({ login: 'alice', repo: 'cupitor-data', branch: 'main' })(page)
    await routes(page, { german: ANNA }, requested)
    await page.goto('http://127.0.0.1:3000/language.html?lang=german', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => !!window._recordings?.['Deutsch eins'], null, { timeout: 20000 })
    assert.equal(await page.evaluate(async () => (await import('/language/account-state.js')).loadAccount().other.login), 'anna')
    assert.ok(requested.includes('/anna/anna-data/main/db/language/german/recordings.json'))
    const names = await page.evaluate(() => Object.keys(window._recordings).filter(n => window._recordings[n].readOnly))
    assert.deepEqual(names, ['Deutsch eins'], 'the German owner hides Geheim')
    // With the config cached (as on any later visit) only the German owner's library is read.
    requested.length = 0
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForFunction(() => !!window._recordings?.['Deutsch eins'], null, { timeout: 20000 })
    assert.ok(!requested.some(p => p.startsWith('/trexsatya/trexsatya.github.io/')), requested.join())
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('cupitor:account')).other), undefined, 'the default is not stored')
    assert.deepEqual(errors.filter(staleBeforeReload), [])
    // The same with no account and no token.
    const guest = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    try {
      const seen = []
      guest.setDefaultTimeout(15000)
      await guest.addInitScript(() => { window.dontConfirmOnRefresh = true })
      await routes(guest, { german: ANNA }, seen)
      await guest.goto('http://127.0.0.1:3000/language.html?lang=german', { waitUntil: 'networkidle' })
      await guest.waitForFunction(() => !!window._recordings?.['Deutsch eins'], null, { timeout: 20000 })
      assert.deepEqual(await guest.evaluate(() => Object.keys(window._recordings).filter(n => window._recordings[n].readOnly)), ['Deutsch eins'])
      seen.length = 0
      await guest.reload({ waitUntil: 'networkidle' })
      await guest.waitForFunction(() => !!window._recordings?.['Deutsch eins'], null, { timeout: 20000 })
      assert.ok(!seen.some(p => p.startsWith('/trexsatya/trexsatya.github.io/')), seen.join())
    } finally { await guest.close() }
    console.log('german: the German owner from config.json is read by default')
  } finally { await page.close() }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    await reader(browser, 1280)
    await reader(browser, 390)
    await owner(browser)
    await nonOwner(browser)
    await visitor(browser)
    await german(browser)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
