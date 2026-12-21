const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const shots = process.env.SCREENSHOT_DIR
const shot = async (page, name) => {
  if (!shots) return
  fs.mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: path.join(shots, name + '.png') })
}
// Assertions run in order; each reports on its own so a failing one does not
// hide the rest.
const results = []
async function step(name, run) {
  try { await run(); results.push([name, true]); console.log('PASS ' + name) }
  catch (e) { results.push([name, false]); console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').slice(0, 4).join('\n     ')) }
}

async function open(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  page.setDefaultTimeout(10000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => {
    window.dontConfirmOnRefresh = true
    // Observe take audio: any Audio built for a take and any bridge load.
    window.__audioBuilt = []
    const Native = window.Audio
    window.Audio = function (...a) { window.__audioBuilt.push(String(a[0])); return new Native(...a) }
    window.Audio.prototype = Native.prototype
    window.__bridgeOps = []
  })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await page.evaluate(() => {
    const s = window.__yt = { id: '', time: 0, state: 2, muted: false, events: [] }
    const log = a => s.events.push(a)
    window.ytPlayer = {
      mute: () => { s.muted = true }, unMute: () => { s.muted = false }, isMuted: () => s.muted,
      pauseVideo: () => { s.state = 2; log('pause') }, playVideo: () => { s.state = 1; log('play') },
      cueVideoById: v => { s.id = v.videoId; s.time = v.startSeconds || 0; s.state = 5 },
      loadVideoById: v => { s.id = v.videoId; s.time = v.startSeconds || 0; s.state = 1; log('load@' + s.time) },
      seekTo: t => { s.time = t; log('seek@' + t) }, getCurrentTime: () => s.time, getPlayerState: () => s.state,
      getVideoData: () => ({ video_id: s.id }), getVideoUrl: () => 'https://youtube.com/watch?v=' + s.id,
      getIframe: () => document.getElementById('youtubePlayer'), getDuration: () => 12000,
      getAvailablePlaybackRates: () => [0.5, 0.75, 1], getPlaybackRate: () => 1, setPlaybackRate: () => {}, addEventListener: () => {}
    }
    window.ytPlayerReady = true
    // A stand-in app bridge so takes can be held (file:// takes, no real audio).
    window.AudioBridge = { postMessage: message => {
      const m = JSON.parse(message); window.__bridgeOps.push(m.op || m.type || Object.keys(m).join(','))
      queueMicrotask(() => window.__cupAudio({ rid: m.rid, result: null }))
    } }
    Object.assign(window._appSettings, { recPlayShuffle: false, practiceRevealMode: 'flip', practiceFrontIsSource: true,
      practiceSpeedOptions: [1, 0.75, 0.5], practiceSpeakOver: true, studySessionTimeoutMinutes: 30 })
  })
  return { page, errors }
}

const openCard = (page, extra = {}) => page.evaluate(extra => {
  window.closePracticeMode?.()
  window.__yt.events = []
  window.openPracticeMode({ single: true, queue: [{ id: 'testVideo01', word: 'väljarkår', source: 'YouTube',
    timeStart: 5, timeEnd: 7, lineIndex: 3, ...extra }] })
}, extra)

async function run(browser) {
  const { page, errors } = await open(browser)
  const state = () => page.evaluate(() => window.__yt.state)
  const setTime = t => page.evaluate(t => { window.__yt.time = t }, t)
  try {
    // ---- 1. Line timestamps play on to the end of the clip ----
    await openCard(page)
    await page.locator('#practiceMode .practice-line .study-srt-timestamp').first().waitFor()
    await page.waitForFunction(() => window.__yt.id === 'testVideo01')
    const lines = await page.evaluate(() => [...document.querySelectorAll('#practiceMode .practice-front .practice-line .study-srt-timestamp')]
      .map(b => ({ text: b.textContent, title: b.title })))
    console.log('lines on card:', JSON.stringify(lines))
    const secs = s => s.split(':').reduce((a, v) => a * 60 + +v, 0)
    const parse = t => { const m = t.match(/\[(\S+)-(\S+)\]/); return { from: secs(m[1]), to: secs(m[2]) } }
    const ranges = lines.map(l => parse(l.text))
    await step('card shows 2+ lines', async () => assert(lines.length >= 2))
    await step('timestamp title says "to the end of the clip"', async () =>
      assert.equal(lines[0].title, 'Play from this line to the end of the clip'))
    const first = ranges[0], lastEnd = Math.max(...ranges.map(r => r.to))
    await page.locator('#practiceMode .practice-front .practice-line .study-srt-timestamp').first().click()
    await page.waitForFunction(() => window.__yt.state === 1)
    await step('click starts at the first line start', async () => {
      const t = await page.evaluate(() => window.__yt.time)
      assert(Math.abs(t - first.from) < 1.5, 'started at ' + t + ', line starts ' + first.from)
    })
    await shot(page, '1-after-timestamp-click-playing')
    // Just past the first line's end, still inside the clip.
    await setTime(first.to + 0.5)
    await page.waitForTimeout(600)
    await step('player keeps playing past the clicked line end (before clip end)', async () => {
      assert(first.to + 0.5 < lastEnd - 0.2, 'fixture: need a later line')
      assert.equal(await state(), 1, 'player state after passing line end')
    })
    await shot(page, '2-after-past-line-end-still-playing')
    // Walk the playhead forward until the stop-watcher pauses: that is the clip end.
    let pausedAt = null
    for (let t = first.to + 0.5; t <= lastEnd + 3 && pausedAt == null; t += 0.5) {
      await setTime(t)
      await page.waitForTimeout(260)
      if (await state() === 2) pausedAt = t
    }
    console.log('paused at', pausedAt, '(first line ends', first.to + ', clip covers all shown lines, last ends '+lastEnd+')')
    await step('player pauses at the clip end (not at the first line end)', async () => {
      assert(pausedAt != null, 'never paused')
      assert(pausedAt > first.to + 1 && pausedAt <= lastEnd + 1.5, 'paused at ' + pausedAt)
    })
    await shot(page, '3-after-past-clip-end-paused')

    // ---- 3. Session time left in the info panel ----
    await openCard(page)
    // Chrome auto-hides after a while; a DOM click works either way.
    await page.locator('#practiceMode .practice-info').evaluate(el => el.click())
    const timeout = page.locator('#practiceMode .practice-info-panel .practice-info-timeout')
    await step('info panel has a timeout line', async () => { await timeout.waitFor({ state: 'visible' }) })
    let t1 = ''
    await step('shows "Session time left: m:ss"', async () => {
      t1 = (await timeout.innerText()).trim()
      assert.match(t1, /^Session time left: (29:5\d|30:00)$/)
    })
    await shot(page, '4-info-panel-timer')
    await step('ticks every second', async () => {
      await page.waitForFunction(old => document.querySelector('.practice-info-timeout')?.textContent.trim() !== old, t1, { timeout: 3500 })
    })
    await step('paused wording after 60s without activity', async () => {
      await page.evaluate(() => { const o = Date.now; window.__realNow = o; Date.now = () => o() + 61000 })
      await page.waitForFunction(() => /paused until you tap or type/.test(document.querySelector('.practice-info-timeout')?.textContent), null, { timeout: 3500 })
      await shot(page, '5-info-panel-paused')
      await page.evaluate(() => { Date.now = window.__realNow })
    })
    await step('"Session timeout is off" when timeout is 0', async () => {
      await page.evaluate(() => { window._appSettings.studySessionTimeoutMinutes = 0 })
      await openCard(page)
      await page.locator('#practiceMode .practice-info').evaluate(el => el.click())
      await page.waitForFunction(() => document.querySelector('.practice-info-timeout')?.textContent.trim() === 'Session timeout is off', null, { timeout: 3500 })
      await shot(page, '6-info-panel-timeout-off')
      await page.evaluate(() => { window._appSettings.studySessionTimeoutMinutes = 30 })
    })

    // ---- 2. Speakover Continue ----
    await openCard(page, { practiceTakes: [{ t1: 5.2, url: 'file:///take-1.wav', ms: 1500 }, { t1: 5.6, url: 'file:///take-2.wav', ms: 1200 }] })
    await page.waitForFunction(() => window.__yt.id === 'testVideo01')
    const cont = page.locator('#practiceMode .prec-takes .prec-continue')
    await step('Continue is the last item in the takes row', async () => {
      assert(await cont.count(), 'no Continue button in the takes row')
      assert.equal(await page.locator('#practiceMode .prec-takes').evaluate(el => el.lastElementChild.className.includes('prec-continue')), true)
      assert.equal(await page.locator('#practiceMode .prec-takes .prec-take').count(), 2)
    })
    const hasContinue = (await cont.count()) > 0
    await step('Continue is enabled on a card that has not played yet', async () => {
      assert(hasContinue, 'no Continue button')
      assert.equal(await cont.isDisabled(), false, 'title: ' + await cont.getAttribute('title'))
    })
    // Playing the clip once tells the bar where the clip ends.
    await page.locator('#practiceMode .practice-play').evaluate(el => el.click())
    await page.waitForFunction(() => window.__yt.state === 1)
    await page.waitForTimeout(300)
    await page.evaluate(() => { window.__yt.time = 5.7; window.__yt.state = 2 })
    await step('Continue is enabled', async () => {
      assert(hasContinue, 'no Continue button')
      assert.equal(await cont.isDisabled(), false, 'title: ' + await cont.getAttribute('title'))
    })
    await shot(page, '7-speakover-bar-continue')
    await page.evaluate(() => { window.__yt.events = []; window.__yt.time = 0; window.__audioBuilt.length = 0; window.__bridgeOps.length = 0 })
    if (hasContinue) await cont.click({ force: true })
    await step('Continue seeks to the latest take start and plays', async () => {
      await page.waitForFunction(() => window.__yt.state === 1 && Math.abs(window.__yt.time - 5.6) < 0.6, null, { timeout: 4000 })
        .catch(async () => { throw new Error('time/state: ' + JSON.stringify(await page.evaluate(() => ({ t: window.__yt.time, s: window.__yt.state, ev: window.__yt.events })))) })
    })
    await page.waitForTimeout(500)
    await step('Continue does not play the latest take audio', async () => {
      const info = await page.evaluate(() => ({ audio: window.__audioBuilt, ops: window.__bridgeOps }))
      assert.deepEqual(info.audio.filter(u => /take/.test(u)), [], 'Audio built: ' + JSON.stringify(info))
      assert.equal(info.ops.filter(o => /load/.test(o)).length, 0, 'bridge loads: ' + JSON.stringify(info.ops))
    })
    await shot(page, '8-after-continue-clicked')
  } finally {
    await page.close()
  }
  assert.deepEqual(errors, [], 'page errors')
}

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try { await run(browser) } finally { await browser.close() }
  const failed = results.filter(r => !r[1])
  console.log(failed.length ? failed.length + ' of ' + results.length + ' checks failed' : 'all ' + results.length + ' checks passed')
  if (failed.length) process.exitCode = 1
})().catch(e => { console.error(e); process.exitCode = 1 })
