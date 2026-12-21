// Another learner's word maps, chosen with Account -> "Also load data from":
// the Word maps screen lists them under "From <name>" and shows one read only
// (Edit switch off, no edit controls, nothing in the learner's storage); a
// search hit from their map opens it; "Copy to my maps" makes an editable,
// unsaved copy that Save map stores as the learner's own.
// Run with: node tests/browser/other-word-maps.cjs (optional: SCREENSHOT_DIR)
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures, setSearchSource } = require('./language-dialogs.cjs')
const shots = process.env.SCREENSHOT_DIR || 'test-results'

const node = (id, word, x, y) => ({ id, word, x, y })
const OWN = { version: 1, name: 'Mina ord', nodes: [node('a', 'hagel', 1000, 800)], edges: [] }
const THEIRS = { version: 1, id: 'bob-map', name: 'Bobs väder', nodes: [node('n1', 'hagel', 1000, 800), node('n2', 'snö', 1400, 800)],
  edges: [{ id: 'e1', from: 'n1', to: 'n2', relation: 'association' }] }
const partText = JSON.stringify(THEIRS, null, 2) + '\n'
const PART = 'word-maps/' + crypto.createHash('sha256').update(partText).digest('hex') + '.json'
const ROOT = { format: 'cupitor-word-maps-v1', maps: [{ id: THEIRS.id, path: PART }] }
const BOB = '/bob/cupitor-data/main/db/language/swedish/'

async function check(browser, mobile) {
  const label = mobile ? 'phone' : 'desktop'
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.accept())
  try {
    await page.addInitScript(() => {
      window.dontConfirmOnRefresh = true
      localStorage.setItem('cupitor:account', JSON.stringify({ login: 'alice', repo: 'cupitor-data', branch: 'main', otherChosen: true,
        other: { login: 'bob', name: 'Bob', repo: 'cupitor-data', branch: 'main' } }))
    })
    const requested = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.hostname === 'raw.githubusercontent.com' && url.pathname.includes('/word-maps')) {
        requested.push(url.pathname)
        if (url.pathname === BOB + 'word-maps.json') return route.fulfill({ contentType: 'application/json', body: JSON.stringify(ROOT) })
        if (url.pathname === BOB + PART) return route.fulfill({ contentType: 'application/json', body: partText })
        return route.fulfill({ status: 404, body: '' })
      }
      return serveFixtures(route)
    })
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(() => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    const maps = page.locator('#wordMapsDialog')
    const toggle = maps.getByRole('switch', { name: 'Edit mode' })
    const note = maps.locator('.wm-foreign-note')
    const nameInput = maps.getByLabel('Map name')
    const visibleButton = name => maps.getByRole('button', { name, exact: true }).filter({ visible: true }).count()
    const ownNames = () => page.evaluate(async () => {
      const { wordMapStorageKey, readSearchMaps } = await import('/language/word-map-search.js')
      const { userDataReady } = await import('/language/user-data.js')
      return readSearchMaps(wordMapStorageKey(), await userDataReady()).map(m => [m.name, m.id])
    })
    const openLibraryMap = async id => {
      if (!(await maps.locator('#wordMapLibrary').isVisible())) await maps.getByRole('button', { name: 'Browse maps', exact: true }).click()
      await maps.locator(`#wordMapLibrary .wm-library-map[data-map-id="${id}"]`).click()
    }
    const shot = name => { fs.mkdirSync(shots, { recursive: true }); return page.screenshot({ path: path.join(shots, `other-word-maps-${name}-${label}.png`) }) }
    const save = async () => {
      await maps.getByRole('button', { name: 'Save map', exact: true }).click()
      await maps.locator('.wm-status').filter({ hasText: 'Saved' }).waitFor()
    }

    // The learner's own map.
    await page.evaluate(() => window.openWordMaps())
    await maps.waitFor()
    await maps.getByRole('button', { name: 'More map actions' }).click()
    await maps.getByRole('button', { name: 'JSON', exact: true }).click()
    await maps.locator('textarea.wm-script').fill(JSON.stringify(OWN))
    await maps.getByRole('button', { name: 'Import as new map', exact: true }).click()
    await save()
    assert.deepEqual((await ownNames()).map(m => m[0]), ['Mina ord'])

    // Their maps are offered under "From Bob".
    await page.waitForFunction(() => !!document.querySelector('#wordMapsDialog select optgroup[label="From Bob"]'))
    assert.deepEqual(await maps.locator('select optgroup[label="From Bob"] option').allTextContents(), ['Bobs väder'])
    assert.equal(await maps.locator('select optgroup[label="From Bob"] option').getAttribute('value'), 'other:bob-map')

    // Chosen, their map is read only.
    await openLibraryMap('other:bob-map')
    await note.waitFor()
    assert.match(await note.innerText(), /From Bob's word maps\. Read only\./)
    assert.equal(await nameInput.inputValue(), 'Bobs väder')
    assert.equal(await maps.locator('.wm-viewport [data-node]').count(), 2)
    assert.equal(await toggle.isDisabled(), true, 'the Edit switch is locked')
    assert.equal(await toggle.isChecked(), false)
    await toggle.click({ force: true }).catch(() => {})
    assert.equal(await toggle.isChecked(), false, 'still Read mode')
    assert.equal(await nameInput.evaluate(el => el.readOnly), true)
    if (mobile) await maps.getByRole('button', { name: 'More map actions' }).click()
    for (const name of ['+ Word', '+ Text', 'Undo', 'Redo', 'Arrange', 'JSON', 'Import', 'Delete map', 'New map', 'Save map', 'Discard changes', 'Edit with AI'])
      assert.equal(await visibleButton(name), 0, name + ' stays hidden')
    await page.keyboard.press('Escape').catch(() => {})
    await maps.locator('.wm-viewport [data-node]').first().focus()
    await page.keyboard.press('Delete')
    assert.equal(await maps.locator('.wm-viewport [data-node]').count(), 2, 'Delete key changes nothing')
    await shot('read-only')
    assert.deepEqual((await ownNames()).map(m => m[0]), ['Mina ord'], 'their map is not in the learner\'s storage')

    // Back on an own map, editing works again.
    await openLibraryMap((await ownNames())[0][1])
    await note.waitFor({ state: 'hidden' })
    assert.equal(await toggle.isDisabled(), false)
    await maps.getByRole('button', { name: 'Close', exact: true }).click()
    await maps.waitFor({ state: 'detached' })

    // A search hit from their map comes after the learner's own and opens it.
    await setSearchSource(page, '#wordMapSearchIncludeCb', true)
    await page.locator('#searchText').fill('hagel')
    await page.locator('#searchText').press('Tab')
    const hits = page.locator('#wordMapResults .word-map-hit')
    await hits.nth(1).waitFor()
    assert.equal(await hits.count(), 2)
    assert.match(await hits.nth(0).innerText(), /Mina ord/)
    assert.match(await hits.nth(1).innerText(), /Bobs väder.*\(from Bob\)/)
    await hits.nth(1).click()
    await note.waitFor()
    assert.equal(await nameInput.inputValue(), 'Bobs väder')
    assert.equal(await toggle.isDisabled(), true)

    // Copy to my maps: an editable, unsaved draft until Save map.
    await maps.getByRole('button', { name: 'Copy to my maps', exact: true }).click()
    await note.waitFor({ state: 'hidden' })
    assert.equal(await toggle.isDisabled(), false)
    assert.equal(await toggle.isChecked(), true, 'the copy opens in Edit mode')
    assert.equal(await nameInput.inputValue(), 'Bobs väder')
    assert.equal(await maps.locator('.wm-viewport [data-node]').count(), 2)
    assert.deepEqual((await ownNames()).map(m => m[0]), ['Mina ord'], 'not stored before Save map')
    await shot('copied-draft')
    await save()
    const saved = await ownNames()
    assert.deepEqual(saved.map(m => m[0]).sort(), ['Bobs väder', 'Mina ord'])
    assert.ok(saved.every(m => !m[1].startsWith('other:') && m[1] !== 'bob-map'), 'the copy has its own id')
    assert.deepEqual(errors, [])
    assert.ok(requested.some(p => p === BOB + 'word-maps.json') && requested.some(p => p === BOB + PART))
    console.log(`${label}: their maps are listed, read only, found by search, and can be copied`)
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
