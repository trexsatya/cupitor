// The Practice speed button changes the speed of the card on screen only.
//
// Given a Practice card at the saved Playback speed, when the speed button is
// pressed, then:
// - the button shows the next speed in the cycle;
// - the saved Playback speed setting is unchanged;
// - the next card, and the first card when coming back to it, start at the
//   saved Playback speed.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')
const saved = require('./fixtures/recorded-playlists.json')
const name = 'Tillåt mig tvivla - Ord'
const SPEED = '#practiceMode .practice-speed'

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    await page.evaluate(({ rec, name }) => {
      const s = window.__yt = { id: '', state: 2 }
      window.ytPlayer = { mute(){}, unMute(){}, isMuted: () => true, pauseVideo(){}, playVideo(){},
        cueVideoById: v => { s.id = v.videoId; s.state = 5 }, loadVideoById: v => { s.id = v.videoId; s.state = 1 },
        seekTo(){}, getCurrentTime: () => 0, getPlayerState: () => s.state, getVideoData: () => ({ video_id: s.id }),
        getVideoUrl: () => '', getIframe: () => document.getElementById('youtubePlayer'), getDuration: () => 12000,
        getAvailablePlaybackRates: () => [0.5, 0.75, 1], getPlaybackRate: () => 1, setPlaybackRate(){}, addEventListener(){} }
      window.ytPlayerReady = true
      Object.assign(window._appSettings, { recPlayShuffle: false, practiceRevealMode: 'flip', practiceFrontIsSource: true,
        practiceSpeedOptions: [1, 0.75, 0.5], playbackSpeed: 1, practicePlaybackRate: 1 })
      window._recordings[name] = rec
      // Captured video cards: the ones that show the speed button.
      const queue = []
      Object.keys(rec.items).forEach(st => Object.keys(rec.items[st]).forEach(w => rec.items[st][w].forEach((it, i) => {
        if (!it.manual && queue.length < 3) queue.push({ ...it, _recName: name, _st: st, _w: w, _idx: i })
      })))
      window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
    }, { rec: saved.playlists[name], name })
    await page.waitForFunction(() => !!document.querySelector('#practiceMode .practice-card'))
    await page.waitForTimeout(300)
    const label = async () => (await page.locator(SPEED).innerText()).trim()
    const savedSpeed = () => page.evaluate(() => window._appSettings.playbackSpeed)
    const idx = () => page.evaluate(() => window._practiceIdx)

    assert.equal(await label(), '1×', 'the first card starts at the saved speed')
    await page.locator(SPEED).click()
    assert.equal(await label(), '0.75×', 'the button slows this card')
    assert.equal(await savedSpeed(), 1, 'slowing a card does not change the saved Playback speed')

    const first = await idx()
    await page.locator('#practiceMode .practice-next').click()
    await page.waitForFunction(i => window._practiceIdx !== i, first)
    assert.equal(await label(), '1×', 'the next card starts at the saved speed')

    await page.locator('#practiceMode .practice-prev').click()
    await page.waitForFunction(i => window._practiceIdx === i, first)
    assert.equal(await label(), '1×', 'coming back to the slowed card, it starts at the saved speed')
    assert.equal(await savedSpeed(), 1)
    assert.deepEqual(errors, [])
    console.log('Practice speed: a slowed card does not slow the next one passed')
  } finally { await page.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await check(browser)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
