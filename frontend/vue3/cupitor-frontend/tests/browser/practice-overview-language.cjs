// Practice Log > Overview tab on the language page.
// Given a seeded history, when the Overview tab is opened, then tiles, week bars, the item grid and the
// targets show it; the chips filter items; Show targets remembers its state; a cell tap shows its goal;
// and the page never scrolls sideways at 360 or 390 px.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { serveFixtures } = require('./language-dialogs.cjs')

const LOG = {
  customItems: ['Reading', 'Writing', 'Listening', 'Speaking', 'Vocabulary', 'Grammar', 'Cook dinner'],
  weeks: {
    '2026-W48': {
      Reading: { status: 'done', goal: 'Read two articles', progress: 100 },
      Speaking: { status: 'done', goal: 'Talk daily', unit: 'sessions', target: 7, progress: 7 },
      'Cook dinner': { status: 'done', goal: 'Cook a Swedish dish', progress: 100 },
      Writing: { status: 'not_started', goal: 'Write a letter', unit: 'pages', target: 3, progress: 0 },
    },
    '2026-W49': {
      Reading: { status: 'in_progress', goal: 'Read a book', progress: 40 },
      Speaking: { status: 'in_progress', goal: 'Talk daily', unit: 'sessions', target: 7, progress: 3 },
      Writing: { status: 'in_progress', goal: 'Write a letter', unit: 'pages', target: 3, progress: 1 },
    },
    '2026-W50': { Grammar: { status: 'skipped', goal: 'Past tense' } },
    '2026-W51': {
      Reading: { status: 'done', goal: 'Read a chapter', progress: 100 },
      Speaking: { status: 'done', goal: 'Talk daily', unit: 'sessions', target: 7, progress: 7 },
    },
    '2026-W52': {
      Reading: { status: 'not_started', goal: 'Read a story' },
      Speaking: { status: 'not_started', goal: 'Talk daily', unit: 'sessions', target: 7, progress: 0 },
    },
    '2026-W53': {
      Reading: { status: 'not_started', goal: 'Read next week' },
      Speaking: { status: 'not_started', goal: 'Talk next week', unit: 'sessions', target: 7, progress: 0 },
    },
    '2027-W01': { Reading: { status: 'not_started', goal: 'Far ahead' } },
  },
  weekNotes: {},
  historyRetainWeeks: 100,
}

async function check(browser, { width, mobile }) {
  const at = `${width}px`
  const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: mobile, hasTouch: mobile })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const log = page.locator('#practiceLogDialog')
  const overview = log.locator('#practiceLogOverview')
  const open = async () => {
    const shortcut = mobile
      ? page.getByRole('navigation', { name: 'Cupitor navigation' }).getByRole('button', { name: 'Practice Log' })
      : page.locator('#headerPracticeLogBtn')
    await shortcut.click()
    await log.waitFor()
  }
  const noSideScroll = async what => {
    const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    assert.ok(scroll <= inner, `${at}: ${what}: page scrolls sideways (${scroll} > ${inner})`)
  }
  try {
    await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
    await page.route('**/*', serveFixtures)
    await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__cupitorSearchReady && !!window.cupitorUserData)
    await page.evaluate(async log => {
      const { scopedKey } = await import('/language/account-state.js')
      window.cupitorUserData.setItem(scopedKey('cupitor:practiceLog:swedish'), JSON.stringify(log))
    }, LOG)
    await open()

    // The tab comes after History and opens the overview.
    const tabs = await log.locator('nav.practice-log-tabs button').allInnerTexts()
    assert.deepEqual(tabs, ['Last week', 'This week', 'Next week', 'History', 'Overview'], `${at}: tab order`)
    const cut = await log.locator('nav.practice-log-tabs button').evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth).map(n => n.textContent))
    assert.deepEqual(cut, [], `${at}: tab labels fit`)
    const rows = await log.locator('nav.practice-log-tabs button').evaluateAll(nodes => new Set(nodes.map(n => n.offsetTop)).size)
    assert.equal(rows, 1, `${at}: the tabs sit in one row`)
    assert.equal(await overview.isVisible(), false, `${at}: overview is hidden until its tab is chosen`)
    await log.getByRole('button', { name: 'Overview', exact: true }).click()
    await overview.waitFor()
    assert.equal(await log.locator('#practiceLogPlanView').isVisible(), false)

    // Tiles
    const tile = label => overview.locator('.po-tile', { hasText: label }).locator('.po-tile-value').innerText()
    assert.equal(await tile('Weeks logged'), '5', `${at}: weeks logged`)
    assert.equal(await tile('Week streak'), '3', `${at}: streak, a skipped-only week keeps it going and this week does not break it`)
    assert.equal(await tile('Done rate'), '56%', `${at}: done rate leaves out skipped and this week`)
    assert.equal(await tile('Most active'), 'Reading', `${at}: most active`)

    // Week rows: next week is shown and marked, nothing further ahead
    assert.equal(await overview.locator('.po-week').count(), 6, `${at}: one row per week, the gap week and next week included`)
    assert.equal(await overview.locator('.po-week').first().getAttribute('aria-label'), 'Next week, Week 53 (28 Dec–3 Jan): 2 planned')
    assert.equal(await overview.locator('.po-week[aria-label^="This week"]').getAttribute('aria-label'), 'This week, Week 52 (21–27 Dec): 2 planned')
    assert.equal(await overview.locator('.po-week[aria-label^="Week 51"]').getAttribute('aria-label'), 'Week 51 (14–20 Dec): 2 done')
    assert.match(await overview.locator('.po-week[aria-label^="Week 50"]').getAttribute('aria-label'), /1 skipped/)

    const readout = overview.locator('section[aria-label="Items by week"] .po-readout')
    const readoutText = () => readout.innerText()
    // Grid: 5 items x 6 weeks; a tap shows the goal; one tab stop, arrow keys move between cells
    assert.equal(await overview.locator('.po-grid tbody .po-cell').count(), 30, `${at}: grid cells`)
    assert.equal(await overview.locator('.po-cellbtn[tabindex="0"]').count(), 1, `${at}: one tab stop for the grid`)
    const firstCell = overview.locator('.po-cellbtn[tabindex="0"]')
    await firstCell.focus()
    const before = await firstCell.getAttribute('aria-label')
    await page.keyboard.press('ArrowDown')
    const moved = await page.evaluate(() => document.activeElement.getAttribute('aria-label'))
    assert.notEqual(moved, before, `${at}: an arrow key moves to another cell`)
    assert.equal(await overview.locator('.po-cellbtn[tabindex="0"]').count(), 1)
    await page.keyboard.press('Enter')
    assert.equal(await readoutText(), moved, `${at}: Enter shows the cell`)
    await overview.locator('.po-grid tbody tr', { hasText: 'Reading' }).locator('.po-cellbtn[aria-label*="Week 51"]').click()
    assert.match(await readout.innerText(), /Reading, Week 51 \(14–20 Dec\): Done, 100%\. Goal: Read a chapter/, `${at}: cell tap readout`)
    assert.equal(await overview.locator('.po-badge').first().textContent(), 'Custom')

    // Chips
    await overview.getByRole('button', { name: 'Custom', exact: true }).click()
    assert.equal(await overview.locator('.po-grid tbody tr').count(), 1, `${at}: Custom shows only user-added items`)
    assert.equal(await tile('Most active'), 'Cook dinner')
    await overview.getByRole('button', { name: 'Built-in', exact: true }).click()
    assert.equal(await overview.locator('.po-grid tbody tr').count(), 4, `${at}: Built-in leaves the custom item out`)
    await overview.getByRole('button', { name: 'All', exact: true }).click()
    assert.equal(await overview.getByRole('button', { name: 'All', exact: true }).getAttribute('aria-pressed'), 'true')
    assert.equal(await overview.locator('.po-grid tbody tr').count(), 5)

    // Targets: closed on phones and open on wide screens until the choice is made, then remembered
    const toggle = overview.locator('.po-toggle')
    const body = overview.locator('.po-targets-body')
    assert.equal(await body.isVisible(), !mobile, `${at}: targets default`)
    await toggle.click()
    assert.equal(await body.isVisible(), mobile, `${at}: the toggle flips it`)
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:overview:targets')), mobile ? '1' : '0')
    await log.getByRole('button', { name: 'History', exact: true }).click()
    await log.getByRole('button', { name: 'Overview', exact: true }).click()
    assert.equal(await overview.locator('.po-targets-body').isVisible(), mobile, `${at}: the choice is remembered`)
    if (!mobile) await overview.locator('.po-toggle').click()
    if (!(await overview.locator('.po-targets-body').isVisible())) await overview.locator('.po-toggle').click()
    assert.equal(await overview.locator('.po-target').count(), 4, `${at}: items with progress get a card`)
    const writing = overview.locator('.po-target', { hasText: 'Writing' })
    assert.equal(await writing.locator('.po-tcol').count(), 4, `${at}: weeks before Writing was touched are left out`)
    assert.match(await overview.locator('.po-target', { hasText: 'Speaking' }).locator('.po-target-latest').innerText(), /W51: 7\/7 sessions/)
    assert.equal(await overview.locator('.po-target', { hasText: 'Speaking' }).locator('.po-tcol').count(), 5, `${at}: targets stop at this week`)
    const bar = overview.locator('.po-target', { hasText: 'Speaking' }).locator('.po-tbtn').nth(3)
    await bar.focus()
    await page.keyboard.press('Enter')
    assert.match(await overview.locator('.po-targets-body .po-readout').innerText(), /Speaking, Week 51 \(14–20 Dec\): 7\/7 sessions/, `${at}: a target bar works from the keyboard`)
    await noSideScroll('targets open')

    await log.getByRole('button', { name: 'History', exact: true }).click()
    await log.getByRole('button', { name: 'Overview', exact: true }).click()

    // No sideways scrolling, and the grid scrolls inside its own box
    await noSideScroll('overview')
    const grid = await overview.locator('.po-scroll').first().evaluate(node => ({ scrolls: node.scrollWidth > node.clientWidth, box: node.getBoundingClientRect().right }))
    assert.ok(grid.box <= width, `${at}: grid stays inside the screen`)

    if (process.env.SCREENSHOT_DIR) {
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await log.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `practice-overview-language-${width}.png`) })
    }
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

// The open Overview tab redraws when the log changes underneath it (here: GitHub's copy is merged in
// after the dialog opens), without the tab being switched.
async function checkRefresh(browser, { width, mobile }) {
  const at = `refresh ${width}px`
  const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: mobile, hasTouch: mobile })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on("pageerror", error => { errors.push(error.message); console.log("PAGEERROR", error.message) })
  const local = { weeks: {
    '2026-W48': { 'Cook dinner': { status: 'done', goal: 'Cook', progress: 100, updatedAt: 1 } },
    '2026-W49': { Reading: { status: 'done', goal: 'Read', progress: 100, updatedAt: 1 } },
    '2026-W51': { Reading: { status: 'done', goal: 'Read more', progress: 100, updatedAt: 1 } },
  } }
  const remote = { weeks: {
    '2026-W48': { 'Cook dinner': { deleted: true, updatedAt: 9 } },
    '2026-W50': { Speaking: { status: 'done', goal: 'Talk', progress: 100, updatedAt: 5 } },
  } }
  let release
  const gate = new Promise(resolve => { release = resolve })
  try {
    await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
    await page.addInitScript(() => {
      window.dontConfirmOnRefresh = true
      localStorage.setItem('cupitor:account', JSON.stringify({ login: 'alice', repo: 'cupitor-data', branch: 'main', other: null }))
    })
    await page.route('**/*', async route => {
      if (new URL(route.request().url()).pathname.endsWith('/practice-log.json')) { await gate; return route.fulfill({ json: remote }) }
      return serveFixtures(route)
    })
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__cupitorSearchReady && !!window.cupitorUserData)
    await page.evaluate(async local => {
      const { scopedKey } = await import('/language/account-state.js')
      window.cupitorUserData.setItem(scopedKey('cupitor:practiceLog:swedish'), JSON.stringify(local))
    }, local)
    await page.evaluate(() => { window.opening = window.openPracticeLogDialog() })
    const log = page.locator('#practiceLogDialog')
    await log.waitFor()
    await log.getByRole('button', { name: 'Overview', exact: true }).click()
    const overview = log.locator('#practiceLogOverview')
    const tile = label => overview.locator('.po-tile', { hasText: label }).locator('.po-tile-value').innerText()
    assert.equal(await tile('Week streak'), '1', `${at}: before the merge`)
    await overview.getByRole('button', { name: 'Custom', exact: true }).click()
    assert.equal(await overview.locator('.po-grid tbody tr').count(), 1)
    release()
    await page.evaluate(() => window.opening)
    await overview.locator('.po-tile', { hasText: 'Week streak' }).locator('.po-tile-value', { hasText: '3' }).waitFor()
    assert.equal(await overview.locator('.po-chips').count(), 0, `${at}: the chips are gone once there is no custom item`)
    assert.equal(await overview.locator('.po-grid tbody tr').count(), 2, `${at}: the choice fell back to All (Reading and Speaking)`)
    assert.equal(await log.locator('#practiceLogPlanView').isVisible(), false, `${at}: the tab was not switched`)
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    await check(browser, { width: 320, mobile: true })
    await check(browser, { width: 360, mobile: true })
    await check(browser, { width: 390, mobile: true })
    await check(browser, { width: 1280, mobile: false })
    await checkRefresh(browser, { width: 390, mobile: true })
    await checkRefresh(browser, { width: 1280, mobile: false })
    console.log('Language practice overview: tab, tiles, week rows, grid, chips, targets toggle and refresh all work at 360, 390 and 1280')
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
