// Another user's vocabulary shown next to the user's own: their lines are
// dimmer in the vocabulary lists, and Account's "Copy <name>'s vocabulary to
// mine" makes them the user's own, with the hints bound to them, waiting for
// Sync.
// Run with: node tests/browser/copy-other-vocabulary.cjs (optional: SCREENSHOT_DIR)
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')
const shots = process.env.SCREENSHOT_DIR || 'test-results'

const CARROT_ID = 'entry-' + 'c'.repeat(32)
const SELF_VOCABULARY = '#food\n(apple)|äpple|\n(banana)|banan|\n'
const OTHER_VOCABULARY = `#food\n(carrot)|morot|\t[entry:${CARROT_ID}]\n#travel\n(train)|tåg|\n`
const OTHER_CATALOG = {
  version: 1,
  meanings: { 'm-carrot': { label: 'carrot', hints: { hi: ['गाजर'] } } },
  groups: {
    [CARROT_ID]: { language: 'sv', category: 'food', line: '(carrot)|morot|', entryId: CARROT_ID, forms: [],
      meanings: ['m-carrot'], hintOverrides: { hi: ['गाजर'] } },
  },
  sharedHints: { hi: { train: ['रेलगाड़ी'] } },
}

async function check(browser, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
  const errors = [], dialogs = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.accept() })
  try {
    await page.addInitScript(() => {
      window.dontConfirmOnRefresh = true
      localStorage.setItem('cupitor:account', JSON.stringify({ login: 'alice', repo: 'cupitor-data', branch: 'main', otherChosen: true,
        other: { login: 'bob', name: 'Bob', repo: 'cupitor-data', branch: 'main' } }))
    })
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const owner = url.pathname.split('/')[1]
      if (url.hostname !== '127.0.0.1' && url.pathname.endsWith('/vocabulary.txt')) {
        return route.fulfill({ contentType: 'text/plain', body: owner === 'bob' ? OTHER_VOCABULARY : SELF_VOCABULARY })
      }
      if (url.hostname !== '127.0.0.1' && url.pathname.endsWith('/vocabulary-meanings.json')) {
        return owner === 'bob' ? route.fulfill({ json: OTHER_CATALOG }) : route.fulfill({ status: 404, body: '' })
      }
      return serveFixtures(route)
    })
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    await page.waitForFunction(() => window._vocabularyReadOnly?.size === 2)

    // Their lines are dimmer in the Vocabulary list, and named for a screen reader.
    const openList = async () => {
      await page.locator('#searchedWords + .select2-container').click()
      await page.locator('.select2-container--open .select2-results__option').first().waitFor()
    }
    await openList()
    const theirs = page.locator('.select2-container--open .vocab-theirs')
    assert.equal(await theirs.count(), 2, 'both of their lines are marked')
    assert.match(await theirs.first().innerText(), /From Bob's vocabulary/)
    const opacity = await theirs.first().evaluate(el => getComputedStyle(el).opacity)
    assert.equal(opacity, '0.55')
    const ownLine = page.locator('.select2-container--open .select2-results__option', { hasText: 'äpple' })
    assert.equal(await ownLine.locator('.vocab-theirs').count(), 0, 'own lines are not dimmed')
    fs.mkdirSync(shots, { recursive: true })
    await page.locator('.select2-container--open .select2-search__field').fill(')|')
    await page.screenshot({ path: path.join(shots, `copy-other-vocabulary-dimmed-${mobile ? 'phone' : 'desktop'}.png`) })
    await page.keyboard.press('Escape')

    // Account offers the copy; it asks first, then the lines are the user's own.
    await page.evaluate(async () => (await import('/language/account-panel.js')).openAccountDialog())
    const copy = page.getByRole('button', { name: "Copy Bob's vocabulary to mine" })
    await copy.waitFor()
    await copy.click()
    await page.locator('#accountDialog .acct-msg', { hasText: 'Copied 2 lines to your vocabulary' }).waitFor()
    assert.match(dialogs[0], /^Copy all 2 lines of Bob's vocabulary, with their hints, into yours\?/)
    assert.equal(await page.evaluate(() => window._vocabularyReadOnly.size), 0)
    assert.equal(await copy.count(), 0, 'nothing left to copy, so the button goes')

    const pending = await page.evaluate(async () => {
      const { scopedKey } = await import('/language/account-state.js')
      return JSON.parse(window.cupitorUserData.getItem(scopedKey('cupitor:pendingVocab')))
    })
    assert.deepEqual(pending.categories.food.filter(Boolean), ['(apple)|äpple|', '(banana)|banan|', '(carrot)|morot|'])
    assert.deepEqual(pending.categories.travel, ['(train)|tåg|'])
    assert.ok(pending.entries.some(entry => entry.id === CARROT_ID && entry.line === '(carrot)|morot|'),
      'the copied line keeps the entry id its hints are bound to')
    const staged = new Set(pending.hintEdits.map(change => change.path.slice(0, 2).join('/')))
    assert.ok(staged.has('groups/' + CARROT_ID), 'their hint record for the line is staged')
    assert.ok(staged.has('meanings/m-carrot'), 'the meaning it uses is staged')
    assert.ok(staged.has('sharedHints/hi'), 'their shared cue translations are staged')

    await page.locator('.ui-dialog:has(#accountDialog) .ui-dialog-titlebar-close').click()
    await openList()
    assert.equal(await page.locator('.select2-container--open .vocab-theirs').count(), 0, 'copied lines are no longer dimmed')
    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Phone' : 'Desktop'}: their lines are dimmer; copying makes them and their hints the user's own`)
  } finally {
    await page.close()
  }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    await check(browser, false)
    await check(browser, true)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
