// A change that has waited on this device for the configured number of days
// (cupitor-users config.json) brings up a reminder to sync, with a Sync
// button per kind and "Remind me tomorrow".
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const DAY = 24 * 60 * 60 * 1000

async function open(browser, { days, width = 1280 }) {
  const page = await browser.newPage({ viewport: { width, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', serveFixtures)
  await page.route('**/cupitor-users/main/config.json', route =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(days ? { syncReminderDays: days } : {}) }))
  await page.addInitScript(() => {
    window.dontConfirmOnRefresh = true
    localStorage.setItem('cupitor:account', JSON.stringify({ login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null }))
  })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  return { page, errors }
}

const waitAndCheck = (page, ageDays) => page.evaluate(async ({ ageDays, DAY }) => {
  window._unsentChanges.update('vocabulary', true, Date.now() - ageDays * DAY)
  window._unsentChanges.update('captures', true, Date.now() - 2 * DAY)
  await window._checkSyncReminder()
}, { ageDays, DAY })

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    for (const width of [1280, 390]) {
      // Given the default 10 days, when a vocabulary change has waited 11
      // days, then the reminder names it and the other waiting kind.
      const { page, errors } = await open(browser, { days: null, width })
      await waitAndCheck(page, 11)
      const notice = page.locator('#syncReminderNotice')
      await notice.waitFor()
      const text = await notice.innerText()
      assert.match(text, /haven't been sent to GitHub for 11 days: vocabulary/)
      assert.match(text, /captured subtitles/)
      assert.equal(await notice.getByRole('button', { name: 'Review and sync' }).isVisible(), true)
      assert.equal(await notice.getByRole('button', { name: /^Sync / }).count(), 0)
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `sync-reminder-${width}.png`) })
      // When snoozed, then it stays away on the next check.
      await notice.getByRole('button', { name: 'Remind me tomorrow' }).click()
      assert.equal(await notice.count(), 0)
      await page.evaluate(() => window._checkSyncReminder())
      assert.equal(await page.locator('#syncReminderNotice').count(), 0, 'snoozed for a day')
      assert.deepEqual(errors, [])
      await page.close()
    }
    {
      // Given config.json sets 20 days, then an 11-day-old change does not
      // bring up the reminder yet.
      const { page, errors } = await open(browser, { days: 20 })
      await waitAndCheck(page, 11)
      assert.equal(await page.locator('#syncReminderNotice').count(), 0)
      // When the change is sent, then it no longer waits.
      await page.evaluate(() => window._unsentChanges.update('vocabulary', false))
      const kinds = await page.evaluate(() => window._unsentChanges.entries().map(e => e.kind))
      assert.equal(kinds.includes('vocabulary'), false)
      assert.equal(kinds.includes('captures'), true)
      assert.deepEqual(errors, [])
      await page.close()
    }
    console.log('Sync reminder: due after the configured days, one Review and sync button, snooze, and clears when sent')
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exit(1) })
