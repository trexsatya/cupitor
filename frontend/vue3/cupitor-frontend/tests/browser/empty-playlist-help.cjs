// An empty playlist says, step by step, how to fill it from search results,
// and its button starts recording into it and gets out of the way of the
// results. While recording, the playlist says what to press.
// Run with: node tests/browser/empty-playlist-help.cjs (optional: SCREENSHOT_DIR)
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')
const shots = process.env.SCREENSHOT_DIR || 'test-results'

async function check(browser, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 850 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.addInitScript(() => {
      window.dontConfirmOnRefresh = true
      localStorage.setItem('cupitor:account', JSON.stringify({ login: 'alice', repo: 'cupitor-data', branch: 'main', other: null }))
    })
    await page.route('**/*', serveFixtures)
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    await page.evaluate(() => {
      window._recordings = window._recordings || {}
      window._recordings['Empty one'] = { items: [], createdAt: Date.now() }
      window._recording.currentName = 'Empty one'
      window.openRecordingReviewDialog()
    })
    const dialog = page.locator('#recordingReviewDialog')
    const help = dialog.locator('.rec-empty-help')
    await help.waitFor()
    assert.match(await help.innerText(), /No cards yet\. To add video clips from your searches:/)
    assert.match(await help.innerText(), /Search for a word\./)
    assert.match(await help.innerText(), /In the results, press ● next to each clip you want\. It is added here\./)
    assert.match(await help.innerText(), /The same ● Record button is in Settings → Tools \(on a phone: Tools → Settings → Tools\)/)
    fs.mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: path.join(shots, `empty-playlist-help-${mobile ? 'phone' : 'desktop'}.png`) })

    await help.getByRole('button', { name: '● Record clips into this playlist' }).click()
    assert.equal(await page.evaluate(() => window._recording.state), 'recording')
    assert.equal(await page.evaluate(() => window._recording.currentName), 'Empty one')
    await dialog.waitFor({ state: 'hidden' })

    await page.evaluate(() => window.openRecordingReviewDialog())
    assert.match(await dialog.locator('.rec-empty-help').innerText(),
      /Recording into this playlist\. Search for a word, then press ● next to a result to add that clip here\./)
    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Phone' : 'Desktop'}: an empty playlist explains how to fill it, and its Record button starts recording into it`)
  } finally {
    await page.close()
  }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    await check(browser, false)
    await check(browser, true)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
