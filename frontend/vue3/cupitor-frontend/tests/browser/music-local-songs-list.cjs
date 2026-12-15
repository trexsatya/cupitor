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

async function run(browser, width, height, mobile) {
  const { page, errors } = await openMusicPage(browser, { width, height, signedIn: true, mobile })
  const urls = []
  page.on('request', r => urls.push(r.url()))
  await page.route(/On(%20| )this(%20| )device/i, route => route.fulfill({ status: 404, body: '' }))
  await fakeScoreRepo(page)
  await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), ['local:' + STEM, NAME])
  const tag = `${width}: `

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

  assert.equal(urls.filter(u => /youtube\.com|ytimg|youtu\.be/.test(u) && /local/i.test(decodeURIComponent(u))).length, 0, 'no YouTube request for a local link')
  assert.deepEqual(errors, [])
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await run(browser, 1280, 720, false)
    await run(browser, 390, 844, true)
    console.log('Local songs show in the Songs list, search and Add a new song')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
