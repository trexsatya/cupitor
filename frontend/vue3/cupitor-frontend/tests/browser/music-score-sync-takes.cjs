// Score sync in the song player, with the real score drawing:
// Given a score with bar 1 at 0:00 and its tempo at 60,
// when the learner taps B through the song (played slower than the score says),
// then each tap is the next bar, Backspace takes the last one back, every point
// shows as a marker over its bar, a marker picks the point that Remove
// removes, and with Sync on note click a clicked note is put at the song time.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMusicPage, fakeScoreRepo, makeWav, openSyncBar } = require('./music-page.cjs')

const xml = fs.readFileSync(path.join(__dirname, '../../public/language/fixtures/notation/simple-4-4.musicxml'), 'utf8')
const stored = { source: { kind: 'file', name: 's.musicxml' }, xml, timing: { anchor: 0, bpm: 60, marks: [] } }
const srt = '1\n00:00:00,000 --> 00:00:30,000\nC\n'

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1400, height: 900, signedIn: true })
    const name = 'On this device || Takes || local-00000004', base = 'db/language/music/srts/' + name
    await page.route(/\.music\.srt/, r => r.fulfill({ body: srt, contentType: 'text/plain' }))
    await fakeScoreRepo(page, { [base + '.notation.json']: JSON.stringify(stored), [base + '.music.srt']: srt })
    await page.evaluate(n => window.srts.push({ link: 'local:Takes', name: n, source: 'local' }), name)
    await page.setInputFiles('#localFiles', [{ name: 'Takes.wav', mimeType: 'audio/wav', buffer: makeWav(40) }])
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'local:Takes')
    const panel = '#songNotationPanel'
    await page.locator(`${panel} .notation-score svg`).first().waitFor()
    const note = page.locator(`${panel} .notation-sync-note`)
    const marks = page.locator(`${panel} .notation-mark`)
    const audio = page.locator('#localMedia audio')
    // Each marker sits over the bar it names. The score is one line of four bars, so a
    // bar's number is its place from the left (the drawn ids are not the printed numbers).
    const markerBars = () => page.evaluate(p => {
      const bars = [...document.querySelectorAll(`${p} .vf-measure`)].map(b => b.getBoundingClientRect()).sort((a, b) => a.left - b.left)
      return [...document.querySelectorAll(`${p} .notation-mark`)].map(m => {
        const x = m.getBoundingClientRect().left + m.getBoundingClientRect().width / 2
        const i = bars.findIndex(r => x >= r.left - 4 && x < r.right - 4)
        return i < 0 ? '?' : String(i + 1)
      })
    }, panel)
    await page.waitForFunction(p => document.querySelectorAll(`${p} .notation-mark`).length === 1, panel)
    assert.deepEqual(await markerBars(), ['1'])

    await audio.evaluate(a => { a.muted = true; return a.play() })
    // B does nothing while the sync bar is closed.
    await page.keyboard.press('b')
    await page.waitForTimeout(150)
    assert.equal(await marks.count(), 1, 'B does not tap while the sync bar is closed')
    await openSyncBar(page, panel)
    // Bars are 6 s long in this recording, not 4 s: nearest-bar guessing would skip bars.
    // Each tap waits for the song to reach its time, so it can land a little later.
    for (const t of [4.2, 10.2, 16.2]) {
      await audio.evaluate((a, s) => { a.currentTime = s }, t)
      await page.waitForFunction(s => Math.abs(document.querySelector('#localMedia audio').currentTime - s) < 0.3, t)
      await page.keyboard.press('b')
    }
    await page.waitForFunction(p => document.querySelectorAll(`${p} .notation-mark`).length === 4, panel)
    assert.match(await note.textContent(), /^Bar 4 is now at 0:16\.\d\d\.( Tempo set to [\d.]+\.)? Tap 3\. Backspace undoes it\.$/)
    assert.deepEqual(await markerBars(), ['1', '2', '3', '4'])
    await page.keyboard.press('Backspace')
    await page.waitForFunction(p => document.querySelectorAll(`${p} .notation-mark`).length === 3, panel)
    assert.match(await note.textContent(), /^Took back the last tap\. Bar 3 at 0:10\.\d\d is the last one\.$/)
    await audio.evaluate(a => a.pause())

    // A marker picks its point; Remove removes only that one.
    await page.click(`${panel} .notation-sync-done`)
    await marks.nth(1).click()
    await page.locator(`${panel} .notation-syncbar`).waitFor({ state: 'visible' })
    assert.match(await note.textContent(), /^Bar 2 at 0:04\.\d\d\. Move it with .*, or Remove it\.$/)
    await page.click(`${panel} .notation-remove-point`)
    assert.equal(await note.textContent(), 'Removed Bar 2.')
    // The markers are drawn again on the next frame.
    await page.waitForFunction(p => document.querySelectorAll(`${p} .notation-mark`).length === 2, panel)

    // Sync on note click: the note of bar 2 is heard at 0:07.50.
    await page.check(`${panel} .notation-note-sync`)
    await audio.evaluate(a => { a.currentTime = 7.5 })
    await page.waitForFunction(() => Math.abs(document.querySelector('#localMedia audio').currentTime - 7.5) < 0.01)
    await page.locator(`${panel} .vf-notehead`).nth(1).click({ force: true })
    assert.equal(await note.textContent(), 'Bar 2 is now at 0:07.50.')
    await page.waitForFunction(p => document.querySelectorAll(`${p} .notation-mark`).length === 3, panel)
    assert.deepEqual(await markerBars(), ['1', '2', '3'])
    assert.deepEqual(errors, [])
    console.log('Takes count bars, Backspace takes one back, markers sit on their bars and note clicks sync')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
