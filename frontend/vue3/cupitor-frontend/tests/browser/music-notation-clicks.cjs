// A real mouse click on a notation button works the first time, even after the
// study controls have faded from idleness (the click used to be swallowed as
// the tap that wakes the controls).
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice } = require('./music-page.cjs')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
    await openMusicClipPractice(page)
    await page.locator('#practiceMode .practice-notation .notation-play').waitFor()
    await page.evaluate(() => {
      window.__clicks = {}
      document.addEventListener('click', e => { const b = e.target.closest('.practice-notation button'); if (b) { const k = b.classList[0]; window.__clicks[k] = (window.__clicks[k] || 0) + 1 } }, true)
    })
    await page.waitForFunction(() => document.body.classList.contains('study-controls-hidden'), null, { timeout: 8000 })
    await page.locator('#practiceMode .practice-notation .notation-menu-btn').click()
    assert.equal(await page.locator('#practiceMode .practice-notation .notation-menu-list').isVisible(), true, 'the ⋯ menu opens on the first press after the idle fade')
    for (const cls of ['notation-sync-toggle', 'notation-tap', 'notation-clear']) {
      await page.locator('#practiceMode .practice-notation .' + cls).click()
      assert.equal(await page.evaluate(c => window.__clicks[c] || 0, cls), 1, cls + ' gets its click on the first press after the idle fade')
    }
    assert.equal(await page.evaluate(() => document.body.classList.contains('study-controls-hidden')), true, 'pressing a notation button leaves the faded controls alone')
    assert.deepEqual(errors, [])
    console.log('Notation buttons answer the first real click after the idle fade')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
