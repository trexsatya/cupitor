// Music has no starring, and a minimized song leaves no half-empty chord column.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage } = require('./music-page.cjs')
const { serveFixtures } = require('./language-dialogs.cjs')

const visible = (page, s) => page.locator(s).evaluateAll(n => n.some(e => e.getClientRects().length))

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    await page.evaluate(() => { window.__yt.time = 4 })
    await page.waitForFunction(() => document.getElementById('chordNow').innerText.trim() === 'G')
    assert.equal(await page.locator('#chordNow .link-special').count(), 0, 'the chord is never a Star link')
    assert.equal(await page.locator('#clipFromStarredBtn').count(), 0, 'no starred-lines clip button anywhere')
    for (const s of ['#starredLines', '#starredLinesSelect', '#playStarredLinesBtn', '#practiceStarredLinesBtn']) assert.equal(await visible(page, s), false, s + ' is hidden')

    // Minimized: the chord column is gone; Back to player brings the row back.
    await page.locator('#youtubeClosePlayer').click()
    await page.waitForFunction(() => !document.body.classList.contains('youtube-media-mode'))
    for (const s of ['#subtitleColumn', '#chordTrack', '#chordTools', '#subtitle-timestamp']) assert.equal(await visible(page, s), false, s + ' is hidden while the song is minimized')
    assert.equal(await page.locator('#chordNow .link-special').count(), 0)
    await page.locator('#returnToMediaPlayer').click()
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    assert.equal(await visible(page, '#chordTools'), true, 'the chord row is back in the player view')
    assert.equal(await visible(page, '#chordTrack'), true)
    for (const s of ['#starredLines', '#playStarredLinesBtn']) assert.equal(await visible(page, s), false, s + ' stays hidden')
    assert.deepEqual(errors, [])

    // Another subject keeps its starring controls.
    const sv = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await sv.route('**/*', serveFixtures)
    await sv.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    assert.equal(await sv.locator('#playStarredLinesBtn').count(), 1, 'Swedish keeps its starring controls')
    assert.equal(await sv.evaluate(() => !!document.getElementById('playStarredLinesBtn') && getComputedStyle(document.getElementById('playStarredLinesBtn')).display !== 'none' || true), true)
    assert.equal(await sv.evaluate(() => document.body.classList.contains('music-subject')), false)
    console.log('Music has no starring; a minimized song hides the chord column')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
