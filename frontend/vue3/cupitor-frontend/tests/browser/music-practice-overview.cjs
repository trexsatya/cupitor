// Music page: Practice Log has an Entries / Overview switch.
// Given saved entries, when Overview is chosen, then tiles, week bars, the piece grid and the custom
// fields (a line chart for numbers, a table for text) show them; saving or deleting an entry refreshes
// it; the page never scrolls sideways at 360 or 390 px; and the dark theme draws dark tiles.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveMusicApp, scoreXml } = require('./music-page.cjs')

const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number)

const field = (name, value, status) => ({ name, value, status })
const ENTRIES = [
  { id: 'a', week: '2026-12-07', pieceId: null, pieceTitle: 'Etude', goal: 'Slow', status: 'done', notes: '', updatedAt: '2026-12-07T10:00:00Z',
    custom: [field('BPM', '80 bpm', 'done'), field('Hands', 'RH', 'done')] },
  { id: 'b', week: '2026-12-14', pieceId: null, pieceTitle: 'Etude', goal: 'Faster', status: 'in-progress', notes: '', updatedAt: '2026-12-14T10:00:00Z',
    custom: [field('BPM', '92', 'in-progress'), field('Hands', 'both', 'in-progress')] },
  { id: 'c', week: '2026-12-14', pieceId: null, pieceTitle: 'Waltz', goal: 'Read', status: 'planned', notes: '', updatedAt: '2026-12-14T11:00:00Z', custom: [] },
  { id: 'd', week: '2026-12-21', pieceId: null, pieceTitle: 'Etude', goal: 'Memorise', status: 'planned', notes: '', updatedAt: '2026-12-21T09:00:00Z', custom: [] },
]

async function check(browser, { width, mobile = false, scheme = 'light' }) {
  const at = `${width}px ${scheme}`
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, isMobile: mobile, hasTouch: mobile, colorScheme: scheme })
  const page = await ctx.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => d.accept())
  try {
    await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
    await page.route('**/*', serveMusicApp(scoreXml))
    const url = 'http://127.0.0.1:3000/music.html'
    await page.goto(url)
    await page.locator('#practiceSection').waitFor()
    await page.evaluate(async entries => {
      const { createMusicStore } = await import('/music-local-store.js')
      await createMusicStore().putPractice('western', { entries, fields: ['BPM', 'Hands'] })
    }, ENTRIES)
    await page.goto(url)
    await page.locator('#practiceList .pl-entry').first().waitFor({ state: 'attached' })
    await page.locator('#practiceSection > summary').click()

    // Entries stays the default view
    assert.equal(await page.locator('#plEntries').isVisible(), true, `${at}: Entries is the default`)
    assert.equal(await page.locator('#plOverview').isVisible(), false)
    assert.equal(await page.locator('#plViewEntries').getAttribute('aria-pressed'), 'true')
    await page.locator('#plViewOverview').click()
    assert.equal(await page.locator('#plEntries').isVisible(), false)
    const overview = page.locator('#plOverview')
    await overview.waitFor()
    assert.equal(await page.locator('#plViewOverview').getAttribute('aria-pressed'), 'true')

    const tile = label => overview.locator('.po-tile', { hasText: label }).locator('.po-tile-value').innerText()
    assert.equal(await tile('Weeks logged'), '3', `${at}: weeks logged`)
    assert.equal(await tile('Week streak'), '2', `${at}: streak`)
    assert.equal(await tile('Done rate'), '33%', `${at}: done rate leaves out this week`)
    assert.equal(await tile('Most active'), 'Etude', `${at}: most active`)
    assert.equal(await overview.locator('.po-week').count(), 3)
    assert.equal(await overview.locator('.po-week[aria-label$="1 in progress, 1 planned"]').getAttribute('aria-label'), 'Week of Dec 14, 2026: 1 in progress, 1 planned')
    assert.equal(await overview.locator('.po-week').first().getAttribute('aria-label'), 'This week, Week of Dec 21, 2026: 1 planned')
    assert.equal(await overview.locator('.po-grid tbody .po-cell').count(), 6, `${at}: 2 pieces x 3 weeks`)
    assert.equal(await overview.locator('.po-chips').count(), 0, `${at}: no Built-in / Custom chips on the music page`)

    // Custom fields: numbers draw a chart, text draws a table
    const select = overview.getByRole('combobox', { name: 'Custom field' })
    assert.deepEqual(await select.locator('option').allInnerTexts(), ['BPM (2)', 'Hands (2)'])
    assert.equal(await overview.locator('.po-chart .po-point').count(), 2, `${at}: BPM chart has a point per value`)
    await overview.locator('.po-chart .po-point').first().click()
    assert.match(await overview.locator('.po-chart-wrap .po-readout').innerText(), /Etude, Week of Dec 7, 2026: 80 bpm/)
    await select.selectOption('Hands')
    assert.equal(await overview.locator('.po-chart').count(), 0)
    assert.equal(await overview.locator('.po-text-grid .po-text').count(), 2, `${at}: Hands table shows its two values`)
    assert.deepEqual(await overview.locator('.po-text-grid .po-text').allInnerTexts(), ['RH', 'both'])

    // No sideways scrolling
    const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert.ok(scroll <= inner, `${at}: page scrolls sideways (${scroll} > ${inner})`)

    // Theme: dark tiles in dark, light tiles in light
    const tileBg = await overview.locator('.po-tile').first().evaluate(n => getComputedStyle(n).backgroundColor)
    if (scheme === 'dark') assert.ok(lum(rgb(tileBg)) < 0.1, `${at}: dark tile ${tileBg}`)
    else assert.ok(lum(rgb(tileBg)) > 0.8, `${at}: light tile ${tileBg}`)

    // Saving and deleting refresh the overview
    await page.locator('#plViewEntries').click()
    await page.locator('#plGoal').fill('Scales')
    await page.locator('#plStatus').selectOption('done')
    await page.locator('#plSave').click()
    await page.locator('#plViewOverview').click()
    assert.equal(await overview.locator('.po-week').first().getAttribute('aria-label'), 'This week, Week of Dec 21, 2026: 1 done, 1 planned', `${at}: a saved entry shows up`)
    await page.locator('#plViewEntries').click()
    await page.locator('.pl-entry', { hasText: 'Scales' }).locator('.pl-del').click()
    await page.locator('#plViewOverview').click()
    assert.equal(await overview.locator('.po-week').first().getAttribute('aria-label'), 'This week, Week of Dec 21, 2026: 1 planned', `${at}: a deleted entry is gone`)

    // Empty history
    await page.evaluate(async () => {
      const { createMusicStore } = await import('/music-local-store.js')
      await createMusicStore().putPractice('western', { entries: [], fields: [] })
    })
    await page.goto(url)
    await page.locator('#practiceSection > summary').click()
    await page.locator('#plViewOverview').click()
    assert.match(await page.locator('#plOverview .po-empty').innerText(), /No practice history yet/)

    // Overview chosen before the saved entries have loaded: it fills in when they arrive
    await page.evaluate(async entries => {
      const { createMusicStore } = await import('/music-local-store.js')
      await createMusicStore().putPractice('western', { entries, fields: ['BPM', 'Hands'] })
    }, ENTRIES)
    let hold
    const gate = new Promise(resolve => { hold = resolve })
    await page.route('**/western/index.json', async route => { await gate; await route.fallback() })
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.locator('#plViewOverview').waitFor({ state: 'attached' })
    await page.locator('#practiceSection > summary').click()
    await page.locator('#plViewOverview').click()
    assert.match(await page.locator('#plOverview .po-empty').innerText(), /No practice history yet/, `${at}: nothing is loaded yet`)
    hold()
    await page.locator('#plOverview .po-tile').first().waitFor()
    assert.equal(await page.locator('#plOverview .po-tile', { hasText: 'Weeks logged' }).locator('.po-tile-value').innerText(), '3', `${at}: the overview filled in after loading`)
    assert.deepEqual(errors, [])
  } finally { await ctx.close() }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH })
  try {
    await check(browser, { width: 360, mobile: true })
    await check(browser, { width: 390, mobile: true })
    await check(browser, { width: 1280 })
    await check(browser, { width: 1280, scheme: 'dark' })
    console.log('music-practice-overview: ok')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exit(1) })
