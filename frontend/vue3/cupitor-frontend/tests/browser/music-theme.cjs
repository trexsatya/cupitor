// The music page has a Light / Dark theme switch.
// Given no saved choice, when the system prefers dark (or light), then the page opens dark (or light).
// Given the theme button, when it is clicked, then the theme flips, the button says what it will do next,
// and the choice is kept across a reload (and wins over the system setting).
// Given dark, then the page background is dark, the score area is dark too, and staff lines and
// noteheads are drawn light; coloured noteheads keep their colour. In light the score is black on white.
// Given dark, then compare panes with voice colours off draw light noteheads (a note the app coloured keeps
// its colour) and chord labels on the score are readable (contrast at least 4.5).
// Given no saved choice, when the system setting changes while the page is open, then the theme follows it;
// a saved choice is not overridden.
// Given either theme, then the transport labels have a contrast of at least 4.5 against their background.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveMusicApp, scoreXml } = require('./music-page.cjs')

const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
const solid = s => (/, 0\)$/.test(s) ? [255, 255, 255] : rgb(s))   // transparent shows the white page

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH })
  try {
    const open = async scheme => {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, colorScheme: scheme })
      const page = await ctx.newPage()
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.route('**/*', serveMusicApp(scoreXml))
      await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
      await page.locator('#osmdPreview svg').first().waitFor()
      return { ctx, page, errors }
    }
    const theme = page => page.evaluate(() => document.documentElement.dataset.theme)
    const look = page => page.evaluate(() => {
      const bg = el => getComputedStyle(el).backgroundColor
      const svg = document.querySelector('#osmdPreview svg')
      const line = svg.querySelector('path[stroke="#000000"]')
      const head = svg.querySelector('path[fill="#1f77b4"]')
      const labels = ['#playBtn', '#pauseBtn', '#tempoInput'].map(s => document.querySelector(s)).filter(Boolean)
      return {
        body: bg(document.body), score: bg(document.querySelector('#osmdPreview')),
        stroke: getComputedStyle(line).stroke, head: head && getComputedStyle(head).fill,
        labels: labels.map(e => ({ color: getComputedStyle(e).color, bg: bg(e) })),
        panelBg: bg(document.querySelector('#transport')),
        button: document.querySelector('#themeBtn').getAttribute('aria-label'), pressed: document.querySelector('#themeBtn').getAttribute('aria-pressed'),
      }
    })

    // Follows the system when nothing is saved.
    let { ctx, page, errors } = await open('dark')
    assert.equal(await theme(page), 'dark', 'system dark opens dark')
    let v = await look(page)
    assert.deepEqual([v.button, v.pressed], ['Dark theme', 'true'], 'the name is fixed; aria-pressed carries the state')
    const [br, bg_, bb] = rgb(v.body)
    assert.ok(lum([br, bg_, bb]) < 0.1, `dark page background: ${v.body}`)
    assert.ok(lum(rgb(v.score)) < 0.1, `dark score background: ${v.score}`)
    assert.ok(lum(rgb(v.stroke)) > 0.5, `staff lines are light in dark: ${v.stroke}`)
    assert.equal(v.head, 'rgb(31, 119, 180)', 'coloured noteheads keep their colour')
    for (const l of v.labels) {
      const bgc = rgb(l.bg).length && !/rgba\(.*, 0\)/.test(l.bg) ? rgb(l.bg) : rgb(v.body)
      assert.ok(contrast(rgb(l.color), bgc) >= 4.5, `contrast ${l.color} on ${l.bg}`)
    }
    assert.equal(v.labels.length >= 2, true, 'some transport labels were checked')

    // Chord labels on the score are readable on the dark score.
    const chord = await page.evaluate(() => {
      const d = [...document.querySelectorAll('#osmdPreview foreignObject div')].find(e => /arp|maj|C/.test(e.textContent))
      return d && { color: getComputedStyle(d).color, bg: getComputedStyle(document.getElementById('osmdPreview')).backgroundColor }
    })
    assert.ok(chord, 'a chord label is on the score')
    assert.ok(contrast(rgb(chord.color), rgb(chord.bg)) >= 4.5, `chord label contrast ${chord.color} on ${chord.bg}`)

    // Compare panes with voice colours off: default ink follows the theme, a coloured note keeps its colour.
    const heads = await page.evaluate(async xml => {
      const m = await import('/music-render.js')
      document.getElementById('cmpOverlay').style.display = 'flex'
      const host = document.getElementById('cmpPanes')
      await m.renderAlignedSegments(host, xml, [[1, 4], [5, 8]], { zoom: 1, offset: 0, voiceColors: false, colorOf: ({ measure }) => measure === 2 ? '#e8820c' : null, noteNames: true })
      const fills = [...host.querySelectorAll('.vf-notehead path')].map(h => getComputedStyle(h).fill)
      return { fills, bg: getComputedStyle(host.querySelector('.cmp-sheet')).backgroundColor }
    }, scoreXml)
    assert.ok(heads.fills.length > 8, 'compare noteheads were drawn')
    assert.ok(lum(rgb(heads.bg)) < 0.1, `compare pane is dark: ${heads.bg}`)
    assert.ok(heads.fills.some(f => f === 'rgb(232, 130, 12)'), 'the coloured note keeps its colour')
    for (const f of heads.fills) if (f !== 'rgb(232, 130, 12)') assert.ok(lum(rgb(f)) > 0.5, `compare notehead is light in dark: ${f}`)
    await page.evaluate(() => { document.getElementById('cmpOverlay').style.display = 'none' })

    // A click flips it and is remembered; reload keeps it even though the system says dark.
    await page.click('#themeBtn')
    assert.equal(await theme(page), 'light')
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:music:theme')), 'light')
    await page.waitForFunction(() => getComputedStyle(document.getElementById('playBtn')).backgroundColor === 'rgb(255, 255, 255)')   // buttons fade their background
    v = await look(page)
    assert.deepEqual([v.button, v.pressed], ['Dark theme', 'false'])
    assert.ok(lum(solid(v.body)) > 0.9 && lum(solid(v.score)) > 0.9, 'light page and score are white')
    assert.ok(lum(rgb(v.stroke)) < 0.1, `staff lines are black in light: ${v.stroke}`)
    for (const l of v.labels) assert.ok(contrast(rgb(l.color), rgb(/rgba\(.*, 0\)/.test(l.bg) ? v.body : l.bg)) >= 4.5, `light contrast ${l.color} on ${l.bg}`)
    await page.reload()
    await page.locator('#osmdPreview svg').first().waitFor()
    assert.equal(await theme(page), 'light', 'the saved choice wins over the system setting')
    await page.click('#themeBtn')
    await page.reload()
    assert.equal(await theme(page), 'dark', 'dark is saved too')
    assert.deepEqual(errors, [])
    await ctx.close()

    // The system setting is followed live while nothing is saved, and never over a saved choice.
    ;({ ctx, page, errors } = await open('light'))
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    assert.equal(await page.evaluate(() => document.getElementById('themeBtn').getAttribute('aria-pressed')), 'true')
    await page.click('#themeBtn')   // saves light
    await page.emulateMedia({ colorScheme: 'light' })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(300)
    assert.equal(await theme(page), 'light', 'a saved choice is not overridden by the system')
    await ctx.close()

    // System light, nothing saved.
    ;({ ctx, page, errors } = await open('light'))
    assert.equal(await theme(page), 'light', 'system light opens light')
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:music:theme')), null, 'nothing is saved until a click')
    assert.deepEqual(errors, [])
    await ctx.close()
    console.log('music-theme: ok')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exit(1) })
