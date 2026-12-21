const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

// Given a Practice session with a 1-minute timeout, when the timer is paused
// and time passes with taps on the card, then the time left does not change
// and no timeout prompt appears. When it is resumed, then the time counts again
// and the prompt appears when it runs out.
async function check(browser, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 844 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    // A paused clock moves only by runFor, so the 1 s ticker text is exact.
    await page.clock.install()
    await page.clock.pauseAt(Date.now() + 1000)
    await page.evaluate(() => {
      window._appSettings.studySessionTimeoutMinutes = 1
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak() {}, cancel() {}, getVoices() { return [] } } })
      window.openPracticeMode({ queue: [{ manual: true, id: 'pause-one', source: 'hej', target: 'hello' }], temporary: true })
    })
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    const popup = page.getByRole('alertdialog', { name: 'Practice session timed out' })
    const timer = page.locator('#practiceMode .practice-info-timeout')
    const button = page.locator('#practiceMode .practice-pause-btn')
    const chip = page.locator('#practiceMode .practice-topbar .practice-paused-chip')
    const tap = () => page.evaluate(() => document.querySelector('#practiceMode').dispatchEvent(new Event('pointerdown', { bubbles: true })))
    // Runs the clock in 10 s steps, each with a tap on the card.
    const pass = async seconds => { for (let i = 0; i < seconds / 10; i++) { await page.clock.runFor(10000); await tap() } }

    await page.locator('#practiceMode .practice-info').click()
    assert.equal(await button.isVisible(), true)
    assert.equal(await button.textContent(), 'Pause')
    assert.equal(await button.getAttribute('aria-pressed'), 'false')
    assert.equal(await button.getAttribute('title'), 'Pause the session timer')
    assert.equal(await chip.isHidden(), true)
    await pass(20)
    assert.equal(await timer.textContent(), 'Session time left: 0:40')
    if (process.env.PAUSE_SHOTS) await page.screenshot({ path: `${process.env.PAUSE_SHOTS}/info-${mobile ? 390 : 1280}.png` })

    await button.click()
    assert.equal(await button.textContent(), 'Resume')
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await button.getAttribute('title'), 'Resume the session timer')
    assert.equal(await chip.isVisible(), true)
    assert.equal(await timer.textContent(), 'Session time left: 0:40 (paused)')
    await pass(120)
    assert.equal(await timer.textContent(), 'Session time left: 0:40 (paused)')
    assert.equal(await popup.count(), 0, 'no prompt while paused')
    if (process.env.PAUSE_SHOTS) await page.screenshot({ path: `${process.env.PAUSE_SHOTS}/paused-${mobile ? 390 : 1280}.png` })

    await button.click()
    assert.equal(await button.textContent(), 'Pause')
    assert.equal(await chip.isHidden(), true)
    await pass(20)
    assert.equal(await timer.textContent(), 'Session time left: 0:20')

    // The chip resumes it, even with the info panel closed.
    await button.click()
    await page.locator('#practiceMode .practice-info').click()
    assert.equal(await page.locator('#practiceMode .practice-info-panel').isHidden(), true)
    assert.equal(await chip.isVisible(), true)
    // No top-bar button is pushed out of view or covered by the chip, even
    // with the Player button showing and a 3-digit item count.
    await page.evaluate(() => {
      document.querySelector('#practiceMode .practice-player-btn').style.display = 'inline-flex'
      document.querySelector('#practiceMode .practice-count').textContent = '1/120'
    })
    for (const w of mobile ? [320, 362, 390, 481, 600, 999] : [1000, 1280]) {
      await page.setViewportSize({ width: w, height: 844 })
      const box = async sel => page.locator(sel).boundingBox()
      const close = await box('#practiceMode .practice-close'), c = await box('#practiceMode .practice-paused-chip')
      assert.ok(close && close.x >= 0 && close.x + close.width <= w, `close inside ${w}px`)
      assert.ok(c.x + c.width <= close.x || close.x + close.width <= c.x || c.y + c.height <= close.y || close.y + close.height <= c.y, 'chip does not cover close')
      const topbar = await box('#practiceMode .practice-topbar')
      assert.ok(close.y + close.height <= topbar.y + 40, `top bar stays one row at ${w}px`)
      // Below 362 px the Player button wraps even when not paused.
      if (w >= 362) {
        const player = await box('#practiceMode .practice-player-btn')
        assert.ok(Math.abs(player.y - close.y) < 10, `Player stays on the top row at ${w}px`)
      }
      if (process.env.PAUSE_SHOTS && mobile) await page.screenshot({ path: `${process.env.PAUSE_SHOTS}/paused-${w}.png` })
    }
    await page.setViewportSize({ width: mobile ? 390 : 1280, height: 844 })
    await pass(60)
    assert.equal(await popup.count(), 0)
    await chip.click()
    assert.equal(await chip.isHidden(), true)
    await pass(10)
    assert.equal(await popup.count(), 0)
    await pass(11)
    await popup.waitFor({ state: 'visible' })
    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Mobile' : 'Desktop'} Practice timer pause and resume`)
  } finally { await page.close() }
}

;(async () => {
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote'] })
  try { for (const mobile of [false, true]) await check(browser, mobile) }
  finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
