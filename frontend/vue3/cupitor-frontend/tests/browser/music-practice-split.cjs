// A scored music clip keeps its notation controls, one score system and the
// clip card on screen however far the divider was saved or dragged down.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice } = require('./music-page.cjs')

async function layout(page, label) {
  await page.waitForTimeout(800)
  const m = await page.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect()
    const controls = [...document.querySelectorAll('#practiceMode .notation-controls button, #practiceMode .notation-controls input, #practiceMode .notation-menu-btn')].filter(n => n.getClientRects().length)
    const hit = controls.map(n => { const b = n.getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { name: n.className, ok: e === n || n.contains(e), inside: b.top >= 0 && b.bottom <= innerHeight } })
    const score = r('#practiceMode .notation-score'), bar = r('#practiceMode .practice-rec-bar'), card = r('#practiceMode .practice-card')
    const sys = document.querySelectorAll('#practiceMode .notation-score .vf-measure')
    const firstTop = sys[0].getBoundingClientRect()
    return { hit, score: { t: score.top, b: score.bottom, h: score.height }, bar: bar.top, card: { t: card.top, h: card.height, b: card.bottom }, firstMeasure: { t: firstTop.top, b: firstTop.bottom },
      scrollTop: document.querySelector('#practiceMode .notation-score').scrollTop }
  })
  assert(m.hit.length >= 4, label + ': controls present')
  for (const c of m.hit) assert(c.ok && c.inside, `${label}: ${c.name} is visible and gets the click`)
  assert(m.card.h >= 40 && m.card.b <= m.bar + 1, `${label}: the clip card stays visible above the bar ${JSON.stringify(m.card)}`)
  assert(m.firstMeasure.t >= m.score.t - 1 && m.firstMeasure.b <= m.score.b + 1, `${label}: the score shows its first system ${JSON.stringify({ m: m.firstMeasure, s: m.score })}`)
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
    await page.evaluate(() => { window._appSettings.studySplit_practice = 0.8 })
    await openMusicClipPractice(page)
    await page.locator('#practiceMode .notation-score .vf-measure').first().waitFor()
    await layout(page, 'saved split 0.8')
    assert.equal(await page.evaluate(() => window._appSettings.studySplit_practice), 0.8, 'the saved setting is not rewritten')
    // A real drag of the divider as far down as it goes.
    const d = await page.locator('#studyMediaDivider').boundingBox()
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2)
    await page.mouse.down()
    await page.mouse.move(d.x + d.width / 2, 715, { steps: 12 })
    await page.mouse.up()
    await layout(page, 'dragged down')
    assert.deepEqual(errors, [])
    console.log('Scored music practice keeps controls, a score system and the card in view at any divider position')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
