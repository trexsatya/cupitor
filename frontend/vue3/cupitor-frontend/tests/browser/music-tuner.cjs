// Tuner. The top bar has a ♭♯ button. Given the button is pressed, when a note sounds at the
// microphone, then the panel shows the note's name, how many cents it is off, and its frequency. The
// microphone is open only while the panel is. On a phone the piece header has the button too.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveMusicApp } = require('./music-page.cjs')

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/moon-river-eighths.musicxml'), 'utf8')
const shots = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null
if (shots) fs.mkdirSync(shots, { recursive: true })

async function verify(browser, mobile) {
  const ctx = await browser.newContext({ viewport: mobile ? { width: 430, height: 900 } : { width: 1400, height: 1000 }, isMobile: mobile, hasTouch: mobile })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(15000); await page.route('**/*', serveMusicApp(xml))
  // The microphone: a real sound wave made in the page, at the pitch the test sets.
  await page.addInitScript(() => {
    window.__mic = { hz: 440, open: 0 }
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(), osc = ctx.createOscillator(), out = ctx.createMediaStreamDestination()
      osc.type = 'sawtooth'; osc.frequency.value = window.__mic.hz; osc.connect(out); osc.start()
      window.__mic.set = (hz) => { osc.frequency.value = hz }
      window.__mic.open++
      out.stream.getTracks().forEach((t) => { const stop = t.stop.bind(t); t.stop = () => { window.__mic.open--; osc.stop(); stop() } })
      return out.stream
    }
  })
  const who = mobile ? 'Phone' : 'Desktop'
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${who.toLowerCase()}-${name}.png`) }) }
  const press = (sel) => mobile ? page.locator(sel).tap() : page.locator(sel).click()
  const text = (sel) => page.locator(sel).textContent()
  const shows = (note, cents) => page.waitForFunction(([n, c]) => document.getElementById('tunerNote').textContent === n && c.test(document.getElementById('tunerCents').textContent), [note, cents])
  const inWindow = async (sel) => {
    const b = await page.locator(sel).boundingBox(), v = page.viewportSize()
    assert(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width + 0.5 && b.y + b.height <= v.height + 0.5, `${sel} is inside the window ${JSON.stringify(b)}`)
  }
  try {
    await page.goto('http://127.0.0.1:3000/music.html'); await page.locator('#topBar #tbTuner').waitFor()
    await inWindow('#tbTuner')
    assert.equal(await page.locator('#tunerPanel').isVisible(), false)
    assert.equal(await page.evaluate(() => window.__mic.open), 0, 'the microphone is closed until the tuner is opened')

    await press('#tbTuner')
    await page.locator('#tunerPanel').waitFor({ state: 'visible' }); await inWindow('#tunerPanel')
    await shows('A4', /^in tune$/)
    assert.match(await text('#tunerHz'), /^4(39\.[5-9]|40\.[0-5]) Hz$/)
    await shot('tuner-in-tune')

    // A guitar's low E, 20 cents flat.
    await page.evaluate(() => window.__mic.set(82.41 * Math.pow(2, -20 / 1200)))
    await shows('E2', /^(19|20|21) cents flat$/)
    assert.equal(await page.locator('#tunerPanel.tuner-in-tune').count(), 0)
    // The needle stands left of the middle by the cents: 50% is in tune, 0% is 50 cents flat.
    const needle = await page.locator('#tunerPanel .tuner-needle').evaluate(el => parseFloat(el.style.left))
    assert(needle >= 29 && needle <= 31, `needle at ${needle}%`)
    await page.waitForTimeout(200)   // the needle's own short glide
    await shot('tuner-flat')
    await page.evaluate(() => window.__mic.set(329.63 * Math.pow(2, 15 / 1200)))
    await shows('E4', /^(14|15|16) cents sharp$/)

    // Another pitch for A4 moves what counts as in tune, and is kept.
    await page.evaluate(() => window.__mic.set(432))
    await shows('A4', /^3[123] cents flat$/)
    await page.locator('#tunerA4').fill('432'); await page.locator('#tunerA4').press('Enter')
    await shows('A4', /^in tune$/)

    // Escape closes the panel and the microphone; the setting survives a reload.
    await page.locator('#tunerA4').press('Escape')
    await page.locator('#tunerPanel').waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => window.__mic.open), 0, 'the microphone closes with the panel')
    await page.reload(); await page.locator('#topBar #tbTuner').waitFor()
    await press('#tbTuner')
    assert.equal(await page.locator('#tunerA4').inputValue(), '432')
    await press('#tbTuner')
    await page.locator('#tunerPanel').waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => window.__mic.open), 0)

    if (mobile) {
      // With a piece open the top bar is out of reach on a phone: the piece header has the button.
      await page.locator('#pieceList .lib-open').first().evaluate(el => el.click())
      await page.locator('#pieceTunerBtn').waitFor({ state: 'visible' })
      await press('#pieceTunerBtn')
      await page.locator('#tunerPanel').waitFor({ state: 'visible' }); await inWindow('#tunerPanel')
      await shows('A4', /^3[123] cents sharp$/)   // the microphone sounds 440 Hz, and A4 is set to 432
      await shot('tuner-in-piece')
      await press('#pieceTunerBtn')
      await page.locator('#tunerPanel').waitFor({ state: 'hidden' })
    }
    assert.deepEqual(errors, [])
    console.log(`${who}: tuner passed (note, cents flat and sharp, frequency, A4 setting kept, microphone only while open${mobile ? ', button in the piece header' : ''})`)
  } finally { await ctx.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try { await verify(browser, false); await verify(browser, true) } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
