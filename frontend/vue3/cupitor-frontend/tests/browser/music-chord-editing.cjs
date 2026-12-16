// Chord editing in the song player: tap anywhere in a song, Undo last tap, and
// the position setter. Taps wait on the device until Save changes.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, chordSrt } = require('./music-page.cjs')

async function setup(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo02'))
  const name = await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name)
  const chordPath = 'db/language/music/srts/' + name + '.music.srt'
  await fakeScoreRepo(page, { [chordPath]: chordSrt })
  await page.evaluate(() => window.openSongsDialog())
  await page.locator('#songsDialog .song-row', { hasText: 'HARRY' }).first().click()
  await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'testVideo01' && document.body.classList.contains('youtube-media-mode'))
  await page.locator('#tapChordsBtn').waitFor({ state: 'visible' })
  return { page, errors, chordPath }
}
const at = (page, t) => page.evaluate(t => { window.__yt.time = t }, t)
const setter = page => page.locator('#tapStart').innerText()
async function tap(page, t, chord) {
  await at(page, t)
  await page.locator('#tapChord').fill(chord)
  await page.locator('#tapPanel button', { hasText: 'Tap (Space)' }).click()
}
const tapStatus = page => page.locator('#chordToolsMsg').innerText()

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const failures = []
  const run = async (name, scenario) => { try { await scenario() } catch (e) { failures.push(name + ': ' + e.stack) } }
  try {
    await run('tapAnywhere', async () => {
      const { page, errors, chordPath } = await setup(browser)
      await at(page, 4)
      await page.locator('#tapChordsBtn').click()
      await page.locator('#tapStart').waitFor({ state: 'visible' })
      await tap(page, 4, 'Em')
      assert.equal(await setter(page), '0:04.00')
      await page.locator('#tapLaterBtn').click()
      await page.locator('#tapLaterBtn').click()
      assert.equal(await setter(page), '0:04.10')
      await at(page, 4.2)
      await page.locator('#tapHereBtn').click()
      assert.equal(await setter(page), '0:04.20')
      await tap(page, 5.02, 'Dm')
      await page.locator('#tapUndoBtn').click()
      assert.equal(await setter(page), '0:04.20')
      assert.equal(await page.locator('#tapCount').innerText(), '1 chord tapped')
      await at(page, 6)
      await page.locator('#tapDoneBtn').click()
      await page.locator('#tapPanel').waitFor({ state: 'hidden' })
      assert.equal(await tapStatus(page), 'Done. Press Save changes to save your chords.')
      assert.deepEqual(await page.evaluate(() => window.__repo.commits), [], 'no commit yet')
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (4)')
      await page.waitForFunction(() => /Em/.test(window.allSubtitles.testVideo01.sv))
      await page.locator('#songSaveBtn').click()
      await page.locator('#songSaveMsg', { hasText: 'Saved 4 changes.' }).waitFor({ state: 'visible' })
      assert.equal(await page.evaluate(() => window.__repo.batches.length), 1, 'one commit')
      const saved = await page.evaluate(p => window.__repo.files[p], chordPath)
      assert.equal(saved, '1\n00:00:01,000 --> 00:00:03,000\nC\n\n2\n00:00:03,000 --> 00:00:04,200\nG\n\n3\n00:00:04,200 --> 00:00:05,000\nEm\n\n4\n00:00:05,000 --> 00:00:07,000\nAm\n\n5\n00:00:07,000 --> 00:00:09,000\nF\n')
      // A new session: before any tap the setter shows the chord playing now.
      await at(page, 3.5)
      await page.locator('#tapChordsBtn').click()
      await page.locator('#tapStart').waitFor({ state: 'visible' })
      assert.equal(await setter(page), '0:03.00')
      await tap(page, 10, 'A')
      await at(page, 9)
      await page.locator('#tapDoneBtn').click()
      await page.locator('#chordToolsMsg', { hasText: 'Play past the last tapped chord, then press Done.' }).waitFor({ state: 'visible' })
      assert.equal(await page.locator('#tapPanel').isVisible(), true, 'tap mode stays')
      assert.equal(await page.locator('#importChordsBtn').isVisible(), false, 'import is refused during tap mode')
      const refused = await page.evaluate(() => window._addChordLines('testVideo01', [{ start: 20, end: 22, text: 'G' }]).then(() => 'added', e => e.message))
      assert.equal(refused, 'Finish or cancel tap mode first.')
      await page.locator('#tapPanel button', { hasText: 'Cancel' }).click()
      assert.equal(await page.locator('#tapPanel').isVisible(), false)
      assert.deepEqual(errors, [])
      await page.close()
    })
  } finally { await browser.close() }
  if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
  console.log('music chord editing: ok')
}
main().catch(e => { console.error(e); process.exit(1) })
