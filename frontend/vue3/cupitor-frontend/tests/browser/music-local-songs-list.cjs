// Local songs in the Songs list, the title search and "Add a new song".
// Real clicks; at 1280x720 and on a 390x844 phone.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const { openMusicPage, fakeScoreRepo, makeWav } = require('./music-page.cjs')

const SHOTS = process.env.CUPITOR_SHOTS || ''
const STEM = 'Moon River - practice'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const NAME = `On this device || ${STEM} || local-${hex8(STEM)}`
const wav = name => ({ name, mimeType: 'audio/wav', buffer: makeWav(5) })
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }) } }

// Media panel: select the local song and press Play; the pick prompt shows.
async function mediaPanel(page) {
  // The picker is filled when the index loads; add the entry the way it does.
  await page.evaluate(([l, n]) => window.$('#mp3Choice').append(new Option(n, l)), ['local:' + STEM, NAME])
  await page.locator('#toggleMediaPanelBtn').click()
  await page.locator('#select2-mp3Choice-container').click()
  await page.locator('.select2-results__option', { hasText: /local-/ }).first().click()
  await page.getByRole('button', { name: '▶ Play', exact: true }).click()
  const prompt = page.locator('#localSongPrompt')
  await prompt.waitFor({ state: 'visible' })
  assert.equal(await prompt.locator('.local-song-prompt-text').innerText(), 'Pick Moon River - practice (MP3, WAV or MP4) to open this song')
  await page.locator('.ui-dialog:has(#localSongPrompt) .ui-dialog-titlebar-close').click()
  await prompt.waitFor({ state: 'hidden' })
}

async function run(browser, width, height, mobile) {
  const { page, errors } = await openMusicPage(browser, { width, height, signedIn: true, mobile })
  const urls = []
  page.on('request', r => urls.push(r.url()))
  await page.route(/On(%20| )this(%20| )device/i, route => route.fulfill({ status: 404, body: '' }))
  await fakeScoreRepo(page)
  // loadYoutubeVideo is module-private. Its first calls are ensureYoutubePlayer
  // and a main-media mediaBeingPlayed of source 'link'; both are spied on.
  await page.evaluate(() => {
    window.__ytLocal = []
    const ensure = window.ensureYoutubePlayer
    window.ensureYoutubePlayer = (...a) => { if (String(window.mediaBeingPlayed?.link).startsWith('local:') && window.mediaBeingPlayed.source === 'link') window.__ytLocal.push('ensure'); return ensure && ensure(...a) }
    let mbp = window.mediaBeingPlayed
    Object.defineProperty(window, 'mediaBeingPlayed', { configurable: true, get: () => mbp, set: v => { if (v && v.source === 'link' && String(v.link).startsWith('local:')) window.__ytLocal.push(v.link); mbp = v } })
    const lv = window.ytPlayer.loadVideoById, cv = window.ytPlayer.cueVideoById
    window.ytPlayer.loadVideoById = v => { const id = typeof v === 'string' ? v : v.videoId; if (String(id).startsWith('local:')) window.__ytLocal.push(id); return lv(v) }
    window.ytPlayer.cueVideoById = v => { if (String(v.videoId).startsWith('local:')) window.__ytLocal.push(v.videoId); return cv(v) }
  })
  await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), ['local:' + STEM, NAME])
  const tag = `${width}: `
  if (!mobile) await mediaPanel(page) // before any file is picked

  const openSongs = async () => { await page.locator(mobile ? '#mobileAddSongBtn' : '#headerAddSongBtn').click(); await page.locator('#songsDialog .song-row').first().waitFor({ state: 'visible' }) }
  await openSongs()
  const row = page.locator('#songsDialog .song-row', { hasText: STEM })
  assert.equal(await row.locator('.song-title').innerText(), STEM, tag + 'row title')
  assert.equal(await row.locator('.song-tag').innerText(), 'On this device', tag + 'row tag')
  assert.equal(await page.locator('#songsDialog .song-row .song-tag').count(), 1, tag + 'only the local row is tagged')
  await shot(page, `songs-${width}`)

  // Not picked yet: the prompt shows; a wrong file keeps it open with the message.
  await row.click()
  const prompt = page.locator('#localSongPrompt')
  await prompt.waitFor({ state: 'visible' })
  const text = prompt.locator('.local-song-prompt-text')
  assert.equal(await text.innerText(), `Pick ${STEM} (MP3, WAV or MP4) to open this song`)
  await shot(page, `prompt-${width}`)
  await prompt.locator('input[type=file]').setInputFiles(wav('other.wav'))
  await page.waitForFunction(() => /That is other\.wav/.test(document.querySelector('#localSongPrompt .local-song-prompt-text').textContent))
  assert.equal(await text.innerText(), `That is other.wav; this song needs ${STEM}.`)
  assert.equal(await prompt.isVisible(), true, tag + 'prompt stays open')
  assert.equal(await page.evaluate(() => document.body.classList.contains('local-media-mode')), false)
  await shot(page, `wrong-${width}`)

  // The right file (any case or extension) opens the song with its chords row.
  await prompt.locator('input[type=file]').setInputFiles(wav('moon river - PRACTICE.WAV'))
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.source === 'local' && window.mediaBeingPlayed.link === l &&
    document.body.classList.contains('local-media-mode'), 'local:' + STEM)
  assert.equal(await prompt.isVisible().catch(() => false), false, tag + 'prompt closes')
  await page.locator('#mediaChordRow').waitFor({ state: 'visible' })
  await page.locator('#localMedia audio').evaluate(a => a.pause())

  // Again: opens directly.
  await page.locator('#localClosePlayer').click()
  await page.waitForFunction(() => !document.body.classList.contains('local-media-mode'))
  await openSongs()
  await page.locator('#songsDialog .song-row', { hasText: STEM }).click()
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.link === l && document.body.classList.contains('local-media-mode'), 'local:' + STEM)
  assert.equal(await page.locator('#localSongPrompt').isVisible().catch(() => false), false, tag + 'no prompt the second time')
  await page.locator('#localClosePlayer').click()
  await page.waitForFunction(() => !document.body.classList.contains('local-media-mode'))

  // Title search finds it.
  await page.locator('#searchText').click()
  await page.keyboard.type('moon river')
  const hit = page.locator('#result .song-row', { hasText: STEM })
  await hit.waitFor({ state: 'visible' })
  assert.equal(await hit.locator('.song-tag').innerText(), 'On this device')
  await page.locator('#searchText').fill('')

  // Add a new song offers both ways; the file way opens the chooser.
  await openSongs()
  await page.locator('#songsAddNew').click()
  assert.equal(await page.getByRole('button', { name: 'YouTube link' }).isVisible(), true)
  await shot(page, `add-${width}`)
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'File on this device' }).click(),
  ])
  await chooser.setFiles(wav('Fresh Song.wav'))
  await page.waitForFunction(() => window.mediaBeingPlayed && window.mediaBeingPlayed.link === 'local:Fresh Song')

  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [], tag + 'YouTube is never loaded with a local link')
  assert.equal(urls.filter(u => /youtube\.com|ytimg|youtu\.be/.test(u) && /local/i.test(decodeURIComponent(u))).length, 0, 'no YouTube request for a local link')
  assert.deepEqual(errors, [])
}

// Paths that reach a song by its link (search hit play and info, a media
// switch) never build a YouTube URL for a local song. Music search itself only
// lists titles, so these are called directly with the hit's arguments.
async function linkPaths(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  const urls = []
  page.on('request', r => urls.push(r.url()))
  await page.route(/On(%20| )this(%20| )device/i, route => route.fulfill({ status: 404, body: '' }))
  await page.evaluate(([l, n]) => {
    window.srts.push({ link: l, name: n, source: 'local' })
    window.allSubtitles[l] = { sv: '1\n00:00:01,000 --> 00:00:03,000\nCmaj7\n', en: '', source: 'local', fileName: n }
    window.__ytLocal = []
    const lv = window.ytPlayer.loadVideoById, cv = window.ytPlayer.cueVideoById
    window.ytPlayer.loadVideoById = v => { window.__ytLocal.push(typeof v === 'string' ? v : v.videoId); return lv(v) }
    window.ytPlayer.cueVideoById = v => { window.__ytLocal.push(v.videoId); return cv(v) }
    window.__opened = []
    window.open = u => { window.__opened.push(String(u)) }
  }, ['local:' + STEM, NAME])
  const link = 'local:' + STEM
  const noYoutube = async what => {
    assert.deepEqual(await page.evaluate(() => window.__ytLocal), [], what + ': YouTube is not loaded')
    assert.deepEqual(await page.evaluate(() => window.__opened), [], what + ': no page is opened')
    assert.equal(urls.filter(u => /youtube\.com|ytimg|youtu\.be/.test(u) && /local|Moon/i.test(decodeURIComponent(u))).length, 0, what + ': no YouTube request')
  }
  const P = '#localSongPrompt'

  const info = await page.evaluate(l => window._mediaLinkPaths.getInfoAboutMedia(l, 'local', 3), link)
  assert.equal(info.url, '', 'a local song has no page url')
  assert.equal(info.fileName, NAME)
  await page.evaluate(l => window._mediaLinkPaths.showInfo(l, 'local', '3', '5'), link)
  await page.locator('#info-dialog-content').waitFor({ state: 'visible' })
  assert.equal(await page.locator('#info-dialog-content a[href*="youtube"]').count(), 0, 'the info panel links nowhere on YouTube')
  assert.equal(await page.locator('#info-dialog-content h3').innerText(), NAME)
  await page.evaluate(() => $('#info-dialog-content').dialog('close'))

  // No file picked yet: each way to switch to the song shows the song prompt.
  const ways = {
    'a hit play': l => window._mediaLinkPaths.playClickedMedia(l, { start: 3, end: 5 }, 'local'),
    'a media switch': l => window._mediaLinkPaths.changeMediaIfNeededTo({ link: l, source: 'link' }),
    'a slice': l => window._mediaLinkPaths.playMediaSlice(l, '3', '5', 'local'),
  }
  for (const [what, fn] of Object.entries(ways)) {
    await page.evaluate(fn, link)
    await page.locator(P).waitFor({ state: 'visible' })
    assert.equal(await page.locator(P + ' .local-song-prompt-text').innerText(), `Pick ${STEM} (MP3, WAV or MP4) to open this song`, what)
    assert.equal(await page.evaluate(() => document.body.classList.contains('youtube-media-mode')), false, what + ': no YouTube view')
    await noYoutube(what)
    await page.locator('.ui-dialog:has(' + P + ') .ui-dialog-titlebar-close').click()
    await page.locator(P).waitFor({ state: 'hidden' })
  }

  // With the file picked: a hit's play opens the song at that time.
  await page.evaluate(l => window._mediaLinkPaths.playClickedMedia(l, { start: 3, end: 5 }, 'local'), link)
  await page.locator(P).locator('input[type=file]').setInputFiles(wav('moon river - practice.wav'))
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.link === l && document.body.classList.contains('local-media-mode'), link)
  await page.locator('#localMedia audio').evaluate(a => a.pause())
  await page.evaluate(l => window._mediaLinkPaths.playClickedMedia(l, { start: 3, end: 5 }, 'local'), link)
  await page.waitForFunction(() => Math.abs(document.querySelector('#localMedia audio').currentTime - 3) < 0.3)
  await noYoutube('a hit play with the file')
  assert.deepEqual(errors, [])
  await page.close()
}

// Settings > Tools > "Unavailable…" asks YouTube about videos. A local song is
// no video: it is not asked about and not listed (it must never be deleted
// as an unavailable video).
async function unavailableScan(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  const urls = []
  page.on('request', r => urls.push(r.url()))
  await page.evaluate(([l, n]) => {
    window.srts.push({ link: l, name: n, source: 'local' })
    window.__players = []
    if (window.YT) window.YT.Player = function (node, o) { window.__players.push(o && o.videoId) }
  }, ['local:' + STEM, NAME])
  await page.evaluate(() => window.openUnavailableVideosDialog())
  await page.locator('#unavailableVideosStatus').waitFor({ state: 'visible' })
  await page.waitForFunction(() => /No videos to scan|reachable|unavailable/i.test(document.querySelector('#unavailableVideosStatus').textContent))
  await page.waitForTimeout(500)
  assert.equal(urls.filter(u => /youtube\.com|ytimg|youtu\.be/.test(u) && /local|Moon/i.test(decodeURIComponent(u))).length, 0, 'no YouTube request for a local song')
  assert.deepEqual(await page.evaluate(() => window.__players), [], 'no YouTube player for a local song')
  assert.equal(await page.locator('#unavailableVideosList', { hasText: /Moon River|local:/ }).count(), 0, 'the local song is not listed')
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await run(browser, 1280, 720, false)
    await run(browser, 390, 844, true)
    await linkPaths(browser)
    await unavailableScan(browser)
    console.log('Local songs show in the Songs list, search and Add a new song')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
