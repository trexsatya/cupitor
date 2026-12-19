// Music: while tapping chords, the line list shows each tapped chord greyed as
// not saved yet; Cancel brings back the saved lines and Done shows the kept ones.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav, openChordEdit } = require('./music-page.cjs')

const wav = { name: 'song.wav', mimeType: 'audio/wav', buffer: makeWav(5) }
const audio = page => page.locator('#localMedia audio')
const at = (page, t) => audio(page).evaluate((a, x) => { a.pause(); a.currentTime = x }, t)
// Each line of the list: [start, text, greyed].
const rows = page => page.$$eval('#localCaptionPanel .cup-sub-cue', els => els.map(r =>
  [Number(r.dataset.start), r.querySelector('.cup-sub-text').textContent.trim(), r.classList.contains('cup-sub-pending')]))
// The text of the highlighted line(s).
const active = page => page.$$eval('#localCaptionPanel .cup-sub-cue.cup-active .cup-sub-text', els => els.map(e => e.textContent.trim()))
const tap = async (page, t, chord) => {
  await at(page, t)
  await page.locator('#tapChord').fill(chord)
  await page.getByRole('button', { name: 'Tap (Enter)' }).click()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.route(/On(%20| )this(%20| )device(%20| )(%7C|\|){2}(%20| )song/i, route => route.fulfill({ status: 404, body: '' }))
    await fakeScoreRepo(page)
    await page.setInputFiles('#localFiles', [wav])
    await page.waitForFunction(() => window.mediaBeingPlayed && window.mediaBeingPlayed.link === 'local:song' && document.body.classList.contains('local-media-mode'))
    await audio(page).evaluate(a => a.pause())
    await openChordEdit(page)
    await page.locator('#tapChordsBtn').click()
    await page.locator('#tapChord').waitFor({ state: 'visible' })
    assert.deepEqual(await rows(page), [], 'a new song has no lines')

    // Given tap mode, when G is tapped at 1 s and Am at 3 s, then both show greyed.
    await tap(page, 1, 'G')
    assert.deepEqual(await rows(page), [[1, 'G', true]])
    await tap(page, 3, 'Am')
    assert.deepEqual(await rows(page), [[1, 'G', true], [3, 'Am', true]])
    assert.equal(await page.locator('#localCaptionPanel .cup-sub-pending').first().getAttribute('title'), 'Tapped, not kept yet: press Done')
    if (process.env.CUPITOR_SHOTS) await page.screenshot({ path: require('node:path').join(process.env.CUPITOR_SHOTS, 'tap-pending-lines.png') })
    // Undo takes the last one out of the list.
    await page.getByRole('button', { name: /Undo/ }).click()
    assert.deepEqual(await rows(page), [[1, 'G', true]])

    // Cancel: the list shows the saved lines again (none).
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForFunction(() => !document.querySelector('#localCaptionPanel .cup-sub-cue'))

    // Done: the kept chords show as the song's lines, not greyed.
    await openChordEdit(page)
    await page.locator('#tapChordsBtn').click()
    await tap(page, 1, 'C')
    await at(page, 3)
    await page.locator('#tapDoneBtn').click()
    await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
    await page.waitForFunction(() => document.querySelector('#localCaptionPanel .cup-sub-cue') && !document.querySelector('#localCaptionPanel .cup-sub-pending'))
    assert.deepEqual(await rows(page), [[1, 'C', false]])

    // Tapping again: the kept chord is not greyed, the new one is.
    await openChordEdit(page)
    await page.locator('#tapChordsBtn').click()
    await tap(page, 2, 'F')
    assert.deepEqual(await rows(page), [[1, 'C', false], [2, 'F', true]])
    // Paused at 2 s, the line under the player stays highlighted as the list changes.
    assert.deepEqual(await active(page), ['F'])
    // +0.05 s moves the tapped chord; it stays greyed at its new start, and
    // C is the chord under the player now.
    await page.locator('#tapLaterBtn').click()
    assert.deepEqual(await rows(page), [[1, 'C', false], [2.05, 'F', true]])
    assert.deepEqual(await active(page), ['C'])
    await page.locator('#tapEarlierBtn').click()
    assert.deepEqual(await active(page), ['F'])
    await page.getByRole('button', { name: 'Cancel' }).click()

    // The edit row: nudging the chord playing now keeps it highlighted.
    await at(page, 1.5)
    await page.waitForFunction(() => document.querySelector('#localCaptionPanel .cup-sub-cue.cup-active'))
    await openChordEdit(page)
    await page.locator('#chordLaterBtn').click()
    await page.waitForFunction(() => document.querySelector('#localCaptionPanel .cup-sub-cue').dataset.start === '1.05')
    assert.deepEqual(await active(page), ['C'])
    assert.deepEqual(errors, [])
    console.log('Tapped chords show greyed in the line list until Done')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
