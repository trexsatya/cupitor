// Practice on a music clip with a score: the notation panel spans the practice
// area, its controls come first, and neither the panel nor the clip card
// reaches under the speak-over bar. Real pointer input only.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice, openSyncBar, openScoreMenu, clickInScoreMenu } = require('./music-page.cjs')

async function check(browser, width, height) {
  const { page, errors } = await openMusicPage(browser, { width, height })
  try {
    await openMusicClipPractice(page)
    await page.locator('#practiceMode .practice-notation .notation-score svg').first().waitFor()
    await page.waitForTimeout(1000) // the panel's size feeds the card's position
    const m = await page.evaluate(() => {
      const box = s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, r: r.right } }
      return { panel: box('#practiceMode .practice-notation'), controls: box('#practiceMode .notation-controls'), score: box('#practiceMode .notation-score'),
        bar: box('#practiceMode .practice-rec-bar'), card: box('#practiceMode .practice-card'), vw: innerWidth,
        panelScrolls: document.querySelector('#practiceMode .practice-notation').scrollHeight > document.querySelector('#practiceMode .practice-notation').clientHeight + 1 }
    })
    const at = `${width}x${height}`
    assert(m.panel.w >= m.vw - 24, `${at}: the panel spans the practice area (${m.panel.w} of ${m.vw})`)
    assert(m.controls.y < m.score.y, `${at}: controls come before the score`)
    assert(m.panel.b <= m.bar.y, `${at}: panel ends above the speak-over bar (${m.panel.b} <= ${m.bar.y})`)
    assert(m.card.h >= 50 && m.card.y >= m.panel.b - 1 && m.card.b <= m.bar.y + 1, `${at}: the clip card is visible between the panel and the bar: ${JSON.stringify(m.card)}`)
    assert.equal(m.panelScrolls, false, `${at}: the score scrolls inside its own box, not the panel`)
    // Every control is the element a real click would reach.
    const targets = await page.locator('#practiceMode .practice-notation .notation-controls button, #practiceMode .practice-notation .notation-controls input, #practiceMode .practice-notation .notation-menu-btn, #practiceMode .practice-rec-bar button').evaluateAll(nodes =>
      nodes.filter(n => n.getClientRects().length).map(n => {
        const r = n.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return { name: n.className || n.tagName, inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, hit: hit === n || n.contains(hit) }
      }))
    assert(targets.length >= 8, `${at}: notation and recording controls are present (${targets.length})`)
    for (const t of targets) assert(t.inside && t.hit, `${at}: ${t.name} is fully visible and gets the click`)
    // The score takes most of the room in a music playlist: a press on it closes the info panel, as a press on the card does.
    for (const where of ['.notation-score', '.notation-row']) {
      await page.locator('#practiceMode .practice-info').click()
      await page.locator('#practiceMode .practice-info-panel').waitFor({ state: 'visible' })
      const r = await page.locator(`#practiceMode .practice-notation ${where}`).boundingBox()
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2)
      await page.locator('#practiceMode .practice-info-panel').waitFor({ state: 'hidden' })
      await page.waitForTimeout(800) // past the time a press that wakes the controls takes the next click
    }
    await page.evaluate(() => { window.__clicks = 0; document.addEventListener('click', e => { if (e.target.closest('.notation-tap')) window.__clicks++ }, true) })
    await openSyncBar(page, '#practiceMode .practice-notation')
    await page.locator('#practiceMode .notation-tap').click()
    await page.locator('#practiceMode .notation-clear').click()
    await openScoreMenu(page, '#practiceMode .practice-notation')
    await page.locator('#practiceMode .notation-fill').click()
    assert.equal(await page.evaluate(() => window.__clicks), 1, `${at}: a real click reaches Tap bar`)
    // Note names work in Practice's panel too.
    await clickInScoreMenu(page, '#practiceMode .practice-notation', '.notation-names')
    await page.locator('#practiceMode .note-name-layer').first().waitFor({ state: 'attached' })
    await clickInScoreMenu(page, '#practiceMode .practice-notation', '.notation-names')
    await page.waitForFunction(() => !document.querySelector('#practiceMode .note-name-layer'))
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

// On a narrow phone the open ⋯ menu stays inside the window and nothing covers its items.
async function menuFits(browser, width, height) {
  const at = `${width}x${height}`
  const { page, errors } = await openMusicPage(browser, { width, height })
  try {
    await openMusicClipPractice(page)
    await page.locator('#practiceMode .practice-notation .notation-score svg').first().waitFor()
    await page.waitForTimeout(1000)
    await openScoreMenu(page, '#practiceMode .practice-notation')
    const m = await page.evaluate(() => {
      const list = document.querySelector('#practiceMode .practice-notation .notation-menu-list'), r = list.getBoundingClientRect()
      const items = [...list.children].filter(n => n.getClientRects().length).map(n => {
        const b = n.getBoundingClientRect()
        return { name: n.className, hit: n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) }
      })
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight, items }
    })
    assert(m.left >= 0 && m.right <= m.vw && m.top >= 0 && m.bottom <= m.vh, `${at}: the menu is inside the window ${JSON.stringify(m)}`)
    assert(m.items.length >= 3, `${at}: the menu has its items ${JSON.stringify(m.items)}`)
    for (const i of m.items) assert.equal(i.hit, true, `${at}: nothing covers ${i.name}`)
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await check(browser, 1641, 941)
    await check(browser, 1280, 720)
    await menuFits(browser, 420, 900)
    console.log('Music practice: notation panel, clip card and speak-over bar all fit and answer real clicks')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
