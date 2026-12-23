// Dark mode: the TAB staff stays readable. VexFlow draws each fret number on a background rectangle
// (to cut the tab line); in dark mode that rectangle must not stay white behind light numbers.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveMusicApp } = require('./music-page.cjs')

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/guitar-notation-tab.musicxml'), 'utf8')
const out = process.env.SCREENSHOT_DIR || require('node:os').tmpdir()

const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    for (const theme of ['dark', 'light']) {
      const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage()
      page.setDefaultTimeout(20000)
      await page.addInitScript(t => localStorage.setItem('cupitor:music:theme', t), theme)
      await page.route('**/*', serveMusicApp(xml))
      await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
      await page.locator('#osmdPreview svg').first().waitFor()
      await page.waitForFunction(() => !document.querySelector('#osmdPreview.loading'))
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme, 'theme applied')
      const rows = await page.evaluate(() => {
        const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
        const res = []
        for (const t of document.querySelectorAll('#osmdPreview svg text')) {
          if (!/^\d+$/.test(t.textContent.trim())) continue
          const b = t.getBoundingClientRect()
          const cx = b.x + b.width / 2, cy = b.y + b.height / 2
          const rects = [...document.querySelectorAll('#osmdPreview svg rect')].filter(r => { const q = r.getBoundingClientRect(); return q.x <= cx && cx <= q.right && q.y <= cy && cy <= q.bottom })
          res.push({ text: t.textContent, ink: rgb(getComputedStyle(t).fill), bg: rects.length ? rgb(getComputedStyle(rects[rects.length - 1]).fill) : null, bgOpacity: rects.length ? getComputedStyle(rects[rects.length - 1]).fillOpacity : null })
        }
        return res
      })
      const dump = await page.evaluate(() => [...document.querySelectorAll('#osmdPreview svg rect')].slice(0, 3).map(r => r.outerHTML))
      console.log(theme, 'tab numbers:', rows.length, JSON.stringify(rows[0]), dump.join(' '))
      await page.locator('#osmdPreview').screenshot({ path: path.join(out, theme + '-tab.png') })
      assert(rows.length > 0, 'tab numbers are drawn')
      // A highlight band in dark mode is a dark tint the light ink stays readable on, not the light-mode yellow.
      const band = await page.evaluate(() => {
        const svg = document.querySelector('#osmdPreview svg')
        const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
        r.setAttribute('class', 'measure-hl-layer'); r.setAttribute('fill', '#ffe9a8'); r.setAttribute('opacity', '0.5')
        svg.appendChild(r); const cs = getComputedStyle(r); const out = { fill: cs.fill, opacity: cs.opacity }; r.remove(); return out
      })
      if (theme === 'dark') {
        const rgb = (band.fill.match(/[\d.]+/g) || []).slice(0, 3).map(Number), a = Number(band.opacity)
        const mixed = rgb.map((c, i) => Math.round(c * a + [29, 33, 39][i] * (1 - a)))
        assert(contrast([232, 234, 237], mixed) >= 7, `dark band ${band.fill} @${band.opacity} → ${mixed}, contrast ${contrast([232, 234, 237], mixed).toFixed(2)}`)
        assert(lum(mixed) < 0.1, `dark band stays dark: ${mixed}`)
      }
      const pageBg = theme === 'dark' ? [29, 33, 39] : [255, 255, 255]
      for (const r of rows) {
        const bg = r.bg || pageBg
        assert(contrast(r.ink, bg) >= 3, `${theme}: tab number ${r.text} ink ${r.ink} on ${bg} contrast ${contrast(r.ink, bg).toFixed(2)}`)
      }
    }
    console.log('music-dark-tab OK')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exit(1) })
