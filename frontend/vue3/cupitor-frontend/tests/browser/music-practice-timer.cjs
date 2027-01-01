// Practice timer. The top bar has a ⏱ button. Given the button is pressed, when minutes are typed and
// Start is pressed, then the button counts down. Hide time takes the time off the button while the
// timer keeps running. After a reload a popup asks whether to continue or stop. When the time runs
// out a popup says so, also with the time hidden.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveMusicApp } = require('./music-page.cjs')

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/moon-river-eighths.musicxml'), 'utf8')
const shots = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null
if (shots) fs.mkdirSync(shots, { recursive: true })
const KEY = 'cupitor:music:practiceTimer'

async function verify(browser, mobile) {
  const ctx = await browser.newContext({ viewport: mobile ? { width: 430, height: 900 } : { width: 1400, height: 1000 }, isMobile: mobile, hasTouch: mobile })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(15000); await page.route('**/*', serveMusicApp(xml))
  const who = mobile ? 'Phone' : 'Desktop'
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${who.toLowerCase()}-${name}.png`) }) }
  const open = async () => { await page.goto('http://127.0.0.1:3000/music.html'); await page.locator('#topBar #tbTimer').waitFor() }
  const press = (sel) => mobile ? page.locator(sel).tap() : page.locator(sel).click()
  const onButton = () => page.locator('#tbTimer .tb-timer-left').textContent()
  const saved = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY)
  const inWindow = async (sel) => {
    const b = await page.locator(sel).boundingBox(), v = page.viewportSize()
    assert(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width + 0.5 && b.y + b.height <= v.height + 0.5, `${sel} is inside the window ${JSON.stringify(b)}`)
  }
  try {
    await open()
    await shot('timer-before')
    assert.equal(await page.locator('#timerPanel').isVisible(), false)

    // Set the time and start.
    await press('#tbTimer')
    await page.locator('#timerPanel').waitFor({ state: 'visible' }); await inWindow('#timerPanel')
    assert.equal(await page.locator('#timerMinutes').inputValue(), '30')
    await shot('timer-set')
    await page.locator('#timerMinutes').fill('5'); await press('#timerStart')
    assert.equal(await page.locator('#timerPanel').isVisible(), false)
    assert.match(await onButton(), /^(5:00|4:5\d)$/)
    await page.waitForFunction(() => /^4:5[0-8]$/.test(document.querySelector('#tbTimer .tb-timer-left').textContent))
    await inWindow('#tbTimer')
    await shot('timer-running')

    // Hide the time: the timer keeps running.
    await press('#tbTimer'); await press('#timerHide')
    assert.equal(await page.locator('#tbTimer .tb-timer-left').isVisible(), false)
    assert.equal(await page.locator('#timerHide').textContent(), 'Show time')
    assert.match(await page.locator('#timerPanelLeft').textContent(), /^4:\d\d left$/)
    await shot('timer-hidden')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#timerPanel').isVisible(), false)
    assert.equal((await saved()).hidden, true)

    // A reload asks whether to continue; Stop ends it.
    await open()
    await page.locator('#timerResume').waitFor({ state: 'visible' })
    assert.match(await page.locator('#timerResumeText').textContent(), /still running: 4:\d\d left of 5 minutes/)
    await shot('timer-reload-question')
    await press('#timerResumeStop')
    assert.equal(await page.locator('#timerResume').count(), 0)
    assert.equal((await saved()).endAt, null)

    // A timer with three seconds left and its time hidden: Continue, then the popup at 0.
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ minutes: 5, endAt: Date.now() + 3000, hidden: true })), KEY)
    await open()
    await press('#timerResumeContinue')
    assert.equal(await page.locator('#tbTimer .tb-timer-left').isVisible(), false, 'the time stays hidden')
    await page.locator('#timerDone').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#timerDoneText').textContent(), 'Your 5 minutes of practice are done.')
    await inWindow('#timerDone .timer-popup-box')
    await shot('timer-done')
    await press('#timerDoneOk')
    assert.equal(await page.locator('#timerDone').count(), 0)
    assert.equal((await saved()).endAt, null)

    // With a piece open the popup still shows over the sheet.
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ minutes: 1, endAt: Date.now() + 2500, hidden: false })), KEY)
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#timerResume').waitFor({ state: 'visible' }); await press('#timerResumeContinue')
    await page.locator('#osmdPreview svg').first().waitFor()
    await page.locator('#timerDone').waitFor({ state: 'visible' })
    const top = await page.evaluate(() => { const b = document.querySelector('#timerDoneOk').getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).id })
    assert.equal(top, 'timerDoneOk', 'nothing covers the popup while a piece is open')
    await shot('timer-done-over-piece')
    await press('#timerDoneOk')

    // With a piece open a phone has the timer button in the piece header, where the top bar is covered.
    assert.equal(await page.locator('#pieceHeader #pieceTimerBtn').isVisible(), mobile, 'the piece header has the button on a phone only')
    if (mobile) {
      await press('#pieceTimerBtn')
      await page.locator('#timerPanel').waitFor({ state: 'visible' }); await inWindow('#timerPanel')
      const covered = await page.evaluate(() => { const b = document.querySelector('#timerStart').getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).id })
      assert.equal(covered, 'timerStart', 'the panel is above the open piece')
      await page.locator('#timerMinutes').fill('3'); await press('#timerStart')
      assert.match(await page.locator('#pieceTimerBtn .tb-timer-left').textContent(), /^(3:00|2:5\d)$/)
      await shot('timer-piece-header')
      await press('#pieceTimerBtn'); await press('#timerHide')
      assert.equal(await page.locator('#pieceTimerBtn .tb-timer-left').isVisible(), false)
      await press('#timerStop')
      assert.equal((await saved()).endAt, null)
    }

    // Closing a piece while a timer runs asks whether to continue; Space on the popup does not play the piece.
    await press('#previewCloseBtn')
    assert.equal(await page.locator('#timerResume').count(), 0, 'nothing is asked when no timer runs')
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ minutes: 5, endAt: Date.now() + 200000, hidden: false })), KEY)
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#timerResume').waitFor({ state: 'visible' }); await press('#timerResumeContinue')
    await page.locator('#osmdPreview svg').first().waitFor()
    await press('#previewCloseBtn')
    await page.locator('#timerResume').waitFor({ state: 'visible' })
    if (!mobile) {
      await page.keyboard.press('Space')
      assert.equal(await page.locator('#timerResume').count(), 0, 'Space presses Continue')
      assert.notEqual((await saved()).endAt, null)
    } else {
      await press('#timerResumeStop')
      assert.equal((await saved()).endAt, null)
    }

    // "Start when a piece opens": off, a piece opens with no timer. On, it starts 30 minutes.
    await page.evaluate(k => localStorage.removeItem(k), KEY)
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    assert.equal((await saved()), null, 'no timer starts while the switch is off')
    const timerBtn = mobile ? '#pieceTimerBtn' : '#tbTimer'
    await press('#previewCloseBtn')
    await press('#tbTimer'); await page.locator('#timerAuto').check(); await inWindow('#timerPanel')
    await shot('timer-auto-switch')
    await page.keyboard.press('Escape')
    assert.equal((await saved()).auto, true)
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await page.waitForFunction(sel => /^(30:00|29:5\d)$/.test(document.querySelector(sel + ' .tb-timer-left').textContent), timerBtn)
    assert.equal((await saved()).minutes, 30)
    await shot('timer-auto-started')

    // Time up: the popup offers to continue, and the minutes can be changed.
    await page.evaluate(k => localStorage.setItem(k, JSON.stringify({ minutes: 30, endAt: Date.now() + 2500, hidden: false, auto: true })), KEY)
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#timerResume').waitFor({ state: 'visible' }); await press('#timerResumeContinue')
    await page.locator('#timerDone').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#timerDoneMinutes').inputValue(), '30')
    await inWindow('#timerDone .timer-popup-box')
    await page.locator('#timerDoneMinutes').fill('10')
    await shot('timer-continue-question')
    await press('#timerDoneContinue')
    assert.equal(await page.locator('#timerDone').count(), 0)
    await page.waitForFunction(sel => /^(10:00|9:5\d)$/.test(document.querySelector(sel + ' .tb-timer-left').textContent), timerBtn)
    assert.equal((await saved()).minutes, 10)
    assert.deepEqual(errors, [])
    console.log(`${who}: practice timer passed (start when a piece opens, continue when the time is up, set and start, hide, reload question, stop, popup at 0, popup over an open piece, ${mobile ? 'button in the piece header, ' : ''}question on closing a piece)`)
  } finally { await ctx.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try { await verify(browser, false); await verify(browser, true) } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
