// Page start-up runs in named steps. A failing step is logged and named in a
// notice, and the other steps (including the media players) still run.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const jqueryUi = fs.readFileSync(path.join(__dirname, '../../public/vendor/jquery-ui.min.js'), 'utf8')

async function open(browser, { breakStep = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    // Given a start-up step that throws: the "player buttons and settings"
    // step calls .checkboxradio(), which this copy of jQuery UI lacks.
    if (breakStep && route.request().url().endsWith('/vendor/jquery-ui.min.js')) {
      return route.fulfill({ contentType: 'application/javascript', body: jqueryUi + '\njQuery.fn.checkboxradio = undefined;' })
    }
    return serveFixtures(route)
  })
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  return { page, errors }
}

const state = page => page.evaluate(() => ({
  notice: document.getElementById('startupFailureNotice')?.textContent || '',
  players: typeof window.audioPlayer?.setPlayerSize === 'function' && typeof window.videoPlayer?.setPlayerSize === 'function',
  languages: document.querySelectorAll('#searchLanguageSelect option').length,
  pickers: document.getElementById('addToVocabularyDialogSelect')?.classList.contains('select2-hidden-accessible'),
}))

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    {
      const { page, errors } = await open(browser)
      const s = await state(page)
      assert.equal(s.notice, '', 'a normal start shows no notice')
      assert.equal(s.players, true)
      assert.deepEqual(errors, [])
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'startup-normal.png') })
      await page.close()
    }
    {
      const { page, errors } = await open(browser, { breakStep: true })
      const s = await state(page)
      // Then the failure is named, nothing escapes as an uncaught error, and
      // the media players and later steps are still set up.
      assert.match(s.notice, /didn't start \(.*player buttons and settings.*\)/)
      assert.equal(s.players, true, 'players exist even though another step failed')
      assert.ok(s.languages > 0, 'the languages step still ran')
      assert.equal(s.pickers, true, 'the dialogs and pickers step still ran')
      assert.deepEqual(errors, [])
      const logged = await page.evaluate(() => (window.__logBuffer || []).some(e => /\[startup\] player buttons and settings failed/.test(e.msg)))
      assert.equal(logged, true, 'the failure is in Logs with the step name')
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'startup-failure-notice.png') })
      await page.locator('#startupFailureNotice .startup-failure-close').click()
      assert.equal(await page.locator('#startupFailureNotice').count(), 0, 'the notice can be dismissed')
      await page.close()
    }
    console.log('Start-up steps: failures are contained, logged and shown')
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exit(1) })
