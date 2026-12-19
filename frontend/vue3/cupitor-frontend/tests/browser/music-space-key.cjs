// Song player keys: Space plays or pauses the song (YouTube and local), in and
// out of tap mode; Enter in the chord box taps the chord and leaves the box.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav, openChordEdit } = require('./music-page.cjs')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    for (const kind of ['youtube', 'local']) {
      const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
      await fakeScoreRepo(page, {})
      await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
      if (kind === 'youtube') {
        await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
        await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode') && window.mediaBeingPlayed?.link === 'testVideo01')
      } else {
        await page.setInputFiles('#localFiles', { name: 'Keys.wav', mimeType: 'audio/wav', buffer: makeWav(120) })
        await page.waitForFunction(() => document.body.classList.contains('local-media-mode') && document.querySelector('#localMedia audio').readyState >= 1)
      }
      const playing = () => page.evaluate(k => (k === 'youtube' ? window.__yt.state === 1 : !document.querySelector('#localMedia audio').paused), kind)
      const becomes = (want, why) => page.waitForFunction(([k, w]) => (k === 'youtube' ? window.__yt.state === 1 : !document.querySelector('#localMedia audio').paused) === w, [kind, want], { timeout: 3000 }).catch(() => { throw new Error(kind + ': ' + why) })
      const space = async why => { const was = await playing(); await page.keyboard.press('Space'); await becomes(!was, why); await page.waitForTimeout(250); assert.equal(await playing(), !was, kind + ' stays: ' + why) }
      const taps = () => page.locator('#tapCount').innerText()
      await page.waitForTimeout(400)

      await space('Space toggles the song')
      await space('Space toggles it back')
      // Given tap mode: in the chord box Space types, Enter taps and leaves the box
      await openChordEdit(page)
      await page.locator('#tapChordsBtn').click()
      const before = await playing()
      await page.locator('#tapChord').press('Enter')
      await page.locator('#chordToolsMsg', { hasText: 'Type a chord first.' }).waitFor({ state: 'visible' })
      assert.equal(await page.evaluate(() => document.activeElement.id), 'tapChord', 'an empty box keeps the cursor')
      await page.keyboard.type('C ')
      assert.equal(await page.locator('#tapChord').inputValue(), 'C ')
      assert.equal(await playing(), before, 'Space in the chord box leaves the song alone')
      assert.equal(await taps(), '0 chords tapped')
      await page.keyboard.press('Enter')
      assert.equal(await taps(), '1 chord tapped')
      assert.notEqual(await page.evaluate(() => document.activeElement.id), 'tapChord', 'Enter leaves the box')
      await space('Space after Enter toggles the song')
      assert.equal(await taps(), '1 chord tapped', 'Space does not tap')
      // A clicked button does not take Space; one reached by keyboard does
      await page.locator('#tapLaterBtn').click()
      await space('Space after a mouse click toggles the song')
      const was = await playing()
      await page.locator('#tapUndoBtn').focus()
      await page.keyboard.press('Space')
      assert.equal(await taps(), '0 chords tapped', 'Space presses a button that has the keyboard focus')
      assert.equal(await playing(), was)
      // Stay paused: clicking a line goes there and pauses; off, it plays from there
      await page.locator('#tapPanel button', { hasText: 'Cancel' }).click()
      await page.evaluate(() => window._addChordLines(window.mediaBeingPlayed.link, [{ start: 30, end: 33, text: 'Am' }, { start: 33, end: 36, text: 'F' }]))
      const panel = page.locator(kind === 'youtube' ? '#youtubeCaptionPanel' : '#localCaptionPanel')
      const time = () => page.evaluate(k => (k === 'youtube' ? window.__yt.time : document.querySelector('#localMedia audio').currentTime), kind)
      const line = text => panel.locator('.cup-sub-cue', { hasText: text }).last().locator('.cup-sub-time')
      if (!(await playing())) await space('play before the line click')
      await panel.locator('[data-act="stay-paused"]').click()
      await line('Am').click()
      await becomes(false, 'a line click leaves the song paused')
      await page.waitForTimeout(300)
      assert.equal(await playing(), false)
      assert(Math.abs(await time() - 30) < 0.1, kind + ' is at the line: ' + await time())
      await openChordEdit(page)
      await page.locator('#chordEditRow .chord-edit-name', { hasText: 'Am' }).waitFor({ state: 'visible' })
      await space('Space plays on from there')
      await panel.locator('[data-act="stay-paused"]').click()
      await space('pause')
      await line('F').click()
      await becomes(true, 'with the button off a line click plays')
      // A dialog on top owns Space
      await page.evaluate(() => { document.activeElement.blur(); window.openSongsDialog() })
      await page.locator('#songsFilter').waitFor({ state: 'visible' })
      await page.keyboard.press('Space')
      await page.waitForTimeout(200)
      assert.equal(await playing(), true)
      // and still closes with Esc after a click inside it
      await page.locator('#songsAddNew').click()
      await page.keyboard.press('Escape')
      await page.locator('#songsFilter').waitFor({ state: 'hidden' })
      if (kind === 'youtube') {
        await page.evaluate(() => { document.activeElement.blur(); window.__yt.state = 3 })
        await page.keyboard.press('Space')
        assert.equal(await page.evaluate(() => window.__yt.state), 2, 'Space stops a buffering song')
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally { await browser.close() }
  console.log('Space plays and pauses the song; Enter taps the chord')
}
main().catch(e => { console.error(e); process.exit(1) })
