// On the music page, Play can wait before it starts and Loop can rest between repeats:
// Given Loop on a one-bar segment and a gap of 0.5 s, when it plays, then each repeat starts 0.5 s
// after the last note ends; and turning Loop off in that quiet stops playback.
// Given a start delay of 1 s, when Play is pressed, then nothing plays for that second and then it
// plays; that holds when Play is pressed again while the segment still plays; the delay counts
// while the instrument loads; and Pause before it plays cancels the start. A script's playBars step is not the Play button, so it does not wait.
// Both settings are kept for the next visit.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMenu, openDrawerTab, serveMusicApp, scoreXml } = require('./music-page.cjs')

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH, args: ['--autoplay-policy=no-user-gesture-required'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const app = serveMusicApp(scoreXml)
    let slowSamples = false   // instrument samples answer after 2 s, as on a slow network
    await page.route('**/*', async route => {
      if (slowSamples && route.request().url().includes('/midi-js-soundfonts/')) await new Promise(r => setTimeout(r, 2000))
      return app(route)
    })
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    const transport = () => page.evaluate(() => ({ state: Tone.Transport.state, seconds: Tone.Transport.seconds, loopEnd: Tone.Transport.loopEnd }))
    const toasts = () => page.locator('#toastHost').innerText().catch(() => '')
    const setField = async (id, value) => { await openMenu(page, 'play'); await page.locator(id).fill(value); await page.locator(id).dispatchEvent('change') }
    // The countdown shown while Play waits: its number, or null when it is not shown.
    const countdown = () => page.evaluate(() => { const el = document.getElementById('startCountdown'); return el && el.getBoundingClientRect().height > 0 ? el.querySelector('.start-countdown-num').textContent : null })
    const cursorShown = () => page.evaluate(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return !!c && c.style.display !== 'none' })
    const noCountdown = () => page.waitForFunction(() => { const el = document.getElementById('startCountdown'); return !el || el.getBoundingClientRect().height === 0 }, null, { timeout: 1000 })
    const started = (timeout = 5000) => page.waitForFunction(() => Tone.Transport.state === 'started', null, { timeout })

    // A one-bar segment at tempo 240: four quarter notes, one second.
    await page.locator('#tempoInput').fill('240')
    await openMenu(page, 'seg')
    await page.locator('#segFrom').fill('1')
    await openMenu(page, 'seg')
    await page.locator('#segTo').fill('1')

    // The gap rests between repeats. (This first Play also loads the instrument.)
    await page.click('[data-for="loopChk"]')
    await page.click('#playBtn')
    await started(15000)
    const end = (await transport()).loopEnd
    assert.ok(Math.abs(end - 1) < 0.05, `the loop is the one bar without a gap: ${end}`)
    await setField('#loopGapSec', '0.5')
    assert.ok(Math.abs((await transport()).loopEnd - (end + 0.5)) < 1e-6, 'a new gap applies to the loop that is running')
    const seen = []
    for (let i = 0; i < 50; i++) { seen.push((await transport()).seconds); await page.waitForTimeout(50) }
    assert.ok(seen.some(s => s > end + 0.05 && s < end + 0.5), `it rests after the last note: ${seen.map(s => s.toFixed(2))}`)
    assert.ok(seen.some((s, i) => i && s < seen[i - 1]), `and then repeats: ${seen.map(s => s.toFixed(2))}`)

    // Loop off in the quiet stops at once. Toggled in the page, so it lands inside the gap.
    const inGap = await page.evaluate(e => new Promise(resolve => {
      const poll = () => {
        if (Tone.Transport.seconds > e + 0.05 && Tone.Transport.seconds < e + 0.4) {
          const at = Tone.Transport.seconds
          document.querySelector('[data-for="loopChk"]').click()
          resolve(at)
        } else setTimeout(poll, 5)
      }
      poll()
    }), end)
    assert.ok(inGap > end, `Loop went off in the gap: ${inGap}`)
    await page.waitForFunction(() => Tone.Transport.state === 'stopped', null, { timeout: 1000 })

    // The start delay: nothing plays for that second, then it plays.
    // A countdown shows the seconds left, then goes away when it plays.
    await setField('#startDelaySec', '2')
    await page.click('#playBtn')
    assert.match(await toasts(), /Starting in 2 s…/)
    assert.equal(await countdown(), '2', 'the countdown starts at the delay')
    assert.equal(await cursorShown(), false, 'the cursor waits for playing to start')
    await page.waitForTimeout(1300)
    assert.equal(await countdown(), '1', 'and counts down')
    assert.equal((await transport()).state, 'stopped', 'nothing plays during the start delay')
    await started(8000)
    await noCountdown()
    await page.waitForFunction(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return c && c.style.display !== 'none' }, null, { timeout: 2000 })
    await setField('#startDelaySec', '1')

    await page.waitForFunction(() => Tone.Transport.state === 'stopped', null, { timeout: 3000 })

    // Play again while a two-bar (two second) segment still plays: it goes quiet at once, waits,
    // and plays again.
    await openMenu(page, 'seg')
    await page.locator('#segTo').fill('2')
    await page.click('#playBtn')
    await started(8000)
    await page.waitForTimeout(200)
    await page.click('#playBtn')
    await page.waitForTimeout(300)
    assert.equal((await transport()).state, 'stopped', 'the segment goes quiet for the delay')
    await started(8000)
    assert.doesNotMatch(await toasts(), /Start cancelled/)
    await page.waitForFunction(() => Tone.Transport.state === 'stopped', null, { timeout: 4000 })
    await openMenu(page, 'seg')
    await page.locator('#segTo').fill('1')

    // The delay counts from the press while the instrument loads, and Pause cancels it even when
    // the delay is over but loading is not.
    slowSamples = true
    await page.click('#playBtn')
    await page.waitForTimeout(1300)
    assert.equal(await countdown(), '…', 'the delay is over and the instrument still loads')
    await page.click('#pauseBtn')
    await noCountdown()   // at once, not when the instrument has loaded
    await page.waitForTimeout(1500)
    assert.equal((await transport()).state, 'stopped', 'Pause while loading cancels the start')
    assert.match(await page.locator('#pauseBtn').innerText(), /Pause/, 'nothing is left paused')
    slowSamples = false

    // Pause during the delay cancels the start.
    await page.click('#playBtn')
    await page.waitForTimeout(200)
    assert.equal(await countdown(), '1')
    await page.click('#pauseBtn')
    assert.match(await toasts(), /Start cancelled\./)
    await noCountdown()
    await page.waitForTimeout(1500)
    assert.equal((await transport()).state, 'stopped', 'a cancelled start never plays')
    assert.match(await page.locator('#pauseBtn').innerText(), /Pause/, 'nothing is left paused')

    // A script step plays at once, without the start delay.
    await setField('#startDelaySec', '30')
    await openDrawerTab(page, 'script')
    await page.locator('#scriptText').fill('Bar one > playBars(1,1)')
    await page.locator('#scriptText').dispatchEvent('input')
    await page.click('#scriptRunBtn')
    await started(8000)
    await page.click('#scriptStopBtn')

    await page.reload()
    await page.locator('#osmdPreview svg').first().waitFor()
    assert.equal(await page.locator('#startDelaySec').inputValue(), '30', 'the start delay is kept for the next visit')
    assert.equal(await page.locator('#loopGapSec').inputValue(), '0.5', 'the gap is kept for the next visit')
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
  console.log('Music Play waits out its start delay, also when pressed again while playing; Pause cancels it; scripts do not wait; Loop rests for the gap between repeats')
}
main().catch(e => { console.error(e.stack || e); process.exitCode = 1 })
