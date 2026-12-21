// The study page asks before it is left only when leaving would lose
// something kept only in an open window (here, words typed in Add to
// Vocabulary): not when it reloads with all changes already kept on the
// device (after an account change, a language switch, or the app reloading it).
// Run with: node tests/browser/leave-prompt.cjs
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const prompts = []
    page.on('dialog', dialog => { prompts.push(dialog.type()); dialog.accept() })
    // The owner's signed-in device, which can add to its own vocabulary.
    await page.addInitScript(() => localStorage.setItem('cupitor:account', JSON.stringify({ login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null })))
    await page.route('**/*', serveFixtures)
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    // A browser asks only after the learner has used the page.
    await page.locator('#searchText').tap()
    await page.locator('#searchText').fill('hej')
    // A write to the device store still running does ask: let it finish.
    await page.evaluate(() => window.cupitorUserData.flush())
    await page.reload({ waitUntil: 'domcontentloaded' })
    assert.deepEqual(prompts, [], 'reloading with nothing unsaved asks nothing')
    console.log('Reload with everything kept on the device: no "leave this page?" prompt')

    // Words typed in Add to Vocabulary but not added live only in the window.
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    await page.evaluate(() => window.openAddToVocabDialog())
    await page.locator('#vocabularySegmentTextarea').tap()
    await page.locator('#vocabularySegmentTextarea').fill('(hello)|hej|')
    await page.reload({ waitUntil: 'domcontentloaded' })
    assert.deepEqual(prompts, ['beforeunload'], 'unsaved words in Add to Vocabulary ask first')
    console.log('Reload with words typed but not added: the browser asks first')
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
