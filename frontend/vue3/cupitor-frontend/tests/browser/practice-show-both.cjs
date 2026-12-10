// Practice with Reveal set to "Show both", in a real browser: both faces are
// on screen, so Play sounds both, front first.
// Given a card with a recording for each face, when the learner presses Play,
// then the front's recording plays and then the back's, and the front is
// cued again for the next Play. A face button plays just its face, and the
// front is cued again after it.
// Given a silent card with speech on, when the learner presses Play, then the
// front is spoken and then the back, each in its own language.
// Given Reveal set to "Flip to target", then Play sounds only the face shown.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

// A short silent recording, so a face finishes quickly.
function shortWav(seconds = 0.3) {
  const bytes = Math.round(8000 * 2 * seconds)
  const wav = Buffer.alloc(44 + bytes)
  wav.write('RIFF'); wav.writeUInt32LE(36 + bytes, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28)
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34)
  wav.write('data', 36); wav.writeUInt32LE(bytes, 40)
  return 'data:audio/wav;base64,' + wav.toString('base64')
}

async function check(browser, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1250, height: 820 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(15000)
  const where = mobile ? 'phone' : 'desktop'
  try {
    await page.route('**/*', serveFixtures)
    await page.addInitScript(wav => {
      window.dontConfirmOnRefresh = true
      window.AudioBridge = { postMessage: message => {
        const { rid } = JSON.parse(message)
        queueMicrotask(() => window.__cupAudio({ rid, result: wav }))
      } }
      window.__ttsSpoken = []
      let current = null
      class Utterance { constructor(text) { this.text = text } }
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
        speak(u) { current = u; window.__ttsSpoken.push([u.text, u.lang]); setTimeout(() => { if (current === u) { current = null; u.onend?.() } }, 70) },
        cancel() { current = null }, pause() {}, resume() {}, getVoices() { return [] },
      } })
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: Utterance })
    }, shortWav())
    await page.goto('http://127.0.0.1:3000/language.html?lang=swedish', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window._appSettings && window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(() => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    const press = locator => mobile ? locator.tap() : locator.click()

    // 1. Recordings: Play sounds Source, then Target, then Source is cued again.
    const recorded = { id: 'both-recorded', manual: true, source: 'Hej', target: 'Hello',
      sourceAudioUrl: 'file:///source.wav', targetAudioUrl: 'file:///target.wav', _temporary: true }
    await page.evaluate(card => {
      Object.assign(window._appSettings, { practiceRevealMode: 'both', recPlayTtsFallback: true })
      window._practiceFrontIsSource = true
      window.openPracticeMode({ queue: [card], temporary: true })
    }, recorded)
    const audio = page.locator('#practiceAudio .rec-pa-el')
    await page.waitForFunction(() => document.querySelector('#practiceAudio .rec-pa-el')?.src.startsWith('data:'))
    await audio.evaluate(el => {
      window.__faces = []
      el.addEventListener('play', () => window.__faces.push(document.querySelector('#practiceAudio .rec-pa-face').textContent))
    })
    await audio.evaluate(el => el.play())
    await page.waitForFunction(() => window.__faces.length === 2)
    await page.waitForFunction(() => {
      const el = document.querySelector('#practiceAudio .rec-pa-el')
      return el.paused && document.querySelector('#practiceAudio .rec-pa-face').textContent === 'Source'
    })
    await page.waitForTimeout(500)
    assert.deepEqual(await page.evaluate(() => window.__faces), ['Source', 'Target'], `${where}: Play sounds both faces, front first`)

    // 2. A face button plays only its face, and then the front is cued again,
    // so Play sounds both faces once more.
    await page.evaluate(() => { window.__faces.length = 0 })
    await press(page.locator('#practiceAudio .rec-pa-face-btn', { hasText: 'Target' }))
    await page.waitForFunction(() => window.__faces.length === 1)
    await page.waitForFunction(() => {
      const el = document.querySelector('#practiceAudio .rec-pa-el')
      return el.paused && document.querySelector('#practiceAudio .rec-pa-face').textContent === 'Source'
    })
    await page.waitForTimeout(500)
    assert.deepEqual(await page.evaluate(() => window.__faces), ['Target'], `${where}: a face button plays just its face`)
    await page.evaluate(() => { window.__faces.length = 0 })
    await audio.evaluate(el => el.play())
    await page.waitForFunction(() => window.__faces.length === 2)
    assert.deepEqual(await page.evaluate(() => window.__faces), ['Source', 'Target'], `${where}: Play after a face button sounds both faces`)
    await page.evaluate(() => window.closePracticeMode())

    // 3. Speech: Play speaks Source, then Target, each in its own language.
    const silent = { id: 'both-silent', manual: true, source: 'Hej världen', target: 'Hello world', _temporary: true }
    await page.evaluate(card => {
      window.__ttsSpoken.length = 0
      window.openPracticeMode({ queue: [card], temporary: true })
    }, silent)
    const play = page.locator('#practiceMode .practice-play')
    await play.waitFor({ state: 'visible' })
    await press(play)
    await page.waitForFunction(() => window.__ttsSpoken.length === 2)
    await page.waitForFunction(() => document.querySelector('#practiceMode .practice-play').getAttribute('aria-pressed') === 'false')
    assert.deepEqual(await page.evaluate(() => window.__ttsSpoken), [['Hej världen', 'sv-SE'], ['Hello world', 'en-US']],
      `${where}: Play speaks both faces, front first`)
    await page.evaluate(() => window.closePracticeMode())

    // 4. Flip to target: Play speaks only the face shown.
    await page.evaluate(card => {
      window._appSettings.practiceRevealMode = 'flip'
      window.__ttsSpoken.length = 0
      window.openPracticeMode({ queue: [card], temporary: true })
    }, silent)
    await play.waitFor({ state: 'visible' })
    await press(play)
    await page.waitForFunction(() => window.__ttsSpoken.length === 1)
    await page.waitForTimeout(400)
    assert.deepEqual(await page.evaluate(() => window.__ttsSpoken), [['Hej världen', 'sv-SE']], `${where}: Flip speaks only the front`)
    await page.evaluate(() => window.closePracticeMode())

    assert.deepEqual(errors.filter(e => !/Infinitive must end/.test(e)), [], where)
    console.log(`ok Practice "Show both" plays both faces: ${where}`)
  } finally { await page.close() }
}

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try { for (const mobile of [false, true]) await check(browser, mobile) } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
