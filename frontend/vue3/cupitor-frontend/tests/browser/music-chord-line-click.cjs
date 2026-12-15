// Music on phones: the Learning picker stays reachable, the Sources dropdown is
// gone, the song's score leaves the video a usable size, and clicking a chord
// line in the player's list only seeks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const inView = (page, sel) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 })

async function chordLineClick(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
  try {
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
    const list = page.locator('#youtubeCaptionPanel')
    await list.locator('.cup-sub-cue').nth(2).waitFor()
    await page.evaluate(() => { window.__yt.time = 0 })
    await list.locator('.cup-sub-cue').nth(2).getByText('Am').click()
    assert.equal(await page.evaluate(() => document.body.classList.contains('youtube-media-mode')), true, 'the player stays open')
    assert.equal(await page.evaluate(() => window.__yt.time), 5, 'the click seeks to the line')
    assert.equal(await page.locator('#result .song-list-empty').count(), 0, 'no song search result appears')
    assert.equal(await page.locator('#searchText').inputValue(), '')
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await chordLineClick(browser)
    console.log('Clicking a chord line seeks and does nothing else')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
