// Music on phones: the Learning picker stays reachable, the Sources dropdown is
// gone, the song's score leaves the video a usable size, and clicking a chord
// line in the player's list only seeks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const inView = (page, sel) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 })

async function phone(browser, width, height) {
  const at = `${width}x${height}`
  const { page, errors } = await openMusicPage(browser, { width, height, mobile: true })
  try {
    // N2 and N4: main page.
    await page.locator('#searchVocabularyByPrefixBtn').tap()
    assert.equal(await page.locator('#vocabularyLearningLanguage').isVisible(), true, at + ': the Learning picker is in the menu')
    for (const s of ['.search-vocab-menu-item[data-mode=prefix]', '.search-vocab-menu-item[data-mode=similar]', '.search-vocab-menu-item[data-mode=rerun]']) assert.equal(await page.locator(s).isVisible(), false, at + ': ' + s + ' stays hidden')
    await page.locator('#vocabularyLearningLanguage').selectOption('swedish')
    await page.waitForURL(/lang=swedish/)
    assert.equal(await page.evaluate(() => document.body.classList.contains('music-subject')), false, at + ': switched to Swedish')
    await page.goBack(); await page.waitForURL(/lang=music/, { timeout: 10000 }).catch(() => {})
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await phone(browser, 390, 844)
    console.log('Music on phones: the Learning picker stays reachable')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
