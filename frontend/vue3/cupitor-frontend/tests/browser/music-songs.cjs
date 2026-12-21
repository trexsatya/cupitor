// Songs: a dialog of the saved songs (filter, open, add a new one) and the main
// search box finding songs by title. Real clicks and typing throughout.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage } = require('./music-page.cjs')
const { serveFixtures } = require('./language-dialogs.cjs')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).length >= 3)
    assert.equal((await page.locator('#headerAddSongBtn').innerText()).trim(), 'Songs')
    await page.locator('#headerAddSongBtn').click()
    const dialog = page.locator('#songsDialog')
    await dialog.waitFor({ state: 'visible' })
    assert.deepEqual(await dialog.locator('.song-row').allTextContents(), ['ROBINSON CRUSOE', 'Höns i trädgård', 'HARRY POTTER och FÅNGEN FRÅN AZKABAN'], 'newest first')
    await dialog.locator('#songsFilter').fill('HONS')
    assert.deepEqual(await dialog.locator('.song-row').allTextContents(), ['Höns i trädgård'], 'matching ignores case and accents')
    await dialog.locator('#songsFilter').fill('crusoe')
    assert.equal(await dialog.locator('.song-row').count(), 1)
    await dialog.locator('#songsFilter').fill('nothing like this')
    assert.equal((await dialog.locator('.song-list-empty').innerText()).trim(), 'No songs match')
    await dialog.locator('#songsFilter').fill('')
    await dialog.locator('.song-row', { hasText: 'Höns' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode') && window.mediaBeingPlayed?.link === 'testVideo02')
    await page.locator('#youtubeCaptionPanel .cup-sub-cue').nth(3).waitFor()
    assert.equal(await page.locator('#youtubeCaptionPanel .cup-sub-cue').count(), 4, 'the song opens with its chord lines')

    // Add a new song still works from the dialog.
    await page.locator('#youtubeClosePlayer').click()
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=brandNew001' })
    await page.locator('#headerAddSongBtn').click()
    await page.locator('#songsAddNew').click()
    await page.locator('#songsAddYoutube').click()
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'brandNew001' && document.body.classList.contains('youtube-media-mode'))

    // The main search box finds songs by title.
    await page.locator('#youtubeClosePlayer').click()
    await page.waitForFunction(() => !document.body.classList.contains('youtube-media-mode'))
    await page.locator('#searchText').click()
    await page.keyboard.type('robin')
    await page.locator('#result .song-row').first().waitFor({ state: 'visible' })
    assert.deepEqual(await page.locator('#result .song-row').allTextContents(), ['ROBINSON CRUSOE'])
    await page.locator('#result .song-row').click()
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'testVideo03' && document.body.classList.contains('youtube-media-mode'))
    await page.locator('#youtubeClosePlayer').click()
    await page.locator('#searchText').fill('')
    await page.locator('#searchText').pressSequentially('zzq')
    await page.locator('#result .song-list-empty').waitFor()
    assert.equal((await page.locator('#result .song-list-empty').innerText()).trim(), 'No songs match')

    // Empty library.
    await page.evaluate(() => { window.srts = [] })
    await page.locator('#headerAddSongBtn').click()
    assert.equal((await page.locator('#songsDialog .song-list-empty').innerText()).trim(), 'No songs yet')
    assert.equal(await page.locator('#songsAddNew').isVisible(), true)
    assert.deepEqual(errors, [])

    // Swedish search is unchanged.
    const sv = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await sv.route('**/*', serveFixtures)
    await sv.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await sv.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await sv.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
    await sv.locator('#searchText').fill('hagla')
    await sv.locator('#searchText').press('Enter')
    await sv.locator('#result .line, #vocabularyResult *').first().waitFor({ timeout: 15000 })
    assert.equal(await sv.locator('.song-row').count(), 0, 'Swedish search shows no song list')
    console.log('Songs dialog and song search open songs by title; add a new song and Swedish search are unchanged')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
