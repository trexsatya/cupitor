// Run with: node tests/browser/local-vocabulary-service.cjs
// Install a browser with `npx playwright install chromium`, or set
// PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. Optional: SCREENSHOT_DIR.
//
// On localhost the app reads the vocabulary from a local service
// (localhost:5000) and asks it again every 5 seconds. These checks fake that
// service: when it is not there (404 or unreachable) the asking stops and the
// app uses the same remote vocabulary it uses everywhere else.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const POLL_MS = 5000
const cors = { 'Access-Control-Allow-Origin': '*' }
const localVocabulary = n => ({ status: 200, contentType: 'application/json', headers: cors,
  body: JSON.stringify({ text: `#Local\n(local word ${n})|lokalord${n}|\n` }) })
const notFound = { status: 404, contentType: 'text/html', headers: cors, body: '<!doctype html><title>404 Not Found</title>' }
const serverError = { status: 500, contentType: 'text/html', headers: cors, body: '<!doctype html><title>500 Internal Server Error</title>' }

// `answer(n)` is the local service's reply to its n-th request (0 is the
// first load). `failsAt` is the request after which the app must stop asking.
const cases = [
  { name: 'unreachable', answer: () => 'refuse', failsAt: 0 },
  { name: 'not-found', answer: () => notFound, failsAt: 0 },
  { name: 'goes-away', answer: n => n === 0 ? localVocabulary(0) : 'refuse', failsAt: 1 },
  { name: 'working', answer: n => localVocabulary(n) },
  { name: 'server-error', answer: n => n === 0 ? localVocabulary(0) : serverError },
]

async function checkCase(browser, sample, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const local = []
  let remote = 0
  const started = Date.now()
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.host === 'localhost:5000' && url.pathname === '/vocabulary') {
      const answer = sample.answer(local.length)
      local.push(Date.now())
      return answer === 'refuse' ? route.abort('connectionrefused') : route.fulfill(answer)
    }
    if (url.pathname.endsWith('/vocabulary.txt')) remote++
    return serveFixtures(route)
  })
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  const report = () => ({ case: sample.name, mobile, errors,
    localRequestsAt: local.map(at => ((at - started) / 1000).toFixed(1) + 's'), remoteRequests: remote })
  try {
    await page.goto('http://localhost:3000/language.html?lang=swedish', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => {
      await Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise])
      window._appSettings.includeSrtsInSearch = false
    })
    const categories = () => page.evaluate(() => Object.keys(window.vocabulary || {}))
    if (sample.failsAt !== undefined) {
      const waitFor = async test => { while (!test()) await page.waitForTimeout(100) }
      await waitFor(() => local.length > sample.failsAt)
      // The remote vocabulary replaces the local one, in the data and in the word list.
      await page.waitForFunction(() => window.vocabulary?.Color && !window.vocabulary.Local)
      await page.locator('#searchedWords option', { hasText: 'färgsprakande' }).first().waitFor({ state: 'attached' })
      const remoteAfterFallback = remote
      assert.ok(remoteAfterFallback > 0, 'the remote vocabulary was not requested')
      // A whole poll period later: no more asking, and no second remote load.
      await page.waitForTimeout(POLL_MS + 1500)
      assert.equal(local.length, sample.failsAt + 1, 'the app kept asking the local service')
      assert.equal(remote, remoteAfterFallback, 'the remote vocabulary was loaded more than once')
      assert.equal(await page.locator('#searchedWords option', { hasText: 'lokalord' }).count(), 0)
      // Search uses the remote vocabulary.
      const input = page.locator('#searchText')
      await input.fill('hagla')
      await input.press('Tab')
      await page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: 'hagla' }).first().waitFor()
    } else {
      // The local service is there: it is asked every 5 seconds, and the
      // remote vocabulary is never read.
      await page.waitForFunction(() => window.vocabulary?.Local)
      const waitFor = async test => { while (!test()) await page.waitForTimeout(100) }
      await waitFor(() => local.length >= 3)
      const newest = sample.name === 'working' ? 'lokalord2' : 'lokalord0'
      await page.waitForFunction(word => JSON.stringify(window.vocabulary.Local).includes(word), newest)
      assert.equal(remote, 0, 'the remote vocabulary was read although the local service is there')
      assert.deepEqual((await categories()).filter(name => name !== '__empty__'), ['Local'])
    }
    assert.deepEqual(errors, [])
    console.log(JSON.stringify(report()))
  } catch (error) {
    console.error(JSON.stringify(report()))
    throw error
  } finally {
    if (process.env.SCREENSHOT_DIR) {
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `local-vocabulary-${sample.name}-${mobile ? 390 : 1280}.png`) })
    }
    await page.close()
  }
}

async function checkLocalVocabularyService(browser, mobile) {
  const results = await Promise.allSettled(cases.map(sample => checkCase(browser, sample, mobile)))
  const failed = results.map((result, i) => [cases[i].name, result]).filter(([, result]) => result.status === 'rejected')
  for (const [name, result] of failed) console.error(`${name}:`, result.reason.message)
  assert.equal(failed.length, 0, `${failed.length} local vocabulary case(s) failed`)
  console.log(`${mobile ? 'Mobile' : 'Desktop'}: local vocabulary service polling and remote fallback passed`)
}

module.exports = { checkLocalVocabularyService }
if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] })
  try { for (const mobile of [false, true]) await checkLocalVocabularyService(browser, mobile) }
  finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
