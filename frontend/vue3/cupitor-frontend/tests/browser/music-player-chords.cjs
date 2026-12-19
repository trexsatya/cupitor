// The YouTube player view of a music song shows the chord row (current chord,
// next two, tools) directly under the title, and gives the tools back to the
// main page when the player closes.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openChordEdit, openChordMenu } = require('./music-page.cjs')

async function playSong(page, id) {
  await page.evaluate(id => { window.prompt = () => 'https://www.youtube.com/watch?v=' + id; window.addSongFromLink() }, id)
  await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
}
const hits = (page, selector) => page.locator(selector).evaluate(el => {
  const r = el.getBoundingClientRect()
  return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#' + el.id) === el
})

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
    await playSong(page, 'testVideo01')
    await page.waitForFunction(() => document.querySelectorAll('#youtubeCaptionPanel .cup-sub-cue').length >= 0 && window.subtitles && window.subtitles.length)
    await page.evaluate(() => { window.__yt.time = 4 })
    const track = page.locator('#chordTrack'), tools = page.locator('#chordTools')
    await page.locator('#chordNow .chord').first().waitFor({ state: 'visible' })
    await page.waitForFunction(() => document.getElementById('chordNow').innerText.trim() === 'G')
    assert.equal(await page.locator('#chordNext .chord').count(), 2, 'the next two chords are listed')
    const box = async s => page.locator(s).boundingBox()
    const header = await box('#youtubeMediaHeader'), t = await box('#chordTrack'), tl = await box('#chordMenu'), player = await box('#youtubePlayer'), media = await box('#mediaContainer')
    for (const el of ['#chordTrack', '#chordTools']) assert.equal(await page.locator(el).evaluate(e => !!e.closest('#mediaContainer')), true, el + ' sits in the player container')
    assert(t.y >= header.y + header.height - 1, 'chord display is under the header')
    assert(player.y >= t.y + t.height - 1, 'the video is under the chord row')
    assert(Math.abs(t.y - tl.y) < 30, 'chords and tools share one row')
    assert(tl.x > t.x, 'tools are on the right of the chords')
    assert(tl.height <= 60, 'the row is compact: ' + tl.height)
    assert(player.height > media.height * 0.6, 'the video stays large')
    // The big chord is a display: a real click neither pauses the song nor opens a menu.
    await page.evaluate(() => { window.__yt.state = 1 })
    await page.locator('#chordNow .chord').first().click()
    assert.equal(await page.evaluate(() => window.__yt.state), 1, 'clicking the chord does not pause the video')
    assert.equal(await page.locator('#subtitleWordPopoverSpecial').isVisible().catch(() => false), false, 'no Star menu opens')
    assert.equal(await page.locator('#chordNow .chord.link-special').count(), 0)
    assert.equal(await hits(page, '#chordEditToggle'), true, 'Edit chords receives a real click')
    await openChordEdit(page)
    for (const id of ['tapChordsBtn', 'importChordsBtn']) {
      assert.equal(await page.locator('#' + id).isVisible(), true, id + ' is visible')
      assert.equal(await hits(page, '#' + id), true, id + ' receives a real click')
    }
    await openChordMenu(page)
    assert.equal(await hits(page, '#exportChordsBtn'), true, 'exportChordsBtn receives a real click')
    await page.keyboard.press('Escape')
    await page.locator('#tapChordsBtn').click()
    await page.locator('#tapPanel').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#tapPanel').evaluate(e => !!e.closest('#mediaContainer')), true)
    await page.locator('#tapPanel button', { hasText: 'Cancel' }).click()
    await page.locator('#youtubeClosePlayer').click()
    await page.waitForFunction(() => !document.body.classList.contains('youtube-media-mode'))
    for (const el of ['#chordTrack', '#chordTools']) assert.equal(await page.locator(el).evaluate(e => !!e.closest('#subtitleColumn')), true, el + ' goes back to the main page')
    await page.evaluate(() => window.returnToMediaPlayer || null)
    await page.locator('#returnToMediaPlayer').click()
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    assert.equal(await page.locator('#chordMenu').isVisible(), true, 'the row comes back when the player opens again')
    assert.deepEqual(errors, [])
    console.log('Player view shows chords and tools in one compact row under the title')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
