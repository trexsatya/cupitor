// Add song: a button in the main header (music only), Settings closes when a
// song is added from it, and the player shows the song's title, not its id.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage } = require('./music-page.cjs')
const { serveFixtures } = require('./language-dialogs.cjs')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
    await page.route('https://www.youtube.com/oembed**', route => route.fulfill({ json: { title: 'Blue Bossa', author_name: 'Kenny Dorham' } }))
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=newSong0001' })
    assert.equal(await page.locator('#headerPlaylistsBtn').isVisible(), true, 'the header shows Playlists')
    const add = page.locator('#headerAddSongBtn')
    assert.equal(await add.isVisible(), true, 'the header shows Songs next to Playlists')
    const [p, a] = await Promise.all([page.locator('#headerPlaylistsBtn').boundingBox(), add.boundingBox()])
    assert(Math.abs(p.y - a.y) < 20 && a.x > p.x, 'Songs sits beside Playlists')

    // From Settings: it closes, and the player is titled by the song.
    await page.locator('#toggleSettingsPanelBtn').click()
    const settings = page.locator('.ui-dialog', { has: page.locator('#settingsPanel') })
    await settings.waitFor({ state: 'visible' })
    await page.locator('#addSongBtn').scrollIntoViewIfNeeded().catch(() => {})
    if (!await page.locator('#addSongBtn').isVisible()) await settings.getByText('Tools', { exact: true }).first().click()
    await page.locator('#addSongBtn').click()
    await page.locator('#songsAddNew').click()
    await page.locator('#songsAddYoutube').click()
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    assert.equal(await settings.isVisible(), false, 'Settings closes when a song is added')
    await page.waitForFunction(() => document.getElementById('youtubeMediaName').textContent === 'Blue Bossa')

    // From the header: leave the player, then add another.
    await page.locator('#youtubeClosePlayer').click()
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=newSong0002' })
    await add.click()
    await page.locator('#songsAddNew').click()
    await page.locator('#songsAddYoutube').click()
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode') && window.mediaBeingPlayed?.link === 'newSong0002')
    await page.waitForFunction(() => document.getElementById('youtubeMediaName').textContent === 'Blue Bossa')

    // Other subjects do not get the button.
    const swedish = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await swedish.route('**/*', serveFixtures)
    await swedish.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    assert.equal(await swedish.locator('#headerAddSongBtn').isVisible(), false, 'Swedish has no Add song button')
    assert.equal(await swedish.locator('#headerPlaylistsBtn').isVisible(), true)
    assert.deepEqual(errors, [])
    console.log('Add song is in the header, closes Settings and titles the player')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
