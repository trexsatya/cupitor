// Given another device saved the song "Moon River" from a file, and this
// device's song list does not have it yet, when this device picks
// "moon river.wav" and presses Save changes for a chord or a score, then the save goes to the
// existing entry's files. GitHub never gets a second entry for the same song.
// Chords are tapped with real clicks in the local view's chord row.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, openChordEdit } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const score = { source: { kind: 'file', name: 's.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }
const srt = '1\n00:00:00,500 --> 00:00:01,000\nC\n'

async function open(page, name) {
  const before = await page.evaluate(() => window.mediaBeingPlayed)
  await page.setInputFiles('#localFiles', { name, mimeType: 'audio/wav', buffer: makeWav(5) })
  await page.waitForFunction(b => window.mediaBeingPlayed && window.mediaBeingPlayed !== b && window.mediaBeingPlayed.source === 'local' &&
    document.body.classList.contains('local-media-mode'), before)
  await openChordEdit(page)
  await page.locator('#tapChordsBtn').waitFor({ state: 'visible' })
  await page.evaluate(() => { document.querySelector('#localMedia audio').pause() })
  return page.evaluate(() => window.mediaBeingPlayed.link)
}
const at = (page, t) => page.evaluate(x => { document.querySelector('#localMedia audio').currentTime = x }, t)
async function tap(page, chord, from, to) {
  await openChordEdit(page)
  await page.locator('#tapChordsBtn').click()
  await page.locator('#tapChord').waitFor({ state: 'visible' })
  await at(page, from)
  await page.locator('#tapChord').fill(chord)
  await page.getByRole('button', { name: 'Tap (Enter)' }).click()
  await at(page, to)
  await page.locator('#tapDoneBtn').click()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.route(/On(%20| )this(%20| )device/, route => route.fulfill({ status: 404, body: '' }))
    const repo = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__repo)))
    const entries = files => JSON.parse(files[DIR + 'index.json']).filter(e => e.link.toLowerCase().startsWith('local:'))

    // Chords: the other device saved "Moon River"; this device lists no such song.
    const moonBase = DIR + baseOf('Moon River')
    await fakeScoreRepo(page, {
      [DIR + 'index.json']: JSON.stringify([{ link: 'local:Moon River', name: baseOf('Moon River'), source: 'local' }]),
      [moonBase + '.music.srt']: srt,
    })
    assert.equal(await page.evaluate(() => window.srts.some(s => s.link.toLowerCase() === 'local:moon river')), false)
    const moon = await open(page, 'moon river.wav')
    assert.equal(moon, 'local:moon river', 'not in this device\'s list: keyed by this file\'s stem')
    await tap(page, 'G', 1, 3)
    await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 0, 'Done writes nothing')
    await page.locator('#songSaveBtn').click()
    await page.waitForFunction(() => window.__repo.batches.length >= 1)
    let r = await repo()
    assert.deepEqual(entries(r.files).map(e => e.link), ['local:Moon River'], 'one entry for the song')
    assert.match(r.files[moonBase + '.music.srt'], /\nC\n[\s\S]*00:00:01,000 --> 00:00:03,000\nG\n/, 'the chord joins the existing track')
    assert.deepEqual(r.batches, [[moonBase + '.music.srt']], 'only the existing chord file is written')

    // Score: the other device saved "Autumn Leaves"; its first score here goes to that entry.
    const autumnBase = DIR + baseOf('Autumn Leaves')
    await fakeScoreRepo(page, {
      [DIR + 'index.json']: JSON.stringify([{ link: 'local:Autumn Leaves', name: baseOf('Autumn Leaves'), source: 'local' }]),
      [autumnBase + '.music.srt']: srt,
    })
    const autumn = await open(page, 'AUTUMN LEAVES.wav')
    assert.equal(autumn, 'local:AUTUMN LEAVES')
    await page.evaluate(async ([l, n]) => { await window._songChanges.open(l); window._songChanges.editScore(l, n, null) }, [autumn, score])
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 0, 'a chosen score writes nothing')
    await page.evaluate(() => window.saveSongChanges())
    await page.waitForFunction(() => window.__repo.batches.length >= 1)
    r = await repo()
    assert.deepEqual(entries(r.files).map(e => e.link), ['local:Autumn Leaves'], 'one entry for the song')
    assert.deepEqual(r.batches, [[autumnBase + '.notation.json']], 'the score is saved next to the existing chord file')
    assert.deepEqual(errors, [])
    console.log('A differently cased file saves to the existing song on GitHub')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
