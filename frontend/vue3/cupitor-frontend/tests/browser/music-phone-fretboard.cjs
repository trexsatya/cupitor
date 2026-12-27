// Music on phones: given a piece is open and the Tools sheet shows the Fretboard tab, when stepping
// through it, then the neck fills the strip and draws the open column plus a window of at least five
// frets with their real numbers, every dot is on the neck, and the window stays where it is while the
// notes fit in it. A wide window draws the whole neck.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveMusicApp } = require('./music-page.cjs')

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
  return {
    labels,
    width: box.width, strip: panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
    outside: dots.filter(d => { const r = d.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1 }).length,
    // Fretted dots as fret numbers, from the column each one is drawn in.
    // Those of the current step and the two before it size the window.
    frets: dots.filter(d => +d.getAttribute('data-age') < 3).map(d => +d.getAttribute('cx')).filter(x => x > 44).map(x => labels[0] + Math.round((x - 44) / 38 - 0.5)),
    dots: dots.length,
    step: document.getElementById('fbStepLabel').textContent,
    pageWide: document.documentElement.scrollWidth > innerWidth,
  }
})

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000); await page.route('**/*', serveMusicApp(piece))
  await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
  await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
  await page.locator('#toolsBtn').click()
  await page.locator('#fbTabBtn').click()
  await page.locator('#fbSrcFingering').click()
  await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
  await page.locator('#fbSvg .fb-dot').first().waitFor()
  return { page, errors }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await open(browser)
    await page.waitForTimeout(600)
    await page.locator('#fbSvg').scrollIntoViewIfNeeded()
    if (shot) await page.screenshot({ path: shot })

    let prev = null, moved = 0, stayed = 0
    const widths = []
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
    assert(stayed > 0, 'some step kept the window')
    assert(moved > 0, 'some step moved or widened the window')

    // Back on the first step, then a wide window: the whole neck.
    await page.locator('#fbFirst').click()
    await page.setViewportSize({ width: 1400, height: 900 })
    await page.waitForFunction(() => document.querySelectorAll('#fbSvg .fb-fret-num').length >= 12)
    assert.deepEqual((await read(page)).labels.slice(0, 3), [1, 2, 3], 'a wide window draws the neck from the nut')
    // And narrow again: the window is back.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForFunction(() => document.querySelectorAll('#fbSvg .fb-fret-num').length < 12)
    assert.deepEqual(errors, [])
    console.log('Music on phones: the fretboard draws a window of frets that fills the strip')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
