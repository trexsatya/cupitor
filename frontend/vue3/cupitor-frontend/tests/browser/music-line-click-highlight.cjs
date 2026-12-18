// Given chord lines that each end where the next starts,
// when a line is clicked with "stay paused" on and the player sits exactly on its start,
// then that line is the highlighted one, not the line that ends there.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, makeWav } = require('./music-page.cjs')

const starts = [0, 3.217, 6.5, 10.047, 13.391, 17.006, 20.733]
const at = s => { const ms = Math.round(s * 1000); return `00:00:${String(Math.floor(ms / 1000)).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}` }
const srt = starts.map((s, i) => `${i + 1}\n${at(s)} --> ${at(starts[i + 1] ?? 30)}\nC${i}\n`).join('\n')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 800, signedIn: true })
    await page.route(/\.music\.srt/, r => r.fulfill({ body: srt, contentType: 'text/plain' }))
    await page.evaluate(() => window.srts.push({ link: 'local:Lines', name: 'On this device || Lines || local-00000002', source: 'local' }))
    await page.setInputFiles('#localFiles', [{ name: 'Lines.wav', mimeType: 'audio/wav', buffer: makeWav(30) }])
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'local:Lines')
    await page.locator('.cup-sub-cue').nth(starts.length - 1).waitFor()
    if (await page.getAttribute('[data-act="stay-paused"]', 'aria-pressed') !== 'true') await page.click('[data-act="stay-paused"]')
    for (const i of [3, 1, 5, 2, 4, 6]) {
      await page.locator('.cup-sub-cue').nth(i).click({ position: { x: 20, y: 8 } })
      await page.waitForFunction(s => Math.abs(document.querySelector('#localMedia audio').currentTime - s) < 0.001, starts[i])
      await page.waitForTimeout(400)
      const active = await page.evaluate(() => [...document.querySelectorAll('.cup-sub-cue')].findIndex(e => e.classList.contains('cup-active')))
      assert.equal(active, i, `clicked line ${i} at ${starts[i]} s, highlighted line ${active}`)
    }
    assert.deepEqual(errors, [])
    console.log('A clicked line stays highlighted where the line before it ends')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
