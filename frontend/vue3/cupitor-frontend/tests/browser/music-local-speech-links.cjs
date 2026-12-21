// A `local:` link is a song only in the music subject. In a speech subject it
// is a local media file; a hit's play must not open the music song prompt.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

async function speechLinks(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  page.setDefaultTimeout(15000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  await page.goto('http://127.0.0.1:3000/language.html?lang=sv', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  const link = 'local:lesson.wav'
  await page.evaluate(l => { window.__opened = []; window.open = u => { window.__opened.push(String(u)) }; window.__link = l }, link)
  // Slice: it did nothing off localhost.
  await page.evaluate(l => window._mediaLinkPaths.playMediaSlice(l, '2', '4', 'local'), link)
  // Hit play: it went to the YouTube loader, never to a song prompt.
  await page.evaluate(l => { window._mediaLinkPaths.playClickedMedia(l, { start: 2, end: 4 }, 'local') }, link)
  // Media switch with a link source goes on to the YouTube loader too.
  await page.waitForTimeout(800)
  assert.equal(await page.locator('#localSongPrompt').count(), 0, 'no music song prompt in a speech subject')
  assert.equal(await page.evaluate(() => document.body.classList.contains('local-media-mode')), false)
  assert.deepEqual(await page.evaluate(() => window.__opened), [])
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await speechLinks(browser)
    console.log('A local link in a speech subject never opens the music song prompt')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
