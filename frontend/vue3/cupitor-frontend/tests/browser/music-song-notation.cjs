// The song's own score in the YouTube player view: shown under the video,
// buttons answer real clicks, score changes wait for Save changes (one
// commit, refused when another device changed the song), and Fill chords
// works anywhere in the song.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo, chordSrt, openSyncBar, openScoreMenu, clickInScoreMenu } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
    const stem = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name)
    // The chord file on GitHub is the track the page shows.
    await fakeScoreRepo(page, { [stem + '.notation.json']: JSON.stringify(stored, null, 1) + '\n', [stem + '.music.srt']: chordSrt })
    await page.evaluate(() => {
      Object.defineProperty(window, '__commits', { get: () => window.__repo.commits })
      window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink()
    })
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    const panel = page.locator('#songNotationPanel')
    await openSyncBar(page, panel)
    assert.equal(await page.locator('#songScoreBtn').getAttribute('aria-pressed'), 'true', 'a song with a score shows it')
    const [pb, vb, hb, cb] = await Promise.all(['#songNotationPanel', '#youtubePlayer', '#youtubeMediaHeader', '#mediaContainer'].map(s => page.locator(s).boundingBox()))
    assert(pb.y >= vb.y + vb.height - 1, 'the panel is under the video')
    assert(pb.y + pb.height <= cb.y + cb.height + 1, 'the panel stays inside the player container')
    assert(vb.height > 100, 'the video keeps some height: ' + vb.height)
    const cs = await page.locator('#songNotationPanel .notation-row').boundingBox(), ss = await page.locator('#songNotationPanel .notation-score').boundingBox()
    assert(cs.y < ss.y, 'controls come before the score')

    // Note names: off by default, a real click draws them in the score, another removes them.
    const labels = panel.locator('.note-name-layer')
    assert.equal(await labels.count(), 0, 'note names start off')
    await clickInScoreMenu(page, panel, '.notation-names')
    await panel.locator('.note-name-layer').first().waitFor({ state: 'attached' })
    assert.match(await labels.first().textContent(), /[A-G]/, 'note names are drawn in the score')
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:notationNoteNames')), '1')
    await clickInScoreMenu(page, panel, '.notation-names')
    await page.waitForFunction(() => !document.querySelector('#songNotationPanel .note-name-layer'))

    // Real clicks work at once (no wake-tap trap). Score changes write nothing until Save changes.
    await page.evaluate(() => { window.__yt.time = 4; window.__yt.hold = true })
    await openSyncBar(page, panel)
    await panel.locator('.notation-bar1').click()
    await page.evaluate(() => { window.__yt.time = 4.5; window.__yt.hold = true })
    await panel.locator('.notation-fwd, .notation-nudge-fwd').click()
    await page.waitForTimeout(7000)
    assert.equal(await page.evaluate(() => window.__commits.length), 0, 'nothing is written, not even after 7 s')
    assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (2)')
    await page.locator('#youtubeClosePlayer').click()
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__commits.length), 0, 'closing the player writes nothing')
    assert.equal(await page.locator('#songNotationPanel').isVisible(), false, 'the panel leaves with the player')
    await page.locator('#returnToMediaPlayer').click()
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (2)', 'the waiting changes are still there')
    await page.locator('#songSaveBtn').click()
    await page.waitForFunction(() => window.__commits.length === 1)
    const first = await page.evaluate(() => window.__commits[0])
    assert.match(first.path, /\.notation\.json$/)
    assert.equal(first.json.timing.anchor, 4.05)
    assert.equal(first.json.xml, scoreXml)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 1, 'one commit')
    await page.locator('#songSaveMsg', { hasText: 'Saved 2 changes.' }).waitFor({ state: 'visible' })
    assert.equal(await page.locator('#songSaveBtn').isVisible(), false, 'no button when nothing waits')

    // Another device saved a newer score: Save writes nothing, the player offers the choice, the newer file is untouched.
    await page.evaluate(() => { const p = Object.keys(window.__repo.files).find(k => /\.notation\.json$/.test(k)); const j = JSON.parse(window.__repo.files[p]); j.timing.anchor = 77; window.__repo.files[p] = JSON.stringify(j, null, 1) + '\n' })
    await openSyncBar(page, panel)
    await panel.locator('.notation-bar1').click()
    await page.locator('#songSaveBtn').click()
    await page.locator('#songConflict').waitFor({ state: 'visible' })
    assert.match(await page.locator('#songConflict').innerText(), /This song changed on another device\./)
    assert.equal(await page.evaluate(() => window.__commits.length), 1, 'the stale change was not written')
    assert.equal(await page.evaluate(() => JSON.parse(window.__repo.files[Object.keys(window.__repo.files).find(k => /\.notation\.json$/.test(k))]).timing.anchor), 77, 'the newer file is untouched')

    // Fill chords works with bar 1 set after the chord track (which ends at 9 s); the chords wait for Save changes.
    await page.evaluate(() => { window.__yt.time = 10; window.__yt.hold = true })
    await openSyncBar(page, panel)
    await panel.locator('.notation-bar1').click()
    await openScoreMenu(page, panel)
    await panel.locator('.notation-fill:not([disabled])').waitFor()
    await openScoreMenu(page, panel)
    await panel.locator('.notation-fill').click()
    await panel.locator('.notation-fill-box').waitFor({ state: 'visible' })
    const offered = await panel.locator('.notation-fill-list li').count()
    assert(offered > 0, 'chords from the score are offered')
    await panel.locator('.notation-fill-save').click()
    await panel.locator('.notation-fill-note').waitFor({ state: 'visible' })
    assert.equal(await panel.locator('.notation-fill-note').innerText(), `Added ${offered} ${offered === 1 ? 'chord' : 'chords'}. Press Save changes in the song player to save them.`)
    assert.equal(await page.evaluate(() => window.__commits.length), 1, 'the added chords wait for Save changes')
    assert.match(await page.locator('#songSaveBtn').innerText(), /^Save changes \(\d+\)$/)
    await page.locator('#songScoreBtn').click()
    assert.equal(await panel.isVisible(), false, 'the Score button hides the panel')
    assert.deepEqual(errors, [])
    console.log('Song score shows under the video; changes wait for Save changes, one commit, conflicts write nothing')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
