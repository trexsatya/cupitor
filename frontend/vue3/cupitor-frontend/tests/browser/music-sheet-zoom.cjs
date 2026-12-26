// Sheet zoom. The playback bar (on a phone: the pinned piece header) has smaller, level and larger
// buttons; the level is a step on top of
// the size that fits the sheet's width. Given a piece is open, when the level changes, then the sheet
// is laid out again at that size inside its box, note names and the play cursor stay on their notes,
// a click on a note still moves the cursor to it, and the level is kept after a reload, for a clipped
// bar range and in the Practice score (whose menu has the same buttons). Ctrl + wheel over the sheet
// steps the level too.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMenu, openMusicPage, openMusicClipPractice, serveMusicApp } = require('./music-page.cjs')

const long = fs.readFileSync(path.join(__dirname, 'fixtures/alice-solo-48-bars.musicxml'), 'utf8')
const shots = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : null
if (shots) fs.mkdirSync(shots, { recursive: true })
const KEY = 'cupitor:music:sheetZoom'

// What is drawn in `host`: the notehead size, the lines, whether anything sticks out of the box,
// and how far each note name is from the nearest notehead (in notehead widths).
const measure = (page, host) => page.evaluate((host) => {
  const box = document.querySelector(host), svg = [...box.querySelectorAll('svg')].find(s => s.getBoundingClientRect().width > 0)
  const b = box.getBoundingClientRect()
  const heads = [...svg.querySelectorAll('.vf-notehead')].map(e => e.getBoundingClientRect()).filter(r => r.width > 0)
  const headW = heads.map(r => r.width).sort((p, q) => p - q)[Math.floor(heads.length / 2)]
  const lines = [...svg.querySelectorAll('g.staffline')].map(g => g.getBoundingClientRect())
  const names = [...box.querySelectorAll('.note-name-layer foreignObject')].map(fo => {
    const range = document.createRange(); range.selectNodeContents(fo.firstElementChild || fo); return range.getBoundingClientRect()
  }).filter(r => r.width > 0)
  const far = names.map(n => {
    const x = n.left + n.width / 2, y = n.top + n.height / 2
    return Math.min(...heads.map(h => Math.hypot(x - (h.left + h.width / 2), y - (h.top + h.height / 2)))) / headW
  })
  return { headW, lines: lines.length, heads: heads.length, names: names.length, worstName: far.length ? Math.max(...far) : 0,
    sticksOut: lines.some(l => l.left < b.left - 1 || l.right > b.right + 1), boxW: b.width, svgW: svg.getBoundingClientRect().width,
    scrollW: box.scrollWidth, clientW: box.clientWidth }
}, host)

const SHEET = '#osmdPreview'
const level = page => page.locator('#sheetZoomResetBtn').textContent()
const saved = page => page.evaluate(k => localStorage.getItem(k), KEY)
const near = (got, want, tol, what) => assert(Math.abs(got - want) <= tol, `${what}: ${got} is not within ${tol} of ${want}`)

async function musicApp(browser, mobile) {
  const ctx = await browser.newContext({ viewport: mobile ? { width: 430, height: 900 } : { width: 1400, height: 1000 }, isMobile: mobile, hasTouch: mobile })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000); await page.route('**/*', serveMusicApp(long))
  const who = mobile ? 'Phone' : 'Desktop'
  const open = async () => {
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator(SHEET + ' svg .vf-notehead').first().waitFor()
    await page.waitForTimeout(600)   // the late draws of a fresh page are over
  }
  const press = async (id) => { const b = page.locator(id); await (mobile ? b.tap() : b.click()); await page.waitForTimeout(150) }
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${who.toLowerCase()}-${name}.png`) }) }
  try {
    await open()
    // The buttons sit in the row that stays pinned: the piece header on a phone, the playback bar on a desktop.
    if (mobile) {
      await page.setViewportSize({ width: 390, height: 844 }); await open()
      const scrolled = await page.evaluate(() => {
        const bars = [...document.querySelectorAll('#osmdPreview .vf-measure')]
        bars[Math.floor(bars.length / 2)].scrollIntoView({ block: 'start' })
        return document.getElementById('playbackBar').getBoundingClientRect().bottom
      })
      assert(scrolled < 0, 'the playback bar has scrolled away')
      await page.waitForTimeout(200)
      if (shots) await page.screenshot({ path: path.join(shots, '390-scrolled.png') })
      for (const id of ['sheetZoomInBtn', 'previewFullscreenBtn']) {
        const box = await page.locator('#' + id).boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, id + ' stays in view on a phone ' + JSON.stringify(box))
      }
      await page.setViewportSize({ width: 430, height: 900 }); await open()
    }
    const home = mobile ? '#pieceHeader' : '#playbackBar'
    for (const id of ['sheetZoomOutBtn', 'sheetZoomResetBtn', 'sheetZoomInBtn']) assert.equal(await page.locator(home + ' #sheetZoom #' + id).count(), 1, id + ' is in ' + home)
    assert.equal(await level(page), '100%')
    await page.evaluate(() => { const c = document.getElementById('noteNameChk'); if (!c.checked) c.click() })
    await page.waitForTimeout(300)
    const base = await measure(page, SHEET)
    assert(base.names > 20 && base.worstName < 6, `note names sit by their notes at 100% (${base.worstName})`)
    assert.equal(base.sticksOut, false)
    await shot('100')

    // Larger: three steps to 150%.
    await press('#sheetZoomInBtn'); assert.equal(await level(page), '110%')
    await press('#sheetZoomInBtn'); await press('#sheetZoomInBtn')
    assert.equal(await level(page), '150%'); assert.equal(await saved(page), '1.5')
    const big = await measure(page, SHEET)
    near(big.headW / base.headW, 1.5, 0.06, 'noteheads are 1.5 times as large')
    assert(big.lines > base.lines, 'the larger sheet wraps onto more lines')
    assert.equal(big.heads, base.heads, 'every note is still drawn')
    assert.equal(big.sticksOut, false, 'no line is cut off at 150%')
    assert(big.scrollW <= big.clientW + 1, 'the sheet does not scroll sideways at 150%')
    assert.equal(big.names, base.names); assert(big.worstName < 6, `note names sit by their notes at 150% (${big.worstName})`)
    await shot('150')

    // A click on a note puts the play cursor on that note.
    const hit = await page.evaluate((host) => {
      const heads = [...document.querySelectorAll(host + ' svg .vf-notehead')].filter(e => e.getBoundingClientRect().width > 0)
      const r = heads[12].getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }
    }, SHEET)
    if (mobile) await page.touchscreen.tap(hit.x, hit.y); else await page.mouse.click(hit.x, hit.y)
    await page.waitForTimeout(300)
    const cur = await page.evaluate((host) => {
      const img = [...document.querySelectorAll(host + ' [id^="cursorImg"]')].find(i => i.getBoundingClientRect().width > 0 && getComputedStyle(i).display !== 'none')
      const r = img && img.getBoundingClientRect(); return r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
    }, SHEET)
    assert(cur, 'the play cursor shows after a click on a note')
    assert(hit.x > cur.left - hit.w && hit.x < cur.right + hit.w && hit.y > cur.top && hit.y < cur.bottom, `the cursor is on the clicked note at 150% (${JSON.stringify({ hit, cur })})`)

    // Kept after a reload, and for a clipped bar range.
    await open()
    assert.equal(await level(page), '150%')
    near((await measure(page, SHEET)).headW / base.headW, 1.5, 0.06, 'the level is kept after a reload')
    await openMenu(page, 'seg')
    await page.locator('#segFrom').fill('5'); await page.locator('#segTo').fill('12'); await page.locator('#previewSegBtn').click(); await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    const clip = await measure(page, SHEET)
    assert(clip.heads < base.heads, 'only the clipped bars are drawn')
    near(clip.headW / base.headW, 1.5, 0.06, 'a clipped bar range is drawn at the level'); assert.equal(clip.sticksOut, false)
    await press('#sheetZoomOutBtn'); assert.equal(await level(page), '125%')
    near((await measure(page, SHEET)).headW / base.headW, 1.25, 0.06, 'the clipped range follows a change of level')

    // The level button goes back to 100%.
    await open(); await press('#sheetZoomResetBtn')
    assert.equal(await level(page), '100%'); assert.equal(await saved(page), '1')
    const again = await measure(page, SHEET)
    near(again.headW, base.headW, 0.3, 'back to the first size'); assert.equal(again.lines, base.lines)

    // Smaller, down to the end of the range.
    for (let i = 0; i < 5; i++) await press('#sheetZoomOutBtn')
    assert.equal(await level(page), '50%'); assert.equal(await page.locator('#sheetZoomOutBtn').isDisabled(), true)
    const small = await measure(page, SHEET)
    near(small.headW / base.headW, 0.5, 0.05, 'noteheads are half as large'); assert.equal(small.sticksOut, false)
    assert(small.lines <= base.lines, 'the smaller sheet needs no more lines')
    await shot('50')
    await press('#sheetZoomResetBtn')
    const back = await measure(page, SHEET)
    near(back.headW, base.headW, 0.3, 'back to the first size from 50%'); assert.equal(back.lines, base.lines, 'the bars are as wide as before the zoom, so the lines are the same')

    // The bar at the top of the view stays there when the level changes.
    await page.waitForTimeout(500)
    const scroller = await page.evaluate((host) => {
      let el = document.querySelector(host).parentElement
      while (el && el !== document.documentElement) { const cs = getComputedStyle(el); if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 50) break; el = el.parentElement }
      const box = (!el || el === document.documentElement) ? document.scrollingElement : el
      box.setAttribute('data-zoom-scroller', '1'); box.scrollTop = 700
      return box.scrollTop
    }, SHEET)
    assert(scroller > 300, 'the sheet is long enough to scroll')
    await page.waitForTimeout(200)
    const topBar = () => page.evaluate((host) => {
      const box = document.querySelector('[data-zoom-scroller]')
      const top = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top
      const bar = [...document.querySelectorAll(host + ' .vf-measure')].find(b => { const r = b.getBoundingClientRect(); return r.top + r.height / 2 > top })
      return { id: bar.id, y: bar.getBoundingClientRect().top - top }
    }, SHEET)
    const yOf = (id) => page.evaluate(([host, id]) => {
      const box = document.querySelector('[data-zoom-scroller]')
      const top = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top
      return [...document.querySelectorAll(host + ' .vf-measure')].find(b => b.id === id).getBoundingClientRect().top - top
    }, [SHEET, id])
    // On a phone the header stays in view, so its buttons are used; on a desktop the reader zooms with
    // Ctrl + wheel over the sheet.
    const wheel = async (dy) => {
      const b = await page.locator(SHEET).boundingBox()
      await page.mouse.move(b.x + b.width / 2, 500)
      await page.keyboard.down('Control'); await page.mouse.wheel(0, dy); await page.keyboard.up('Control'); await page.waitForTimeout(350)
    }
    const kept = await topBar()
    if (mobile) { await press('#sheetZoomInBtn'); await press('#sheetZoomInBtn') } else { await wheel(-120); await wheel(-120) }
    await page.waitForTimeout(300)
    assert.equal(await level(page), '125%')
    near(await yOf(kept.id), kept.y, 3, `bar ${kept.id} stays at the top of the view after zooming in`)
    if (mobile) await press('#sheetZoomResetBtn'); else { await wheel(120); await wheel(120) }
    await page.waitForTimeout(300)
    assert.equal(await level(page), '100%')
    near(await yOf(kept.id), kept.y, 3, `bar ${kept.id} stays at the top of the view after going back to 100%`)
    await page.evaluate(() => { document.querySelector('[data-zoom-scroller]').scrollTop = 0 }); await page.waitForTimeout(600)

    if (!mobile) {
      // Ctrl + wheel over the sheet steps the level and does not scroll or zoom the page.
      const b = await page.locator(SHEET).boundingBox()
      await page.mouse.move(b.x + b.width / 2, b.y + 80)
      const y = await page.evaluate(() => window.scrollY)
      await page.keyboard.down('Control'); await page.mouse.wheel(0, -120); await page.keyboard.up('Control'); await page.waitForTimeout(200)
      assert.equal(await level(page), '110%'); near(await page.evaluate(() => window.scrollY), y, 3, 'the page does not scroll')
      await page.waitForTimeout(300)
      await page.keyboard.down('Control'); await page.mouse.wheel(0, 120); await page.keyboard.up('Control'); await page.waitForTimeout(200)
      assert.equal(await level(page), '100%')
    }
    assert.deepEqual(errors, [])
    console.log(`${who}: music app sheet zoom passed (larger, smaller, 100%, note names, cursor on a clicked note, reload, clipped bars, same lines after 50%, top bar kept${mobile ? '' : ', Ctrl + wheel'})`)
  } finally { await ctx.close() }
}

async function practice(browser, mobile) {
  const { page, errors } = await openMusicPage(browser, { width: mobile ? 430 : 1280, height: mobile ? 844 : 720, mobile, init: [k => { if (!sessionStorage.getItem('zoomSeeded')) { localStorage.setItem(k, '1.25'); sessionStorage.setItem('zoomSeeded', '1') } }, KEY] })
  const HOST = '#practiceMode .practice-notation .notation-score', MENU = '#practiceMode .practice-notation '
  const who = mobile ? 'Phone' : 'Desktop'
  try {
    await openMusicClipPractice(page, long)
    await page.locator(HOST + ' svg .vf-notehead').first().waitFor(); await page.waitForTimeout(500)
    const at125 = await measure(page, HOST)
    await page.locator(MENU + '.notation-menu-btn').click()
    assert.equal(await page.locator(MENU + '.notation-zoom-reset').textContent(), '125%', 'the Practice score starts at the saved level')
    if (shots) await page.screenshot({ path: path.join(shots, `${who.toLowerCase()}-practice-125.png`) })
    await page.locator(MENU + '.notation-zoom-reset').click(); await page.waitForTimeout(300)
    const at100 = await measure(page, HOST)
    near(at125.headW / at100.headW, 1.25, 0.06, 'the saved level was in use')
    assert.equal(await page.evaluate(k => localStorage.getItem(k), KEY), '1')
    await page.locator(MENU + '.notation-zoom-in').click(); await page.locator(MENU + '.notation-zoom-in').click(); await page.locator(MENU + '.notation-zoom-in').click()
    await page.waitForTimeout(300)
    assert.equal(await page.locator(MENU + '.notation-zoom-reset').textContent(), '150%')
    const big = await measure(page, HOST)
    near(big.headW / at100.headW, 1.5, 0.06, 'the Practice score is 1.5 times as large'); assert.equal(big.sticksOut, false)
    assert.equal(big.heads, at100.heads)
    if (shots) await page.screenshot({ path: path.join(shots, `${who.toLowerCase()}-practice-150.png`) })
    assert.deepEqual(errors, [])
    console.log(`${who}: Practice score zoom passed (saved level, 100%, larger)`)
  } finally { await page.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try { for (const mobile of [false, true]) { await musicApp(browser, mobile); await practice(browser, mobile) } } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
