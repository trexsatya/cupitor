// On the music page, a control shows only while it has something to act on:
// Given Loop is off, then "Gap between repeats" is hidden; when Loop goes on it shows, and off again hides it.
// Given both metronome buttons are off, then "Click volume" is hidden; either button shows it, and only
// when both are off again is it hidden.
// Given a piece with no linked video, then the MIDI/YouTube picker is hidden; when a piece with a video
// opens it shows; and opening a piece without one hides it and puts the source back on MIDI.
// Given the bar range is empty, then "Show segment" is hidden; it shows once both bars have a value,
// whether typed or set by the ◀| |▶ buttons, and hides when either is cleared.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { enterLibraryEdit, openMenu, serveMusicApp, scoreXml } = require('./music-page.cjs')

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const app = serveMusicApp(scoreXml)
    let youtube = null
    await page.route('**/*', app)
    // Give the piece a video by answering its detail request ourselves.
    await page.route('**/details/moon-eighths.json', route => route.fulfill({ json: {
      format: 'musicxml', source: scoreXml, voices: [],
      meta: { id: 'moon-eighths', title: 'Eighths', tempo: 90, ...(youtube ? { youtube } : {}) } } }))
    const shown = sel => page.locator(sel).evaluate(e => e.getClientRects().length > 0)
    // Whether a control of the Playback menu is shown while that menu is open.
    const shownInMenu = async sel => { await openMenu(page, 'play'); return shown(sel) }
    const open = async () => {
      await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
      await page.locator('#osmdPreview svg').first().waitFor()
      await page.waitForFunction(() => document.getElementById('previewMsg').textContent !== 'Loading…')
    }
    // Open the piece again from the library list, inside the page (no reload).
    const openInPage = async () => {
      await page.locator('#tbLibrary').click()
      await enterLibraryEdit(page)
      await page.locator('#pieceList .previewBtn').first().click()
      await page.waitForFunction(() => document.getElementById('previewMsg').textContent !== 'Loading…' && document.querySelector('#osmdPreview svg'))
    }
    await open()

    // Loop gap follows Loop.
    const gap = '#loopGapSec'
    assert.equal(await shownInMenu(gap), false, 'gap hidden while Loop is off')
    await page.click('[data-for="loopChk"]')
    assert.equal(await shownInMenu(gap), true, 'gap shown while Loop is on')
    await page.click('[data-for="loopChk"]')
    assert.equal(await shownInMenu(gap), false, 'gap hidden again')

    // Click volume follows either metronome button.
    const vol = '#metroVol'
    assert.equal(await shownInMenu(vol), false, 'click volume hidden with both metronomes off')
    await openMenu(page, 'play')
    await page.click('[data-for="metroChk"]')
    assert.equal(await shownInMenu(vol), true, 'shown with Metronome')
    await openMenu(page, 'play')
    await page.click('[data-for="metroPlayChk"]')
    await openMenu(page, 'play')
    await page.click('[data-for="metroChk"]')
    assert.equal(await shownInMenu(vol), true, 'still shown with only "on play"')
    await openMenu(page, 'play')
    await page.click('[data-for="metroPlayChk"]')
    assert.equal(await shownInMenu(vol), false, 'hidden when both are off')

    // Show segment follows the bar range.
    const seg = '#previewSegBtn'
    assert.equal(await shown(seg), false, 'Show segment hidden with no range')
    await openMenu(page, 'seg')
    await page.locator('#segFrom').fill('2')   // the page fills "to" with from + 1
    assert.equal(await shown(seg), true, 'shown once both bars have a value')
    await openMenu(page, 'seg')
    await page.locator('#segTo').fill('')
    assert.equal(await shown(seg), false, 'hidden when "to" is cleared')
    await openMenu(page, 'seg')
    await page.locator('#segTo').fill('3')
    await openMenu(page, 'seg')
    await page.click('#endNextBtn')
    assert.equal(await page.inputValue('#segTo'), '4')
    assert.equal(await shown(seg), true, 'still shown after the ▶ button')
    await openMenu(page, 'seg')
    await page.click('#previewFullBtn')
    assert.equal(await page.inputValue('#segFrom'), '')
    assert.equal(await shown(seg), false, 'Full clears the range, so it hides')

    // The picker follows the piece's video.
    assert.equal(await shownInMenu('#srcSel'), false, 'picker hidden without a video')
    youtube = 'https://www.youtube.com/watch?v=abcdefghijk'
    await open()
    assert.equal(await shownInMenu('#srcSel'), true, 'picker shown for a piece with a video')
    await openMenu(page, 'play')
    await page.selectOption('#srcSel', 'youtube')
    await openInPage()
    assert.equal(await shownInMenu('#srcSel'), true, 'picker still shown after opening a piece with a video in the page')
    assert.equal(await page.inputValue('#srcSel'), 'youtube', 'and the YouTube choice is kept')
    youtube = null
    await openInPage()
    assert.equal(await shownInMenu('#srcSel'), false, 'picker hidden after opening a piece without one in the page')
    assert.equal(await page.inputValue('#srcSel'), 'midi', 'source is back on MIDI')
    youtube = 'https://www.youtube.com/watch?v=abcdefghijk'
    await open()
    await openMenu(page, 'play')
    await page.selectOption('#srcSel', 'youtube')
    youtube = null
    await open()
    assert.equal(await shownInMenu('#srcSel'), false, 'picker hidden for a piece without one')
    assert.equal(await page.inputValue('#srcSel'), 'midi', 'source is back on MIDI')

    assert.deepEqual(errors, [])
    console.log('music-dependent-controls ok')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exit(1) })
