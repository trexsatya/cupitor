// Touch phones: with chords, the edit row and Save changes all showing, the
// local play button and the YouTube video stay in view and reachable.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav, openChordEdit } = require('./music-page.cjs')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  // Every page the helper opens is a touch phone.
  for (const open of ['newPage', 'newContext']) {
    const real = browser[open].bind(browser)
    browser[open] = options => real({ ...options, isMobile: true, hasTouch: true })
  }
  try {
    for (const [width, height] of [[390, 664], [360, 740]]) {
      for (const kind of ['local', 'youtube']) {
        const { page, errors } = await openMusicPage(browser, { width, height, signedIn: true })
        await fakeScoreRepo(page, {})
        await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
        assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true)
        assert.equal(await page.locator('#searchText').getAttribute('placeholder'), 'Search your songs…')
        if (kind === 'local') {
          await page.setInputFiles('#localFiles', { name: 'Keys.wav', mimeType: 'audio/wav', buffer: makeWav(120) })
          await page.waitForFunction(() => document.body.classList.contains('local-media-mode') && document.querySelector('#localMedia audio').readyState >= 1)
        } else {
          await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
          await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
        }
        await page.evaluate(() => window._addChordLines(window.mediaBeingPlayed.link, [{ start: 0, end: 5, text: 'Am' }, { start: 15, end: 19, text: 'F' }]))
        await openChordEdit(page)
        await page.locator('#chordEditRow').waitFor({ state: 'visible' })
        await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
        const seen = await page.evaluate(selector => {
          const el = document.querySelector(selector), r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return { height: r.height, reachable: !!hit && (el === hit || el.contains(hit)) }
        }, kind === 'local' ? '#localMedia .mejs__playpause-button' : '#youtubePlayer')
        const where = `${kind} at ${width}x${height}: ${JSON.stringify(seen)}`
        assert(seen.reachable, where)
        if (kind === 'youtube') assert(seen.height >= 100, where)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll')
        assert.deepEqual(errors, [])
        await page.close()
      }
    }
  } finally { await browser.close() }
  console.log('On a touch phone the play button and the video stay reachable')
}
main().catch(e => { console.error(e); process.exit(1) })
