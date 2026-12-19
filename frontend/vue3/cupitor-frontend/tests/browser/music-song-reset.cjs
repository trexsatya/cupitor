// Starting over on a song: Remove notation, Discard changes in the song
// player, and the local player's Speed list.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml, chordSrt, openSyncBar, openScoreMenu, openChordEdit, openChordMenu } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const score = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }
const wav = name => ({ name, mimeType: 'audio/wav', buffer: makeWav(20) })

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    for (const [width, height] of [[1280, 720], [390, 780]]) {
      const { page, errors } = await openMusicPage(browser, { width, height, signedIn: true })
      const name = 'On this device || Bar || local-0badc0de'
      const scorePath = DIR + name + '.notation.json', chordPath = DIR + name + '.music.srt'
      await fakeScoreRepo(page, { [scorePath]: JSON.stringify(score, null, 1) + '\n', [chordPath]: chordSrt })
      await page.evaluate(n => {
        window.srts.push({ link: 'local:Bar', name: n, source: 'local' })
        window.__asked = []; window.__answer = true
        window.confirm = m => { window.__asked.push(m); return window.__answer }
      }, name)
      const open = async stem => {
        await page.setInputFiles('#localFiles', wav(stem + '.wav'))
        await page.waitForFunction(l => window.mediaBeingPlayed?.link === l && document.body.classList.contains('local-media-mode'), 'local:' + stem)
      }
      const count = link => page.evaluate(l => window._songChanges.count(l), link)
      const rate = () => page.evaluate(() => document.querySelector('#localMedia audio').playbackRate)
      const panel = page.locator('#songNotationPanel')
      const showScore = async () => { if (await page.locator('#songScoreBtn').getAttribute('aria-pressed') !== 'true') await page.locator('#songScoreBtn').click() }
      const remove = async () => {
        await openScoreMenu(page, panel)
        await panel.locator('.notation-remove').click()
      }

      // Speed: a song starts at 1x; the choice applies at once and to the next file
      await open('Bar')
      await page.waitForFunction(() => !!document.querySelector('#songScoreBtn:not([style*="none"])'))
      assert.equal(await rate(), 1)
      const box = await page.locator('#localSpeed').boundingBox()
      assert(box && box.x >= 0 && box.x + box.width <= width, 'the Speed list is on screen')
      await page.locator('#localSpeed').selectOption('0.7')
      assert.equal(await rate(), 0.7)
      await open('Foo')
      await page.waitForFunction(() => document.querySelector('#localMedia audio').readyState >= 1)
      assert.equal(await rate(), 0.7, 'the next file keeps the speed')
      assert.equal(await page.locator('#localSpeed').inputValue(), '0.7')

      // Given a song on GitHub with a score, When its notation is removed
      await open('Bar')
      await page.waitForTimeout(300)
      await showScore()
      await openSyncBar(page, panel)
      await remove()
      // Then the sources show, it waits on the device, and GitHub still has the score
      await panel.locator('.notation-import').first().waitFor({ state: 'visible' })
      assert.equal(await count('local:Bar'), 1)
      assert.equal(await page.evaluate(p => p in window.__repo.files, scorePath), true)
      // When Discard changes is cancelled, nothing happens; when confirmed, the score is back and the song stays open
      await page.evaluate(() => { window.__answer = false; window.__asked = [] })
      await page.locator('#songDiscardBtn').click()
      assert.deepEqual(await page.evaluate(() => window.__asked), ["Discard 1 unsaved change? The song goes back to the version on GitHub. This can't be undone."])
      assert.equal(await count('local:Bar'), 1)
      await page.evaluate(() => { window.__answer = true })
      await page.evaluate(() => {
        const read = window.GitHubUtils.getFile
        window.__held = new Promise(r => { window.__release = r })
        window.GitHubUtils.getFile = async (...a) => { await window.__held; return read(...a) }
      })
      await page.locator('#songDiscardBtn').click()
      // While GitHub is read, nothing can be edited or saved
      await page.waitForFunction(() => document.getElementById('songNotationPanel').inert && document.getElementById('chordTools').inert)
      assert.equal(await page.locator('#songSaveBtn').isDisabled(), true)
      await page.evaluate(() => window.__release())
      await openSyncBar(page, panel)
      await page.waitForFunction(() => !document.getElementById('songNotationPanel').inert && !document.getElementById('chordTools').inert)
      assert.equal(await count('local:Bar'), 0)
      assert.equal(await page.locator('#songDiscardBtn').isVisible(), false)
      assert.equal(await page.evaluate(() => window.__repo.batches.length), 0, 'nothing was written')
      // When it is removed again and saved, the score file is deleted and the chords stay
      await remove()
      await page.locator('#songSaveBtn').click()
      await page.waitForFunction(p => !(p in window.__repo.files), scorePath)
      await page.locator('#songSaveMsg', { hasText: 'Saved 1 change.' }).waitFor({ state: 'visible' })
      assert.deepEqual(await page.evaluate(() => window.__repo.batches), [[scorePath]])
      assert.equal(await page.evaluate(p => window.__repo.files[p], chordPath), chordSrt)

      // Given a new song (not on GitHub) with a chord and a score waiting
      await open('New')
      await page.waitForTimeout(300)
      await page.evaluate(async s => {
        await window._addChordLines('local:New', [{ start: 1, end: 3, text: 'Am' }])
        window._songChanges.editScore('local:New', s)
      }, score)
      await page.locator('#songDiscardBtn').waitFor({ state: 'visible' })
      await page.evaluate(() => { window.__asked = [] })
      // When its changes are discarded
      await page.locator('#songDiscardBtn').click()
      // Then the song stays open and empty, is not listed, and nothing is written
      await page.waitForFunction(() => window._songChanges.count('local:New') === 0)
      assert.deepEqual(await page.evaluate(() => window.__asked), ["Discard 2 unsaved changes? The song starts empty again. This can't be undone."])
      await page.locator('#songDiscardBtn').waitFor({ state: 'hidden' })
      assert.equal(await page.evaluate(() => window.mediaBeingPlayed.link), 'local:New')
      assert.equal(await page.evaluate(() => window.allSubtitles['local:New']?.sv || ''), '')
      assert.equal(await page.evaluate(() => window._songChanges.pending().length), 0)
      assert.equal(await page.evaluate(() => window.__repo.batches.length), 1)
      // And new chords can be added to it again
      await page.evaluate(() => window._addChordLines('local:New', [{ start: 1, end: 3, text: 'C' }]))
      assert.equal(await count('local:New'), 1)
      assert.match(await page.evaluate(() => window._songChanges.shown('local:New').chords), /C/)
      assert.doesNotMatch(await page.evaluate(() => window._songChanges.shown('local:New').chords), /Am/)
      // Given a song whose chords end at 0:03, When a chord is tapped at 0:05 while the song is paused, moved a little, and Done is pressed
      await showScore().catch(() => {})
      if (width < 1000) await page.locator('#songScoreBtn').click() // the open score hides the chord tools on a phone
      await page.evaluate(() => { const a = document.querySelector('#localMedia audio'); a.pause(); a.currentTime = 5 })
      await openChordEdit(page)
      await page.locator('#tapChordsBtn').click()
      await page.locator('#tapChord').fill('Em')
      await page.locator('#tapChord').press('Enter')
      await page.locator('#tapLaterBtn').click()
      await page.locator('#tapDoneBtn').click()
      await page.locator('#chordToolsMsg', { hasText: 'Done. Press Save changes' }).waitFor({ state: 'visible' })
      // Then the chord is kept, to the end of the song
      assert.match(await page.evaluate(() => window._songChanges.shown('local:New').chords), /00:00:05,050 --> 00:00:20,000\nEm/)

      // When the chords are exported, Then the file holds what is shown, unsaved changes included
      await openChordMenu(page)
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportChordsBtn').click()])
      assert.equal(download.suggestedFilename(), 'New chords.srt')
      assert.equal(require('node:fs').readFileSync(await download.path(), 'utf8'), '1\n00:00:01,000 --> 00:00:05,050\nC\n\n2\n00:00:05,050 --> 00:00:20,000\nEm\n')
      // When Clear all chords is cancelled nothing changes; when confirmed every chord goes, as one waiting change
      const before = await count('local:New')
      await page.evaluate(() => { window.__asked = []; window.__answer = false })
      await openChordEdit(page)
      await page.locator('#chordClearBtn').click()
      await page.waitForFunction(() => window.__asked.length === 1)
      assert.deepEqual(await page.evaluate(() => window.__asked), ['Remove all 2 chords from this song? Save changes then removes them from GitHub too.'])
      assert.equal(await count('local:New'), before)
      await page.evaluate(() => { window.__answer = true })
      await openChordEdit(page)
      await page.locator('#chordClearBtn').click()
      await page.locator('#chordToolsMsg', { hasText: 'All chords removed.' }).waitFor({ state: 'visible' })
      assert.equal(await page.evaluate(() => window._songChanges.shown('local:New').chords), '')
      assert.equal(await count('local:New'), before + 1)
      await page.locator('#chordEditRow').waitFor({ state: 'hidden' })
      // A YouTube song on GitHub: clear, save, and it opens again with no chords and no error
      const ytPath = DIR + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.music.srt'
      await page.evaluate(([p, t]) => { window.__repo.files[p] = t }, [ytPath, chordSrt])
      const openYt = async () => {
        await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
        await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode') && window.mediaBeingPlayed?.link === 'testVideo01')
        await page.waitForTimeout(500)
      }
      await openYt()
      await openChordEdit(page)
      await page.locator('#chordClearBtn').click()
      await page.waitForFunction(() => window._songChanges.count('testVideo01') === 1)
      await page.locator('#songSaveBtn').click()
      await page.waitForFunction(p => window.__repo.files[p] === '', ytPath)
      await page.locator('#songSaveMsg', { hasText: 'Saved 1 change.' }).waitFor({ state: 'visible' })
      // A song without chords says so
      await open('Empty')
      await page.waitForTimeout(300)
      if (width < 1000 && await page.locator('#songScoreBtn').getAttribute('aria-pressed') === 'true') await page.locator('#songScoreBtn').click()
      await openChordMenu(page)
      await page.locator('#exportChordsBtn').click()
      await page.locator('#chordToolsMsg', { hasText: 'This song has no chords to export.' }).waitFor({ state: 'visible' })
      await openYt()
      assert.equal(await page.locator('#chordEditRow').isVisible(), false, 'the cleared song has no chords')
      assert.equal(await page.evaluate(() => (window.subtitles || []).length), 0)
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally { await browser.close() }
  console.log('Remove notation, Discard changes and the local Speed list work on desktop and phone')
}
main().catch(e => { console.error(e); process.exit(1) })
