// Music on phones: given a piece is open, when the sheet is scrolled, then one row with Play, Pause,
// sheet zoom, Fullscreen and Close stays at the top, and the title, Piece key, Notes and the timer
// scroll away with the piece. A wide window keeps these controls in the header and the playback bar.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveMusicApp } = require('./music-page.cjs')

const long = fs.readFileSync(path.join(__dirname, 'fixtures/alice-solo-48-bars.musicxml'), 'utf8')
const shots = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null
if (shots) fs.mkdirSync(shots, { recursive: true })

const PINNED = ['playBtn', 'pauseBtn', 'sheetZoomOutBtn', 'sheetZoomResetBtn', 'sheetZoomInBtn', 'previewFullscreenBtn', 'previewCloseBtn']
const SCROLLED = ['previewTitle', 'pieceKeyPanel', 'pieceNotesPanel', 'pieceTimerBtn', 'previewMsg']

async function openPiece(browser, width, height, mobile) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000); await page.route('**/*', serveMusicApp(long))
  await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
  await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
  await page.waitForTimeout(600)
  return { ctx, page, errors }
}

// Which controls sit where: the children of each home, in order.
const homes = page => page.evaluate(() => Object.fromEntries(['pieceHeader', 'playbackBar', 'transport'].map(id =>
  [id, [...document.getElementById(id).children].map(e => e.id || e.className || e.tagName)])))
const pinbarIds = page => page.evaluate(() => [...(document.getElementById('phonePinBar')?.children || [])].map(e => e.id || e.className))

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const failures = []
  const check = (ok, what) => { if (!ok) failures.push(what) }
  try {
    const wide = await openPiece(browser, 1280, 800, false)
    const desktop = await homes(wide.page)
    const desk = await wide.page.evaluate(() => {
      const bar = document.getElementById('playbackBar')
      return { sticky: getComputedStyle(bar).position, inBar: ['playBtn', 'pauseBtn', 'sheetZoom', 'previewFullscreenBtn'].every(id => bar.contains(document.getElementById(id))),
        closeInHeader: document.getElementById('pieceHeader').contains(document.getElementById('previewCloseBtn')),
        pinShown: !!document.getElementById('phonePinBar')?.getClientRects().length }
    })
    check(JSON.stringify(desk) === JSON.stringify({ sticky: 'sticky', inBar: true, closeInHeader: true, pinShown: false }), 'desktop layout ' + JSON.stringify(desk))

    for (const [width, height] of [[390, 844], [360, 740]]) {
      const at = `${width}px`
      const { ctx, page, errors } = await openPiece(browser, width, height, true)
      const scrolled = await page.evaluate(() => { const p = document.getElementById('musicPreview'); p.scrollTop = 600; return p.scrollTop })
      assert.equal(scrolled, 600, 'the preview is long enough to scroll')
      await page.waitForTimeout(300)
      if (shots) await page.screenshot({ path: path.join(shots, `${width}-scrolled.png`) })
      const state = await page.evaluate(([pinned, gone]) => {
        const box = id => document.getElementById(id).getBoundingClientRect()
        const hit = id => { const el = document.getElementById(id), r = box(id); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && el.contains(top) }
        const row = pinned.map(box), mids = row.map(r => r.top + r.height / 2)
        const bar = document.getElementById('phonePinBar'), pv = document.getElementById('musicPreview')
        return {
          hidden: pinned.filter((id, i) => { const r = row[i]; return !(r.width > 0 && r.top >= 0 && r.bottom <= 90 && r.left >= 0 && r.right <= innerWidth && hit(id)) }),
          shown: gone.filter(id => box(id).bottom > 0),
          oneLine: Math.max(...mids) - Math.min(...mids) <= 2,
          fits: !!bar && bar.scrollWidth <= bar.clientWidth && pv.scrollWidth <= pv.clientWidth && document.documentElement.scrollWidth <= innerWidth,
          barTop: bar && Math.round(bar.getBoundingClientRect().top),
        }
      }, [PINNED, SCROLLED])
      check(!(await page.locator('#fabPlay').count()), `${at}: there is no floating play button`)
      const playIcon = await page.locator('#playBtn .ic').innerText()
      check(playIcon === '⏮▶', `${at}: Play shows ⏮▶, so it reads as from the start (${playIcon})`)
      check(!state.hidden.length, `${at}: not at the top after scrolling: ${state.hidden}`)
      check(!state.shown.length, `${at}: still on screen after scrolling: ${state.shown}`)
      check(state.oneLine, `${at}: the pinned controls are on one line`)
      check(state.fits, `${at}: the pinned row does not overflow`)
      check(state.barTop !== null && state.barTop <= 1, `${at}: the pinned row is flush with the top, inside the preview's 1px border (${state.barTop})`)

      // A real tap on the button where it is on screen.
      const tap = async id => { const b = await page.locator('#' + id).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2) }
      const inView = await page.locator('#playBtn').evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })
      if (inView) {
        await tap('playBtn')
        const started = await page.waitForFunction(() => Tone.Transport.state === 'started', null, { timeout: 15000 }).then(() => true, () => false)
        check(started, `${at}: a tap on Play starts playback`)
        await tap('pauseBtn')
        const paused = await page.waitForFunction(() => Tone.Transport.state === 'paused', null, { timeout: 5000 }).then(() => true, () => false)
        check(paused, `${at}: a tap on Pause pauses it`)
      } else check(false, `${at}: Play is off screen, so it cannot be tapped`)

      await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(400)
      const back = await homes(page)
      check(JSON.stringify(back) === JSON.stringify(desktop), `${at} to 1280px: every control is back in place ${JSON.stringify(back)}`)
      check(!(await pinbarIds(page)).length, `${at} to 1280px: the pinned row is empty`)
      await page.setViewportSize({ width, height }); await page.waitForTimeout(400)
      const again = await pinbarIds(page)
      check(JSON.stringify(again) === JSON.stringify(['playBtn', 'pauseBtn', 'pb-right', 'previewCloseBtn']), `1280px to ${at}: the pinned row is filled again ${JSON.stringify(again)}`)
      assert.deepEqual(errors, [])
      await ctx.close()
    }
    assert.deepEqual(wide.errors, [])
    assert.deepEqual(failures, [])
    console.log('music-phone-pinbar ok')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e.message || e); process.exitCode = 1 })
