// The music page has a "Click volume" slider: 70 on a fresh profile, and a chosen value is kept after a reload.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMenu, serveMusicApp } = require('./music-page.cjs')

const eighths = fs.readFileSync(path.join(__dirname, 'fixtures/moon-river-eighths.musicxml'), 'utf8')

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', serveMusicApp(eighths))
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await openMenu(page, 'play')
    await page.click('[data-for="metroChk"]')   // the slider shows only while a metronome is on
    assert.equal(await page.locator('#metroVol').inputValue(), '70')
    await page.locator('#metroVol').fill('30')
    assert.equal(await page.evaluate(() => localStorage.getItem('musicMetronomeVolume')), '30')
    await page.reload()
    await page.locator('#osmdPreview svg').first().waitFor()
    assert.equal(await page.locator('#metroVol').inputValue(), '30')
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
  console.log('The music page click volume starts at 70 and is kept across a reload')
}
main().catch(e => { console.error(e.message || e); process.exitCode = 1 })
