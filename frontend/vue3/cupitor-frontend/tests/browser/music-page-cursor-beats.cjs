// On the music page, Play moves the score cursor on every counted beat, not only on notes:
// Given a piece of one whole note per bar at tempo 60,
// when it plays,
// then the cursor takes four places in bar 1, left to right, all inside bar 1.
// The same holds for a saved variation played on the Variations sheet.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveMusicApp } = require('./music-page.cjs')

const whole = (step) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`
const xml = `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` +
  `<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>` +
  `<direction><sound tempo="60"/></direction>${whole('C')}</measure>` +
  ['D', 'E', 'F'].map((s, i) => `<measure number="${i + 2}">${whole(s)}</measure>`).join('') + '</part></score-partwise>'

// Plays with ▶ `button` and returns where the cursor on `sheet` stood, left to right, before bar 2's note.
async function placesInBar1(page, sheet, button) {
  const bar2 = await page.evaluate(s => [...document.querySelectorAll(`${s} .vf-notehead`)].map(n => n.getBoundingClientRect().left).sort((a, b) => a - b)[1], sheet)
  await page.click(button)
  const seen = []
  for (let i = 0; i < 50; i++) {
    const x = await page.evaluate(s => { const c = document.querySelector(`${s} [id^="cursorImg"]`); return c && c.style.display !== 'none' ? c.getBoundingClientRect().left : null }, sheet)
    if (x != null && x < bar2 - 20 && seen[seen.length - 1] !== Math.round(x)) seen.push(Math.round(x))
    await page.waitForTimeout(100)
  }
  await page.click(button).catch(() => {})
  return seen
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH, args: ['--autoplay-policy=no-user-gesture-required'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const app = serveMusicApp(xml)
    // One saved variation of the piece: the same whole notes.
    const variation = { id: 'var-1', pieceId: 'moon-eighths', measureStart: 1, measureEnd: 4, variationXml: xml, variationVoiceIds: ['1'], variationLabel: 'Whole notes' }
    await page.route('**/*', route => (new URL(route.request().url()).pathname.endsWith('/vocab.json') ? route.fulfill({ json: [variation] }) : app(route)))
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await page.locator('#tempoInput').fill('60')
    const main = await placesInBar1(page, '#osmdPreview', '#playBtn')
    assert.ok(main.length >= 4, `the cursor takes four places in bar 1: ${main}`)
    for (let i = 1; i < main.length; i++) assert.ok(main[i] > main[i - 1], `left to right: ${main}`)

    // Given the sheet is redrawn while it plays (opening Fingering adds its marks), when bar 2 starts,
    // then the cursor still lands on bar 2's note on beat 1 (OSMD makes a new cursor on every render).
    {
      await page.reload()
      await page.locator('#osmdPreview svg').first().waitFor()
      await page.locator('#tempoInput').fill('60')
      await page.click('#playBtn')
      await page.waitForTimeout(1500)
      await page.locator('#fretboardPanel > summary').click()
      await page.locator('#fbSource').selectOption('fingering')
      await page.waitForTimeout(1000)
      const bar2 = await page.evaluate(() => [...document.querySelectorAll('#osmdPreview .vf-notehead')].map(n => n.getBoundingClientRect().left).sort((a, b) => a - b)[1])
      let onBar2 = false
      for (let i = 0; i < 40 && !onBar2; i++) {
        const x = await page.evaluate(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return c && c.style.display !== 'none' ? c.getBoundingClientRect().left : null })
        if (x != null && Math.abs(x - bar2) < 12) onBar2 = true
        await page.waitForTimeout(50)
      }
      await page.click('#playBtn').catch(() => {})
      assert.ok(onBar2, `after a redraw while playing, the cursor reaches bar 2's note (x ${Math.round(bar2)})`)
    }

    // The Variations sheet lives in the Tools drawer: at its widest, bars 1 and 2 share a line.
    await page.evaluate(() => localStorage.setItem('cupitor:music:layout:drawerWidth', '720'))
    await page.goto('http://127.0.0.1:3000/music.html?vocab=var-1')
    await page.locator('#varSheet svg').first().waitFor()
    await page.waitForFunction(() => !document.getElementById('varPlay').disabled)
    await page.locator('#tempoInput').fill('60')
    const varied = await placesInBar1(page, '#varSheet', '#varPlay')
    assert.ok(varied.length >= 4, `on the Variations sheet too: ${varied}`)
    for (let i = 1; i < varied.length; i++) assert.ok(varied[i] > varied[i - 1], `left to right: ${varied}`)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
  console.log('Play on the music page and on the Variations sheet steps the cursor on every beat of a whole-note bar')
}
main().catch(e => { console.error(e.message || e); process.exitCode = 1 })
