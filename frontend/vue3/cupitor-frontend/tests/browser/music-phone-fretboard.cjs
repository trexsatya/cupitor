// Music on phones: given a piece is open and the Tools sheet shows the Fretboard tab, when stepping
// through it, then the neck fills the strip and draws the open column plus a window of at least five
// frets with their real numbers, every dot the step should show is on the neck (the current step, the two
// before it and, with All fingerings, every option), the window stays where it is while the notes fit in
// it, and the step buttons do not move. A wide window draws the whole neck. On a short landscape phone the
// neck and the step buttons show without scrolling the sheet. In the Fretboard's own fullscreen the step row
// is on screen too, upright and on short landscape phones, and a landscape neck stays at least 120 px tall.
// Fullscreen needs Playwright's bundled headless shell (CUPITOR_CHROME_PATH empty); it is skipped where refused.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveMusicApp, setFbOption } = require('./music-page.cjs')

const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
const stack = (names, dur, type) => names.map(([s, o], i) => `<note>${i ? '<chord/>' : ''}<pitch><step>${s}</step><octave>${o}</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`).join('')
const half = names => stack(names, 2, 'half')
// Low chords, then single notes that climb the high E string past the fifth fret.
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + `<measure number="1">${attrs}${half([['C', 3], ['E', 3], ['G', 3]])}${half([['G', 2], ['B', 2], ['D', 3]])}</measure>`
  + `<measure number="2">${half([['A', 2], ['C', 3], ['E', 3]])}${half([['C', 3], ['E', 3], ['G', 3]])}</measure>`
  + `<measure number="3">${['A', 'B'].map(s => stack([[s, 4]], 1, 'quarter')).join('')}${['C', 'E'].map(s => stack([[s, 5]], 1, 'quarter')).join('')}</measure>`
  + `<measure number="4">${['G', 'A'].map(s => stack([[s, 5]], 1, 'quarter')).join('')}${['B', 'A'].map(s => stack([[s, 5]], 1, 'quarter')).join('')}</measure></part></score-partwise>`

const shot = process.env.SCREENSHOT_FILE ? path.resolve(process.env.SCREENSHOT_FILE) : null

const read = page => page.evaluate(() => {
  const svg = document.getElementById('fbSvg'), box = svg.getBoundingClientRect(), panel = document.getElementById('fretboardPanel'), cs = getComputedStyle(panel)
  const labels = [...svg.querySelectorAll('.fb-fret-num div')].map(d => +d.textContent)
  const dots = [...svg.querySelectorAll('.fb-dot')]
  // Where each dot sits, as "string:fret"; in the trail only those of the current step and the two before it.
  const positions = dots.filter(d => d.dataset.pos || +d.getAttribute('data-age') < 3).map(d => d.dataset.pos
    || (Math.round((+d.getAttribute('cy') - 16) / 26) + 1) + ':' + (+d.getAttribute('cx') < 44 ? 0 : labels[0] + Math.round((+d.getAttribute('cx') - 44) / 38 - 0.5)))
  return {
    labels,
    positions: [...new Set(positions)].sort(),
    nextTop: document.getElementById('fbNext').getBoundingClientRect().top, height: box.height,
    width: box.width, strip: panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    outside: dots.filter(d => { const r = d.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1 }).length,
    // The fretted ones of those, which size the window.
    frets: positions.map(p => +p.split(':')[1]).filter(f => f > 0),
    dots: dots.length,
    step: document.getElementById('fbStepLabel').textContent,
    pageWide: document.documentElement.scrollWidth > innerWidth,
  }
})

async function open(browser, width = 390, height = 844, mobile = true) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000); await page.route('**/*', serveMusicApp(piece))
  await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
  await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
  if (mobile) {
    await page.locator('#toolsBtn').click()
    await page.locator('#fbTabBtn').click()
  } else await page.locator('#fretboardPanel > summary').click()
  await page.locator('#fbSource').selectOption('fingering')
  await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
  await page.locator('#fbSvg .fb-dot').first().waitFor()
  return { page, errors }
}

// Steps from the first to the last, giving `each` what the neck shows.
async function walk(page, each) {
  await page.locator('#fbFirst').click()
  for (let guard = 0; guard < 40; guard++) {
    const now = await read(page)
    await each(now)
    const [i, n] = now.step.match(/^(\d+) \/ (\d+)/).slice(1).map(Number)
    if (i === n) return
    await page.locator('#fbNext').click()
  }
  assert.fail('the last step was not reached')
}

// What each step should show, read off the whole neck of a wide window.
async function wholeNeck(browser, allFingerings) {
  const { page } = await open(browser, 1400, 900, false)
  if (allFingerings) await setFbOption(page, 'fbFingerAll', true)
  const steps = []
  await walk(page, now => { assert.equal(now.labels[0], 1); assert(now.labels.length >= 12); steps.push(now.positions) })
  await page.context().close()
  return steps
}

async function landscape(browser) {
  const { page, errors } = await open(browser, 667, 375)
  await page.waitForTimeout(600)
  const at = await page.evaluate(() => {
    const svg = document.getElementById('fbSvg'), body = svg.closest('.drawer-body')
    body.scrollTop = 0
    const view = body.getBoundingClientRect(), r = el => el.getBoundingClientRect()
    const strings = [...svg.querySelectorAll('.fb-string')].map(r)
    return { view: [view.top, view.bottom], strings: [strings[0].top, strings.at(-1).bottom], step: [r(document.getElementById('fbNext')).top, r(document.getElementById('fbNext')).bottom], svg: r(svg).height, screen: innerHeight }
  })
  if (shot) await page.screenshot({ path: shot.replace(/\.png$/, '-landscape.png') })
  const shows = ([top, bottom]) => top >= at.view[0] - 1 && bottom <= Math.min(at.view[1], at.screen) + 1
  assert(shows(at.strings) && shows(at.step), 'the strings and the step row show without scrolling the sheet: ' + JSON.stringify(at))
  assert.deepEqual(errors, [])
  await page.context().close()
}

// The Fretboard's own fullscreen: the step row is on screen without scrolling, at the first step and after stepping.
async function fullscreen(browser, width, height) {
  const at = `fullscreen ${width}x${height}`
  const { page, errors } = await open(browser, width, height)
  try {
    await page.locator('#fbFullscreen').click()
    const granted = await page.waitForFunction(() => document.fullscreenElement?.id === 'fretboardPanel', null, { timeout: 3000 }).then(() => true, () => false)
    if (!granted) return console.log(`SKIPPED: fullscreen not granted (${at})`)
    const neckTops = []
    for (let step = 0; step < 4; step++) {
      await page.waitForTimeout(500)
      const now = await page.evaluate(() => {
        const rect = id => document.getElementById(id).getBoundingClientRect()
        return {
          buttons: ['fbPrev', 'fbNext', 'fbPlay'].map(id => { const r = rect(id); return [r.left, r.top, r.right, r.bottom].map(Math.round) }),
          neck: rect('fbSvg').height, neckTop: Math.round(rect('fbSvg').top), screen: [innerWidth, innerHeight], scrolled: document.getElementById('fretboardPanel').scrollTop,
          // the room above and below the neck, and from the last step row to the bottom of the screen
          above: Math.round(rect('fbSvg').top - document.querySelector('#fretboardPanel .fb-scroll').getBoundingClientRect().bottom),
          below: Math.round((rect('fbOtherFrets').height ? rect('fbOtherFrets').top : rect('fbPrev').top) - rect('fbSvg').bottom),
          toBottom: Math.round(innerHeight - document.querySelector('#fretboardPanel .fb-transport').getBoundingClientRect().bottom),
        }
      })
      if (step === 0 && shot) await page.screenshot({ path: shot.replace(/\.png$/, `-${width}x${height}.png`) })
      const seen = `${at} ${JSON.stringify(now)}`
      assert.equal(now.scrolled, 0, seen)
      neckTops.push(now.neckTop)
      assert(now.buttons.every(([left, top, right, bottom]) => left >= 0 && top >= 0 && right <= now.screen[0] && bottom <= now.screen[1] + 1), 'the step row is on screen: ' + seen)
      if (width > height) assert(now.neck >= 120, 'the neck keeps at least 120 px: ' + seen)
      assert(now.above >= 12 && now.below >= 12, 'the neck has room above and below: ' + seen)
      assert(now.toBottom >= 0 && now.toBottom <= 40, 'the step rows sit at the bottom of the screen: ' + seen)
      await page.locator('#fbNext').click()
    }
    // The dots menu opens upward from the bottom rows and stays on the screen.
    await page.locator('#fbMoreMenuBtn').click()
    await page.locator('#fbMoreMenu').waitFor({ state: 'visible' })
    const menu = await page.evaluate(() => { const m = document.getElementById('fbMoreMenu').getBoundingClientRect(), b = document.getElementById('fbMoreMenuBtn').getBoundingClientRect(); return { top: Math.round(m.top), bottom: Math.round(m.bottom), left: Math.round(m.left), right: Math.round(m.right), button: Math.round(b.top), screen: [innerWidth, innerHeight] } })
    if (shot) await page.screenshot({ path: shot.replace(/\.png$/, `-${width}x${height}-menu.png`) })
    assert(menu.bottom <= menu.button + 1 && menu.top >= 0 && menu.left >= 0 && menu.right <= menu.screen[0], `${at}: the menu opens upward, on the screen: ${JSON.stringify(menu)}`)
    await page.keyboard.press('Escape')
    // The "Also at fret" chips wrap there: none is cut off at the side.
    const chipsFit = await page.evaluate(() => { const row = document.getElementById('fbOtherFrets'); return row.hidden || row.scrollWidth <= row.clientWidth + 1 })
    assert.equal(chipsFit, true, `${at}: the chips wrap instead of scrolling sideways`)
    assert.equal(await page.evaluate(() => document.getElementById('fbSvg').nextElementSibling.id), 'fbOtherFrets', `${at}: the chips are under the neck`)
    assert(Math.max(...neckTops) - Math.min(...neckTops) <= 1, `${at}: the neck stays where it is from step to step: ${neckTops}`)
    await page.evaluate(() => document.exitFullscreen())
    await page.waitForFunction(() => !document.fullscreenElement && !document.getElementById('fbSvg').style.getPropertyValue('--fb-svg-max'))
    assert.equal(await page.evaluate(() => !!document.getElementById('fbOtherFrets').closest('.fb-scroll')), true, `${at}: out of fullscreen the chips are back above the neck`)
    assert.deepEqual(errors, [])
    console.log(`${at}: the step row and the neck show`)
  } finally { await page.context().close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const single = await wholeNeck(browser, false), all = await wholeNeck(browser, true)
    const { page, errors } = await open(browser)
    await page.waitForTimeout(600)
    await page.locator('#fbSvg').scrollIntoViewIfNeeded()
    if (shot) await page.screenshot({ path: shot })

    let prev = null, moved = 0, stayed = 0
    const widths = [], tops = [], heights = []
    for (let guard = 0; guard < 40; guard++) {
      const now = await read(page), at = `step ${now.step} ${JSON.stringify(now)}`
      assert(now.width > 0.9 * now.strip, 'the neck fills the strip: ' + at)
      // Five frets, or as many as the current step and the two before it span.
      const span = now.frets.length ? Math.max(...now.frets) - Math.min(...now.frets) + 1 : 0
      assert(now.labels.length === Math.max(5, span) && now.labels[0] >= 1 && now.labels.every((f, i) => f === now.labels[0] + i), 'a window of frets: ' + at)
      if (!prev) assert.equal(now.labels.length, 5, 'the first chord takes five frets: ' + at)
      assert(now.dots > 0 && now.outside === 0, 'every dot is inside the neck: ' + at)
      assert.equal(now.pageWide, false, 'the page is no wider than the screen: ' + at)
      if (prev) {
        const fitted = now.frets.every(f => f >= prev.labels[0] && f <= prev.labels.at(-1))
        if (fitted && now.labels.length === prev.labels.length) { assert.deepEqual(now.labels, prev.labels, 'the window stays while the notes fit: ' + at); stayed++ }
        else moved++
      }
      widths.push(now.labels.length)
      tops.push(now.nextTop)
      heights.push(now.height)
      assert.deepEqual(now.positions, single[widths.length - 1], 'no dot of the step is left out: ' + at)
      const [i, n] = now.step.match(/^(\d+) \/ (\d+)/).slice(1).map(Number)
      if (i === n) {
        if (shot) await page.screenshot({ path: shot.replace(/\.png$/, '-last.png') })
        break
      }
      prev = now
      await page.locator('#fbNext').click()
    }
    console.log('window width per step: ' + widths.join(' '))
    assert(Math.max(...widths) <= 8, 'the window does not grow with the piece: ' + widths.join(' '))
    assert(Math.max(...tops) - Math.min(...tops) <= 2, 'the step buttons stay put: ' + tops.join(' '))
    assert(Math.max(...heights) - Math.min(...heights) <= 2, 'the neck keeps its height: ' + heights.join(' '))
    assert(stayed > 0, 'some step kept the window')
    assert(moved > 0, 'some step moved or widened the window')

    await setFbOption(page, 'fbFingerAll', true)
    const allTops = [], allHeights = []
    await walk(page, now => {
      allTops.push(now.nextTop)
      allHeights.push(now.height)
      assert.deepEqual(now.positions, all[allTops.length - 1], 'every option\'s dots show at step ' + now.step)
      assert(now.outside === 0, 'every dot is inside the neck: ' + JSON.stringify(now))
    })
    assert.equal(allTops.length, all.length)
    assert(Math.max(...allTops) - Math.min(...allTops) <= 2, 'the step buttons stay put with All fingerings: ' + allTops.join(' '))
    assert(Math.max(...allHeights) - Math.min(...allHeights) <= 2, 'the neck keeps its height with All fingerings: ' + allHeights.join(' '))
    await setFbOption(page, 'fbFingerAll', false)

    // Back on the first step, then a wide window: the whole neck.
    await page.locator('#fbFirst').click()

    // A finger swiped across the neck steps: left for the next step, right for the one before. An up-down
    // drag and a tap leave the step where it is.
    const cdp = await page.context().newCDPSession(page)
    const neck = await page.locator('#fbSvg').boundingBox()
    const drag = async (dx, dy) => {
      const x = neck.x + neck.width / 2, y = neck.y + neck.height / 2
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 5, y: y + dy * i / 5 }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const stepNow = async () => Number((await page.locator('#fbStepLabel').textContent()).match(/^(\d+) \//)[1])
    assert.equal(await stepNow(), 1)
    await drag(-120, 0)
    await page.waitForFunction(() => /^2 \//.test(document.getElementById('fbStepLabel').textContent))
    await drag(-120, 10)
    await page.waitForFunction(() => /^3 \//.test(document.getElementById('fbStepLabel').textContent))
    if (shot) await page.screenshot({ path: shot.replace(/\.png$/, '-swiped.png') })
    await drag(120, 0)
    await page.waitForFunction(() => /^2 \//.test(document.getElementById('fbStepLabel').textContent))
    await drag(0, 0)
    await drag(-20, 0)
    await page.waitForTimeout(200)
    assert.equal(await stepNow(), 2, 'a tap and a short drag do not step')
    await page.locator('#fbFirst').click()
    await page.setViewportSize({ width: 1400, height: 900 })
    await page.waitForFunction(() => document.querySelectorAll('#fbSvg .fb-fret-num').length >= 12)
    assert.deepEqual((await read(page)).labels.slice(0, 3), [1, 2, 3], 'a wide window draws the neck from the nut')
    // And narrow again: the window is back.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForFunction(() => document.querySelectorAll('#fbSvg .fb-fret-num').length < 12)
    assert.deepEqual(errors, [])
    await landscape(browser)
    for (const [width, height] of [[390, 844], [667, 375], [640, 360]]) await fullscreen(browser, width, height)
    console.log('Music on phones: the fretboard draws a window of frets that fills the strip')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
