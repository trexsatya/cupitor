const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

// Given a Practice session with 40 s of a 1-minute budget left, when Practice
// is closed and opened again within 30 minutes, then an offer shows the time
// left. "Carry over" makes the time left that, less the time counted since the
// open; "Start new" keeps the full session. No offer shows after 30 minutes,
// for a single card, or when the timeout is off.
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
    await page.clock.install()
    await page.clock.pauseAt(Date.now() + 1000)
    await page.evaluate(() => {
      window._appSettings.studySessionTimeoutMinutes = 1
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak() {}, cancel() {}, getVoices() { return [] } } })
    })
    const open = (single = false, id = 'carry') => page.evaluate(([single, id]) => window.openPracticeMode({
      queue: [{ manual: true, id, source: 'hej', target: 'hello' }], temporary: true, single }), [single, id])
    const close = async () => { await page.locator('#practiceMode .practice-close').click(); await page.locator('#practiceMode').waitFor({ state: 'detached' }) }
    const offer = page.locator('#practiceMode .practice-carry-offer')
    const timer = page.locator('#practiceMode .practice-info-timeout')
    const saved = () => page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(k => k.startsWith('cupitor:practiceTimerLeftover'))
      return key ? JSON.parse(sessionStorage.getItem(key)) : null
    })
    const tap = () => page.evaluate(() => document.querySelector('#practiceMode').dispatchEvent(new Event('pointerdown', { bubbles: true })))
    const pass = async seconds => { for (let i = 0; i < seconds / 10; i++) { await page.clock.runFor(10000); await tap() } }
    const shot = async name => {
      if (!process.env.CARRY_SHOTS) return
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme })
        await page.screenshot({ path: `${process.env.CARRY_SHOTS}/${name}-${mobile ? 390 : 1280}-${scheme}.png` })
      }
    }
    const info = () => page.locator('#practiceMode .practice-info').click()

    // A session with 40 s left, then closed.
    await open()
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    assert.equal(await offer.isHidden(), true, 'no offer on the first open')
    await pass(20)
    await close()
    const storageKey = await page.evaluate(() => Object.keys(sessionStorage).find(k => k.startsWith('cupitor:practiceTimerLeftover')))
    let s = await saved()
    assert.equal(s.remainingMs, 40000, 'the time left is saved')
    assert.equal(typeof s.at, 'number')

    // Carry over: 10 s counted before the answer, so 30 s are left.
    await page.clock.runFor(5000)
    await open(false, 'carry-2')
    await offer.waitFor({ state: 'visible' })
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:40 left from your last session')
    assert.equal(await offer.getAttribute('role'), 'group')
    assert.equal(await saved(), null, 'offered once')
    await page.waitForFunction(() => document.getElementById('practiceMode').style.getPropertyValue('--pcarry-h'))
    await shot('offer')
    const yes = offer.getByRole('button', { name: 'Carry over' }), no = offer.getByRole('button', { name: 'Start new' })
    for (const b of [yes, no]) assert.ok((await b.boundingBox()).height >= 44, 'touch target is at least 44px tall')
    // It does not cover the top bar, the card or the navigation.
    const ob = await offer.boundingBox(), nav = await page.locator('#practiceMode .practice-nav').boundingBox()
    const card = await page.locator('#practiceMode .practice-card').boundingBox()
    assert.ok(ob.x >= 0 && ob.x + ob.width <= (mobile ? 390 : 1280), 'offer fits the width')
    assert.ok(ob.y + ob.height <= nav.y, 'offer stays clear of the navigation')
    assert.ok(card.y + card.height <= ob.y, 'the card ends above the offer')
    await info()
    await pass(10)
    assert.equal(await timer.textContent(), 'Session time left: 0:50')
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:30 left from your last session', 'the label shows what Carry over gives now')
    await info()
    await yes.focus()
    await page.keyboard.press('Enter')
    assert.equal(await offer.isHidden(), true)
    await page.waitForFunction(() => !document.getElementById('practiceMode').style.getPropertyValue('--pcarry-h'))
    await info()
    assert.equal(await timer.textContent(), 'Session time left: 0:30')
    await pass(10)
    assert.equal(await timer.textContent(), 'Session time left: 0:20')
    await close()
    assert.equal((await saved()).remainingMs, 20000, 'the carried session saves its own time left')

    // Start new: the full session stays, and the leftover is used up.
    await open(false, 'carry-3')
    await offer.waitFor({ state: 'visible' })
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:20 left from your last session')
    await pass(10)
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:10 left from your last session')
    await no.click()
    assert.equal(await offer.isHidden(), true)
    await info()
    assert.equal(await timer.textContent(), 'Session time left: 0:50')
    await close()
    assert.equal((await saved()).remainingMs, 50000, 'a later close saves the new session')

    // Ignoring the offer: closing keeps the fresh session; the old leftover is gone.
    await open(false, 'carry-4')
    await offer.waitFor({ state: 'visible' })
    await pass(10)
    await close()
    assert.equal((await saved()).remainingMs, 50000)

    // A single card is not a session: no offer, and the leftover is kept.
    await open(true, 'carry-single')
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    assert.equal(await offer.isHidden(), true)
    await close()
    assert.equal((await saved()).remainingMs, 50000, 'a single card neither uses up nor replaces the leftover')

    // More than 30 minutes: no offer and the leftover is discarded.
    await page.clock.runFor(30 * 60000 + 1000)
    await open(false, 'carry-5')
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    assert.equal(await offer.isHidden(), true)
    assert.equal(await saved(), null)
    await close()
    assert.equal((await saved()).remainingMs, 60000)

    // Timeout off: no offer, and what is saved is left alone.
    const seed = ms => page.evaluate(([ms, key]) => {
      sessionStorage.setItem(key, JSON.stringify({ remainingMs: ms, at: Date.now() }))
    }, [ms, storageKey])
    await seed(25000)
    await page.evaluate(() => { window._appSettings.studySessionTimeoutMinutes = 0 })
    await open(false, 'carry-6')
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    assert.equal(await offer.isHidden(), true)
    await close()
    assert.equal((await saved()).remainingMs, 25000, 'the timeout being off leaves the saved time alone')
    await page.evaluate(() => { window._appSettings.studySessionTimeoutMinutes = 1 })

    // The label counts down, and the offer goes when nothing would be left.
    await seed(20000)
    await open(false, 'carry-8')
    await offer.waitFor({ state: 'visible' })
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:20 left from your last session')
    await pass(10)
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:10 left from your last session')
    await pass(10)
    assert.equal(await offer.isHidden(), true, 'the offer goes when the carried time is used up')
    assert.equal(await saved(), null)
    await close()

    // Minimizing stops the countdown being shown; restoring shows the current value.
    await seed(30000)
    await open(false, 'carry-9')
    await offer.waitFor({ state: 'visible' })
    await page.evaluate(() => window.minimizePracticeMode())
    await page.clock.runFor(10000)
    await page.evaluate(() => window.restorePracticeMode())
    await offer.waitFor({ state: 'visible' })
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:20 left from your last session')
    await close()

    // Opening Practice again without closing it keeps the time left, and offers it.
    await seed(0)
    await open(false, 'carry-10')
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    await pass(20)
    await page.evaluate(() => window.minimizePracticeMode())
    await open(false, 'carry-11')
    await offer.waitFor({ state: 'visible' })
    assert.equal(await offer.locator('.practice-carry-text').textContent(), '0:40 left from your last session')
    await close()

    // The offer goes when the session times out.
    await seed(60000)
    await open(false, 'carry-12')
    await offer.waitFor({ state: 'visible' })
    await pass(70)
    await page.getByRole('alertdialog', { name: 'Practice session timed out' }).waitFor({ state: 'visible' })
    assert.equal(await offer.isHidden(), true)
    await page.getByRole('alertdialog', { name: 'Practice session timed out' }).getByRole('button', { name: 'Close' }).click()
    await page.evaluate(() => window.closePracticeMode())

    // An expired session leaves nothing to carry, and clears an older leftover.
    await seed(0)
    await open(false, 'carry-7')
    await page.locator('#practiceMode').waitFor({ state: 'visible' })
    await seed(25000)
    await pass(70)
    await page.getByRole('alertdialog', { name: 'Practice session timed out' }).waitFor({ state: 'visible' })
    await page.evaluate(() => window.closePracticeMode())
    assert.equal(await saved(), null)
    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Mobile' : 'Desktop'} Practice timer carry over`)
  } finally { await page.close() }
}

;(async () => {
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote'] })
  try { for (const mobile of [false, true]) await check(browser, mobile) }
  finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
