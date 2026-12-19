// A local video song keeps a usable video height with the score open and the
// chord edit row showing.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml, chordSrt, openSyncBar, openChordEdit } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const baseOf = stem => `On this device || ${stem} || local-0badc0de`
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    const name = baseOf('Clip')
    await fakeScoreRepo(page, { [DIR + name + '.notation.json']: JSON.stringify(stored, null, 1) + '\n', [DIR + name + '.music.srt']: chordSrt })
    await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), ['local:Clip', name])
    // Given a local video song with a score and chords
    await page.setInputFiles('#localFiles', { name: 'Clip.mp4', mimeType: 'video/mp4', buffer: makeWav(20) })
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'local:Clip' && document.body.classList.contains('local-media-mode'))
    await openSyncBar(page, '#songNotationPanel')
    // When the edit row shows (a chord is playing) with the score open
    await page.evaluate(() => { const v = document.querySelector('#localMedia video, #localMedia audio'); v.pause(); v.currentTime = 3.5 })
    await openChordEdit(page)
    await page.locator('#chordEditRow').waitFor({ state: 'visible' })
    // Then the video keeps a height floor
    const box = await page.locator('#localVideoContainer').boundingBox()
    assert(box && box.height >= 120, 'the local video keeps some height: ' + JSON.stringify(box))
    assert.deepEqual(errors, [])
    await page.close()
  } finally { await browser.close() }
  console.log('A local video song keeps its video height with the score open')
}
main().catch(e => { console.error(e); process.exit(1) })
