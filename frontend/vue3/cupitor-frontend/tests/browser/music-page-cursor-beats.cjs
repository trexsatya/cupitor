// On the music page, Play moves the score cursor on every counted beat, not only on notes:
// Given a piece of one whole note per bar at tempo 60,
// when it plays,
// then the cursor takes four places in bar 1, left to right, all inside bar 1.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveMusicApp } = require('./music-page.cjs')

const whole = (step) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`
const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` +
  `<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>` +
  `<direction><sound tempo="60"/></direction>${whole('C')}</measure>` +
  ['D', 'E', 'F'].map((s, i) => `<measure number="${i + 2}">${whole(s)}</measure>`).join('') + '</part></score-partwise>'

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH, args: ['--autoplay-policy=no-user-gesture-required'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', serveMusicApp(xml))
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await page.locator('#tempoInput').fill('60')
    const bar2 = await page.evaluate(() => [...document.querySelectorAll('#osmdPreview .vf-notehead')].map(n => n.getBoundingClientRect().left).sort((a, b) => a - b)[1])
    await page.click('#playBtn')
    const seen = []
    for (let i = 0; i < 50; i++) {
      const x = await page.evaluate(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return c && c.style.display !== 'none' ? c.getBoundingClientRect().left : null })
      if (x != null && x < bar2 - 20 && seen[seen.length - 1] !== Math.round(x)) seen.push(Math.round(x))
      await page.waitForTimeout(100)
    }
    await page.click('#playBtn').catch(() => {})
    assert.ok(seen.length >= 4, `the cursor takes four places in bar 1: ${seen}`)
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i] > seen[i - 1], `left to right: ${seen}`)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
  console.log('Play on the music page steps the cursor on every beat of a whole-note bar')
}
main().catch(e => { console.error(e.message || e); process.exitCode = 1 })
