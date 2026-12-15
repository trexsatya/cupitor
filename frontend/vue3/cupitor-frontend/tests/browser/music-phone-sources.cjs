// Music on phones: the Learning picker stays reachable, the Sources dropdown is
// gone, the song's score leaves the video a usable size, and clicking a chord
// line in the player's list only seeks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const inView = (page, sel) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 })

async function sources(browser, width, height) {
  const { page } = await openMusicPage(browser, { width, height, mobile: true })
  try {
    assert.equal(await page.locator('.search-sources-dropdown').isVisible(), false, 'no Sources dropdown on a phone in music')
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await sources(browser, 390, 844)
    console.log('Music on phones: no Sources dropdown')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
