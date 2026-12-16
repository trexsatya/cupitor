// The Score panel's Metronome follows a playing local song: clicks while it
// plays (the first one an accent), none while it is paused. Real clicks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 0.5, bpm: 120, marks: [] } }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    const name = baseOf('Blue Bossa')
    await fakeScoreRepo(page, { [DIR + name + '.notation.json']: JSON.stringify(stored, null, 1) + '\n' })
    await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), ['local:Blue Bossa', name])
    await page.setInputFiles('#localFiles', [{ name: 'Blue Bossa.wav', mimeType: 'audio/wav', buffer: makeWav(20) }])
    await page.waitForFunction(() => window.mediaBeingPlayed && window.mediaBeingPlayed.source === 'local' && document.body.classList.contains('local-media-mode'))
    const audio = page.locator('#localMedia audio')
    await audio.evaluate(a => a.pause())
    const panel = page.locator('#songNotationPanel')
    await panel.locator('.notation-metro').waitFor({ state: 'visible' })
    assert.equal(await panel.locator('.notation-metro-vol').inputValue(), '70', 'the volume starts at 70')

    await page.evaluate(() => { window._notationMetronomeClicks = [] })
    await panel.locator('.notation-metro').check()
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window._notationMetronomeClicks.length), 0, 'no clicks while the song is paused')

    await audio.evaluate(a => { a.currentTime = 0; return a.play() })
    await page.waitForTimeout(2200)
    const clicks = await page.evaluate(() => window._notationMetronomeClicks.slice())
    assert(clicks.length >= 3, 'at least 3 clicks in 2 s, got ' + clicks.length)
    assert.equal(clicks[0].accent, true, 'the first click is the accent')

    await audio.evaluate(a => a.pause())
    await page.waitForTimeout(300)
    const n = await page.evaluate(() => window._notationMetronomeClicks.length)
    await page.waitForTimeout(1000)
    assert.equal(await page.evaluate(() => window._notationMetronomeClicks.length), n, 'no new clicks while paused')

    const tempo = panel.locator('.notation-tempo'), more = panel.locator('.notation-more')
    await page.setViewportSize({ width: 600, height: 800 })
    await more.waitFor({ state: 'visible' })
    assert.equal(await tempo.isVisible(), false, 'Tempo is behind More on a narrow screen')
    await more.click()
    await tempo.waitFor({ state: 'visible' })
    assert.equal(await more.textContent(), 'Less')
    await page.setViewportSize({ width: 1280, height: 800 })
    await tempo.waitFor({ state: 'visible' })
    assert.equal(await more.isVisible(), false, 'More is hidden on a wide screen')
    assert.deepEqual(errors, [])
    console.log('The Score panel metronome clicks with a playing song and stops when it pauses; More hides extras when narrow')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
