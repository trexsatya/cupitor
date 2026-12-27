// Closing the piece while the preview is fullscreen leaves fullscreen, so the library page shows and scrolls again.
// Real fullscreen needs Playwright's bundled headless shell (run with CUPITOR_CHROME_PATH empty); a browser that
// does not grant fullscreen skips the test.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveMusicApp } = require('./music-page.cjs')

const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
const note = (s) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + Array.from({ length: 8 }, (_, i) => `<measure number="${i + 1}">${i ? '' : attrs}${note('CDEFGAB'[i % 7])}</measure>`).join('') + '</part></score-partwise>'

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    for (const [name, viewport, mobile] of [['desktop', { width: 1280, height: 800 }, false], ['phone', { width: 390, height: 844 }, true]]) {
      const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile })
      const page = await context.newPage()
      page.setDefaultTimeout(20000)
      const errors = []
      page.on('pageerror', e => { if (!/not granted/.test(e.message)) errors.push(e.message) })
      try {
        await page.route('**/*', serveMusicApp(piece))
        await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
        await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
        await page.locator('#previewFullscreenBtn').click()
        const granted = await page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'musicPreview', null, { timeout: 5000 }).then(() => true, () => false)
        if (!granted) { console.log(`SKIPPED: fullscreen not granted (${name})`); continue }
        await page.locator('#previewCloseBtn').click()
        await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 }).catch(() => {})
        assert.equal(await page.evaluate(() => document.fullscreenElement && document.fullscreenElement.id), null, `${name}: closing the piece leaves fullscreen`)
        assert.equal(await page.locator('#musicPreview').isVisible(), false, `${name}: the piece is closed`)
        assert.deepEqual(errors, [])
        console.log(`${name}: closing the piece in fullscreen leaves fullscreen`)
      } finally { await context.close() }
    }
  } finally { await browser.close() }
}

main().catch(e => { console.error(e); process.exitCode = 1 })
