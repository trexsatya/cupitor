// Run with: node tests/browser/language-dialogs.cjs
// Install a browser with `npx playwright install chromium`, or set
// PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. Optional: SCREENSHOT_DIR.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../..', process.env.CUPITOR_TEST_ASSETS || 'public')
const index = [
  { link: 'testVideo01', name: 'Ljudbok Klubb || HARRY POTTER och FÅNGEN FRÅN AZKABAN || testVideo01', source: 'YouTube' },
  { link: 'testVideo02', name: 'Anders på landet || Höns i trädgård || testVideo02', source: 'youtube' },
  { link: 'testVideo03', name: 'Ljudbok Klubb||ROBINSON CRUSOE||testVideo03', source: 'YOUTUBE' }
]
const cue = '1\n00:00:01,000 --> 00:00:03,000\nEn färgsprakande kväll. Han är en översittare.\n\n2\n00:00:03,000 --> 00:00:05,000\nDet börjar hagla.\n\n3\n00:00:05,000 --> 00:00:07,000\nEn stor väljarkår.\n\n4\n00:00:07,000 --> 00:00:09,000\nJag hörde översittarens röst. Det haglade.\n\n5\n00:00:09,000 --> 00:00:11,000\nCyklarnas färg. Han uppskattar måleriet. Jag har sovit. Allt går an.\n'

async function serveFixtures(route) {
  const url = new URL(route.request().url())
  // The app is served from 127.0.0.1:3000, or from localhost:3000 for tests
  // of the code that runs only on localhost.
  if (url.hostname === '127.0.0.1' || url.host === 'localhost:3000') {
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname))
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
      return route.fulfill({ status: 404, body: '' })
    }
    const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
      '.json': 'application/json', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2' }
    return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' })
  }
  const file = decodeURIComponent(url.pathname)
  if (file.endsWith('/vocabulary-catalog/index.json')) return route.fulfill({status:404, body:''})
  let body = '{}'
  let contentType = 'application/json'
  if (file.endsWith('/srts/index.json')) body = JSON.stringify(index)
  else if (file.endsWith('/vocabulary.txt')) {
    body = '#Color\n(colorful)|färgsprakande|\n(stain)|färg|\n#Sound\n(crackle)|spraka|sprakande|\n#Conduct\n(bully)|översittare|\n(bullying)|översitteri|\n(spelling neighbor)|översittaraktig|\n(spelling neighbor)|översittarfasoner|\n#Language\n(translate)|översätta|\n#Weather\n(hail verb)|hagla|\n(hail)|hagel(sl-pl)|hagelskur|hagelskurar|hagelkorn(sl-pl)\n(pastures)|hagar|\n#People\n(choose)|välja|\n(corps)|kår|kårar|\n(year)|år|\n#Objects\n(bicycle)|cykel|\n(painter)|målare|\n(sleep)|sova|\n#Phrases\n(acceptable)|<*gå an|\n#Common-word noise\n(noise only)|se till|\n(noise only)|till!|\n(noise only)|för|\n(noise only)|för sig|\n#Manufacturing\n(manufacture)|tillverka|tillverkning|\n#Expansions\nsova=sova,sover,sov,sovit\ngå=gå,går,gick,gått\n'
    contentType = 'text/plain'
  } else if (file.endsWith('.srt')) {
    body = cue
    contentType = 'text/plain'
  } else if (file.endsWith('/categorisation.txt')) {
    body = ''
    contentType = 'text/plain'
  } else if (file.endsWith('/users.json')) body = '[]'
  else if (url.hostname === 'api.github.com') return route.fulfill({ status: 404, body: '{}' })
  else if (['script', 'stylesheet'].includes(route.request().resourceType())) {
    body = ''
    contentType = route.request().resourceType() === 'script' ? 'application/javascript' : 'text/css'
  }
  return route.fulfill({ body, contentType })
}

// The "✨ AI" menus: picking an item opens its menu first when it is closed.
async function chooseAi(page, menu, item) {
  const target = page.locator(item)
  if (!await target.isVisible()) await page.locator(menu).click()
  await target.click()
}

// Opens the menu, checks it is accessible and easy to press, and closes it with Escape.
async function checkAiMenu(page, menu, item, { title, description }) {
  const button = page.locator(menu)
  assert.equal(await button.getAttribute('aria-haspopup'), 'menu')
  assert.equal(await button.getAttribute('aria-expanded'), 'false')
  assert.match(await button.innerText(), /^✨\s*AI$/)
  await button.click()
  assert.equal(await button.getAttribute('aria-expanded'), 'true')
  const entry = page.locator(item)
  assert.equal(await entry.getAttribute('role'), 'menuitem')
  assert.equal(await entry.locator('.ai-menu-title').innerText(), title)
  assert.equal(await entry.locator('.ai-menu-desc').innerText(), description)
  const box = await entry.boundingBox()
  assert(box.height >= 44, 'menu items are at least 44px tall: ' + box.height)
  const list = await page.locator(menu + 'List').boundingBox()
  const width = page.viewportSize().width
  assert(list.x >= 0 && list.x + list.width <= width, 'the menu fits on screen: ' + JSON.stringify(list))
  return async () => {
    await page.keyboard.press('Escape')
    assert.equal(await button.getAttribute('aria-expanded'), 'false')
  }
}

async function revealSearchTool(page, selector) {
  const control = page.locator(selector)
  const tools = page.locator('#mobileSearchTools')
  const inMobileTools = await control.evaluate(el => !!el.closest('#mobileSearchTools'))
  if (inMobileTools) {
    if (!await tools.isVisible()) {
      await page.getByRole('button', { name: 'Tools', exact: true }).click()
    }
  } else if (await control.evaluate(el => !!el.closest('#searchVocabularyMenu')) && !await control.isVisible()) {
    await page.locator('#searchVocabularyByPrefixBtn').click()
  }
  return {control, inMobileTools}
}

async function clickSearchTool(page, selector) {
  const {control} = await revealSearchTool(page, selector)
  await control.click()
}

async function setSearchSource(page, selector, enabled) {
  const control = page.locator(selector)
  const dropdown = page.locator('.search-sources-dropdown')
  const openForChange = await control.evaluate(el => !!el.closest('#mobileSearchSources')) &&
    await dropdown.getAttribute('open') === null
  if (openForChange) await dropdown.locator('summary').click()
  await control.setChecked(enabled)
  if (openForChange) await dropdown.locator('summary').click()
}

async function selectKnownLanguage(page, language) {
  const {control, inMobileTools} = await revealSearchTool(page, '#vocabularyLookupLanguage')
  await control.selectOption(language)
  if (inMobileTools) await page.getByRole('button', { name: 'Close tools', exact: true }).click()
  else if (await control.evaluate(el => !!el.closest('#searchVocabularyMenu'))) {
    await page.locator('#searchVocabularyByPrefixBtn').click()
  }
}

async function clickSubtitleInfo(page, link, click) {
  await page.locator('#searchLoadingOverlay').waitFor({ state: 'hidden' })
  const info = page.locator(`#result .play-btn-container[data-url="${link}"] .media-info`).first()
  const group = info.locator('xpath=ancestor::div[@class="subtitle-result-group"][1]')
  const heading = group.locator('.subtitle-result-toggle')
  if (await heading.getAttribute('aria-expanded') === 'false') await click(heading)
  await click(info)
}

async function checkDialogs(browser, mobile) {
  const page = await browser.newPage({ viewport: mobile ? { width: 430, height: 900 } : { width: 1280, height: 900 },
    isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(10000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  const click = selector => mobile ? page.locator(selector).tap() : page.locator(selector).click()
  const openSearchSettings = async () => {
    await clickSearchTool(page, '#toggleSettingsPanelBtn')
    if (mobile) await page.locator('.settings-section-picker select').selectOption('search')
    else await click('[data-settings-section="search"]')
  }
  const isOpen = id => page.evaluate(id => $('#' + id).dialog('isOpen'), id)
  const revealVocabularyMatch = async expected => {
    const row = page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: expected })
    await row.waitFor({ state: 'attached' })
    const group = row.locator('xpath=ancestor::*[@data-vocab-group-kind="compound"]')
    if (await group.count()) {
      const heading = group.locator(':scope > .prefix-group-header')
      if (!(await heading.evaluate(el => el.classList.contains('is-open')))) {
        if (mobile) await heading.tap(); else await heading.click()
      }
    }
    await row.waitFor({ state: 'visible' })
    return row
  }
  const screenshot = async name => {
    if (!mobile || !process.env.SCREENSHOT_DIR) return
    fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, name + '.png') })
  }
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window.srts?.length === 3)
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => { await Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]) })
    // Related vocabulary must survive both the ordinary finder and the
    // automatic prefix pass, even when subtitles already match the exact
    // typed word (so subtitle stem fallback never runs).
    for (const autoPrefix of [false, true]) {
      await openSearchSettings()
      if (await page.locator('#toggleAutoPrefixSearchCheckbox').isChecked() !== autoPrefix) {
        await click('#settingsPanel label[for="toggleAutoPrefixSearchCheckbox"] .slider')
      }
      await page.locator('#numberOfPrefixFindings').fill('1')
      await page.locator('#numberOfPrefixFindings').press('Tab')
      await page.locator('#settingsPanel').locator('..').locator('.ui-dialog-titlebar-close').click()
      for (const [query, expected] of [['översittare', 'översitteri'], ['översittarens', 'översitteri'], ['hagla', 'hagel'], ['haglade', 'hagel'], ['väljarkår', '(corps)'], ['cyklarnas', 'cykel'], ['måleriet', 'målare'], ['sovit', 'sova'], ['går an', '(acceptable)'], ['färgsprakande', '(crackle)']]) {
        await page.locator('#searchText').fill(autoPrefix ? query : query.toUpperCase())
        await page.locator('#searchText').press('Tab')
        await page.waitForFunction(({ expected, query }) => {
          const headers = [...document.querySelectorAll('#vocabularyResult .similar-segment-header')]
          return headers.some(h => h.textContent.includes(expected)) &&
            Object.keys(window._lastWordToItemsMap || {}).includes(query) &&
            !document.querySelector('#result').textContent.includes('Loading…')
        }, { expected, query })
        const row = await revealVocabularyMatch(expected)
        assert.equal(await row.count(), 1)
        for (const unrelated of ['översätta', 'hagar', '(year)']) {
          assert.equal(await page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: unrelated }).count(), 0,
            query + ' must not include ' + unrelated + ' (autoPrefix=' + autoPrefix + ')')
        }
        assert.equal(await page.evaluate(() => window._librarySearchText), query, 'vocabulary matching must not broaden the clean search query')
        assert((await page.evaluate(() => Object.values(window._lastWordToItemsMap || {}).flat().length)) > 0)
        assert.equal(await row.isVisible(), true, 'valid matches remain visible even with the prefix limit set to one')
        assert.equal(await row.locator('xpath=ancestor::*[@data-vocab-group-kind="prefix"]').count(), 0,
          'known related words must not enter capped prefix-suggestion groups')
        if (query === 'översittare') {
          assert.equal(await page.locator('#vocabularyResult [data-vocab-match-kind=exact]').count(), 1)
          assert.equal(await page.locator('#vocabularyResult [data-vocab-match-kind=family]').count(), 1)
          if (autoPrefix) assert(await page.locator('#showDiffPrefixesBtn').textContent().then(t => t.includes('+1 more')))
        }
        if (autoPrefix && query === 'väljarkår') await screenshot('cupitor-vocabulary-general-matching')
      }
    }
    // History and manual prefix searches use the same retained findings.
    await click('#prevSearchBtn')
    await page.waitForFunction(() => window._librarySearchText === 'går an' && !document.querySelector('#result').textContent.includes('Loading…'))
    await page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: '(acceptable)' }).waitFor({ state: 'visible' })
    await click('#nextSearchBtn')
    await page.waitForFunction(() => window._librarySearchText === 'färgsprakande' && !document.querySelector('#result').textContent.includes('Loading…'))
    await clickSearchTool(page, '#searchVocabularyMenu [data-mode=prefix]')
    await revealVocabularyMatch('(crackle)')
    assert.equal(await page.evaluate(() => window._librarySearchText), 'färgsprakande')
    // Common words cannot be the sole match, including alternatives,
    // punctuation and prefix suggestions. Complete expressions still work.
    for (const autoPrefix of [false, true]) {
      await openSearchSettings()
      if (await page.locator('#toggleAutoPrefixSearchCheckbox').isChecked() !== autoPrefix) {
        await click('#settingsPanel label[for="toggleAutoPrefixSearchCheckbox"] .slider')
      }
      await page.locator('#settingsPanel').locator('..').locator('.ui-dialog-titlebar-close').click()
      for (const query of ['tillverkning', 'till|tillverkning', 'för|tillverkning']) {
        await page.evaluate(query => window.renderVocabularyFindings(query), query)
        const headers = page.locator('#vocabularyResult .similar-segment-header')
        assert.equal(await headers.count(), 1)
        assert.match(await headers.innerText(), /manufacture/)
      }
      await page.evaluate(() => window.renderVocabularyFindings('till!|för'))
      assert.equal(await page.locator('#vocabularyResult .vocabulary-segment').count(), 0)
      await page.evaluate(() => window.renderVocabularyFindings('se till'))
      const expression = page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: 'se till' })
      await expression.waitFor({ state: 'visible' })
      assert.equal(await expression.count(), 1)
    }
    // Same-size edits must invalidate the compiled vocabulary index.
    await page.evaluate(() => { window.vocabulary.CacheCheck = ['(cache)|gammal|']; window.renderVocabularyFindings('gamla') })
    assert(await page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: 'gammal' }).count())
    await page.evaluate(() => { window.vocabulary.CacheCheck[0] = '(cache)|cykel|'; window.renderVocabularyFindings('gamla') })
    assert.equal(await page.locator('#vocabularyResult .similar-segment-header').filter({ hasText: 'gammal' }).count(), 0)
    await page.evaluate(() => window.renderVocabularyFindings(window.searchText))
    assert.equal(await page.locator('#settingsPanel #searchChannelsBtn').count(), 1)
    assert.equal(await page.locator('#searchChannelsBtn:visible').count(), 0)
    await page.locator('#searchText').fill('färgsprakande')
    await page.locator('#searchText').press('Tab')
    await page.waitForFunction(() => window._lastWordToItemsMap && !document.querySelector('#result').textContent.includes('Loading…'))
    await openSearchSettings()
    await page.locator('#settingsPanel').waitFor({ state: 'visible' })
    await page.locator('#numberOfFindingsToShow').fill('2')
    await page.locator('#numberOfFindingsToShow').press('Tab')
    assert.equal(await isOpen('settingsPanel'), true)
    await page.locator('#settingsPanel').locator('..').focus()
    await screenshot('cupitor-settings-search-channels')
    await click('#searchChannelsBtn')
    await page.locator('#searchChannelsDialog').waitFor({ state: 'visible' })
    assert.equal(await isOpen('settingsPanel'), false, 'the channel picker replaces Settings')
    assert.deepEqual(await page.locator('#searchChannelsDialog label').allTextContents(), [' Anders på landet', ' Ljudbok Klubb'])
    await page.locator('#searchChannelsDialog input[type=search]').fill('Ljudbok')
    assert.equal(await page.locator('#searchChannelsDialog label:visible').count(), 1)
    await page.locator('#searchChannelsDialog input[value="Ljudbok Klubb"]').check()
    await screenshot('cupitor-channel-names')
    await page.getByRole('button', { name: 'Apply', exact: true }).click()
    await page.waitForFunction(() => {
      const urls = Object.values(window._lastWordToItemsMap || {}).flat().map(item => item.url)
      return urls.includes('testVideo01') && urls.includes('testVideo03') && urls.every(url => url === 'testVideo01' || url === 'testVideo03')
    })
    await openSearchSettings()
    assert.match(await page.locator('#searchChannelsBtn').innerText(), /1 selected/)
    await click('#searchChannelsBtn')
    assert.equal(await page.locator('#searchChannelsDialog input[value="Ljudbok Klubb"]').isChecked(), true)
    await page.locator('#searchChannelsDialog input[value="Ljudbok Klubb"]').uncheck()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.deepEqual(await page.evaluate(() => window._appSettings.searchChannels), ['Ljudbok Klubb'])

    // A newly added dialog must survive its opening click without an ID exception,
    // outside taps, and a handler that removes its own clicked element.
    await page.evaluate(() => {
      $('<button id="fixtureOpen" style="position:fixed;bottom:10px;right:10px;z-index:100010">Open test dialog</button>')
        .appendTo('body').on('click', () => {
          if (!$('#fixtureDialog').length) {
            $('<div id="fixtureDialog"><input aria-label="Draft"><button id="fixtureReplace">Refresh row</button></div>')
              .appendTo('body').on('click', '#fixtureReplace', e => $(e.target).replaceWith('<span>Updated row</span>'))
              .dialog({ title: 'New dialog' })
          } else $('#fixtureDialog').dialog('open')
        })
      $('<button id="fixtureOutside" style="position:fixed;bottom:10px;left:10px;z-index:100010">Outside</button>').appendTo('body')
    })
    await click('#fixtureOpen')
    assert.equal(await isOpen('fixtureDialog'), true, 'opening click must not close a new dialog')
    await page.locator('#fixtureDialog input').fill('Keep this draft')
    await click('#fixtureOutside')
    assert.equal(await isOpen('fixtureDialog'), true, 'outside click must not discard a dialog')
    assert.equal(await page.locator('#fixtureDialog input').inputValue(), 'Keep this draft')
    await click('#fixtureReplace')
    assert.equal(await isOpen('fixtureDialog'), true, 'a detached click target must not close the dialog')
    await page.locator('#fixtureDialog input').press('Escape')
    assert.equal(await isOpen('fixtureDialog'), false)
    await click('#fixtureOpen')
    await page.locator('#fixtureDialog').locator('..').locator('.ui-dialog-titlebar-close').click()
    assert.equal(await isOpen('fixtureDialog'), false)

    // Small popovers still close outside, but an inside click uses the current
    // event target instead of the old document-ready event.
    await page.evaluate(() => {
      if (!$('#subtitleWordPopover').length) $('<div id="subtitleWordPopover"></div>').appendTo('body')
      $('#subtitleWordPopover').removeAttr('hidden').html('<button id="fixturePopoverInside">Inside</button>')
        .css({ position: 'fixed', top: '100px', left: '20px' })
    })
    await click('#fixturePopoverInside')
    assert.equal(await page.locator('#subtitleWordPopover').getAttribute('hidden'), null)
    await click('#fixtureOutside')
    assert.notEqual(await page.locator('#subtitleWordPopover').getAttribute('hidden'), null)
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._appSettings?.searchChannels?.[0] === 'Ljudbok Klubb')
    await checkCountdown(page, mobile)
    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Mobile touch' : 'Desktop'}: dialog opening, Settings handoff, filtering, cancel, persistence, dismissal and popovers passed`)
  } finally {
    await page.close()
  }
}

async function checkCountdown(page, mobile) {
  await page.clock.install()
  const toggle = page.getByRole('button', { name: 'Timer', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Timer', exact: true })
  const openTimer = async () => {
    if (mobile) {
      await page.locator('#mobileSearchToolsBtn').tap()
      await toggle.tap()
    } else await toggle.click()
    await dialog.waitFor()
  }
  await openTimer()
  const minutes = dialog.getByRole('spinbutton', { name: 'Minutes' })
  const seconds = dialog.getByRole('spinbutton', { name: 'Seconds' })
  await dialog.getByRole('button', { name: '5 min', exact: true }).click()
  assert.equal(await minutes.inputValue(), '5')
  await minutes.fill('0')
  await seconds.fill('20')
  await dialog.getByRole('button', { name: 'Start', exact: true }).click()
  await dialog.getByRole('button', { name: 'Pause', exact: true }).click()
  const paused = await dialog.locator('#cupTimerReadout').textContent()
  await page.clock.fastForward(30000)
  assert.equal(await dialog.locator('#cupTimerReadout').textContent(), paused)
  await dialog.getByRole('button', { name: 'Resume', exact: true }).click()
  await dialog.getByRole('button', { name: 'Close timer' }).click()
  await page.reload({ waitUntil: 'networkidle' })
  await openTimer()
  await dialog.getByRole('button', { name: 'Pause', exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Close timer' }).click()
  await page.clock.fastForward(21000)
  await page.locator('#cupTimerAlert').waitFor({ state: 'visible' })
  assert.equal(await page.locator('#cupTimerAlertText').textContent(), 'Time’s up')
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
  await openTimer()
  await dialog.getByRole('button', { name: 'Reset', exact: true }).click()
  assert.equal(await seconds.inputValue(), '20')
  await dialog.getByRole('button', { name: 'Close timer' }).click()
}

async function checkVocabInsertPositions(browser, mobile) {
  const width = mobile ? 320 : 1280
  const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: mobile, hasTouch: mobile })
  const ref = '(colorful)|färgsprakande|'
  const otherRef = '(stain)|färg|'
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => {
    localStorage.setItem('cupitor:account', JSON.stringify({
      login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null,
    }))
  })
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.locator('#addToVocabBtn').waitFor({ state: 'attached' })
    await page.waitForFunction(() => !document.querySelector('#addToVocabBtn').disabled)
    if (mobile) await page.evaluate(() => window.openAddToVocabDialog())
    else await page.locator('#headerAddToVocabBtn').click()
    const dialog = page.locator('#addToVocabularyDialog')
    const choices = dialog.getByRole('group', { name: 'Insert (choose one)', exact: true })
    const textarea = dialog.locator('#vocabularySegmentTextarea')
    const choose = async name => {
      const label = choices.locator('label').filter({ hasText: name })
      if (mobile) await label.tap()
      else await label.click()
      assert.equal(await choices.getByRole('checkbox', { checked: true }).count(), 1)
      assert(await choices.getByRole('checkbox', { name }).isChecked())
    }
    const selectRef = line => dialog.locator('#addToVocabularyDialogSelect').evaluate((el, word) => {
      const option = [...el.options].find(o => !o.disabled && o.value && JSON.parse(o.value).o === word)
      $(el).val(option.value).trigger('change')
    }, line)
    const stage = async (text, expected) => {
      await textarea.fill(text)
      await dialog.locator('#addVocabAddAnotherBtn').click()
      assert.deepEqual(await page.evaluate(() => window.vocabulary.Color), expected)
      await page.waitForFunction(() => !document.querySelector('#addVocabAddAnotherBtn').disabled)
    }
    await choices.waitFor()
    const initialId = await page.evaluate(line => {
      const raw = window._vocabularyBaselineText.split('\n').find(raw => raw.startsWith(line + '\t[entry:'))
      return raw?.match(/\[entry:([^\]]+)\]$/)?.[1]
    }, otherRef)
    assert(initialId, 'legacy vocabulary has a stable identity before an edit')
    assert.equal(await choices.getByRole('checkbox').count(), 3)
    assert(await choices.getByRole('checkbox', { name: 'Below' }).isChecked())
    const bounds = await choices.locator('label').evaluateAll(labels => labels.map(label => {
      const { left, right, height } = label.getBoundingClientRect()
      return { left, right, height }
    }))
    assert(bounds.every(({ left, right, height }) => left >= 0 && right <= width && height >= 44))

    await selectRef(ref)
    await choose('Inline')
    assert.equal(await textarea.inputValue(), ref)
    await selectRef(otherRef)
    assert.equal(await textarea.inputValue(), otherRef)
    await choose('Above')
    assert.equal(await textarea.inputValue(), '')
    await textarea.fill('(shade)|nyans|')
    await choose('Below')
    await choose('Below')
    assert.equal(await textarea.inputValue(), '(shade)|nyans|')
    const shade = '(shade)|nyans|'
    const hue = '(hue)|kulör|'
    await stage(shade, [ref, otherRef, shade])
    const pending = dialog.locator('#vocabPendingHint')
    assert.equal(await pending.innerText(), 'Unsaved changes · 1 new entry')
    const actions = await dialog.locator('.vocab-dialog-actions button').evaluateAll(buttons =>
      buttons.map(button => {
        const { top, bottom, left, right, height } = button.getBoundingClientRect()
        return { top, bottom, left, right, height }
      }))
    const status = await pending.boundingBox()
    assert(actions.every(({ top, bottom, left, right, height }) =>
      top === actions[0].top && bottom < status.y && left >= 0 && right <= width && height >= 44),
      JSON.stringify({ actions, status, width }))
    const categoryPicker = dialog.locator('#vocabNewCategory + .select2-container')
    const category = await categoryPicker.boundingBox()
    const editor = await textarea.boundingBox()
    assert.equal(category.width, editor.width)
    // The formatting buttons sit right above the text box, nothing between.
    const tools = await dialog.getByRole('group', { name: 'Insert formatting' }).boundingBox()
    const ai = await dialog.getByRole('group', { name: 'Ask AI' }).boundingBox()
    if (process.env.SCREENSHOT_DIR) {
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await dialog.locator('..').screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `add-to-vocab-${width}.png`) })
    }
    assert(tools.y + tools.height <= editor.y && editor.y - (tools.y + tools.height) <= 12 &&
      ai.y + ai.height <= editor.y && ai.y <= tools.y, JSON.stringify({ tools, ai, editor }))
    if (mobile && process.env.SCREENSHOT_DIR) {
      fs.mkdirSync(process.env.SCREENSHOT_DIR, { recursive: true })
      await dialog.locator('..').screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'add-to-vocab-mobile.png') })
    }
    await selectRef(otherRef)
    await choose('Above')
    await stage(hue, [ref, hue, otherRef, shade])
    await selectRef(otherRef)
    await choose('Inline')
    const edited = '(stain)|färg|fläck|'
    await stage(edited, [ref, hue, edited, shade])
    const pendingIdentity = await page.evaluate(line => {
      const values = window.cupitorUserData.exportData().values
      const key = Object.keys(values).find(key => key.startsWith('cupitor:pendingVocab'))
      return JSON.parse(values[key]).entries.find(entry => entry.line === line)?.id
    }, edited)
    assert.equal(pendingIdentity, initialId, 'editing forms retains the entry ID in the durable pending buffer')

    const openCategoryPicker = async term => {
      const select = categoryPicker.getByRole('combobox', { name: /Or add to a category/ })
      if (mobile) await select.tap()
      else await select.click()
      const search = page.locator('.select2-container--open .select2-search__field')
      await search.fill(term)
      return search
    }
    await openCategoryPicker('Color')
    await page.getByRole('option', { name: 'Color', exact: true }).click()
    const tone = '(tone)|ton|'
    await stage(tone, [ref, hue, edited, shade, tone])

    const search = await openCategoryPicker('Travel phrases')
    const create = page.getByRole('option', { name: 'Create “Travel phrases”', exact: true })
    if (mobile) await create.tap()
    else {
      await create.waitFor()
      await search.press('Enter')
    }
    assert.equal(await page.evaluate(() => Object.hasOwn(window.vocabulary, 'Travel phrases')), false)
    const trip = '(trip)|resa|'
    await stage(trip, [ref, hue, edited, shade, tone])
    assert.deepEqual(await page.evaluate(() => window.vocabulary['Travel phrases']), [trip])
    assert.equal(await dialog.locator('#vocabNewCategory').inputValue(), 'Travel phrases')
    await openCategoryPicker('Travel phrases')
    await page.getByRole('option', { name: 'Travel phrases', exact: true }).click()
    await categoryPicker.locator('.select2-selection__clear').click()
    assert.equal(await dialog.locator('#vocabNewCategory').inputValue(), '')
    await selectRef(tone)
    await choose('Below')
    const tint = '(tint)|toning|'
    await stage(tint, [ref, hue, edited, shade, tone, tint])
    await page.evaluate(async () => { window.dontConfirmOnRefresh = true; await window.cupitorUserData.flush() })
    await page.reload({ waitUntil: 'networkidle' })
    await page.evaluate(async () => { await window._vocabularyReadyPromise })
    const restored = await page.evaluate(line => {
      const values = window.cupitorUserData.exportData().values
      const key = Object.keys(values).find(key => key.startsWith('cupitor:pendingVocab'))
      return { lines: window.vocabulary.Color, id: JSON.parse(values[key]).entries.find(entry => entry.line === line)?.id }
    }, edited)
    assert.deepEqual(restored.lines, [ref, hue, edited, shade, tone, tint])
    assert.equal(restored.id, initialId, 'reopening unsaved edits retains identity')
    console.log(`${mobile ? '320px touch' : 'Desktop'}: vocabulary insertion, categories, persistent identities and pending replay passed`)
  } finally {
    await page.close()
  }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    await checkVocabInsertPositions(browser, false)
    await checkVocabInsertPositions(browser, true)
    await checkDialogs(browser, false)
    await checkDialogs(browser, true)
    await require('./practice-controls.cjs').checkPracticeControls(browser)
    await require('./player-replay.cjs').checkPlayerReplay(browser)
    await require('./view-switching.cjs').checkViewSwitching(browser)
    await require('./study-controls.cjs').checkStudyControls(browser)
    await require('./study-chrome.cjs').checkStudyChrome(browser)
    await require('./unavailable-videos.cjs').checkUnavailableVideos(browser)
    await require('./player-seek.cjs').checkPlayerSeek(browser)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exitCode = 1 })

module.exports = { chooseAi, checkAiMenu, serveFixtures, checkVocabInsertPositions, clickSearchTool, clickSubtitleInfo, selectKnownLanguage, setSearchSource }
