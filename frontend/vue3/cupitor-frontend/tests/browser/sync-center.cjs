// The Sync button and its dialog, at desktop and phone widths: the button
// counts the kinds waiting, the dialog lists them, Discard asks first and
// empties a kind, Sync all goes on when one kind fails, and the reminder's
// Review and sync opens the dialog. When it opens it asks GitHub (faked here)
// what is newer, shows that per kind, and Get latest brings it in.
// Run with: node tests/browser/sync-center.cjs (optional: SCREENSHOT_DIR)
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')
const shots = process.env.SCREENSHOT_DIR || 'test-results'
const DAY = 24 * 60 * 60 * 1000
const EDITS = { 'db/language/swedish/srts/none.sv.srt': { 1: { newText: 'hej', ts: Date.now() }, 2: { newText: 'då', ts: Date.now() } } }
const CAPTURES = [{ id: 'c1', capturedAt: Date.now(), detail: {} }, { id: 'c2', capturedAt: Date.now(), detail: {} }]

async function open(browser, width) {
  const mobile = width < 700
  const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: mobile, hasTouch: mobile })
  const errors = [], confirms = []
  page.setDefaultTimeout(10000)
  page.setDefaultNavigationTimeout(30000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => { confirms.push(dialog.message()); dialog.accept() })
  await page.route('**/*', serveFixtures)
  await page.route('**/cupitor-users/main/config.json', route =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ syncReminderDays: 10 }) }))
  await page.addInitScript(() => {
    window.dontConfirmOnRefresh = true
    localStorage.setItem('cupitor:account', JSON.stringify({ login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null }))
  })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  return { page, mobile, errors, confirms }
}

async function verify(browser, width) {
  const { page, mobile, errors, confirms } = await open(browser, width)
  const button = page.locator('#syncCenterBtn')
  const dialog = page.locator('#syncCenterDialog')
  const row = kind => dialog.locator(`.sync-center-row[data-kind="${kind}"]`)
  const status = kind => row(kind).locator('.sync-center-status')
  const shot = name => {
    fs.mkdirSync(shots, { recursive: true })
    return page.screenshot({ path: path.join(shots, `sync-center-${name}-${width}.png`) })
  }
  const showButton = async () => {
    if (mobile && !await button.isVisible()) await page.locator('#mobileSearchToolsBtn').click()
    await button.waitFor()
  }
  const openDialog = async () => { await showButton(); await button.click(); await dialog.waitFor() }
  const closeDialog = async () => { await dialog.getByRole('button', { name: 'Close' }).click(); await dialog.waitFor({ state: 'detached' }) }
  const seed = (name, value) => page.evaluate(async ([name, value]) => {
    const { scopedKey } = await import('/language/account-state.js')
    window.cupitorUserData.setItem(scopedKey(name), JSON.stringify(value))
    await window.cupitorUserData.flush()
  }, [name, value])

  // The fixture has no playlists on GitHub, so its starting playlist counts as a change.
  // Taking it as the saved copy leaves nothing waiting.
  await page.evaluate(() => {
    window._recordingsSyncBaseline.value = JSON.parse(window.cupitorUserData.getItem('cupitor:recordings'))
    window._recordingsDirty = false
    window._unsentChanges.update('playlists', false)
  })
  // GitHub's files, as the API serves them: undefined is a file that is not there.
  const github = { vocabulary: await page.evaluate(() => window._vocabularyRemoteText), wordMaps: undefined }
  await page.route('**/api.github.com/repos/**/git/ref/heads/**', route =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ object: { sha: 'abc' } }) }))
  // While `held` is set, GitHub's answers wait for it, so the checks stay running.
  let held = null
  await page.route('**/api.github.com/repos/**/contents/**', async route => {
    if (held) await held
    const file = new URL(route.request().url()).pathname
    const text = file.endsWith('/vocabulary.txt') ? github.vocabulary : file.endsWith('/word-maps.json') ? github.wordMaps : undefined
    if (text === undefined) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'Not Found' }) })
    // Word maps are read as the raw file, vocabulary as the API's JSON.
    if (/raw/.test(route.request().headers().accept || '')) return route.fulfill({ contentType: 'text/plain', body: text })
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), sha: 'abc', size: text.length }) })
  })
  // Given no GitHub token and nothing waiting, then the button is hidden, and
  // the dialog, opened anyway, does not ask GitHub.
  assert.equal(await button.evaluate(el => el.hidden), true)
  assert.equal(await button.isVisible(), false)
  const apiReads = []
  page.on('request', request => { if (/api\.github\.com\/repos\/.*\/contents\//.test(request.url())) apiReads.push(request.url()) })
  await button.evaluate(el => el.click())
  await dialog.waitFor()
  await page.waitForTimeout(500)
  assert.deepEqual(apiReads, [])
  assert.equal(await dialog.locator('.sync-center-check:not([hidden])').count(), 0)
  await closeDialog()
  // When the user signs in, then the button shows.
  await page.evaluate(() => {
    window.GitHubUtils.setGHToken('test-token')
    window.dispatchEvent(new CustomEvent('cupitor:account-changed'))
  })
  assert.equal(await button.evaluate(el => el.hidden), false)

  // Given nothing waits, then the button says Sync, sits in Tools on a phone,
  // and the dialog says everything is synced.
  await showButton()
  assert.equal(await button.innerText(), 'Sync')
  if (mobile) assert.equal(await button.evaluate(el => el.parentElement.id), 'mobileStudyActions')
  assert.equal(await page.locator('#syncVocabularyBtn, #discardVocabularyBtn').count(), 0)
  await openDialog()
  assert.equal(await dialog.locator('h2').innerText(), 'Sync changes')
  assert.equal(await dialog.locator('.sync-center-empty').isVisible(), true)
  assert.equal(await dialog.locator('.sync-center-row').count(), 0)
  // When GitHub has nothing newer, then the check line says so and no row is added.
  await dialog.locator('.sync-center-check').filter({ hasText: 'Nothing newer on GitHub.' }).waitFor()
  assert.equal(await dialog.locator('.sync-center-latest').count(), 0)
  await closeDialog()

  // Given GitHub has word maps this device lacks and a changed vocabulary file,
  // when the dialog opens, then both rows say Newer on GitHub while the checks run
  // and when they are done.
  github.vocabulary += '#Extra\n(new)|ny|\n'
  github.wordMaps = await page.evaluate(async () => {
    const { emptyMap } = await import('/language/word-map-model.js')
    return JSON.stringify({ version: 1, maps: [{ ...emptyMap('Fruit'), id: 'map-fruit' }] })
  })
  let release
  held = new Promise(resolve => { release = resolve })
  await showButton()
  await button.click()
  await dialog.waitFor()
  await dialog.locator('.sync-center-check').filter({ hasText: 'Checking GitHub for newer changes…' }).waitFor()
  held = null
  release()
  await row('wordMaps').locator('.sync-center-remote').filter({ hasText: 'Newer on GitHub: 1 new: Fruit' }).waitFor()
  await row('vocabulary').locator('.sync-center-remote').filter({ hasText: /^Newer on GitHub$/ }).waitFor()
  assert.equal(await dialog.locator('.sync-center-check').isVisible(), false)
  assert.equal(await dialog.locator('.sync-center-empty').isVisible(), false)
  assert.equal(await row('playlists').count(), 0)
  assert.equal(await row('vocabulary').locator('.sync-center-latest').isEnabled(), true)
  await shot('newer')
  // When Get latest runs for the word maps, then they are adopted and the row reads Up to date.
  await row('wordMaps').locator('.sync-center-latest').click()
  await status('wordMaps').filter({ hasText: 'Updated from GitHub' }).waitFor()
  await row('wordMaps').locator('.sync-center-remote').filter({ hasText: 'Up to date with GitHub' }).waitFor()
  assert.equal(await row('wordMaps').locator('.sync-center-latest').count(), 0)
  await closeDialog()

  // Given vocabulary changes wait here and GitHub has a newer file, then Get latest
  // is off and says to sync first.
  await page.evaluate(() => { window._vocabHasPendingChanges = true; window._unsentChanges.update('vocabulary', true) })
  await openDialog()
  await row('vocabulary').locator('.sync-center-remote').filter({ hasText: /^Newer on GitHub \(Sync first/ }).waitFor()
  const latest = row('vocabulary').locator('.sync-center-latest')
  assert.equal(await latest.isDisabled(), true)
  assert.match(await latest.getAttribute('title'), /^Sync first/)
  await closeDialog()
  await page.evaluate(() => { window._vocabHasPendingChanges = false; window._unsentChanges.update('vocabulary', false) })
  github.vocabulary = await page.evaluate(() => window._vocabularyRemoteText)

  // Given captured subtitles, subtitle edits and vocabulary changes wait,
  // then the button counts the kinds and the dialog lists each one.
  await seed('cupitor:capturedSubtitles', CAPTURES)
  await seed('cupitor:pendingSrtEdits', EDITS)
  await page.evaluate(() => {
    window._vocabHasPendingChanges = true
    window._vocabDirtyCategories = { Weather: true }
    window._vocabPendingCount = 2
    window.updateCapturedBtn()
    window._updateSrtEditsUi()
    window._unsentChanges.update('vocabulary', true)
  })
  await showButton()
  await page.waitForFunction(() => document.getElementById('syncCenterBtn').textContent === 'Sync (3)')
  await openDialog()
  assert.equal(await dialog.locator('.sync-center-empty').isVisible(), false)
  assert.deepEqual(await dialog.locator('.sync-center-label').allInnerTexts(), ['Vocabulary', 'Captured subtitles', 'Subtitle edits'])
  assert.match(await row('vocabulary').innerText(), /2 changes in Weather/)
  assert.match(await row('captures').innerText(), /2 captured subtitles/)
  assert.match(await row('subtitleEdits').innerText(), /2 edited lines in 1 file/)
  for (const kind of ['vocabulary', 'captures', 'subtitleEdits']) {
    assert.equal(await row(kind).getByRole('button', { name: 'Sync', exact: true }).isEnabled(), true)
    assert.equal(await row(kind).getByRole('button', { name: 'Discard…', exact: true }).isEnabled(), true)
  }
  const box = await dialog.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }))
  assert(box.scroll <= box.width + 1, JSON.stringify(box))
  await shot('dialog')

  // When captured subtitles are discarded, then the person is asked first and
  // the buffer is emptied.
  await row('captures').getByRole('button', { name: 'Discard…', exact: true }).click()
  await status('captures').filter({ hasText: 'Discarded' }).waitFor()
  assert.match(confirms.at(-1), /Discard the captured subtitles changes on this device\? 2 captured subtitles will be deleted\. This can't be undone\./)
  assert.equal(await page.evaluate(() => window.loadCapturedBuffer().length), 0)

  // When subtitle edits are discarded, then they are gone too.
  await row('subtitleEdits').getByRole('button', { name: 'Discard…', exact: true }).click()
  await status('subtitleEdits').filter({ hasText: 'Discarded' }).waitFor()
  assert.match(confirms.at(-1), /2 edited subtitle lines will be lost/)
  assert.equal(await page.evaluate(() => Object.keys(JSON.parse(window.cupitorUserData.exportData().values['cupitor:pendingSrtEdits'] || '{}')).length), 0)
  assert.equal(await row('captures').getByRole('button', { name: 'Discard…', exact: true }).isEnabled(), false)
  await closeDialog()
  await showButton()
  assert.equal(await button.innerText(), 'Sync (1)')

  // Given a kind that cannot be sent and one that can, when Sync all runs,
  // then the failure is shown on its row and the other kind still syncs.
  await seed('cupitor:capturedSubtitles', CAPTURES)
  await seed('cupitor:pendingSrtEdits', EDITS)
  await page.evaluate(() => {
    window._vocabHasPendingChanges = false
    window.GitHubUtils.commitMultipleFiles = async () => ({ committed: true })
    window.updateCapturedBtn()
    window._updateSrtEditsUi()
    window._unsentChanges.update('vocabulary', false)
  })
  await openDialog()
  await dialog.getByRole('button', { name: 'Sync all', exact: true }).click()
  await status('subtitleEdits').filter({ hasText: 'Synced' }).waitFor()
  assert.match(await status('captures').innerText(), /^Could not sync: Some captured subtitles could not be sent/)
  assert.equal(await page.evaluate(() => window.loadCapturedBuffer().length), 2, 'a failed sync keeps the local data')
  assert.equal(await page.evaluate(() => Object.keys(JSON.parse(window.cupitorUserData.exportData().values['cupitor:pendingSrtEdits'] || '{}')).length), 0)
  assert.equal(await row('subtitleEdits').locator('button:disabled').count(), 2, 'the finished row has nothing left to do')
  await shot('sync-all')
  await closeDialog()
  await showButton()
  assert.equal(await button.innerText(), 'Sync (1)')

  // Given a sync is running, then the dialog can be closed and the page used.
  const holdCommits = () => page.evaluate(() => {
    window.GitHubUtils.commitMultipleFiles = () => new Promise((resolve, reject) => {
      window.finishCommit = ok => ok ? resolve({ committed: true }) : reject(new Error('offline'))
    })
  })
  const startEditsSync = async () => {
    await seed('cupitor:pendingSrtEdits', EDITS)
    await page.evaluate(() => window._updateSrtEditsUi())
    await holdCommits()
    await openDialog()
    await row('subtitleEdits').getByRole('button', { name: 'Sync', exact: true }).click()
    await status('subtitleEdits').filter({ hasText: 'Syncing' }).waitFor()
    await page.waitForFunction(() => window.finishCommit)
  }
  const modalCount = () => page.evaluate(() => document.querySelectorAll('dialog#syncCenterDialog:modal').length)
  await startEditsSync()
  await shot('syncing')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await modalCount(), 0, 'the page is usable')
  await showButton()
  assert.equal(await button.innerText(), 'Syncing…')
  await shot('closed-while-syncing')
  // When the button is pressed, then the same run is shown; Esc closes it too.
  await button.click()
  await status('subtitleEdits').filter({ hasText: 'Syncing' }).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  // When it fails while closed, then the next opening says why, once.
  await page.evaluate(() => { window.finishCommit(false); delete window.finishCommit })
  await page.waitForFunction(() => document.getElementById('syncCenterBtn').textContent.startsWith('Sync ('))
  assert.equal(await modalCount(), 0, 'it does not come back by itself')
  await seed('cupitor:capturedSubtitles', [])
  await openDialog()
  assert.match(await status('subtitleEdits').innerText(), /^Could not sync:/)
  assert.equal(await row('captures').count(), 0, 'the rows are current')
  await closeDialog()
  await seed('cupitor:capturedSubtitles', CAPTURES)
  // When it succeeds while closed, then nothing is left behind.
  await startEditsSync()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.evaluate(() => { window.finishCommit(true); delete window.finishCommit })
  await dialog.waitFor({ state: 'detached' })

  // Given a kind that steps the dialog aside was closed, then it stays closed
  // when the step ends. Discard and Get latest still hold the dialog open.
  await page.evaluate(async () => {
    const { openSyncCenterDialog } = await import('/language/sync-center-dialog.js')
    const held = () => new Promise(resolve => { window.finishStep = resolve })
    const adapter = extra => ({ pending: () => true, summary: () => '', sync: held, discard: held, discardWarning: () => '', ...extra })
    window.openFake = () => openSyncCenterDialog({ adapters: {
      vocabulary: adapter(), captures: adapter({ opensOwnDialog: true }),
    } })
    window.openFake()
  })
  await dialog.getByRole('button', { name: 'Sync all', exact: true }).click()
  await page.waitForFunction(() => window.finishStep)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.evaluate(() => { const done = window.finishStep; delete window.finishStep; done() })
  await page.waitForFunction(() => window.finishStep)
  assert.equal(await modalCount(), 0)
  // Opened again during the aside step, it must not cover that step's window;
  // it comes back when the step ends.
  await page.evaluate(() => window.openFake())
  assert.equal(await modalCount(), 0)
  await page.evaluate(() => { const done = window.finishStep; delete window.finishStep; done() })
  await status('captures').filter({ hasText: 'Synced' }).waitFor()
  assert.equal(await modalCount(), 1)
  await closeDialog()
  await page.evaluate(() => window.openFake())
  await row('vocabulary').getByRole('button', { name: 'Discard…', exact: true }).click()
  await page.waitForFunction(() => window.finishStep)
  assert.equal(await dialog.getByRole('button', { name: 'Close' }).isDisabled(), true)
  await page.keyboard.press('Escape')
  assert.equal(await modalCount(), 1, 'discarding keeps it open')
  await page.evaluate(() => { window.finishStep(); delete window.finishStep })
  await status('vocabulary').filter({ hasText: 'Discarded' }).waitFor()
  await closeDialog()

  // Given the practice log is syncing with the dialog closed, when the log is
  // opened and changed, then the change is kept.
  await page.evaluate(() => {
    window.GitHubUtils.getFile = async () => { throw new Error('GitHub API error 404') }
    window.GitHubUtils.putFile = () => new Promise(resolve => { window.finishCommit = resolve })
    window._practiceLogPending = true
    window._unsentChanges.update('practiceLog', true)
  })
  await openDialog()
  await row('practiceLog').getByRole('button', { name: 'Sync', exact: true }).click()
  await page.waitForFunction(() => window.finishCommit)
  await dialog.getByRole('button', { name: 'Close' }).click()
  const storedLog = () => page.evaluate(() => Object.entries(window.cupitorUserData.exportData().values)
    .filter(([key]) => /practice.?log/i.test(key)).map(([, value]) => value).join(''))
  await page.evaluate(async () => {
    await window.openPracticeLogDialog(true)
    window._practiceLog.goals ||= {}
    window._practiceLog.goals.during = { id: 'during', title: 'Added during sync', updatedAt: Date.now(), updates: [] }
    const key = Object.keys(window.cupitorUserData.exportData().values).find(key => /practice.?log/i.test(key))
    window.cupitorUserData.setItem(key, JSON.stringify(window._practiceLog))
  })
  await page.evaluate(() => { window.finishCommit(); delete window.finishCommit })
  await dialog.waitFor({ state: 'detached' })
  assert.match(await storedLog(), /Added during sync/)
  await page.evaluate(() => $('#practiceLogDialog').dialog('close'))

  // Given vocabulary is syncing, when the entry being sent is edited again,
  // then the sync succeeds and so does the next one.
  const editEntry = (from, to) => page.evaluate(async ([from, to]) => {
    const { spliceVocabularyEntries } = await import('/language/vocabulary-entries.js')
    const at = window.vocabulary.Color.indexOf(from)
    if (at < 0) throw new Error('no entry ' + from)
    spliceVocabularyEntries(window.vocabulary, 'Color', at, 1, [to])
    window._vocabDirtyCategories = { Color: true }
    window._vocabHasPendingChanges = true
    window._unsentChanges.update('vocabulary', true)
    // Saving another staged line writes the pending edits to storage.
    document.getElementById('vocabNewCategory').add(new Option('Sound', 'Sound'))
    document.getElementById('vocabNewCategory').value = 'Sound'
    document.getElementById('vocabularySegmentTextarea').value = '(x)|' + to.length + Math.random() + '|'
    window.addToVocab(false)
  }, [from, to])
  await page.evaluate(() => {
    const written = new Map([['vocabulary', window._vocabularyRemoteText]])
    const name = file => file.endsWith('/vocabulary.txt') ? 'vocabulary' : file
    window.GitHubUtils.commitMultipleFiles = async ({ prepareFiles }) => {
      const files = await prepareFiles({ read: async file => written.get(name(file)) ?? null })
      await new Promise(resolve => { window.finishCommit = resolve })
      for (const file of files) written.set(name(file.path), file.getContent(written.get(name(file.path)) ?? null))
      window.sentVocabulary = written.get('vocabulary')
      return { committed: true }
    }
  })
  const vocabularySync = async during => {
    await openDialog()
    await row('vocabulary').getByRole('button', { name: 'Sync', exact: true }).click()
    await page.waitForFunction(() => window.finishCommit)
    await dialog.getByRole('button', { name: 'Close' }).click()
    if (during) await during()
    await page.evaluate(() => { window.finishCommit(); delete window.finishCommit })
    await dialog.waitFor({ state: 'detached' })
  }
  const asked = confirms.length
  await editEntry('(stain)|färg|', '(stain)|färgen|')
  await vocabularySync(() => editEntry('(stain)|färgen|', '(stain)|färgat|'))
  await vocabularySync()
  assert.deepEqual(confirms.slice(asked), [], 'no sync complained')
  const sent = await page.evaluate(() => window.sentVocabulary)
  assert.match(sent, /färgat/)
  assert.doesNotMatch(sent, /färgen/)

  // Given a change waited 11 days, when the reminder shows, then Review and
  // sync removes it and opens the dialog.
  await page.evaluate(() => document.getElementById('mobileSearchTools')?.close())
  await page.evaluate(DAY => window._unsentChanges.update('captures', true, Date.now() - 11 * DAY), DAY)
  await page.evaluate(() => window._checkSyncReminder())
  const notice = page.locator('#syncReminderNotice')
  await notice.waitFor()
  assert.equal(await notice.getByRole('button', { name: /^Sync / }).count(), 0)
  await notice.getByRole('button', { name: 'Review and sync', exact: true }).click()
  await dialog.waitFor()
  assert.equal(await notice.count(), 0)
  assert.equal(await row('captures').count(), 1)
  await closeDialog()

  assert.deepEqual(errors, [])
  await page.close()
  console.log(`${width}px: Sync button counts waiting kinds, dialog lists them, Discard asks first, Sync all goes on after a failure, reminder opens the dialog passed`)
}

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox'] })
  try {
    for (const width of [1280, 390]) await verify(browser, width)
  } finally {
    await browser.close()
  }
})().catch(error => { console.error(error); process.exit(1) })
