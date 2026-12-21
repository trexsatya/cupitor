// Correcting a subtitle line removes the playlist items it no longer matches.
//
// Given two clips saved on line 1 ("En färgsprakande kväll…") — one for
// "färgsprakande", one for "kväll" — and one on line 2 ("Det börjar hagla."),
// when line 1 is corrected in Practice so that "färgsprakande" is gone but
// "kväll" stays, then only the "färgsprakande" clip is removed, from the
// playlist and from the Practice deck, and a notice says so. A clip saved
// from an English search on line 1 ("colourful") is not judged by the Swedish
// line and stays. Discarding the edit puts the removed clip back.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

const clip = (word, lineIndex, timeStart, timeEnd) =>
  ({ id: 'testVideo01', word, searchText: word, source: 'YouTube', timeStart, timeEnd, lineIndex, enabled: true })

async function verify(browser, mobile) {
  const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => d.accept())
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => {
    window.dontConfirmOnRefresh = true
    localStorage.setItem('cupitor:account', JSON.stringify({ login: 'trexsatya', repo: 'trexsatya.github.io', branch: 'gh-pages', other: null }))
  })
  try {
    await page.goto('http://127.0.0.1:3000/language.html?lang=swedish', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => { await Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]) })
    await page.evaluate(clips => {
      window.ytPlayer = { isMuted: () => true, mute(){}, unMute(){}, pauseVideo(){}, playVideo(){}, loadVideoById(){}, cueVideoById(){}, seekTo(){},
        getPlayerState: () => 5, getCurrentTime: () => 0, getDuration: () => 1000, getVideoUrl: () => '', getVideoData: () => ({ video_id: '' }),
        getIframe: () => document.getElementById('youtubePlayer'), getAvailablePlaybackRates: () => [1], getPlaybackRate: () => 1, setPlaybackRate(){}, addEventListener(){} }
      window._appSettings.practiceRevealMode = 'both'
      const items = {}
      for (const c of clips) (items[c.searchText] ||= {})[c.word] = [c]
      window._recordings = { Cooking: { items } }
      window._recording = { currentName: 'Cooking', items }
      window.openPracticeMode({ single: true, queue: clips.map(c => ({ ...c, _recName: 'Cooking', _st: c.searchText, _w: c.word, _idx: 0 })) })
    }, [clip('färgsprakande', 1, 1, 3), clip('kväll', 1, 1, 3), clip('colourful', 1, 1, 3), clip('hagla', 2, 3, 5)])
    await page.waitForFunction(() => !document.querySelector('#practiceMode .practice-loading') && document.querySelector('#practiceMode .practice-line-edit[data-line-index="1"]'))

    // Correct line 1 so it no longer has "färgsprakande".
    await page.locator('#practiceMode .practice-line-edit[data-lang="src"][data-line-index="1"]').first().click()
    const dlg = page.locator('#practiceLineEditDialog')
    await dlg.locator('.practice-edit-input').fill('En vacker kväll. Han är en översittare.')
    await dlg.locator('..').getByRole('button', { name: 'Save', exact: true }).click()
    await page.waitForFunction(() => !window._recordings.Cooking.items['färgsprakande'])

    const words = await page.evaluate(() => Object.values(window._recordings.Cooking.items).flatMap(b => Object.keys(b)).sort())
    assert.deepEqual(words, ['colourful', 'hagla', 'kväll'], 'only the clip whose word left the line is removed')
    assert.deepEqual(await page.evaluate(() => window._practiceCards.map(c => c.word)), ['kväll', 'colourful', 'hagla'], 'the Practice deck drops it too')
    assert.match(await page.locator('#cpBuildToast').innerText(), /Removed 1 playlist item for "färgsprakande"/)
    // The removal is saved like any other playlist change.
    assert.equal(await page.evaluate(() => !!window._recordingsDirty), true, 'the playlist has changes to sync')

    // Discarding the edit puts the clip back, first in the playlist as before.
    await page.evaluate(() => window.openSrtEditsReviewDialog())
    const review = page.locator('#srtEditsReviewDialog')
    await review.locator('#srtEditsSelectAll').click()
    await review.locator('#srtEditsDiscardSelected').click()
    await page.waitForFunction(() => !!window._recordings.Cooking.items['färgsprakande'])
    const order = await page.evaluate(() => {
      const items = window._recordings.Cooking.items
      const all = Object.values(items).flatMap(b => Object.values(b).flat())
      return all.sort((a, b) => (a.playlistOrder ?? 1e9) - (b.playlistOrder ?? 1e9)).map(it => it.word)
    })
    assert.equal(order[0], 'färgsprakande', 'the clip is back where it was')

    assert.deepEqual(errors, [])
    console.log(`${mobile ? 'Mobile' : 'Desktop'}: a corrected line removes only the clips it no longer matches passed`)
  } finally { await page.close() }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await verify(browser, false)
    await verify(browser, true)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
