const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')
const savedPlaylists = require('./fixtures/youtube-real-playlists.json')

async function checkPlayerSeek(browser) {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
    await page.route('**/*', route => {
      if (new URL(route.request().url()).pathname.endsWith('.srt')) return route.fulfill({ contentType: 'text/plain',
        body: '1\n00:02:00,000 --> 00:02:03,000\nräkna med\n\n2\n00:03:00,000 --> 00:03:03,000\nnästa\n' })
      return serveFixtures(route)
    })
    await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
    const click = async selector => {
      await page.keyboard.press('Shift')
      if (mobile) await page.locator(selector).tap()
      else await page.locator(selector).click()
    }
    const start = async (mode, options = {}) => page.evaluate(({ mode, options }) => {
      Object.assign(window._appSettings, { recPlayShuffle: false, recPlayLoop: 'off', recPlayGapSeconds: 30 })
      const s = window.__seek = { mode, startedAt: Date.now(), id: 'testVideo01', time: 0, state: 2, rate: 1, muted: !!options.muted,
        ad: false, loads: [], seeks: {}, events: [], audible: [] }
      window.CupitorYouTubeAds = { isPlaying: () => s.ad }
      const keyframe = () => ['keyframe', 'slow-keyframe'].includes(s.mode)
      const currentTime = () => {
        const elapsed = Date.now() - s.positionedAt
        const progress = s.mode === 'slow-keyframe' ? Math.floor(elapsed / 1250) * 1.25 : elapsed / 1000
        return s.time + ((keyframe() || s.mode === 'slow-unstarted') && s.state === 1 ? progress : 0)
      }
      const log = action => {
        s.events.push({ action, id: s.id, time: currentTime(), muted: s.muted })
        if (s.state === 1 && !s.muted) s.audible.push({ action, id: s.id, time: currentTime() })
      }
      const prepare = (target, id = s.id) => {
        s.state = -1; s.time = 0
        clearTimeout(s.bufferTimer)
        s.bufferTimer = setTimeout(() => {
          s.id = id; s.time = target; s.positionedAt = Date.now(); s.state = 1; log('prepared')
        }, options.startupMs || 4500)
      }
      // A playing YouTube clock moves forward (here by at most 0.4s); requirePlaying confirmation relies on that.
      const playing = (() => { let key, n = 0; return () => { const k = s.time + ':' + s.state; if (k !== key) { key = k; n = 0 } return s.time + (s.state === 1 ? Math.min(0.4, 0.02 * ++n) : 0) } })()
      window.ytPlayer = {
        getVideoData: () => s.mode === 'url-only' ? {} : ({ video_id: s.ad ? 'advertisement' : s.id }),
        getVideoUrl: () => 'https://youtube.com/watch?v=' + s.id,
        getIframe: () => document.getElementById('youtubePlayer'),
        getCurrentTime: () => keyframe() || s.mode === 'slow-unstarted' ? currentTime() : playing(),
        getPlayerState: () => s.state, getDuration: () => 1000,
        getPlaybackRate: () => s.rate, setPlaybackRate: rate => { s.rate = rate },
        isMuted: () => s.muted, mute: () => { s.muted = true; log('mute') }, unMute: () => { s.muted = false; log('unmute') },
        pauseVideo: () => {
          if (s.mode === 'slow-unstarted') s.time = currentTime()
          s.state = 2; log('pause')
        },
        playVideo: () => {
          if (s.mode === 'slow-unstarted' && s.state === -1) { log('play'); return }
          if (s.mode === 'slow-unstarted') s.positionedAt = Date.now()
          s.state = 1; log('play')
        },
        seekTo: target => {
          s.seeks[target] = (s.seeks[target] || 0) + 1
          if (s.ad) { log('ad-seek'); return }
          if (s.mode === 'slow-unstarted') { prepare(target); log('seek'); return }
          if (s.mode === 'slow-buffer') {
            s.state = 3; s.time = 0
            clearTimeout(s.bufferTimer)
            s.bufferTimer = setTimeout(() => { s.time = target; s.state = 1; log('buffered') }, 4500)
            log('seek'); return
          }
          const broken = s.id === 'testVideo02' &&
            (s.mode === 'never' || s.mode === 'buffering' || (s.mode === 'retry' && s.seeks[target] < 3) ||
              (s.mode === 'reload' && s.loads.filter(v => v.videoId === s.id).length < 2) ||
              (s.mode === 'practice-reload' && !s.loads.length))
          if (!broken) s.time = target
          if (keyframe()) { s.time = target - 2; s.positionedAt = Date.now() }
          log('seek')
        },
        cueVideoById: ({ videoId, startSeconds }) => {
          s.id = videoId; s.time = startSeconds; s.state = 5; log('cue')
        },
        loadVideoById: value => {
          s.loads.push(value)
          if (s.mode === 'slow-unstarted') {
            if (!options.delayIdentity) s.id = value.videoId
            prepare(value.startSeconds || 0, value.videoId); log('load'); return
          }
          s.id = value.videoId; s.state = 1
          if (s.mode === 'ad') { s.ad = true; s.time = 0; log('load'); return }
          const first = s.id === 'testVideo02' && s.loads.filter(v => v.videoId === s.id).length === 1
          s.time = s.id === 'testVideo02' && (s.mode === 'never' || s.mode === 'retry' || (s.mode === 'reload' && first)) ? 0 : value.startSeconds || 0
          if (keyframe()) { s.time -= 2; s.positionedAt = Date.now() }
          if (s.mode === 'slow-buffer') {
            s.time = 0; s.state = 3
            s.bufferTimer = setTimeout(() => { s.time = value.startSeconds || 0; s.state = 1; log('buffered') }, 4500)
          }
          if (s.mode === 'buffering' && s.id === 'testVideo02') s.state = 3
          if (s.mode === 'paused-load') s.state = 2
          log('load')
        },
        addEventListener: () => {}
      }
      window.ytPlayerReady = true
      const queue = options.queue || [
        { id: 'testVideo02', source: 'YouTube', searchText: 'räkna med', timeStart: options.start || 120, timeEnd: (options.start || 120) + 3, lineIndex: 0 },
        { id: options.sameVideo ? 'testVideo02' : 'testVideo03', source: 'YouTube', searchText: 'nästa', timeStart: 180, timeEnd: 183, lineIndex: 1 },
      ]
      if (options.queue) window._appSettings.recPlayGapSeconds = 0
      window.__seekTask = window.playRecording({ resumeQueue: { queue, pos: 0 } })
    }, { mode, options })
    const loaded = () => page.waitForFunction(() => window.__seek.loads.length > 0)
    const ready = (index = 0) => page.waitForFunction(index => window._recPlayIndex === index && !window.seekRequestProcessing &&
      Math.abs(window.__seek.time - (index ? 180 : 120)) < 0.5 && window.__seek.state === 1 &&
      window.__seek.events.some(e => e.action === 'play' && Math.abs(e.time - (index ? 180 : 120)) < 0.5), index)
    const stop = async () => {
      await page.evaluate(() => window.stopPlayingRecording())
      await page.clock.runFor(400)
      await page.evaluate(() => window.__seekTask)
    }
    try {
      await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
      await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
      await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
      await page.clock.install()
      for (const mode of ['retry', 'reload', 'paused-load']) {
        await start(mode)
        await loaded()
        await page.clock.runFor(mode === 'retry' ? 2300 : 3400)
        await ready()
        assert.deepEqual(await page.evaluate(() => window.__seek.audible.filter(e => e.id === 'testVideo02' && e.time < 119.5)), [], 'video zero must stay silent')
        assert.equal(await page.evaluate(() => window.__seek.muted), false)
        if (mode === 'reload') assert((await page.evaluate(() => window.__seek.loads.length)) >= 2, 'ignored seeks reload at startSeconds')
        await stop()
      }

      // An ad can report a different video ID and a clock shorter than the
      // target clip. Let it finish without reloading/rewinding it, even when
      // it lasts longer than the ordinary recovery budget.
      await start('ad')
      await loaded()
      await page.clock.runFor(45000)
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 1)
      assert.deepEqual(await page.evaluate(() => window.__seek.seeks), {})
      assert.equal(await page.evaluate(() => window._recPlayIndex), 0)
      await page.evaluate(() => { window.__seek.ad = false; window.__seek.mode = 'good' })
      await page.clock.runFor(300)
      await ready()
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 1)

      // Mid-roll ads also park the end/stall watchers. Resume the previous
      // content timestamp with a seek, without loading another pre-roll.
      await page.evaluate(() => { window.__seek.ad = true; window.__seek.time = 1; window.__seek.seeks = {} })
      await page.clock.runFor(45000)
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 1)
      assert.deepEqual(await page.evaluate(() => window.__seek.seeks), {})
      await page.evaluate(() => { window.__seek.ad = false })
      await page.clock.runFor(300)
      await ready()
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 1)
      await stop()

      await start('ad')
      await loaded()
      await page.clock.runFor(5000)
      await stop()
      const adCommands = await page.evaluate(() => window.__seek.events.length)
      await page.clock.runFor(5000)
      assert.equal(await page.evaluate(() => window.__seek.events.length), adCommands)

      // YouTube's documented seek behavior can land before the requested
      // timestamp. Rewinding each second made these clips fail every time.
      for (const mode of ['keyframe', 'slow-keyframe']) {
        await start(mode, { start: 187 })
        await loaded()
        await page.clock.runFor(mode === 'keyframe' ? 1800 : 2800)
        await page.waitForFunction(() => !window.seekRequestProcessing && !window.__seek.muted)
        assert.equal(await page.evaluate(() => window.__seek.loads.length), 1)
        assert.equal(await page.evaluate(() => window.__seek.seeks[187]), 1)
        assert.deepEqual(await page.evaluate(() => window.__seek.audible.filter(e => e.time < 186.5)), [], 'keyframe lead-in stays muted')
        await stop()
      }

      // Each seek restarts this delayed response. Retrying every second or
      // reloading at three seconds prevents this otherwise playable clip.
      await start('slow-buffer')
      await loaded()
      await page.clock.runFor(4800)
      await ready()
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 1)
      assert.equal(await page.evaluate(() => window.__seek.seeks[120]), undefined, 'a load that positions the clip is not seeked while it buffers')
      assert.deepEqual(await page.evaluate(() => window.__seek.audible.filter(e => e.time < 119.5)), [])
      await stop()
      // Regular media seeks use the same wait, without the strict-video option.
      await page.evaluate(() => {
        document.body.classList.add('youtube-media-mode')
        window.__ordinarySeek = window.seekToYoutubeTime(125)
      })
      await page.clock.runFor(4800)
      await page.evaluate(() => window.__ordinarySeek)
      assert.equal(await page.evaluate(() => window.seekRequestProcessing), false)
      assert.equal(await page.evaluate(() => window.__seek.seeks[125]), 1)
      assert.equal(await page.evaluate(() => window.__seek.time), 125)
      await page.evaluate(() => { window.ytPlayer.pauseVideo(); document.body.classList.remove('youtube-media-mode') })

      // Original saved manual cards, including same-video transitions. Only
      // the SDK is simulated here; this regression deliberately covers the
      // delayed startup/identity that the live diagnostic cannot exercise
      // when YouTube blocks the runner with a sign-in challenge.
      const saved = savedPlaylists.playlists[1]
      for (const delayIdentity of [false, true]) {
        await start('slow-unstarted', { queue: saved.cards, delayIdentity, startupMs: delayIdentity ? 8000 : 4500 })
        for (let index = 0; index < saved.cards.length; index++) {
          if (index) {
            await page.evaluate(() => { window.__seek.audible = [] })
            await click('#recPlayingNextBtn')
          }
          await page.clock.runFor(delayIdentity ? (!index ? 16800 : 8600) : 5200)
          await page.waitForFunction(index => window._recPlayIndex === index &&
            !window.seekRequestProcessing && !window.__seek.muted && window.__seek.state === 1, index)
          const start = Number(new URL(saved.cards[index].mediaUrl).searchParams.get('t'))
          const state = await page.evaluate(() => ({loads: window.__seek.loads.length,
            audible: window.__seek.audible, seeks: window.__seek.seeks}))
          assert.equal(state.loads, 1, 'pending startup must not cause reloads, including same-video cards')
          // The first card is positioned by its load; later same-video cards need one seek.
          assert.equal(state.seeks[start], index ? 1 : undefined, 'at most one seek, allowed to finish before retrying')
          assert(state.audible.some(e => e.time >= start - 0.5 && e.time < start + 1.5),
            'saved card starts audibly at its own timestamp')
          assert(!state.audible.some(e => e.time < start - 0.5), 'preparation stays silent')
        }
        await stop()
      }

      await start('never')
      await loaded()
      // Stop at the exact boundary: a running fake clock also accumulates
      // wall time between Playwright calls, which can cross the 20s timeout.
      await page.clock.pauseAt(await page.evaluate(() => window.__seek.startedAt + 19000))
      assert.equal(await page.evaluate(() => window._recPlayIndex), 0)
      assert.equal(await page.evaluate(() => window.__seek.muted), true)
      assert.deepEqual(await page.evaluate(() => window.__seek.audible), [])
      await page.clock.fastForward(1500)
      await page.clock.resume()
      await ready(1)
      assert.deepEqual(await page.evaluate(() => window.__seek.audible.filter(e => e.id === 'testVideo02')), [], 'failed clip is skipped instead of playing its beginning')
      await stop()

      // A cached target timestamp while BUFFERING is not a settled seek.
      await start('buffering')
      await loaded()
      await page.clock.runFor(1000)
      assert.equal(await page.evaluate(() => window.__seek.muted), true)
      assert.deepEqual(await page.evaluate(() => window.__seek.audible), [])
      await page.evaluate(() => { window.__seek.mode = 'good'; window.__seek.state = 1 })
      await ready()
      await stop()

      // Navigation and Stop cancel retries without later seek/unmute/pause
      // commands leaking into the replacement item or Practice.
      await start('never')
      await loaded()
      await click('#recPlayingNextBtn')
      await ready(1)
      await page.clock.runFor(3500)
      assert.equal(await page.evaluate(() => window.__seek.time), 180)
      assert.equal(await page.evaluate(() => window.__seek.state), 1)
      await stop()
      await start('never')
      await loaded()
      await stop()
      const commands = await page.evaluate(() => window.__seek.events.length)
      await page.clock.runFor(4000)
      assert.equal(await page.evaluate(() => window.__seek.events.length), commands)
      assert.equal(await page.evaluate(() => window.__seek.state), 2)

      await start('good', { muted: true, sameVideo: true })
      await ready()
      assert.equal(await page.evaluate(() => window.__seek.muted), true, 'preserve intentional mute')
      await page.evaluate(() => { window.__seek.time = 120.2 })
      await page.clock.runFor(200)
      await click('#recPlayingNextBtn')
      await ready(1)
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 1, 'same-video clips seek without redundant loads')
      assert.equal(await page.evaluate(() => window.__seek.muted), true)
      await stop()

      await start('url-only')
      await ready()
      const range = '[00:02:00-00:02:03]'
      const playerTimestamp = page.locator('#recPlayingSubs').getByRole('button', { name: range, exact: true })
      await playerTimestamp.waitFor()
      await page.evaluate(() => { window.__seek.time = 121; window.__seek.events = [] })
      await playerTimestamp.click()
      await ready()
      await stop()

      await start('good')
      await ready()
      await page.clock.runFor(4700)
      assert((await page.evaluate(() => window.__seek.loads.length)) >= 2,
        'a frozen PLAYING clock gets a fresh load')
      await stop()

      await page.evaluate(() => {
        window.__seek.mode = 'practice-reload'
        window.__seek.loads = []
        window.__seek.events = []
        window.openPracticeMode({ single: true, queue: [
          { id: 'testVideo02', source: 'YouTube', word: 'räkna med', timeStart: 120, timeEnd: 123, lineIndex: 1 },
        ] })
      })
      await page.waitForFunction(() => window.__seek.state === 5)
      // Simulate a cue acknowledgement leaving the clock on the wrong time.
      await page.evaluate(() => { window.__seek.time = 0 })
      const practiceTimestamp = page.locator('#practiceMode .practice-front').getByRole('button', { name: range, exact: true })
      await practiceTimestamp.click()
      await page.clock.runFor(3800)
      await page.waitForFunction(() => window.__seek.loads.length > 0 && window.__seek.time === 120 &&
        window.__seek.state === 1 && !window._practicePlayPending)
      assert.deepEqual(await page.evaluate(() => window.__seek.audible.filter(e => e.id === 'testVideo02' && e.time < 119.5)), [])
      await page.evaluate(() => { window.__seek.mode = 'slow-buffer'; window.__seek.seeks = {}; window.__seek.loads = []; window.__seek.audible = [] })
      await practiceTimestamp.click()
      await page.clock.runFor(4800)
      await page.waitForFunction(() => window.__seek.time === 120 && window.__seek.state === 1 && !window._practicePlayPending)
      assert.equal(await page.evaluate(() => window.__seek.seeks[120]), 1)
      assert.equal(await page.evaluate(() => window.__seek.loads.length), 0)
      assert.deepEqual(await page.evaluate(() => window.__seek.audible.filter(e => e.time < 119.5)), [])
      await page.evaluate(() => window.closePracticeMode())
      assert.deepEqual(errors, [])
      console.log(`${mobile ? 'Mobile' : 'Desktop'}: verified Player seeks, retries/reloads, silent preparation, 20s skip, cancellation, same-video clips and mute preservation passed`)
    } catch (error) {
      console.error(await page.evaluate(() => ({ seek: window.__seek, index: window._recPlayIndex, paused: window._recPlayPaused, seeking: window.seekRequestProcessing })))
      throw error
    } finally { await page.close() }
  }
}
module.exports = { checkPlayerSeek }
if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try { await checkPlayerSeek(browser) } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
