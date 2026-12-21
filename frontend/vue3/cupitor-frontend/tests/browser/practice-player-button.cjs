// The Practice view's "Switch to Player" button.
//
// Given a Practice deck, when nothing in it can be played (cards with only
// text and no read-aloud), then the button is not shown and the study-view
// shortcut stays in Practice; when the deck has a playable item (a YouTube
// clip, a card with a recording), then the button is shown.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

const textCard = (n) => ({ source: 'Manual', word: 'ord' + n, front: 'Hej ' + n, back: 'Hello ' + n, _st: 'Manual', _w: 'Card' })

async function check(browser, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await page.evaluate(() => {
    const s = window.__yt = { id: '', state: 2 }
    window.ytPlayer = { mute(){}, unMute(){}, isMuted: () => true, pauseVideo(){}, playVideo(){},
      cueVideoById: v => { s.id = v.videoId; s.state = 5 }, loadVideoById: v => { s.id = v.videoId; s.state = 1 },
      seekTo(){}, getCurrentTime: () => 0, getPlayerState: () => s.state, getVideoData: () => ({ video_id: s.id }),
      getVideoUrl: () => '', getIframe: () => document.getElementById('youtubePlayer'), getDuration: () => 12000,
      getAvailablePlaybackRates: () => [1], getPlaybackRate: () => 1, setPlaybackRate(){}, addEventListener(){} }
    window.ytPlayerReady = true
    window._appSettings.recPlayTtsFallback = false
  })
  const shown = () => page.evaluate(() => {
    const b = document.querySelector('#practiceMode .practice-player-btn')
    return !!b && getComputedStyle(b).display !== 'none'
  })
  const openDeck = (queue) => page.evaluate(q => {
    if (window._practiceActive) window.closePracticeMode()
    window.openPracticeMode({ single: true, queue: q })
  }, queue)
  try {
    await openDeck([textCard(1), textCard(2)])
    await page.waitForFunction(() => !!document.querySelector('#practiceMode .practice-card'))
    await page.waitForTimeout(300)
    assert.equal(await shown(), false, 'no Player button for a deck with nothing to play')
    // The keyboard shortcut for switching views (P) must not reach the player.
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('p')
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => !!window._practiceActive && !window._playingRecording), true,
      'switching is refused when nothing can play')

    await openDeck([textCard(3), { id: 'testVideo01', source: 'YouTube', word: 'hagla', timeStart: 3, timeEnd: 5, lineIndex: 2 }])
    await page.waitForFunction(() => !!document.querySelector('#practiceMode .practice-card'))
    await page.waitForTimeout(300)
    assert.equal(await shown(), true, 'the Player button shows when the deck has a YouTube clip')
    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Mobile' : 'Desktop'}: Player button only for decks with something to play passed`)
  } finally { await page.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await check(browser, false)
    await check(browser, true)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
