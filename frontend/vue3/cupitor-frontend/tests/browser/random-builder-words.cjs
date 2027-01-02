// Build Random Playlist: a source's controls show only while it is ticked,
// and the Automatic source can build from a typed list of words.
//
// The Random button beside New playlist, in Browse playlists, opens the dialog.
// Given the Build Random Playlist dialog:
// - Automatic starts ticked and Manually recorded unticked; a source shows
//   its controls only while it is ticked;
// - when words are typed and no category is picked, then the new playlist
//   holds sentences for those words only; the words with no sentence are
//   named, put in the search field joined with | and searched for.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')
const shotDir = process.env.SCREENSHOT_DIR

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  const shot = async name => { if (shotDir) await page.screenshot({ path: path.join(shotDir, `random-builder-${name}.png`) }) }
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    // The subtitle fixtures hold "Det börjar hagla."
    const word = 'hagla'

    // The Random button beside New playlist, in Browse playlists, opens the builder.
    await page.evaluate(() => window.openRecordingReviewDialog())
    const random = page.locator('#playlistRandom')
    await random.waitFor({ state: 'visible' })
    assert.equal(await random.evaluate(b => b.previousElementSibling.id), 'playlistCreate', 'Random sits beside New playlist')
    await shot('browse-button')
    await random.click()
    const d = page.locator('#randomBuilderDialog')
    await d.locator('#rbWords').waitFor({ state: 'visible' })
    assert.equal(await d.locator('#rbAuto').isChecked(), true, 'Automatic starts ticked')
    assert.equal(await d.locator('#rbManual').isChecked(), false, 'Manually recorded starts unticked')
    assert.equal(await d.locator('#rbManualSub').isVisible(), false, 'an unticked source hides its controls')
    await shot('default')
    await d.locator('#rbManual').check()
    assert.equal(await d.locator('#rbManualSub').isVisible(), true, 'a ticked source shows its controls')
    await d.locator('#rbManual').uncheck()
    assert.equal(await d.locator('#rbAutoSub').isVisible(), true)
    await d.locator('#rbAuto').uncheck()
    assert.equal(await d.locator('#rbAutoSub').isVisible(), false)
    await d.locator('#rbAuto').check()
    assert.equal(await d.locator('#rbAutoSub').isVisible(), true, 'ticking it again shows them')

    await d.locator('#rbWords').fill(`${word}\nqqzzxx, yyzzxx`)
    await d.locator('#rbNewName').fill('From words')
    await shot('words-only')
    await page.locator('.ui-dialog-buttonpane button', { hasText: 'Build' }).click()
    await page.waitForFunction(() => !!window._recordings['From words'])
    const keys = await page.evaluate(() => Object.keys(window._recordings['From words'].items))
    assert.deepEqual(keys, [word], 'only the typed words are in the playlist')
    const toast = page.locator('#cpBuildToast')
    await toast.waitFor({ state: 'visible' })
    assert.equal((await toast.innerText()).trim(), 'No sentence found for: qqzzxx, yyzzxx. Searching for them.')
    assert.equal(await page.locator('#searchText').inputValue(), 'qqzzxx|yyzzxx', 'the words with no sentence are in the search field')
    assert.equal(await page.evaluate(() => window._requestedSearchText), 'qqzzxx|yyzzxx', 'and they are searched for')
    await shot('built')
    assert.deepEqual(errors, [])
    console.log('Random builder: sources hide their controls, and a word list builds a playlist passed')
  } finally { await page.close() }
}

// On a phone, Random is a dice alone and the four buttons stay on one row.
async function checkPhone(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(15000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    await page.evaluate(() => window.openRecordingReviewDialog())
    await page.locator('#playlistRandom').waitFor({ state: 'visible' })
    const row = await page.evaluate(() => {
      const bar = document.querySelector('.pl-browser-new'), edge = bar.getBoundingClientRect().right
      return [...bar.children].map(e => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), inside: r.right <= edge + 0.5 } })
    })
    assert.equal(row.length, 4)
    assert(row.every(b => b.top === row[0].top && b.inside), `${width}px: the four buttons share one row: ` + JSON.stringify(row))
    assert.equal(await page.locator('#playlistRandom .pl-random-label').isVisible(), false, 'the word Random is hidden on a phone')
    if (shotDir) await page.screenshot({ path: path.join(shotDir, `random-builder-phone-${width}.png`) })
    console.log(`${width}px: New playlist, Random, AI and New folder share one row passed`)
  } finally { await page.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await check(browser)
    await checkPhone(browser, 390)
    await checkPhone(browser, 320)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
