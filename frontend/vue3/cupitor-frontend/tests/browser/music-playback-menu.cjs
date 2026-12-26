// The music page's pinned playback bar and its Playback menu.
// Given a piece is open in a 1400 px wide window, then every button of the playback bar is on one line,
// and the sheet zoom and Fullscreen buttons are in the bar.
// Given the page is scrolled down, then the zoom and Fullscreen buttons are still in view.
// Given the Playback menu is closed, then the metronome button is not shown; opening the menu shows it.
// Given a playback setting differs from its default (metronome, a delay, Follow off, a transposed key),
// then the Playback button is marked; putting it back removes the mark.
// Given a loop gap is set, then the button is marked only while Loop is on.
// Given a phone or a narrow window, then the bar and the open menu stay inside the screen.
// Given the window narrows to a phone's width and widens again, then the zoom and Fullscreen buttons
// move into the piece header and back into the playback bar.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMenu, serveMusicApp } = require('./music-page.cjs')

const long = fs.readFileSync(path.join(__dirname, 'fixtures/alice-solo-48-bars.musicxml'), 'utf8')
const shots = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null
if (shots) fs.mkdirSync(shots, { recursive: true })

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(15000)
    await page.route('**/*', serveMusicApp(long))
    const open = async () => {
      await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
      await page.locator('#osmdPreview svg').first().waitFor()
      await page.waitForFunction(() => document.getElementById('previewMsg').textContent !== 'Loading…')
    }
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }) }
    await open()
    await shot('1400')

    const tops = await page.evaluate(() => [...document.querySelectorAll('#playbackBar button, #playbackBar #tempoInput')]
      .filter(b => !b.closest('.menu-panel') && b.getClientRects().length).map(b => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.for, mid: Math.round(r.top + r.height / 2) } }))
    assert(tops.length >= 11, 'the bar has its buttons ' + JSON.stringify(tops))
    assert(Math.max(...tops.map(t => t.mid)) - Math.min(...tops.map(t => t.mid)) <= 4, 'one line ' + JSON.stringify(tops))
    for (const id of ['sheetZoomInBtn', 'previewFullscreenBtn']) assert.equal(await page.locator('#playbackBar #' + id).count(), 1, id + ' is in the playback bar')

    await page.evaluate(() => window.scrollTo(0, 600))
    assert(await page.evaluate(() => window.scrollY) >= 590, 'the page scrolls')
    for (const id of ['sheetZoomInBtn', 'previewFullscreenBtn']) {
      const box = await page.locator('#' + id).boundingBox()
      assert(box && box.y >= 0 && box.y + box.height <= 900, id + ' stays in view ' + JSON.stringify(box))
    }
    await shot('1400-scrolled')
    await page.evaluate(() => window.scrollTo(0, 0))

    const dot = () => page.locator('#playMenuBtn').evaluate(e => e.classList.contains('has-active'))
    const metro = page.locator('[data-for="metroChk"]')
    assert.equal(await metro.isVisible(), false, 'the metronome button is in the closed menu')
    assert.equal(await dot(), false, 'no mark with default settings')
    await openMenu(page, 'play')
    assert.equal(await metro.isVisible(), true)
    await shot('1400-menu')
    await metro.click(); assert.equal(await dot(), true, 'marked with the metronome on')
    await metro.click(); assert.equal(await dot(), false, 'and not once it is off')
    await page.locator('[data-for="metroPlayChk"]').click(); assert.equal(await dot(), true, 'marked with "on play"')
    await page.locator('[data-for="metroPlayChk"]').click(); assert.equal(await dot(), false)
    await page.locator('[data-for="followChk"]').click(); assert.equal(await dot(), true, 'marked with Follow off')
    await page.locator('[data-for="followChk"]').click(); assert.equal(await dot(), false)
    await page.locator('#startDelaySec').fill('2'); assert.equal(await dot(), true, 'marked with a start delay')
    await page.locator('#startDelaySec').fill('0'); assert.equal(await dot(), false)
    const original = await page.locator('#transposeKey').inputValue()
    await page.locator('#transposeKey').selectOption({ index: original.startsWith('3:') ? 5 : 3 })
    assert.equal(await dot(), true, 'marked while transposed')
    await page.locator('#transposeKey').selectOption(original); assert.equal(await dot(), false)

    // The loop gap does something only while Loop is on.
    const loop = page.locator('[data-for="loopChk"]')
    await page.keyboard.press('Escape')
    await loop.click(); await openMenu(page, 'play')
    await page.locator('#loopGapSec').fill('1'); assert.equal(await dot(), true, 'marked with a loop gap while Loop is on')
    await page.keyboard.press('Escape')
    await loop.click(); assert.equal(await dot(), false, 'no mark for a gap with Loop off')
    await loop.click(); assert.equal(await dot(), true, 'marked again with Loop on')
    await openMenu(page, 'play'); await page.locator('#loopGapSec').fill('0'); await page.keyboard.press('Escape')
    await loop.click(); assert.equal(await dot(), false)

    // A saved delay marks the button as soon as the piece opens, with the menu closed.
    await page.evaluate(() => localStorage.setItem('cupitor:music:startDelaySec', '1'))
    await open(); assert.equal(await dot(), true, 'marked for a kept delay')
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('cupitor:music:loopGapSec', '1') })
    await open(); assert.equal(await dot(), false, 'no mark for a kept gap with Loop off')
    await loop.click(); assert.equal(await dot(), true, 'marked for the kept gap once Loop is on')
    await page.evaluate(() => localStorage.clear())

    // Narrow window and phone: nothing sticks out of the screen.
    for (const [name, width, height] of [['900', 900, 800], ['390', 390, 844]]) {
      await page.setViewportSize({ width, height })
      await open()
      await shot(name)
      const inside = async (selector) => page.locator(selector).evaluate((el, w) => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= w + 1 }, width)
      for (const s of ['#playbackBar', '#playMenuBtn', '#sheetZoom', '#previewFullscreenBtn']) assert.equal(await inside(s), true, `${s} is inside the ${name} px window`)
      await openMenu(page, 'play')
      await shot(name + '-menu')
      assert.equal(await inside('#playMenu'), true, `the Playback menu is inside the ${name} px window`)
    }

    // The zoom and Fullscreen buttons follow the window's width between the two rows.
    const places = () => page.evaluate(() => ['sheetZoom', 'previewFullscreenBtn'].map(id => {
      const all = document.querySelectorAll('#' + id); return all.length === 1 ? all[0].closest('#phonePinBar, #playbackBar').id : 'copies: ' + all.length
    }))
    for (const [width, home] of [[1400, 'playbackBar'], [390, 'phonePinBar'], [1400, 'playbackBar']]) {
      await page.setViewportSize({ width, height: 900 })
      await page.waitForFunction(([h]) => document.getElementById('sheetZoom').closest('#' + h), [home], { timeout: 3000 }).catch(() => {})
      assert.deepEqual(await places(), [home, home], `at ${width} px the buttons are in #${home}`)
    }

    assert.deepEqual(errors, [])
    console.log('music-playback-menu ok')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e.message || e); process.exitCode = 1 })
