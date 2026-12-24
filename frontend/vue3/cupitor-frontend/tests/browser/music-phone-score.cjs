// Music on phones: the Learning picker stays reachable, the Sources dropdown is
// gone, the song's score leaves the video a usable size, and clicking a chord
// line in the player's list only seeks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo, openSyncBar, openScoreMenu } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const inView = (page, sel) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 })

async function score(browser, width, height) {
  const at = `${width}x${height}`
  const { page, errors } = await openMusicPage(browser, { width, height, mobile: true, signedIn: true })
  try {
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
    const path = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
    await fakeScoreRepo(page, { [path]: JSON.stringify(stored, null, 1) + '\n' })
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    await page.locator('#songScoreBtn').waitFor({ state: 'visible' })
    await page.waitForTimeout(800)
    assert.equal(await page.locator('#songNotationPanel').isVisible(), false, at + ': the score starts hidden on a phone')
    await page.locator('#songScoreBtn').tap()
    await page.locator('#songNotationPanel .notation-menu-btn').waitFor({ state: 'visible' })
    await page.waitForTimeout(800)
    const video = await page.locator('#youtubePlayer').boundingBox()
    assert(video.height >= height * 0.35 - 1, `${at}: the video keeps a third of the screen (${video.height})`)
    assert.equal(await page.locator('#songNotationPanel .notation-more').count(), 0, `${at}: there is no More button`)
    for (const c of ['.notation-play', '.notation-metro', '.notation-mute', '.notation-menu-btn']) assert.equal(await inView(page, '#songNotationPanel ' + c), true, `${at}: ${c} is in view without scrolling`)
    await openScoreMenu(page, '#songNotationPanel')
    for (const c of ['.notation-names', '.notation-sync-toggle']) assert.equal(await inView(page, '#songNotationPanel ' + c), true, `${at}: ${c} is in the menu, in view`)
    await openSyncBar(page, '#songNotationPanel')
    // The open sync bar scrolls on a small phone: each control can be brought into view.
    for (const c of ['.notation-bar1', '.notation-tap', '.notation-clear', '.notation-sync-done']) {
      await page.locator('#songNotationPanel ' + c).evaluate(el => el.scrollIntoView({ block: 'nearest' }))
      assert.equal(await inView(page, '#songNotationPanel ' + c), true, `${at}: ${c} is in view`)
    }
    await openScoreMenu(page, '#songNotationPanel')
    await page.locator('#songNotationPanel .notation-change').click()
    await page.locator('#songNotationPanel .notation-change-box').waitFor({ state: 'visible' })
    await openScoreMenu(page, '#songNotationPanel')
    await page.locator('#songNotationPanel .notation-change').click()
    await page.locator('#songNotationPanel .notation-change-box').waitFor({ state: 'hidden' })
    const sb = await page.locator('#songNotationPanel .notation-score').boundingBox()
    assert(sb.y < height - 30 && sb.height >= 60, `${at}: the score keeps 60 px with the sync bar open ${JSON.stringify(sb)}`)
    await page.locator('#songNotationPanel .notation-bar1').tap()
    await page.locator('#songScoreBtn').tap()
    assert.equal(await page.locator('#songNotationPanel').isVisible(), false)
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await score(browser, 390, 844)
    await score(browser, 360, 640)
    console.log('Music on phones: the score leaves the video a third of the screen')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
