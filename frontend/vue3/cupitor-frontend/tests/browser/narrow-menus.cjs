// Menus on a narrow window stay inside it.
// - Search options: the Learning and I know well boxes fit inside the menu,
//   with a mouse (a narrow desktop window) and on a phone.
// - Account's "Also load data from": its list opens below the box, inside
//   the window, and stays below while the phone keyboard takes half the
//   screen. Each open still picks the side with room, as select2 does.
// Run with: node tests/browser/narrow-menus.cjs (optional: SCREENSHOT_DIR)
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')
const shots = process.env.SCREENSHOT_DIR || 'test-results'

async function open(browser, { width, height = 900, mobile, signedIn = false, users = null }) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', serveFixtures)
  if (users) {
    await page.route('**/main/users.json', route =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(users) }))
  }
  await page.addInitScript(signedIn => {
    window.dontConfirmOnRefresh = true
    if (signedIn) localStorage.setItem('cupitor:account', JSON.stringify({ login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null }))
  }, signedIn)
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  return { page, errors }
}

const shot = (page, name) => {
  fs.mkdirSync(shots, { recursive: true })
  return page.screenshot({ path: path.join(shots, `narrow-menus-${name}.png`) })
}

async function checkSearchOptions(browser, mobile) {
  const width = mobile ? 390 : 420
  const { page, errors } = await open(browser, { width, mobile })
  try {
    await page.locator('#searchVocabularyByPrefixBtn').click()
    const menu = page.locator('#searchVocabularyMenu')
    await menu.waitFor()
    const menuBox = await menu.boundingBox()
    const boxes = await page.locator('#vocabularyLanguages .select2-container').evaluateAll(els =>
      els.map(el => el.getBoundingClientRect().toJSON()))
    await shot(page, `search-options-${mobile ? 'phone' : 'mouse'}-${width}`)
    assert.equal(boxes.length, 2, 'both language boxes are in the menu')
    for (const box of boxes) {
      assert.ok(box.right <= menuBox.x + menuBox.width + 0.5,
        `a language box ends at ${box.right}, past the menu's right edge at ${menuBox.x + menuBox.width}`)
    }
    assert.ok(menuBox.x + menuBox.width <= width + 0.5, 'the menu stays inside the window')
    assert.deepEqual(errors, [])
    console.log(`Search options (${mobile ? 'phone' : 'mouse'}, ${width}px): language boxes fit in the menu`)
  } finally {
    await page.close()
  }
}

async function checkAccountList(browser) {
  const width = 390
  const { page, errors } = await open(browser, {
    width, height: 844, mobile: true, signedIn: true,
    users: [{ login: 'apexcoder11', name: 'Apex Coder with a rather long display name for a narrow phone screen', repo: 'cupitor-data' }],
  })
  try {
    await page.evaluate(async () => (await import('/language/account-panel.js')).openAccountDialog())
    // A user with a long name in the list, chosen.
    await page.waitForFunction(() => [...document.querySelectorAll('#acctOther option')].some(o => o.value === 'apexcoder11'))
    await page.evaluate(() => { document.getElementById('acctOther').value = 'apexcoder11' })
    const box = page.locator('#acctOther + .select2-container')
    const panel = await page.locator('#accountDialog .acct-other').boundingBox()
    const boxBounds = await box.boundingBox()
    assert.ok(boxBounds.x + boxBounds.width <= panel.x + panel.width + 0.5,
      `the box ends at ${boxBounds.x + boxBounds.width}, past the panel at ${panel.x + panel.width}`)
    await box.scrollIntoViewIfNeeded()
    await box.click()
    const list = page.locator('.select2-container--open .select2-dropdown')
    await list.waitFor()
    const place = () => page.evaluate(() => {
      const list = document.querySelector('.select2-container--open .select2-dropdown').getBoundingClientRect()
      const box = document.querySelector('#acctOther + .select2-container').getBoundingClientRect()
      return { list: list.toJSON(), box: box.toJSON(), below: list.top >= box.bottom - 1, innerWidth: window.innerWidth }
    })
    const opened = await place()
    await shot(page, 'account-list-open')
    assert.ok(opened.below, 'the list opens below its box')
    assert.ok(opened.list.right <= opened.innerWidth + 0.5, `the list ends at ${opened.list.right}, past the window at ${opened.innerWidth}`)

    // The keyboard comes up for the search field: the window gets shorter.
    await page.setViewportSize({ width, height: 420 })
    await page.locator('.select2-container--open .select2-search__field').fill('a')
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    await page.waitForTimeout(100)
    const typed = await place()
    await shot(page, 'account-list-typing')
    assert.ok(typed.below, `the list stays below its box while typing (list top ${typed.list.top}, box bottom ${typed.box.bottom})`)
    assert.deepEqual(errors, [])
    console.log('Account list: opens below its box, inside the window, and stays there while typing')
  } finally {
    await page.close()
  }
}

// select2 still picks the side with room each time a list opens: a box near
// the bottom of the window opens its list above, also after the same list
// last opened below.
async function checkSidePerOpen(browser) {
  const { page, errors } = await open(browser, { width: 1000, height: 700, mobile: false })
  try {
    await page.evaluate(async () => {
      const select = document.createElement('select')
      select.id = 'sideProbe'
      for (let i = 0; i < 12; i++) select.add(new Option('Choice ' + i, String(i)))
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;left:20px;top:560px;width:240px;z-index:5'
      host.append(select)
      document.body.append(host)
      ;(await import('/language/searchable-select.js')).makeSearchable(select)
    })
    const host = page.locator('#sideProbe').locator('..')
    const side = async () => {
      await page.locator('#sideProbe + .select2-container').click()
      await page.locator('.select2-container--open .select2-dropdown').waitFor()
      await page.waitForTimeout(50)
      const r = await page.evaluate(() => {
        const list = document.querySelector('.select2-container--open .select2-dropdown').getBoundingClientRect()
        const box = document.querySelector('#sideProbe + .select2-container').getBoundingClientRect()
        return { below: list.top >= box.bottom - 1, bottom: list.bottom, height: window.innerHeight }
      })
      await page.keyboard.press('Escape')
      return r
    }
    const low = await side()
    assert.equal(low.below, false, 'a box near the bottom opens its list above')
    await host.evaluate(el => { el.style.top = '100px' })
    assert.equal((await side()).below, true, 'a box near the top opens its list below')
    await host.evaluate(el => { el.style.top = '560px' })
    const again = await side()
    assert.equal(again.below, false, 'reopened near the bottom, the list opens above again')
    assert.ok(again.bottom <= again.height + 0.5, 'and stays inside the window')
    assert.deepEqual(errors, [])
    console.log('Each open picks the side with room: above near the bottom, below near the top')
  } finally {
    await page.close()
  }
}

;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  try {
    await checkSearchOptions(browser, false)
    await checkSearchOptions(browser, true)
    await checkAccountList(browser)
    await checkSidePerOpen(browser)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
