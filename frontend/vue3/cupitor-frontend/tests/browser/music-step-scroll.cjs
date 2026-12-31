// Stepping the Fretboard keeps the sheet's cursor in the part of the screen that shows: between the pinned bar and the
// tool sheet on a phone, and between the playback bar and the docked strip in the fullscreen or normal preview.
// The fullscreen case needs Playwright's bundled headless shell (run with CUPITOR_CHROME_PATH empty); a browser that
// does not grant fullscreen skips it.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveMusicApp } = require('./music-page.cjs')

const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
const note = (s) => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>2</duration><type>half</type></note>`
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + Array.from({ length: 48 }, (_, i) => `<measure number="${i + 1}">${i ? '' : attrs}${note('CDEFGAB'[i % 7])}${note('EFGABCD'[i % 7])}</measure>`).join('') + '</part></score-partwise>'

// The cursor and the part of the screen that shows, once any smooth scroll has stopped.
const settled = (page) => page.evaluate(async () => {
  const rect = (id) => document.getElementById(id).getBoundingClientRect()
  const measure = () => {
    const cursor = document.querySelector('#osmdPreview img[id^=cursorImg]').getBoundingClientRect()
    let top = 0
    for (const id of ['phonePinBar', 'playbackBar']) if (rect(id).height && getComputedStyle(document.getElementById(id)).position === 'sticky') top = Math.max(top, rect(id).bottom)
    const sheet = document.getElementById('fretboardPanel').closest('#toolDrawer')
    const bottom = Math.min(innerHeight, rect(sheet ? 'toolDrawer' : 'fretboardPanel').top)
    return { cursor: [Math.round(cursor.top), Math.round(cursor.bottom)], height: cursor.height, visible: [Math.round(top), Math.round(bottom)] }
  }
  let last = '', same = 0, now
  for (let i = 0; i < 100 && same < 4; i++) {
    await new Promise(r => setTimeout(r, 50))
    now = measure()
    same = JSON.stringify(now) === last ? same + 1 : 0
    last = JSON.stringify(now)
  }
  return now
})

async function stepThrough(browser, name, { width, height, mobile = false, fullscreen = false }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000)
  try {
    await page.route('**/*', serveMusicApp(piece))
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
    if (fullscreen) {
      await page.locator('#previewFullscreenBtn').click()
      const granted = await page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'musicPreview', null, { timeout: 5000 }).then(() => true, () => false)
      if (!granted) { console.log(`SKIPPED: fullscreen not granted (${name})`); return }
    }
    if (mobile) { await page.locator('#toolsBtn').click(); await page.locator('#fbTabBtn').click() }
    else await page.locator('#fretboardPanel > summary').click()
    await page.locator('#fbSource').selectOption('fingering')
    await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
    const [, steps] = (await page.locator('#fbStepLabel').textContent()).match(/\d+/g).map(Number)
    const hidden = []
    for (let step = 2; step <= steps; step++) {
      await page.locator('#fbNext').click()
      const s = await settled(page)
      if (!(s.height > 0 && s.cursor[0] >= s.visible[0] - 1 && s.cursor[1] <= s.visible[1] + 1)) hidden.push({ step, ...s })
    }
    assert.deepEqual(hidden, [], `${name}: ${hidden.length}/${steps - 1} steps leave the cursor covered`)
    if (mobile) {
      await page.locator('#toolDrawer .drawer-close').click()
      assert.equal(await page.locator('#musicPreview').evaluate(el => el.style.paddingBottom), '', `${name}: closing the sheet gives its room back`)
    }
    assert.deepEqual(errors, [])
    console.log(`${name}: the cursor shows at all ${steps - 1} steps`)
  } finally { await context.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await stepThrough(browser, 'phone 390x844', { width: 390, height: 844, mobile: true })
    await stepThrough(browser, 'desktop fullscreen 1280x800', { width: 1280, height: 800, fullscreen: true })
    await stepThrough(browser, 'desktop 1280x800', { width: 1280, height: 800 })
  } finally { await browser.close() }
}

main().catch(e => { console.error(e); process.exitCode = 1 })
