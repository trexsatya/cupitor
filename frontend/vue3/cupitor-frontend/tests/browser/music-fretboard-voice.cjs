// Fretboard voice commands: given a piece is open on a phone's Fretboard sheet and the mic toggle is on,
// when a command word is heard, then the matching step button acts; other words do nothing. Listening ends
// when the sheet closes, the page is hidden or the practice time is up, the screen is kept awake while it listens, and a browser without speech recognition or a microphone shows no toggle.
// The recognition API is a fake that the test feeds with results.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { serveMusicApp } = require('./music-page.cjs')

const note = s => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + `<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
  + ['C', 'D', 'E', 'F'].map(note).join('') + `</measure><measure number="2">${['G', 'A', 'B', 'G'].map(note).join('')}</measure></part></score-partwise>`

const shot = process.env.SCREENSHOT_FILE ? path.resolve(process.env.SCREENSHOT_FILE) : null

function fakeRecognition() {
  window.__rec = []
  window.__locks = []
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
    const lock = { released: false, release: async () => { lock.released = true } }
    window.__locks.push(lock)
    return lock
  } } })
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    constructor() { this.live = false; window.__rec.push(this) }
    start() { this.live = true }
    abort() { this.live = false }
    stop() { this.live = false }
  }
  window.__say = text => {
    const result = Object.assign([{ transcript: text, confidence: 0.9 }], { isFinal: true })
    window.__rec.at(-1).onresult({ resultIndex: 0, results: [result] })
    // Each word is its own session, as a phone ends one after speech.
    window.__rec.at(-1).onend()
  }
  // A partial guess: the browser's reading of a phrase before it settles on one.
  window.__guess = text => {
    const result = Object.assign([{ transcript: text, confidence: 0.01 }], { isFinal: false })
    window.__rec.at(-1).onresult({ resultIndex: 0, results: [result] })
  }
}

// On top of the fake: phrases, on-device recognition, and a language pack whose install the test finishes.
function modernRecognition() {
  const R = window.SpeechRecognition
  R.prototype.phrases = null
  R.prototype.processLocally = false
  window.SpeechRecognitionPhrase = class { constructor(phrase, boost) { this.phrase = phrase; this.boost = boost } }
  R.available = async () => 'downloadable'
  R.install = () => new Promise(done => { window.__installed = () => done(true) })
}

async function open(browser, init, query = '') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000); await page.route('**/*', serveMusicApp(piece))
  await page.addInitScript(init)
  await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths' + query)
  await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
  await page.locator('#toolsBtn').click()
  await page.locator('#fbTabBtn').click()
  await page.locator('#fbSource').selectOption('fingering')
  await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
  return { page, errors }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await open(browser, fakeRecognition)
    const button = page.locator('#fbVoiceBtn'), status = page.locator('#fbVoiceStatus')
    const step = async () => +(await page.locator('#fbStepLabel').textContent()).split(' ')[0]
    const sessions = () => page.evaluate(() => window.__rec.length)
    // Says a word, then waits for the next session, which the control starts after a short delay. The pause
    // before it is longer than the time in which a repeated command is ignored.
    const say = async text => {
      await page.waitForTimeout(900)
      const before = await sessions()
      await page.evaluate(t => window.__say(t), text)
      await page.waitForFunction(n => window.__rec.length > n, before)
    }
    const turnOn = async () => {
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
    }

    // A step number typed in the step box jumps there; the box is empty afterwards.
    const box = page.locator('#fbStepInput')
    await box.fill('4')
    await box.press('Enter')
    assert.equal(await step(), 4)
    assert.equal(await box.inputValue(), '')
    if (process.env.BOX_SHOT) { await page.locator('.fb-transport').scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.BOX_SHOT }) }
    await box.fill('1')
    await box.press('Enter')
    assert.equal(await step(), 1)

    await turnOn()
    assert.equal(await status.textContent(), '🎤 Listening…')
    await page.waitForFunction(() => window.__locks.length === 1 && !window.__locks[0].released)
    await say('next')
    assert.equal(await step(), 2)
    assert.equal(await status.textContent(), '🎤 Listening… · heard: next')
    if (shot) { await page.locator('.fb-transport').scrollIntoViewIfNeeded(); await page.screenshot({ path: shot }) }
    await say('Next.')
    assert.equal(await step(), 3)
    await say('back')
    assert.equal(await step(), 2)
    // A partial guess acts at once; the final result for the same phrase does not act again.
    await page.evaluate(() => window.__guess('next'))
    assert.equal(await step(), 3, 'a partial guess steps at once')
    await say('next')
    assert.equal(await step(), 3, 'its final result does not step again')
    await say('back')
    assert.equal(await step(), 2)
    await say('right')
    assert.equal(await step(), 3, '"right" steps on')
    await say('left')
    assert.equal(await step(), 2, '"left" steps back')
    await say('hello there, context')
    assert.equal(await step(), 2, 'other words do nothing')
    // "first" and "reset" are not commands. A step number jumps there; one past the last step does nothing.
    await say('first')
    await say('reset')
    assert.equal(await step(), 2, 'no reset by voice')
    await page.evaluate(() => window.__guess('step five'))
    assert.equal(await step(), 2, 'a partial guess of a number waits')
    await say('step five')
    assert.equal(await step(), 5)
    assert.equal(await status.textContent(), '🎤 Listening… · heard: step 5')
    await say('step 500')
    assert.equal(await step(), 5, 'there is no such step')
    await say('1')
    assert.equal(await step(), 1)
    await say('play')
    assert.equal(await page.locator('#fbPlay').textContent(), '⏸ Pause')
    await say('play')
    assert.equal(await page.locator('#fbPlay').textContent(), '⏸ Pause', '"play" while playing keeps playing')
    await say('stop')
    assert.equal(await page.locator('#fbPlay').textContent(), '▶ Play')
    await say('stop')
    assert.equal(await page.locator('#fbPlay').textContent(), '▶ Play', '"stop" while stopped does not play')

    const off = async (why, message = '') => {
      await page.waitForFunction(() => document.getElementById('fbVoiceBtn').getAttribute('aria-pressed') === 'false')
      assert.equal(await status.textContent(), message, why)
      assert.equal(await page.evaluate(() => window.__locks.every(l => l.released)), true, why)
      assert.equal(await page.evaluate(() => window.__rec.at(-1).live), false, why)
    }
    await button.click()
    await off('the toggle turns listening off')

    await turnOn()
    await page.locator('#toolDrawer .drawer-close').click()
    await off('closing the sheet turns listening off')
    await page.locator('#toolsBtn').click()

    await turnOn()
    await page.locator('#toolDrawer [role="tab"][aria-controls="chordsTab"]').click()
    await off('another tab turns listening off')
    await page.locator('#fbTabBtn').click()

    await turnOn()
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
      delete document.hidden
    })
    await off('a hidden page turns listening off', 'Voice stopped: the page was hidden')

    // The practice timer runs out while listening: the page's clock is moved past its minute.
    await page.clock.install()
    await page.locator('#toolDrawer .drawer-close').click()
    await page.locator('#pieceTimerBtn').click()
    await page.locator('#timerMinutes').fill('1')
    await page.locator('#timerStart').click()
    await page.locator('#toolsBtn').click()
    await turnOn()
    await page.clock.fastForward(61000)
    await page.locator('#timerDone').waitFor({ state: 'visible' })
    await off('the end of the practice time turns listening off', 'Voice stopped: practice time is up')
    await page.locator('#timerDoneOk').click()

    await turnOn()
    await page.evaluate(() => window.__rec.at(-1).onerror({ error: 'not-allowed' }))
    assert.equal(await button.getAttribute('aria-pressed'), 'false')
    assert.equal(await status.textContent(), 'Microphone access is blocked')
    assert.deepEqual(errors, [])
    assert.equal(await page.locator('#voiceLog').count(), 0, 'no log without ?voicelog')
    await page.context().close()

    // Given ?voicelog=1, the speech events and what each did show on screen.
    const logged = await open(browser, fakeRecognition, '&voicelog=1')
    await logged.page.locator('#fbVoiceBtn').click()
    await logged.page.waitForFunction(() => /\d start\n/.test(document.getElementById('voiceLog').textContent + '\n'))
    await logged.page.evaluate(() => window.__say('next'))
    const log = await logged.page.locator('#voiceLog').textContent()
    for (const line of ['Mozilla/', 'phrases: no', 'on-device: no', 'available(): no such method', 'start', '#0: "next"', 'next: acts', 'page: next → #fbNext, step label "1 / ', 'end after'])
      assert.ok(log.includes(line), `the log shows ${line}:\n${log}`)
    // Copy log puts the log on the clipboard.
    await logged.page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:3000' })
    await logged.page.locator('#voiceLogCopy').click()
    await logged.page.waitForFunction(() => document.getElementById('voiceLogCopy').textContent !== 'Copy log')
    assert.equal(await logged.page.locator('#voiceLogCopy').textContent(), 'Copied')
    assert.equal(await logged.page.evaluate(() => navigator.clipboard.readText()), log)
    if (process.env.LOG_SHOT) await logged.page.screenshot({ path: process.env.LOG_SHOT })
    assert.deepEqual(logged.errors, [])
    await logged.page.context().close()

    // Given ?voicelocal=1 and ?voicebias=1, when the mic is turned on, then the language pack is fetched first
    // and sessions recognise on the device, biased towards the command words.
    const trial = await open(browser, `(${fakeRecognition})();(${modernRecognition})()`, '&voicelocal=1&voicebias=1&voicelog=1')
    const tButton = trial.page.locator('#fbVoiceBtn'), tStatus = trial.page.locator('#fbVoiceStatus')
    await tButton.click()
    assert.equal(await tStatus.textContent(), 'Getting on-device speech…')
    assert.equal(await trial.page.evaluate(() => window.__rec.length), 0, 'nothing listens while the pack is fetched')
    // The page is hidden while it waits: the turn-on is taken back and nothing starts later.
    await trial.page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
      delete document.hidden
    })
    assert.equal(await tButton.getAttribute('aria-pressed'), 'false')
    assert.equal(await tStatus.textContent(), 'Voice stopped: the page was hidden')
    await trial.page.evaluate(() => window.__installed())
    await trial.page.waitForFunction(() => document.getElementById('voiceLog').textContent.includes('install(): true'))
    assert.equal(await trial.page.evaluate(() => window.__rec.length), 0, 'a turn-on taken back does not start')
    await tButton.click()
    await trial.page.evaluate(() => window.__installed())
    await trial.page.waitForFunction(() => window.__rec.length === 1)
    assert.deepEqual(await trial.page.evaluate(() => ({ local: window.__rec[0].processLocally, phrases: window.__rec[0].phrases.map(p => p.phrase) })),
      { local: true, phrases: ['next', 'right', 'back', 'left', 'previous', 'again', 'play', 'stop', 'step'] })
    assert.equal(await tStatus.textContent(), '🎤 Listening…')
    const tLog = await trial.page.locator('#voiceLog').textContent()
    for (const line of ['phrases: yes', 'on-device: yes', 'available() on-device: downloadable'])
      assert.ok(tLog.includes(line), `the log shows ${line}:\n${tLog}`)
    assert.deepEqual(trial.errors, [])
    await trial.page.context().close()

    // Inside the native app, its speech recognition listens: nothing is taught, and a word in the transcript
    // so far steps at once.
    const inApp = await open(browser, () => {
      window.SpeechRecognition = window.webkitSpeechRecognition = undefined
      window.__posts = []
      window.SpeechBridge = { postMessage: text => window.__posts.push(JSON.parse(text)) }
    }, '&voicelog=1')
    const appStep = async () => +(await inApp.page.locator('#fbStepLabel').textContent()).split(' ')[0]
    const answer = reply => inApp.page.evaluate(r => window.__cupSpeech({ rid: window.__posts.filter(p => p.op === 'start').at(-1).rid, ...r }), reply)
    assert.equal(await inApp.page.locator('#fbTeachVoice').isHidden(), true, 'nothing to teach in the app')
    await inApp.page.locator('#fbVoiceBtn').click()
    assert.deepEqual(await inApp.page.evaluate(() => window.__posts.map(p => [p.op, p.locale])), [['start', 'en']])
    assert.equal(await inApp.page.locator('#fbVoiceStatus').textContent(), '🎤 Listening…')
    await answer({ partial: 'next' })
    assert.equal(await appStep(), 2)
    await answer({ partial: 'next next' })
    assert.equal(await appStep(), 3)
    await answer({ result: 'next next' })
    assert.equal(await appStep(), 3)
    assert.equal(await inApp.page.locator('#fbVoiceStatus').textContent(), '🎤 Listening… · heard: next')
    await inApp.page.waitForFunction(() => window.__posts.filter(p => p.op === 'start').length === 2)
    await answer({ result: 'go back please' })
    assert.equal(await appStep(), 2)
    await inApp.page.waitForFunction(() => window.__posts.filter(p => p.op === 'start').length === 3)
    await answer({ partial: 'step 7' })
    assert.equal(await appStep(), 2)
    await answer({ result: 'step 7' })
    assert.equal(await appStep(), 7)
    assert.ok((await inApp.page.locator('#voiceLog').textContent()).includes("the app's speech recognition"))
    await inApp.page.waitForFunction(() => window.__posts.filter(p => p.op === 'start').length === 4)
    await inApp.page.locator('#fbVoiceBtn').click()
    assert.equal(await inApp.page.evaluate(() => window.__posts.at(-1).op), 'cancel')
    // The app closing the page's view turns voice off.
    await inApp.page.locator('#fbVoiceBtn').click()
    await inApp.page.evaluate(() => window.dispatchEvent(new CustomEvent('cupitorDialog1Closed')))
    assert.equal(await inApp.page.locator('#fbVoiceChk').isChecked(), false)
    assert.equal(await inApp.page.evaluate(() => window.__posts.at(-1).op), 'cancel')
    assert.deepEqual(inApp.errors, [])
    await inApp.page.context().close()

    const plain = await open(browser, () => {
      window.SpeechRecognition = window.webkitSpeechRecognition = undefined
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
    })
    assert.equal(await plain.page.locator('#fbVoiceBtn').isVisible(), false, 'no recognition API and no microphone, no toggle')
    assert.deepEqual(plain.errors, [])
    console.log('Fretboard voice commands step, jump, play and stop, and the toggle follows the sheet and the page')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
