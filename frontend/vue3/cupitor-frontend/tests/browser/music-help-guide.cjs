// The help dialog is a Music guide in the music subject and the usual help elsewhere.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { openMusicPage } = require('./music-page.cjs')
const { serveFixtures } = require('./language-dialogs.cjs')

const visible = (page, s) => page.locator(s).evaluateAll(n => n.some(e => e.getClientRects().length))
const SHOTS = '/private/tmp/claude-502/s/932167099744/scratchpad/'

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 360, height: 740, mobile: true })
    await page.evaluate(() => document.getElementById('searchHelp').showModal())
    assert.equal((await page.locator('#searchHelpTitle').innerText()).trim(), 'Music guide')
    assert.equal(await visible(page, '#searchHelpAbout'), false, 'the About box is hidden in music')
    assert.equal(await visible(page, '#searchHelpGeneral'), false, 'general sections are hidden')
    assert.equal(await visible(page, '#searchHelpShortcuts'), true)
    const topics = page.locator('#searchHelpMusic details')
    assert.equal(await topics.count(), 8)
    assert.equal(await visible(page, '#searchHelpMusic summary'), true)
    await topics.nth(0).locator('summary').click()
    assert.equal(await topics.nth(0).evaluate(d => d.open), true)
    await topics.nth(3).locator('summary').click()
    assert.equal(await topics.nth(3).evaluate(d => d.open), true)
    assert.equal(await topics.nth(0).evaluate(d => d.open), false, 'opening one topic closes the other')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll at 360 px')
    assert.equal(await page.evaluate(() => { const d = document.getElementById('searchHelp'); return d.scrollWidth <= d.clientWidth }), true, 'dialog fits 360 px')
    await page.screenshot({ path: path.join(SHOTS, 'music-help-guide-360.png') })
    assert.deepEqual(errors, [])

    const sv = await browser.newPage({ viewport: { width: 360, height: 740 } })
    await sv.route('**/*', serveFixtures)
    await sv.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await sv.evaluate(() => document.getElementById('searchHelp').showModal())
    assert.equal((await sv.locator('#searchHelpTitle').innerText()).trim(), 'Cupitor help')
    assert.equal(await visible(sv, '#searchHelpGeneral'), true)
    assert.equal(await visible(sv, '#searchHelpAbout'), true, 'the About box shows in a language subject')
    assert.equal(await visible(sv, '#searchHelpMusic'), false)
    assert.equal(await visible(sv, '#searchHelpMusic summary'), false, 'no music topics')
    console.log('Help dialog: Music guide in music, Cupitor help elsewhere')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
