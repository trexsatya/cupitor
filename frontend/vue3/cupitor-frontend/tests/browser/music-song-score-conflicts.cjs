// A refused save never lands anywhere: not in another song's panel or file,
// and not later from a tap made while the refused save was in flight.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo } = require('./music-page.cjs')

const txt = o => JSON.stringify(o, null, 1) + '\n'
const scoreA = { source: { kind: 'file', name: 'A.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }
const scoreB = { source: { kind: 'file', name: 'B.musicxml' }, xml: scoreXml.replace('Piano', 'Guitar'), timing: { anchor: 20, bpm: 90, marks: [] } }

async function setup(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo02'))
  const names = await page.evaluate(() => ['testVideo01', 'testVideo02'].map(l => window.srts.find(s => s.link === l).name))
  const pA = 'db/language/music/srts/' + names[0] + '.notation.json', pB = 'db/language/music/srts/' + names[1] + '.notation.json'
  await fakeScoreRepo(page, { [pA]: txt(scoreA), [pB]: txt(scoreB) })
  // Commits can be made slow, so a save is in flight for a while.
  await page.evaluate(() => {
    const commit = window.GitHubUtils.commitMultipleFiles
    window.__delay = 0
    window.GitHubUtils.commitMultipleFiles = async o => { await new Promise(r => setTimeout(r, window.__delay)); return commit(o) }
  })
  return { page, errors, pA, pB, names }
}
const repo = (page, p) => page.evaluate(p => JSON.parse(window.__repo.files[p]), p)
const anotherDevice = (page, p, change) => page.evaluate(([p, change]) => {
  const j = JSON.parse(window.__repo.files[p]); Object.assign(j.timing, change.timing); j.source.name = change.name
  window.__repo.files[p] = JSON.stringify(j, null, 1) + '\n'
}, [p, change])
async function openSong(page, name, link) {
  await page.evaluate(() => window.openSongsDialog())
  await page.locator('#songsDialog .song-row', { hasText: name }).first().click()
  await page.waitForFunction(l => window.mediaBeingPlayed?.link === l && document.body.classList.contains('youtube-media-mode'), link)
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const failures = []
  const run = async (name, scenario) => { try { await scenario() } catch (e) { failures.push(name + ': ' + e.message) } }
  try {
    await run('refusal after a song switch', async () => {
      // Song A has a pending tap and another device changed A. The learner opens
      // song B while A's save is slow; A's save is refused after B is open.
      const { page, errors, pA, pB } = await setup(browser)
      await openSong(page, 'HARRY', 'testVideo01')
      const panel = page.locator('#songNotationPanel')
      await panel.locator('.notation-bar1').waitFor({ state: 'visible' })
      await page.evaluate(() => { window.__yt.time = 33 })
      await panel.locator('.notation-bar1').click()
      await anotherDevice(page, pA, { timing: { anchor: 77 }, name: 'A-other-device.musicxml' })
      await page.evaluate(() => { window.__delay = 2500 })
      await openSong(page, 'Höns', 'testVideo02')
      await panel.locator('.notation-bar1').waitFor({ state: 'visible' })
      await page.waitForTimeout(4000) // A's refusal has come back
      assert.doesNotMatch(await panel.locator('.notation-msg').innerText(), /another device/, "A's refusal is not shown on B")
      await page.evaluate(() => { window.__delay = 0; window.__yt.time = 44 })
      await panel.locator('.notation-bar1').click()
      await page.waitForFunction(p => window.__repo.commits.some(c => c.path === p), pB, { timeout: 9000 })
      const b = await repo(page, pB), a = await repo(page, pA)
      assert.equal(b.source.name, 'B.musicxml', "B's file keeps B's score")
      assert(b.xml.includes('Guitar'), "B's file keeps B's xml")
      assert.equal(b.timing.anchor, 44, "B's own tap is saved")
      assert.equal(b.timing.bpm, 90)
      assert.equal(a.source.name, 'A-other-device.musicxml', "A's newer file is untouched")
      assert.equal(a.timing.anchor, 77)
      assert.deepEqual(await page.evaluate(() => window.__repo.commits.map(c => c.path)), [pB], 'only B was written')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('tap during a refused save', async () => {
      // A save is in flight, the learner taps again, and the save is refused.
      // The tap was made on the refused state, so it is never written.
      const { page, errors, pA } = await setup(browser)
      await openSong(page, 'HARRY', 'testVideo01')
      const panel = page.locator('#songNotationPanel')
      await panel.locator('.notation-bar1').waitFor({ state: 'visible' })
      await page.evaluate(() => { window.__yt.time = 33 })
      await panel.locator('.notation-bar1').click()
      await anotherDevice(page, pA, { timing: { anchor: 77, bpm: 123 }, name: 'A-other-device.musicxml' })
      await page.evaluate(() => { window.__delay = 3000 })
      await page.waitForTimeout(5600) // the save has started and waits
      await page.evaluate(() => { window.__yt.time = 40 })
      await panel.locator('.notation-bar1').click()
      await panel.locator('.notation-msg', { hasText: 'changed on another device' }).waitFor({ timeout: 9000 })
      await page.evaluate(() => { window.__delay = 0 })
      await page.waitForTimeout(7000)
      const a = await repo(page, pA)
      assert.deepEqual([a.timing.anchor, a.timing.bpm, a.source.name], [77, 123, 'A-other-device.musicxml'], "the other device's score stays")
      assert.equal(await page.evaluate(() => window.__repo.commits.length), 0, 'nothing was written')
      assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('cupitor:songScorePending')).map(k => Object.keys(JSON.parse(localStorage[k]))).flat().length), 0, 'nothing is left on the device')
      // The panel shows the reloaded score, and a tap on it is saved on top of the newer file.
      await page.evaluate(() => { window.__yt.time = 50 })
      await panel.locator('.notation-bar1').click()
      await page.waitForFunction(() => window.__repo.commits.length === 1, null, { timeout: 9000 })
      const saved = await repo(page, pA)
      assert.deepEqual([saved.timing.anchor, saved.timing.bpm, saved.source.name], [50, 123, 'A-other-device.musicxml'])
      assert.deepEqual(errors, [])
      await page.close()
    })
    assert.deepEqual(failures, [])
    console.log("A refused save never lands in another song, and taps made on a refused state are never written")
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
