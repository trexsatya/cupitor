// The YouTube view of a music song: its caption list holds the chord lines,
// "Make clip from starred lines" is not offered there, and the list's own
// select mode makes a music clip of the picked lines.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage } = require('./music-page.cjs')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
    const panel = page.locator('#youtubeCaptionPanel')
    await panel.locator('.cup-sub-cue').nth(3).waitFor()
    assert.equal(await panel.locator('.cup-sub-cue').count(), 4, 'the chord lines are listed')
    assert.equal(await page.locator('#clipFromStarredBtn').isVisible(), false, 'no starred-lines clip button in the player view')
    assert.equal(await page.locator('#clipFromHereBtn').isVisible(), true)

    await panel.locator('[data-act=pick]').click()
    await panel.locator('.cup-sub-cue').nth(1).locator('input[type=checkbox]').check()
    await panel.locator('.cup-sub-cue').nth(2).locator('input[type=checkbox]').check()
    await panel.locator('[data-act=send]').click()
    const dialog = page.locator('.ui-dialog', { hasText: 'Make a clip' })
    await dialog.waitFor({ state: 'visible' })
    await dialog.getByRole('button', { name: 'Add card' }).click()
    await dialog.waitFor({ state: 'hidden' })
    const clip = await page.evaluate(() => {
      const cards = Object.values(window._recordings).flatMap(r => (r.items && r.items.Manual && r.items.Manual.Card) || [])
      const c = cards[cards.length - 1]
      return c && { source: c.source, url: c.mediaUrl, start: c.startTimestamp, end: c.endTimestamp }
    })
    assert.deepEqual(clip, { source: 'G Am', url: 'https://www.youtube.com/watch?v=testVideo01', start: 3, end: 7 }, 'a music clip of the picked lines')
    assert.equal(await page.locator('.ui-dialog:has-text("Capture")').count(), 0, 'the normal capture card is not used')
    assert.deepEqual(errors, [])
    console.log('Player view lists chord lines, hides the starred-lines clip button and makes a clip from picked lines')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
