// A signed-in user's private data repo: raw.githubusercontent.com answers
// 404 for it, so the page must read it through the app's signed-in GitHub
// proxy. A public repo keeps reading raw files.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const VOCAB = '#Private\n(secret)|hemlighet|\n'

async function open(browser, { isPrivate }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 844 } })
  const errors = []
  const rawReads = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', serveFixtures)
  // Later routes win: the private repo is invisible without signing in.
  await page.route(/raw\.githubusercontent\.com\/me\/data\//, route => {
    rawReads.push(new URL(route.request().url()).pathname)
    return isPrivate
      ? route.fulfill({ status: 404, body: '' })
      : route.fulfill({ contentType: 'text/plain', body: route.request().url().endsWith('/vocabulary.txt') ? VOCAB : '{}' })
  })
  await page.addInitScript(({ vocab, isPrivate }) => {
    window.dontConfirmOnRefresh = true
    localStorage.setItem('cupitor:account', JSON.stringify({ login: 'me', repo: 'data', branch: 'main', other: null }))
    window.__proxyCalls = []
    const b64 = text => btoa(unescape(encodeURIComponent(text)))
    window.GitHubProxy = {
      postMessage(message) {
        const { id, method, path } = JSON.parse(message)
        window.__proxyCalls.push(method + ' ' + path)
        let status = 404, body = { message: 'Not Found' }
        if (path === '/user') { status = 200; body = { login: 'me' } }
        else if (path === '/repos/me/data') { status = 200; body = { private: isPrivate, name: 'data' } }
        else if (path.startsWith('/repos/me/data/contents/') && path.includes('/vocabulary.txt')) {
          status = 200; body = { content: b64(vocab), sha: 'abc', size: vocab.length }
        }
        setTimeout(() => window._ghProxyHandlers?.[id]?.(status, JSON.stringify(body)), 5)
      },
    }
  }, { vocab: VOCAB, isPrivate })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  return { page, errors, rawReads }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    {
      // Given a private data repo, when the page loads in the app, then its
      // vocabulary is read through the signed-in proxy.
      const { page, errors } = await open(browser, { isPrivate: true })
      const words = await page.evaluate(() => JSON.stringify(window.vocabulary || {}))
      assert.match(words, /hemlighet/, 'the private vocabulary is loaded')
      const calls = await page.evaluate(() => window.__proxyCalls)
      assert.ok(calls.includes('GET /repos/me/data'), 'privacy is checked through the proxy')
      assert.ok(calls.some(c => /contents\/db\/language\/swedish\/vocabulary\.txt/.test(c)), 'the file is read through the proxy')
      assert.equal(calls.filter(c => c === 'GET /repos/me/data').length, 1, 'privacy is checked once')
      assert.deepEqual(errors, [])
      if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'private-repo.png') })
      await page.close()
    }
    {
      // Given a public data repo, then files are read from raw without the API.
      const { page, errors, rawReads } = await open(browser, { isPrivate: false })
      const words = await page.evaluate(() => JSON.stringify(window.vocabulary || {}))
      assert.match(words, /hemlighet/)
      assert.ok(rawReads.some(p => p.endsWith('/vocabulary.txt')))
      const calls = await page.evaluate(() => window.__proxyCalls)
      assert.equal(calls.some(c => /contents\/db\/language\/swedish\/vocabulary\.txt/.test(c)), false, 'a public repo\'s vocabulary is not read through the API')
      assert.deepEqual(errors, [])
      await page.close()
    }
    console.log('Private data repo: read through the signed-in proxy; public repos keep raw reads')
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exit(1) })
