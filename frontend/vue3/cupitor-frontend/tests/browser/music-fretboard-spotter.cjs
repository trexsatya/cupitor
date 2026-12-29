// Fretboard voice commands with the user's own words: given a device that was not taught, the mic toggle uses
// the browser's speech recognition; when the words are recorded in Teach voice, then the toggle listens with
// the taught model, a word heard in several windows steps once, the recordings survive a reload, and Forget all goes back.
// The vendor scripts are small fakes: `listen` keeps the callback so the test can feed scores.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { serveMusicApp, openFbMenu } = require('./music-page.cjs')

const note = s => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + `<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
  + ['C', 'D', 'E', 'F'].map(note).join('') + `</measure><measure number="2">${['G', 'A', 'B', 'G'].map(note).join('')}</measure></part></score-partwise>`

const shot = process.env.SCREENSHOT_FILE ? path.resolve(process.env.SCREENSHOT_FILE) : null

const fakeTf = 'window.tf = {}'
const fakeSpeechCommands = `
window.__spot = { made: [], trained: 0, listener: null, labels: [] }
window.speechCommands = { create: () => ({
  ensureModelLoaded: async () => {},
  createTransfer(name) {
    let examples = [], trained = false
    const words = () => [...new Set(examples)].sort()
    const need = () => { if (!examples.length) throw new Error('No examples') }
    const t = {
      collectExample: async label => {
        if (window.__spot.silent) return new Promise(() => {})
        await new Promise(done => setTimeout(done, 5)); examples.push(label); trained = false
      },
      countExamples() { need(); return Object.fromEntries(words().map(w => [w, examples.filter(x => x === w).length])) },
      serializeExamples() { need(); return new TextEncoder().encode(JSON.stringify(examples)).buffer },
      loadExamples(buffer) { examples = examples.concat(JSON.parse(new TextDecoder().decode(buffer))) },
      clearExamples() { need(); examples = [] },
      train: async () => { trained = true; window.__spot.trained++ },
      wordLabels: words,
      listen: async callback => {
        if (!trained) throw new Error('listening with a model that is not trained')
        window.__spot.listener = callback; window.__spot.labels = words()
      },
      stopListening: async () => { window.__spot.listener = null }
    }
    window.__spot.made.push(name)
    return t
  }
}) }
`

function fakeBrowser() {
  window.__rec = []
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    constructor() { window.__rec.push(this) }
    start() {}
    abort() {}
    stop() {}
  }
  window.__micStops = 0
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    getUserMedia: async () => {
      if (window.__blocked) throw new DOMException('denied', 'NotAllowedError')
      return { getTracks: () => [{ stop: () => window.__micStops++ }] }
    }
  } })
  // One listening window of the taught model: `label` scores highest.
  window.__hit = label => window.__spot.listener({ scores: Float32Array.from(window.__spot.labels, w => w === label ? 0.95 : 0.01) })
}

async function ready(page) {
  await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
  // After a reload the sheet may open by itself.
  if (!(await page.locator('#toolDrawer').isVisible())) await page.locator('#toolsBtn').click()
  await page.locator('#fbTabBtn').click()
  await page.locator('#fbSrcFingering').click()
  await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
}

async function open(browser, init = fakeBrowser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage(); const errors = [], vendor = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000)
  await page.route('**/*', serveMusicApp(piece))
  await page.route('**/vendor/speech-commands/**', route => {
    const file = path.basename(new URL(route.request().url()).pathname)
    vendor.push(file)
    return route.fulfill({ body: file === 'tf.min.js' ? fakeTf : fakeSpeechCommands, contentType: 'application/javascript' })
  })
  await page.addInitScript(init)
  await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
  await ready(page)
  return { page, errors, vendor }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors, vendor } = await open(browser)
    const button = page.locator('#fbVoiceBtn'), status = page.locator('#fbVoiceStatus')
    const dialog = page.locator('#voiceTeach'), teachStatus = page.locator('#voiceTeachStatus')
    const step = async () => +(await page.locator('#fbStepLabel').textContent()).split(' ')[0]
    const pressed = () => button.getAttribute('aria-pressed')
    const count = label => dialog.locator(`[data-label="${label}"] .voice-teach-count`).textContent()
    const openTeach = async () => {
      // In the tool drawer the settings are always shown; elsewhere they are behind the ⚙ button.
      if (!(await page.locator('#fbTeachVoice').isVisible())) await openFbMenu(page, 'Settings')
      await page.locator('#fbTeachVoice').click()
      await dialog.waitFor({ state: 'visible' })
    }
    const record = async (name, label) => {
      await dialog.getByRole('button', { name: `Record ${name}`, exact: true }).click()
      assert.equal(await dialog.getByRole('button', { name: 'Record Next' }).isDisabled(), true, 'one recording at a time')
      await page.waitForFunction(text => document.getElementById('voiceTeachStatus').textContent === text, `${name} recorded.`)
      assert.equal(await count(label), '8 recorded')
    }

    // Given an untaught device, turning Voice on asks to teach first; yes opens Teach voice and leaves Voice off.
    let asked = ''
    page.once('dialog', d => { asked = d.message(); d.accept() })
    await button.click()
    await dialog.waitFor({ state: 'visible' })
    assert.match(asked, /Teach it now\?/)
    assert.equal(await pressed(), 'false')
    assert.equal(await page.evaluate(() => window.__rec.length), 0, 'nothing listens')
    await page.locator('#voiceTeachClose').click()

    // It asks once per visit. Then the toggle uses the browser's speech recognition and nothing is downloaded.
    page.once('dialog', d => { asked = 'asked again'; d.dismiss() })
    await button.click()
    assert.match(asked, /Teach it now\?/, 'no second question')
    page.removeAllListeners('dialog')
    assert.equal(await status.textContent(), '🎤 Listening…')
    assert.equal(await page.evaluate(() => window.__rec.length), 1)

    // Opening Teach voice turns listening off and still downloads nothing.
    await openTeach()
    assert.equal(await pressed(), 'false')
    assert.equal(await count('next'), '0 recorded')
    assert.match(await page.locator('#voiceTeachNeed').textContent(), /Still needed.*next, back, background/)
    assert.deepEqual(vendor, [], 'no vendor scripts before a recording')
    const box = await dialog.locator('.timer-popup-box').boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, `the dialog fits a phone ${JSON.stringify(box)}`)
    if (shot) await page.screenshot({ path: shot })

    // A blocked microphone says so.
    await page.evaluate(() => { window.__blocked = true })
    await dialog.getByRole('button', { name: 'Record Next' }).click()
    await page.waitForFunction(() => document.getElementById('voiceTeachStatus').textContent === 'Microphone access is blocked')
    assert.equal(await dialog.getByRole('button', { name: 'Record Next' }).isDisabled(), false)
    await page.evaluate(() => { window.__blocked = false })

    // Each prompt shows only as long as its recording takes, so every status text is noted as it is set.
    await page.evaluate(() => {
      window.__said = []
      new MutationObserver(records => records.forEach(r => r.addedNodes.forEach(n => window.__said.push(n.textContent))))
        .observe(document.getElementById('voiceTeachStatus'), { childList: true })
    })
    await dialog.getByRole('button', { name: 'Record Next' }).click()
    await page.waitForFunction(() => document.getElementById('voiceTeachStatus').textContent === 'Next recorded.')
    const said = await page.evaluate(() => window.__said)
    for (const n of [1, 8]) assert.ok(said.includes(`Say it now (${n} of 8)`), `asks for recording ${n}: ${said.join(' | ')}`)
    assert.equal(await count('next'), '8 recorded')
    await record('Back', 'back')
    await record('Background', '_background_noise_')
    assert.equal(await page.locator('#voiceTeachNeed').textContent(), 'Ready. Turn on 🎤 Voice to use your words.')
    assert.deepEqual(vendor, ['tf.min.js', 'speech-commands.min.js'], 'each script is added once')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await page.locator('#toolDrawer').isVisible(), true, 'Escape closes only the dialog')

    // Given a taught device, the toggle listens with the taught model.
    const listen = async () => {
      await button.click()
      await page.waitForFunction(() => window.__spot && window.__spot.listener)
      await page.waitForFunction(() => document.getElementById('fbVoiceStatus').textContent === '🎤 Listening for your words…')
    }
    // A word fills three listening windows in a row; the window after it is the room.
    const say = async label => {
      for (const heard of [label, label, label, '_background_noise_']) await page.evaluate(l => window.__hit(l), heard)
    }
    await listen()
    assert.equal(await page.evaluate(() => window.__rec.length), 1, 'no new speech recognition session')
    await say('next')
    assert.equal(await step(), 2)
    assert.equal(await status.textContent(), '🎤 Listening for your words… · heard: next')
    await say('next')
    assert.equal(await step(), 3)
    await say('back')
    assert.equal(await step(), 2)
    await button.click()
    assert.equal(await pressed(), 'false')
    assert.equal(await status.textContent(), '')
    await page.waitForFunction(() => window.__spot.listener === null)

    await listen()
    await page.locator('#toolDrawer .drawer-close').click()
    await page.waitForFunction(() => window.__spot.listener === null)
    assert.equal(await pressed(), 'false', 'closing the sheet turns listening off')

    // The recordings survive a reload, and nothing is downloaded until the mic is turned on.
    await page.reload()
    await ready(page)
    vendor.length = 0
    await openTeach()
    assert.equal(await count('next'), '8 recorded')
    assert.equal(await count('again'), '0 recorded')
    assert.deepEqual(vendor, [])
    await page.locator('#voiceTeachClose').click()
    await listen()
    assert.deepEqual(vendor, ['tf.min.js', 'speech-commands.min.js'])
    await say('next')
    assert.equal(await step(), 2)

    // A recording on a silent microphone gives up; the next time the mic is on, the model is trained again.
    await button.click()
    await openTeach()
    await page.evaluate(() => { window.__spot.silent = true })
    await dialog.getByRole('button', { name: 'Record Again' }).click()
    await page.waitForFunction(() => /did not finish/.test(document.getElementById('voiceTeachStatus').textContent), null, { timeout: 20000 })
    await page.evaluate(() => { window.__spot.silent = false })
    assert.equal(await count('again'), '0 recorded')
    await page.locator('#voiceTeachClose').click()
    const trainedBefore = await page.evaluate(() => window.__spot.trained)
    await listen()
    assert.equal(await page.evaluate(() => window.__spot.trained), trainedBefore + 1, 'trained again after the failed recording')
    await say('next')
    assert.equal(await step(), 3)
    await button.click()

    // A word added later is trained too.
    await openTeach()
    assert.equal(await dialog.locator('[data-label="first"]').count(), 0, 'no "first" to teach')
    await record('Number 5', 'digit5')
    await page.locator('#voiceTeachClose').click()
    await listen()
    assert.equal(await page.evaluate(() => window.__spot.trained), trainedBefore + 2)
    await say('digit5')
    await page.waitForFunction(() => /^5 \/ /.test(document.getElementById('fbStepLabel').textContent))
    assert.equal(await status.textContent(), '🎤 Listening for your words… · heard: step 5')

    // Save to file downloads the recordings; with none there is nothing to save.
    await openTeach()
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#voiceTeachSave').click()])
    assert.equal(download.suggestedFilename(), 'voice-recordings.bin')
    assert.ok(JSON.parse(require('fs').readFileSync(await download.path(), 'utf8')).includes('next'))

    // Forget all asks first; then the toggle uses speech recognition again, after a reload too.
    page.once('dialog', d => d.dismiss())
    await page.locator('#voiceTeachForget').click()
    assert.equal(await count('next'), '8 recorded')
    page.once('dialog', d => d.accept())
    await page.locator('#voiceTeachForget').click()
    await page.waitForFunction(() => document.getElementById('voiceTeachStatus').textContent === 'All recordings forgotten.')
    assert.equal(await count('next'), '0 recorded')
    await page.locator('#voiceTeachSave').click()
    await page.waitForFunction(() => document.getElementById('voiceTeachStatus').textContent === 'Nothing recorded yet.')
    await page.locator('#voiceTeachClose').click()
    await button.click()
    assert.equal(await status.textContent(), '🎤 Listening…')
    await page.reload()
    await ready(page)
    await openTeach()
    assert.equal(await count('next'), '0 recorded')
    assert.equal(await teachStatus.textContent(), '')
    assert.deepEqual(errors, [])
    await page.context().close()

    // Given no speech recognition, the toggle shows and opens Teach voice.
    const plain = await open(browser, `(${fakeBrowser})(); window.SpeechRecognition = window.webkitSpeechRecognition = undefined`)
    await plain.page.locator('#fbVoiceBtn').click()
    await plain.page.locator('#voiceTeach').waitFor({ state: 'visible' })
    assert.equal(await plain.page.locator('#fbVoiceBtn').getAttribute('aria-pressed'), 'false')
    assert.deepEqual(plain.errors, [])
    await plain.page.context().close()
    console.log('Fretboard voice learns the words on the device, listens for them and forgets them')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
