// Score changes wait on the device until Save changes. A song that changed on
// another device is never overwritten: Save writes nothing and the player
// offers Reload theirs or Keep mine. Changes of one song never reach another.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo, stubYoutube, chordSrt, openSyncBar } = require('./music-page.cjs')

const txt = o => JSON.stringify(o, null, 1) + '\n'
const scoreA = { source: { kind: 'file', name: 'A.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }
const scoreB = { source: { kind: 'file', name: 'B.musicxml' }, xml: scoreXml.replace('Piano', 'Guitar'), timing: { anchor: 20, bpm: 90, marks: [] } }

async function setup(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo02'))
  const names = await page.evaluate(() => ['testVideo01', 'testVideo02'].map(l => window.srts.find(s => s.link === l).name))
  const stems = names.map(n => 'db/language/music/srts/' + n)
  const files = { [stems[0] + '.notation.json']: txt(scoreA), [stems[1] + '.notation.json']: txt(scoreB), [stems[0] + '.music.srt']: chordSrt, [stems[1] + '.music.srt']: chordSrt }
  await fakeScoreRepo(page, files)
  return { page, errors, pA: stems[0] + '.notation.json', pB: stems[1] + '.notation.json' }
}
const repo = (page, p) => page.evaluate(p => JSON.parse(window.__repo.files[p]), p)
const anotherDevice = (page, p, change) => page.evaluate(([p, change]) => {
  const j = JSON.parse(window.__repo.files[p]); Object.assign(j.timing, change.timing); j.source.name = change.name
  window.__repo.files[p] = JSON.stringify(j, null, 1) + '\n'
}, [p, change])
const anchorOf = (page, link) => page.evaluate(l => window._songChanges.shown(l).notation.timing.anchor, link)
const commitPaths = page => page.evaluate(() => window.__repo.commits.map(c => c.path))
async function openSong(page, name, link) {
  await page.evaluate(() => window.openSongsDialog())
  await page.locator('#songsDialog .song-row', { hasText: name }).first().click()
  await page.waitForFunction(l => window.mediaBeingPlayed?.link === l && document.body.classList.contains('youtube-media-mode'), link)
  await openSyncBar(page, '#songNotationPanel')
}
async function tapBar1(page, time) {
  await page.evaluate(t => { window.__yt.time = t; window.__yt.hold = true }, time)
  await page.locator('#songNotationPanel .notation-bar1').click()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const failures = []
  const run = async (name, scenario) => { try { await scenario() } catch (e) { failures.push(name + ': ' + e.message) } }
  try {
    await run('reload keeps the device changes', async () => {
      const { page, errors, pA } = await setup(browser)
      await openSong(page, 'HARRY', 'testVideo01')
      await tapBar1(page, 33)
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (1)')
      const files = await page.evaluate(() => window.__repo.files)
      await page.reload({ waitUntil: 'networkidle' })
      await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
      await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
      await stubYoutube(page)
      await fakeScoreRepo(page, files)
      await openSong(page, 'HARRY', 'testVideo01')
      await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (1)')
      assert.equal(await anchorOf(page, 'testVideo01'), 33, 'the panel shows the device anchor')
      assert.equal((await repo(page, pA)).timing.anchor, 10, 'GitHub still has the saved anchor')
      assert.deepEqual(await commitPaths(page), [], 'no commit was made')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('a conflict writes nothing; Reload theirs takes GitHub\'s', async () => {
      const { page, errors, pA } = await setup(browser)
      await openSong(page, 'HARRY', 'testVideo01')
      await tapBar1(page, 33)
      await anotherDevice(page, pA, { timing: { anchor: 77 }, name: 'A-other-device.musicxml' })
      await page.locator('#songSaveBtn').click()
      await page.locator('#songConflict').waitFor({ state: 'visible' })
      assert.match(await page.locator('#songConflict').innerText(), /This song changed on another device\./)
      assert.deepEqual(await commitPaths(page), [], 'nothing was written')
      assert.equal((await repo(page, pA)).timing.anchor, 77)
      await page.locator('#songReloadTheirsBtn').click()
      await page.locator('#songChanges').waitFor({ state: 'hidden' })
      assert.equal(await anchorOf(page, 'testVideo01'), 77, "the panel shows GitHub's anchor")
      const kept = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('cupitor:songChanges')).map(k => Object.keys(JSON.parse(localStorage[k]))).flat())
      assert.deepEqual(kept, [], 'nothing is left on the device')
      assert.deepEqual(await commitPaths(page), [])
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('Keep mine writes the device version in one commit', async () => {
      const { page, errors, pA } = await setup(browser)
      await page.evaluate(() => { window.confirm = () => true })
      await openSong(page, 'HARRY', 'testVideo01')
      await tapBar1(page, 33)
      await anotherDevice(page, pA, { timing: { anchor: 77 }, name: 'A-other-device.musicxml' })
      await page.locator('#songSaveBtn').click()
      await page.locator('#songConflict').waitFor({ state: 'visible' })
      await page.locator('#songKeepMineBtn').click()
      await page.locator('#songSaveMsg', { hasText: 'Saved 1 change.' }).waitFor({ state: 'visible' })
      assert.deepEqual(await commitPaths(page), [pA])
      assert.equal(await page.evaluate(() => window.__repo.batches.length), 1, 'one commit')
      assert.equal((await repo(page, pA)).timing.anchor, 33, 'the device anchor is on GitHub')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('Keep mine after GitHub changed again is a conflict again', async () => {
      const { page, errors, pA } = await setup(browser)
      await page.evaluate(() => { window.confirm = () => true })
      await openSong(page, 'HARRY', 'testVideo01')
      await tapBar1(page, 33)
      await anotherDevice(page, pA, { timing: { anchor: 77 }, name: 'A-other-device.musicxml' })
      await page.locator('#songSaveBtn').click()
      await page.locator('#songConflict').waitFor({ state: 'visible' })
      await anotherDevice(page, pA, { timing: { anchor: 88 }, name: 'A-third-device.musicxml' })
      await page.locator('#songKeepMineBtn').click()
      await page.waitForFunction(() => !document.querySelector('#songKeepMineBtn').disabled)
      await page.locator('#songConflict').waitFor({ state: 'visible' })
      assert.deepEqual(await commitPaths(page), [], 'nothing was written')
      assert.equal((await repo(page, pA)).timing.anchor, 88)
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (1)', 'the device version is still waiting')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('changes of song A never land in song B', async () => {
      const { page, errors, pA, pB } = await setup(browser)
      await openSong(page, 'HARRY', 'testVideo01')
      await tapBar1(page, 33)
      await openSong(page, 'Höns', 'testVideo02')
      await page.locator('#songChanges').waitFor({ state: 'hidden' })
      await tapBar1(page, 44)
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (1)', "B shows only B's changes")
      await page.locator('#songSaveBtn').click()
      await page.waitForFunction(() => window.__repo.commits.length === 1)
      assert.deepEqual(await commitPaths(page), [pB], 'only B was written')
      const b = await repo(page, pB), a = await repo(page, pA)
      assert.equal(b.timing.anchor, 44); assert.equal(b.source.name, 'B.musicxml'); assert(b.xml.includes('Guitar'))
      assert.equal(a.timing.anchor, 10, "A's file is untouched")
      assert.equal(await page.evaluate(() => window._songChanges.count('testVideo01')), 1, "A's change still waits")
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('waiting chords and a score survive a reload and save in one commit', async () => {
      const { page, errors, pA } = await setup(browser)
      const chordPath = pA.replace('.notation.json', '.music.srt')
      await openSong(page, 'HARRY', 'testVideo01')
      await page.evaluate(() => window._addChordLines('testVideo01', [{ start: 10, end: 12, text: 'G' }]))
      await tapBar1(page, 33)
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (2)')
      const files = await page.evaluate(() => window.__repo.files)
      await page.reload({ waitUntil: 'networkidle' })
      await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
      await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
      await stubYoutube(page)
      await fakeScoreRepo(page, files)
      await openSong(page, 'HARRY', 'testVideo01')
      assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (2)')
      await page.waitForFunction(() => /00:00:10,000 --> 00:00:12,000\nG/.test(window.allSubtitles.testVideo01.sv), null, { timeout: 5000 })
      assert.deepEqual(await commitPaths(page), [], 'no commit yet')
      await page.locator('#songSaveBtn').click()
      await page.locator('#songSaveMsg', { hasText: 'Saved 2 changes.' }).waitFor({ state: 'visible' })
      assert.deepEqual(await page.evaluate(() => window.__repo.batches), [[chordPath, pA]], 'chord file and score in one commit')
      const saved = await page.evaluate(p => window.__repo.files[p], chordPath)
      assert.match(saved, /^1\n00:00:01,000[\s\S]*\n5\n00:00:10,000 --> 00:00:12,000\nG\n$/, 'renumbered 1..5')
      assert.deepEqual(errors, [])
      await page.close()
    })
    assert.deepEqual(failures, [])
    console.log('Score changes wait for Save changes; a changed song is never overwritten; one song never writes into another')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
