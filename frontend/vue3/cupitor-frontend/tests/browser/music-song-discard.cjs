// Songs list: a song that exists only as waiting changes has Discard changes
// (no Delete); a song on GitHub has Delete (no Discard). Discarding writes nothing.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav } = require('./music-page.cjs')

const KEY = 'cupitor:songChanges:trexsatya/trexsatya.github.io:music'
const ENTRY = { name: 'On this device || Bar || local-0badc0de', source: 'local' }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo02'))
    await fakeScoreRepo(page, {})
    await page.evaluate(() => { window.__confirms = []; window.__confirmAnswer = false; window.confirm = m => { window.__confirms.push(m); return window.__confirmAnswer } })
    // Given a song that is only waiting changes (a chord change and a score change)
    await page.evaluate(async e => {
      await window._songChanges.open('local:Bar')
      window._songChanges.editChords('local:Bar', '1\n00:00:01,000 --> 00:00:02,000\nC\n', 1, e)
      window._songChanges.editScore('local:Bar', { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, e)
    }, ENTRY)
    await page.evaluate(() => window.openSongsDialog())
    const item = link => page.locator(`#songsDialog .song-item:has(.song-row[data-link="${link}"])`)
    await item('local:Bar').waitFor()
    // Then it shows Discard changes and no Delete; a GitHub song shows Delete and no Discard
    assert.equal(await item('local:Bar').locator('.song-discard').count(), 1)
    assert.equal(await item('local:Bar').locator('button.song-delete:not(.song-discard)').count(), 0)
    assert.equal(await item('testVideo01').locator('button.song-delete:not(.song-discard)').count(), 1)
    assert.equal(await item('testVideo01').locator('.song-discard').count(), 0)
    // When the learner cancels the confirm, the song stays
    await item('local:Bar').locator('.song-discard').click()
    const asked = await page.evaluate(() => window.__confirms)
    assert.equal(asked.length, 1)
    assert.match(asked[0], /^Discard unsaved chords and score for .*Bar.*\? This can't be undone\.$/)
    assert.equal(await page.locator('#songsDialog .song-row[data-link="local:Bar"]').count(), 1)
    assert.equal(await page.evaluate(() => window._songChanges.count('local:Bar')), 2)
    // When the learner confirms, it leaves the list and the device, and nothing is written
    await page.evaluate(() => { window.__confirmAnswer = true })
    await item('local:Bar').locator('.song-discard').click()
    await page.waitForFunction(() => !document.querySelector('#songsDialog .song-row[data-link="local:Bar"]'))
    assert.equal(await page.evaluate(k => 'local:Bar' in JSON.parse(localStorage.getItem(k) || '{}'), KEY), false)
    assert.equal(await page.evaluate(() => window._songChanges.count('local:Bar')), 0)
    assert.deepEqual(await page.evaluate(() => window.__repo.batches), [])
    assert.deepEqual(await page.evaluate(() => window.__repo.commits), [])
    assert.equal(await page.locator('#songsDialog .song-row[data-link="testVideo01"]').count(), 1, 'other songs stay')

    // Given a waiting-only song that is open in the player
    const openBar = async () => {
      await page.setInputFiles('#localFiles', { name: 'Baz.wav', mimeType: 'audio/wav', buffer: makeWav(5) })
      await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'local:Baz' && document.body.classList.contains('local-media-mode'))
      await page.evaluate(async e => {
        await window._songChanges.open('local:Baz')
        window._songChanges.editScore('local:Baz', { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, e)
      }, { name: 'On this device || Baz || local-0badc0de', source: 'local' })
    }
    await openBar()
    // When a save is running for it, Then it has no Discard button
    await page.evaluate(() => {
      const orig = window.GitHubUtils.commitMultipleFiles
      window.__hold = new Promise(r => { window.__release = r })
      window.GitHubUtils.commitMultipleFiles = async o => { window.__held = true; await window.__hold; return orig(o) }
    })
    await page.evaluate(() => { window.saveSongChanges() })
    await page.waitForFunction(() => window.__held === true)
    await page.evaluate(() => { $('#songsDialog').dialog('close'); window.openSongsDialog() })
    await page.locator('#songsDialog .song-row[data-link="local:Baz"]').waitFor()
    assert.equal(await page.locator('#songsDialog .song-discard').count(), 0, 'no Discard while its save runs')
    await page.evaluate(() => { $('#songsDialog').dialog('close'); window.__release() })
    await page.waitForFunction(() => window.__repo.batches.length === 1)
    await page.waitForFunction(() => window._songChanges.count('local:Baz') === 0)
    // Given another waiting-only song open in the player
    await page.evaluate(() => { window.GitHubUtils.commitMultipleFiles = async () => { throw new Error('no write expected') } })
    await page.setInputFiles('#localFiles', { name: 'Qux.wav', mimeType: 'audio/wav', buffer: makeWav(5) })
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'local:Qux')
    await page.evaluate(async e => {
      await window._songChanges.open('local:Qux')
      window._songChanges.editScore('local:Qux', { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, e)
    }, { name: 'On this device || Qux || local-0badc0df', source: 'local' })
    // When it is discarded
    await page.evaluate(() => { window.__confirmAnswer = true; window.openSongsDialog() })
    await page.locator('#songsDialog .song-item:has(.song-row[data-link="local:Qux"]) .song-discard').click()
    // Then the player closes and no waiting change comes back
    await page.waitForFunction(() => window.mediaBeingPlayed == null)
    assert.equal(await page.evaluate(() => document.body.classList.contains('local-media-mode')), false)
    await page.waitForTimeout(800)
    assert.deepEqual(await page.evaluate(() => window._songChanges.pending().map(p => p.link)), [])
    assert.equal(await page.evaluate(k => 'local:Qux' in JSON.parse(localStorage.getItem(k) || '{}'), KEY), false)
    assert.deepEqual(errors, [])
    await page.close()
  } finally { await browser.close() }
  console.log('Discard changes removes a song that exists only as waiting changes; nothing is written')
}
main().catch(e => { console.error(e); process.exit(1) })
