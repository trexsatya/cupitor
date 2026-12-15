// The song's own score in the YouTube player view: shown under the video,
// buttons answer real clicks, timing is saved 5 s after the last change,
// a new score at once, and Fill chords works anywhere in the song.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
    const path = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
    await fakeScoreRepo(page, { [path]: JSON.stringify(stored, null, 1) + '\n' })
    await page.evaluate(() => {
      Object.defineProperty(window, '__commits', { get: () => window.__repo.commits })
      window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink()
    })
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    const panel = page.locator('#songNotationPanel')
    await panel.locator('.notation-bar1').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#songScoreBtn').getAttribute('aria-pressed'), 'true', 'a song with a score shows it')
    const [pb, vb, hb, cb] = await Promise.all(['#songNotationPanel', '#youtubePlayer', '#youtubeMediaHeader', '#mediaContainer'].map(s => page.locator(s).boundingBox()))
    assert(pb.y >= vb.y + vb.height - 1, 'the panel is under the video')
    assert(pb.y + pb.height <= cb.y + cb.height + 1, 'the panel stays inside the player container')
    assert(vb.height > 100, 'the video keeps some height: ' + vb.height)
    const cs = await page.locator('#songNotationPanel .notation-controls').boundingBox(), ss = await page.locator('#songNotationPanel .notation-score').boundingBox()
    assert(cs.y < ss.y, 'controls come before the score')

    // Note names: off by default, a real click draws them in the score, another removes them.
    const labels = panel.locator('.note-name-layer')
    assert.equal(await labels.count(), 0, 'note names start off')
    await panel.locator('.notation-names').click()
    await panel.locator('.note-name-layer').first().waitFor({ state: 'attached' })
    assert.match(await labels.first().textContent(), /[A-G]/, 'note names are drawn in the score')
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:notationNoteNames')), '1')
    await panel.locator('.notation-names').click()
    await page.waitForFunction(() => !document.querySelector('#songNotationPanel .note-name-layer'))

    // Real clicks work at once (no wake-tap trap) and timing is saved 5 s after the last change.
    await page.evaluate(() => { window.__yt.time = 4 })
    const t0 = Date.now()
    await panel.locator('.notation-bar1').click()
    await page.evaluate(() => { window.__yt.time = 4.5 })
    await panel.locator('.notation-fwd, .notation-nudge-fwd').click()
    assert.equal(await page.evaluate(() => window.__commits.length), 0, 'timing is not written at once')
    await page.waitForFunction(() => window.__commits.length === 1, null, { timeout: 9000 })
    const first = await page.evaluate(() => window.__commits[0])
    assert(first.at - t0 >= 4500, 'written about 5 s after the last change')
    assert.match(first.path, /\.notation\.json$/)
    assert.equal(first.json.timing.anchor, 4.05)
    assert.equal(first.json.xml, scoreXml)

    // Another device saved a newer score: ours is refused, nothing is overwritten, the panel reloads.
    await page.evaluate(() => { const p = Object.keys(window.__repo.files)[0]; const j = JSON.parse(window.__repo.files[p]); j.timing.anchor = 77; window.__repo.files[p] = JSON.stringify(j, null, 1) + '\n' })
    await panel.locator('.notation-bar1').click()
    await panel.locator('.notation-msg', { hasText: 'changed on another device' }).waitFor({ state: 'visible', timeout: 9000 })
    assert.equal(await page.evaluate(() => window.__commits.length), 1, 'the stale change was not written')
    assert.equal(await page.evaluate(() => JSON.parse(Object.values(window.__repo.files)[0]).timing.anchor), 77, 'the newer file is untouched')
    assert.match(await panel.locator('.notation-msg').innerText(), /redo your last change/)

    // Leaving the view writes pending timing at once.
    await panel.locator('.notation-bar1').click()
    await page.locator('#youtubeClosePlayer').click()
    await page.waitForFunction(() => window.__commits.length === 2)
    assert.equal(await page.locator('#songNotationPanel').isVisible(), false, 'the panel leaves with the player')
    await page.locator('#returnToMediaPlayer').click()
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))

    // Fill chords works with bar 1 set after the chord track (which ends at 9 s).
    await page.evaluate(() => { window.__yt.time = 10 })
    await panel.locator('.notation-bar1').click()
    await panel.locator('.notation-fill:not([disabled])').waitFor()
    await panel.locator('.notation-fill').click()
    await panel.locator('.notation-fill-box').waitFor({ state: 'visible' })
    assert((await panel.locator('.notation-fill-list li').count()) > 0, 'chords from the score are offered')
    await page.locator('#songScoreBtn').click()
    assert.equal(await panel.isVisible(), false, 'the Score button hides the panel')
    assert.deepEqual(errors, [])
    console.log('Song score shows under the video, saves timing in a batch and fills chords from anywhere')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
