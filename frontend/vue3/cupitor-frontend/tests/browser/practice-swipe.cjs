// Practice card swipes with a finger, through touch events: the input GSAP
// Observer uses wherever the page has ontouchstart (the Android app's
// WebView, iOS, mobile Chrome).
//
// Given a Practice card, when a finger swipes it, then:
// - a swipe that starts upward in an arc still changes the card;
// - a quick flick changes the card and leaves the new card centred, even a
//   short one; a slow drag that short does not;
// - a touch that scrolls the card's text never changes the card;
// - a touch that starts on a button inside the card never changes the card;
// - closing Practice ends the swipe handler.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')
const saved = require('./fixtures/recorded-playlists.json')
const name = 'Taare Zameen Par - 2'

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    const open = () => page.evaluate(({ rec, name }) => {
      const s = window.__yt = { id: '', state: 2 }
      window.ytPlayer = { mute(){}, unMute(){}, isMuted: () => true, pauseVideo(){}, playVideo(){},
        cueVideoById: v => { s.id = v.videoId; s.state = 5 }, loadVideoById: v => { s.id = v.videoId; s.state = 1 },
        seekTo(){}, getCurrentTime: () => 0, getPlayerState: () => s.state, getVideoData: () => ({ video_id: s.id }),
        getVideoUrl: () => '', getIframe: () => document.getElementById('youtubePlayer'), getDuration: () => 12000,
        getAvailablePlaybackRates: () => [1], getPlaybackRate: () => 1, setPlaybackRate(){}, addEventListener(){} }
      window.ytPlayerReady = true
      Object.assign(window._appSettings, { recPlayShuffle: false, practiceRevealMode: 'flip', practiceFrontIsSource: true })
      window._recordings[name] = rec
      const queue = rec.items.Manual.Card.map((it, i) => ({ ...it, _recName: name, _st: 'Manual', _w: 'Card', _idx: i }))
      window.openPracticeMode({ resumeQueue: { queue, pos: 9 }, single: true })
    }, { rec: saved.playlists[name], name })
    await open()
    await page.waitForFunction(() => !!document.querySelector('#practiceMode .practice-card'))
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => 'ontouchstart' in document.documentElement), true, 'touch-event input path')
    const cdp = await page.context().newCDPSession(page)
    const idx = () => page.evaluate(() => window._practiceIdx)
    // A finger path in steps relative to the start; `burst` sends the moves
    // and the release without waiting, as a fast flick arrives.
    async function swipe(path, { fx = 0.6, fy = 0.6, burst = false } = {}) {
      const r = await page.locator('#practiceMode .practice-card').boundingBox()
      const x = r.x + r.width * fx, y = r.y + r.height * fy
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      const sends = path.map(([dx, dy]) => () => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy }] }))
      sends.push(() => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }))
      if (burst) await Promise.all(sends.map(s => s()))
      else for (const s of sends) { await s(); await page.waitForTimeout(16) }
      await page.waitForTimeout(400)
    }
    const steps = (n, dx, dy) => Array.from({ length: n }, (_, i) => [dx * (i + 1) / n, dy * (i + 1) / n])

    let at = await idx()
    await swipe([[-5, -9], ...steps(8, -200, -40)])
    assert.equal(await idx(), at + 1, 'a swipe that starts upward in an arc changes the card')

    at = await idx()
    await swipe(steps(3, -150, 0), { burst: true })
    assert.equal(await idx(), at + 1, 'a quick flick changes the card')
    await page.waitForTimeout(300)
    assert.equal(await page.locator('#practiceMode .practice-card').evaluate(el => el.style.transform), '',
      'the new card is centred after a flick')
    // Short moves: only speed tells a flick from a slow drag.
    at = await idx()
    await swipe(steps(2, -40, 0))
    assert.equal(await idx(), at + 1, 'a short quick flick changes the card')
    at = await idx()
    const slow = steps(8, -40, 0)
    await swipe(slow.flatMap(p => [p, p, p]))
    assert.equal(await idx(), at, 'a slow 40px drag does not change the card')

    // Make the front face scroll, then scroll it and drift sideways.
    await page.evaluate(() => {
      const face = document.querySelector('#practiceMode .practice-front-face')
      face.insertAdjacentHTML('beforeend', '<p class="swipe-test-long">' + 'Lång text som rullar. '.repeat(400) + '</p>')
      face.scrollTop = 0
    })
    at = await idx()
    // Up first, which scrolls the text, then well sideways: without the
    // scroll check this would change the card.
    await swipe([...steps(6, 0, -60), ...steps(8, -220, 0).map(([dx, dy]) => [dx, dy - 60])], { fy: 0.7 })
    const scrolledBy = await page.evaluate(() => document.querySelector('#practiceMode .practice-front-face').scrollTop)
    assert(scrolledBy > 0, 'the text scrolled')
    assert.equal(await idx(), at, 'a touch that scrolls the text does not change the card')

    // A touch that starts on a button inside the card.
    await page.evaluate(() => {
      const face = document.querySelector('#practiceMode .practice-front-face')
      face.querySelector('.swipe-test-long')?.remove()
      face.scrollTop = 0
      face.insertAdjacentHTML('afterbegin', '<button class="swipe-test-btn" style="width:100%;height:60px"><i>icon</i></button>')
    })
    const b = await page.locator('.swipe-test-btn i').boundingBox()
    const r = await page.locator('#practiceMode .practice-card').boundingBox()
    at = await idx()
    await swipe(steps(8, -200, 0), { fx: (b.x + b.width / 2 - r.x) / r.width, fy: (b.y + b.height / 2 - r.y) / r.height })
    assert.equal(await idx(), at, 'a touch that starts on a button does not change the card')

    // The timestamp is a full-width button, yet a swipe along it turns the
    // card without seeking; a plain tap on it still seeks.
    await page.evaluate(() => {
      const face = document.querySelector('#practiceMode .practice-front-face')
      face.querySelector('.swipe-test-btn')?.remove()
      face.querySelectorAll('.practice-line:has(.study-srt-timestamp)').forEach(n => n.remove())
      face.insertAdjacentHTML('afterbegin', '<div class="practice-line"><button type="button" class="study-srt-timestamp" style="display:block;width:100%;height:60px">[0:01-0:03]</button></div>')
      window.__tsClicks = 0
      face.querySelector('.study-srt-timestamp').addEventListener('click', () => { window.__tsClicks++ })
    })
    const ts = await page.locator('.study-srt-timestamp').boundingBox()
    const tsAt = { fx: (ts.x + ts.width / 2 - r.x) / r.width, fy: (ts.y + ts.height / 2 - r.y) / r.height }
    at = await idx()
    await swipe(steps(8, -200, 0), tsAt)
    assert.equal(await idx(), at + 1, 'a swipe that starts on the timestamp changes the card')
    assert.equal(await page.evaluate(() => window.__tsClicks), 0, 'a swipe on the timestamp does not seek')
    await page.evaluate(() => {
      const face = document.querySelector('#practiceMode .practice-front-face')
      face.querySelectorAll('.practice-line:has(.study-srt-timestamp)').forEach(n => n.remove())
      face.insertAdjacentHTML('afterbegin', '<div class="practice-line"><button type="button" class="study-srt-timestamp" style="display:block;width:100%;height:60px">[0:01-0:03]</button></div>')
      window.__tsClicks = 0
      face.querySelector('.study-srt-timestamp').addEventListener('click', () => { window.__tsClicks++ })
    })
    const ts2 = await page.locator('.study-srt-timestamp').boundingBox()
    const r2 = await page.locator('#practiceMode .practice-card').boundingBox()
    at = await idx()
    // After 3 idle seconds the controls fade, and the next tap only brings them back. A key press
    // keeps them shown, so the tap that follows is a real tap however slow the machine is.
    await page.keyboard.press('Shift')
    await page.touchscreen.tap(ts2.x + ts2.width / 2, ts2.y + ts2.height / 2)
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => window.__tsClicks), 1, 'a plain tap on the timestamp still seeks')
    assert.equal(await idx(), at, 'a plain tap on the timestamp does not change the card')

    // Closing Practice ends the handler; opening again makes exactly one.
    assert.equal(await page.evaluate(() => window.Observer.getAll().length), 1, 'one swipe handler while open')
    await page.evaluate(() => window.closePracticeMode && window.closePracticeMode())
    assert.equal(await page.evaluate(() => window.Observer.getAll().length), 0, 'no swipe handler after closing')
    await open()
    await page.waitForFunction(() => !!document.querySelector('#practiceMode .practice-card'))
    await page.waitForTimeout(500)
    at = await idx()
    await swipe(steps(8, -200, 0))
    assert.equal(await idx(), at + 1, 'one swipe after reopening moves exactly one card')
    assert.equal(await page.evaluate(() => window.Observer.getAll().length), 1, 'one swipe handler after reopening')
    await cdp.detach()
    assert.deepEqual(errors, [])
    console.log('Touch: arc swipe, flick, scrolling text, buttons and reopening passed')
  } finally { await page.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await check(browser)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
