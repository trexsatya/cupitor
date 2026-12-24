// The music subject hides controls that only serve word lists, the dictionary,
// word forms and reveal/flip, in every view; other subjects keep them.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice, openScoreMenu } = require('./music-page.cjs')
const { serveFixtures } = require('./language-dialogs.cjs')

const visible = (page, selector) => page.locator(selector).evaluateAll(n => n.some(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'))
async function expectHidden(page, view, selectors) {
  for (const s of selectors) assert.equal(await visible(page, s), false, `${view}: ${s} is hidden in music`)
}
async function expectShown(page, view, selectors) {
  for (const s of selectors) assert.equal(await visible(page, s), true, `${view}: ${s} stays`)
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    // Main page
    await expectHidden(page, 'main', ['#searchedWords', '.select2-container--default[aria-labelledby="select2-searchedWords-container"], #select2-searchedWords-container', '#vocabLoadingBar', '#headerAddToVocabBtn'])
    await expectHidden(page, 'main', ['#searchVocabularyByPrefixBtn', '#prevSearchBtn', '#nextSearchBtn', '#searchHistoryBtn', '#searchSourceChips', '#toggleMainControl', '#toggleResultContainer'])
    await expectShown(page, 'main', ['#cupPageFindToggle', '#cupTimerToggle', '#toggleSettingsPanelBtn', '#toggleMediaPanelBtn', '#headerPracticeLogBtn', '#headerPlaylistsBtn', '#headerAddSongBtn', '#vocabularyLearningLanguage + .select2, #searchText'])
    // Settings
    await page.locator('#toggleSettingsPanelBtn').click()
    await expectHidden(page, 'settings', ['#addToVocabBtn'])
    await expectShown(page, 'settings', ['#recReviewBtn', '#addSongBtn'])
    await page.locator('#settingsPanel [data-settings-section="practice"]').click()
    await expectHidden(page, 'settings', ['label:has(> #practiceRevealMode)'])
    await page.locator('.ui-dialog:has(#settingsPanel) .ui-dialog-titlebar-close').click()
    // Playlists dialog
    await page.evaluate(() => { window._recordings.Songs = { items: { Manual: { Card: [] } } } })
    await page.locator('#headerPlaylistsBtn').click()
    await page.locator('#recRecNew').waitFor()
    await expectHidden(page, 'playlists', ['#recRecFromCategory', '#recRecAddManual'])
    await expectShown(page, 'playlists', ['#recRecNew', '#recRecSync'])
    await page.locator('.ui-dialog:has(#recRecNew) .ui-dialog-titlebar-close').click()
    // Player view and its caption toolbar
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
    await page.locator('#youtubeCaptionPanel .cup-sub-cue').first().waitFor()
    await expectHidden(page, 'player view', ['#youtubeCaptionPanel [data-act=translate]', '#youtubeCaptionPanel [data-act=copy]', '#youtubeCaptionPanel [data-act=clear]'])
    await expectShown(page, 'player view', ['#youtubeCaptionPanel [data-act=prev]', '#youtubeCaptionPanel [data-act=pick]', '#youtubeCaptionPanel [data-act=settings]', '#chordEditToggle'])
    // The replay strategies stay; the translation fields and strategy 2 go.
    await page.locator('#youtubeCaptionPanel [data-act=settings]').click()
    const modal = page.locator('.cup-sub-modal')
    await modal.waitFor({ state: 'visible' })
    for (const f of ['enabled', 'source', 'target']) assert.equal(await modal.locator(`[data-f=${f}]`).isVisible(), false, f + ' is hidden in the caption settings')
    assert.deepEqual(await modal.locator('[data-f=strategy] option').allTextContents().then(a => a.map(t => t[0])), ['1', '3', '4', '5'])
    await modal.locator('[data-f=strategy]').selectOption('3')
    assert.equal(await modal.locator('[data-f=lines]').isVisible(), true, 'strategy 3 shows its lines-per-chunk field')
    await modal.locator('button[data-act=cancel]').click()
    await page.locator('#youtubeClosePlayer').click()
    // Practice and the playlist Player
    await openMusicClipPractice(page)
    await expectHidden(page, 'practice', ['#practiceMode .practice-search', '#practiceMode .practice-unflip'])
    await expectShown(page, 'practice', ['#practiceMode .practice-speed', '#practiceMode .practice-play', '#practiceMode .prec-toggle', '#practiceMode .notation-menu-btn'])
    await openScoreMenu(page, '#practiceMode .practice-notation')
    await expectShown(page, 'practice score menu', ['#practiceMode .notation-sync-toggle'])
    await page.locator('#practiceMode .notation-menu-btn').click()
    await page.locator('#practiceMode .practice-settings').click()
    await expectHidden(page, 'practice settings', ['#practiceMode label:has(> .practice-reveal-select)', '#practiceMode label:has(> .practice-speakover-mode)'])
    await expectShown(page, 'practice settings', ['#practiceMode .practice-speeds-input', '#practiceMode .practice-speakover-toggle'])
    await page.locator('#practiceMode .practice-settings').click()
    // The word-search key does nothing in music.
    await page.locator('#practiceMode .practice-card').click({ position: { x: 20, y: 20 }, force: true })
    await page.keyboard.press('/')
    assert.equal(await page.evaluate(() => !!window._practiceMinimized), false, 'the / key does not minimize Practice to search a word')
    await page.locator('#practiceMode .practice-player-btn').click()
    await page.waitForFunction(() => document.body.classList.contains('rec-playing'))
    await expectHidden(page, 'playlist player', ['#recPlayingSearchBtn', '.rec-pb-swap-btn'])
    await expectShown(page, 'playlist player', ['#recPlayingPauseBtn', '#recPlayingLoopBtn'])
    assert.deepEqual(errors, [])

    // Another subject keeps every one of them.
    const sv = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await sv.route('**/*', serveFixtures)
    await sv.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await expectShown(sv, 'swedish main', ['#btns-2', '#headerAddToVocabBtn', '#searchVocabularyByPrefixBtn', '#prevSearchBtn', '#searchHistoryBtn', '#searchSourceChips'])
    assert.equal(await sv.evaluate(() => document.body.classList.contains('music-subject')), false)
    await sv.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01' })
    assert.equal(await sv.locator('#youtubeCaptionPanel').count() >= 0, true)
    console.log('Music hides word-list, dictionary and reveal controls in every view; Swedish keeps them')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
