// Context buttons are disabled when they have nothing to do.
// Search results: "+" before / "-" before / "-" after / "+" after.
// Practice card: ↑＋ ↓＋ ↺ (real disabled buttons; each enabled tap adds one visible line).
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const out = process.env.SCREENSHOT_DIR || 'test-results/context-buttons'
const index = [{ link: 'testVideo01', name: 'Test channel || Context buttons || testVideo01', source: 'YouTube' }]
// 12 lines of 2s each. Line 11 starts 6s after line 10 ends (a gap above the
// 2.5s clip threshold). Every line has its own word and plenty of other words,
// so the word-count minimum never needs more lines than the window shows.
const words = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett', 'Kilo', 'Lima']
const starts = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 26, 28]
const ts = s => `00:00:${String(s).padStart(2, '0')},000`
const cues = words.map((w, i) => `${i + 1}\n${ts(starts[i])} --> ${ts(starts[i] + 2)}\n${w} sitter på rad nummer ${i + 1} i den här filen och har ganska många ord.\n`).join('\n')

async function fixtures(route) {
  const url = new URL(route.request().url()), file = decodeURIComponent(url.pathname)
  if (url.hostname !== '127.0.0.1') {
    if (file.endsWith('/srts/index.json')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(index) })
    if (file.endsWith('.srt')) return route.fulfill({ contentType: 'text/plain', body: cues })
    if (file.endsWith('/vocabulary.txt')) return route.fulfill({ contentType: 'text/plain', body: '#Letters\n(a)|alfa|\n' })
  }
  return serveFixtures(route)
}

async function check(browser, width) {
  const mobile = width < 700
  const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  page.setDefaultTimeout(10000)
  await page.route('**/*', fixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
  const shot = name => { fs.mkdirSync(out, { recursive: true }); return page.screenshot({ path: path.join(out, `${name}-${width}.png`) }) }

  // ---- search results ----
  const btn = cls => page.locator(`#result .buttons ${cls}`).first()
  const disabled = async cls => (await btn(cls).getAttribute('class')).includes('ctx-btn-disabled') && (await btn(cls).getAttribute('aria-disabled')) === 'true'
  const state = async () => ({
    addPrev: await disabled('.add-prev-btn'), removeNext: await disabled('.remove-next-btn'),
    removePrev: await disabled('.remove-prev-btn'), addNext: await disabled('.add-next-btn') })
  const lineTexts = () => page.locator('#result .srt-file, #result .l-accordion').first().evaluate(() => document.getElementById('result').innerText)
  const search = async word => {
    await page.locator('#searchText').fill(word)
    await page.locator('#searchText').press('Tab')
    await page.waitForFunction(w => window._subtitleSearchCompletion?.complete && document.querySelector('#result .buttons .add-prev-btn') &&
      document.getElementById('result').innerText.toLowerCase().includes(w), word.toLowerCase())
  }
  const press = async cls => { await btn(cls).evaluate(el => el.click()); await page.waitForTimeout(300) }
  try {
    await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
    await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))

    // Given a match on the first line of the file
    await search('alfa')
    // Then "+" before has nothing to show, and "+" after still has
    let s = await state()
    assert.equal(s.addPrev, true, 'first line: "+" before is disabled')
    assert.equal(s.addNext, false, 'first line: "+" after is enabled')
    assert.equal(s.removeNext, true, 'first line: "-" before is disabled (nothing before the match)')
    await shot('results-first-line')
    // When the disabled "+" before is clicked, then nothing changes
    const before = await lineTexts()
    await btn('.add-prev-btn').evaluate(el => el.click())
    await page.waitForTimeout(300)
    assert.equal(await lineTexts(), before, 'clicking a disabled button changes nothing')
    assert.deepEqual(await state(), s)
    // When the lines after the match are removed one by one, then "-" after turns disabled at the match line, "+" after is still enabled
    for (let i = 0; i < 12 && !(await disabled('.remove-prev-btn')); i++) await press('.remove-prev-btn')
    s = await state()
    assert.deepEqual(s, { addPrev: true, removeNext: true, removePrev: true, addNext: false }, 'window is just the match line')
    await shot('results-just-match-line')
    // When "+" after is pressed, then "-" after turns enabled again
    await press('.add-next-btn')
    assert.equal((await state()).removePrev, false)

    // Given a match on the last line, then "+" after is disabled and "+" before enabled
    await search('lima')
    s = await state()
    assert.equal(s.addNext, true, 'last line: "+" after is disabled')
    assert.equal(s.addPrev, false, 'last line: "+" before is enabled')
    assert.equal(s.removePrev, true, 'last line: no line after the match to hide, "-" after is disabled')
    assert.equal(s.removeNext, false, 'last line: the window shows lines before the match, "-" before is enabled')
    await shot('results-last-line')

    // Given a match in the middle, then both "+" are enabled
    await search('foxtrot')
    s = await state()
    assert.equal(s.addPrev, false, 'middle: "+" before is enabled')
    assert.equal(s.addNext, false, 'middle: "+" after is enabled')
    await shot('results-middle')

    // ---- practice ----
    await page.evaluate(() => {
      const st = { id: 'testVideo01', time: 0, state: 2 }
      window.ytPlayer = {
        pauseVideo: () => { st.state = 2 }, playVideo: () => { st.state = 1 },
        loadVideoById: v => { st.time = v.startSeconds || 0; st.state = 1 }, cueVideoById: v => { st.time = v.startSeconds || 0; st.state = 5 },
        seekTo: t => { st.time = t }, getCurrentTime: () => st.time, getPlayerState: () => st.state,
        getVideoData: () => ({ video_id: st.id }), getDuration: () => 1000, getVideoUrl: () => 'https://youtube.com/watch?v=' + st.id,
        getIframe: () => document.getElementById('youtubePlayer'), setPlaybackRate: () => {}, getPlaybackRate: () => 1,
        getAvailablePlaybackRates: () => [0.5, 0.75, 1], addEventListener: () => {} }
      window.ytPlayerReady = true
    })
    const card = (word, line) => ({ id: 'testVideo01', source: 'YouTube', word, timeStart: starts[line - 1], timeEnd: starts[line - 1] + 2, lineIndex: line })
    const openCard = async (word, line) => {
      await page.evaluate(c => { window.closePracticeMode?.(); window.openPracticeMode({ queue: [c], single: true }) }, card(word, line))
      await page.waitForFunction(() => !document.querySelector('#practiceMode .practice-loading') &&
        document.querySelectorAll('#practiceMode .practice-front .practice-line').length > 0)
    }
    const dis = cls => page.locator(`#practiceMode ${cls}`).isDisabled()
    const rows = () => page.locator('#practiceMode .practice-front .practice-line').count()
    const tap = async cls => {
      const n = await rows()
      await page.locator(`#practiceMode ${cls}`).evaluate(el => el.click())
      await page.waitForFunction(n => document.querySelectorAll('#practiceMode .practice-front .practice-line').length !== n, n)
      await page.waitForTimeout(150)
    }
    // Given a card on the first line of its file
    await openCard('Alfa', 1)
    // Then ↑＋ is disabled, ↓＋ enabled, ↺ disabled (nothing added)
    assert.equal(await dis('.practice-ctx-before'), true, 'first line: ↑＋ disabled')
    assert.equal(await dis('.practice-ctx-after'), false, 'first line: ↓＋ enabled')
    assert.equal(await dis('.practice-ctx-reset'), true, '↺ disabled until something is added')
    await shot('practice-first-line')
    // When ↓＋ is tapped, then exactly one more line row shows and ↺ is enabled
    for (let i = 0; i < 2; i++) {
      const n = await rows()
      await tap('.practice-ctx-after')
      assert.equal(await rows(), n + 1, `↓＋ tap ${i + 1} adds exactly one line`)
    }
    assert.equal(await dis('.practice-ctx-reset'), false, '↺ enabled after ↓＋')
    await shot('practice-after-added')
    // When ↺ is tapped, then it is disabled again
    await page.locator('#practiceMode .practice-ctx-reset').evaluate(el => el.click())
    await page.waitForFunction(() => window._practiceCtxBefore === 0 && window._practiceCtxAfter === 0)
    await page.waitForFunction(() => document.querySelector('#practiceMode .practice-ctx-reset').disabled)

    // Given a card in the middle, each ↑＋ tap adds exactly one line
    await openCard('Foxtrot', 6)
    assert.equal(await dis('.practice-ctx-before'), false)
    assert.equal(await dis('.practice-ctx-after'), false)
    for (const cls of ['.practice-ctx-before', '.practice-ctx-before', '.practice-ctx-after']) {
      const n = await rows()
      await tap(cls)
      assert.equal(await rows(), n + 1, `${cls} adds exactly one line`)
    }

    // Given a word minimum that already shows extra lines on both sides
    await page.evaluate(() => { window._appSettings = { ...(window._appSettings || {}), minWordsAround: 30 } })
    await openCard('Foxtrot', 6)
    // Then ↺ stays disabled: the learner has added nothing yet
    assert.ok(await rows() >= 5, 'the word minimum shows lines around the match')
    assert.equal(await dis('.practice-ctx-reset'), true, 'lines from the word minimum are nothing to reset')
    // When ↑＋ and ↓＋ are tapped, then each tap still adds exactly one line
    for (const cls of ['.practice-ctx-before', '.practice-ctx-after']) {
      const n = await rows()
      await tap(cls)
      assert.equal(await rows(), n + 1, `${cls} adds one line beyond the word minimum`)
    }
    await page.evaluate(() => { window._appSettings.minWordsAround = 10 })

    // Given a card whose next cue is after a gap above 2.5s, then ↓＋ is disabled and ↑＋ enabled
    await openCard('Juliett', 10)
    assert.equal(await dis('.practice-ctx-after'), true, 'gap after the card: ↓＋ disabled')
    assert.equal(await dis('.practice-ctx-before'), false)
    await shot('practice-gap-after')

    // Given a card on the last line, then ↓＋ is disabled
    await openCard('Lima', 12)
    assert.equal(await dis('.practice-ctx-after'), true, 'last line: ↓＋ disabled')
    assert.equal(await dis('.practice-ctx-before'), true, 'last line follows a gap: ↑＋ disabled')

    assert.deepEqual(errors, [])
    console.log(width + 'px: context buttons are disabled when they have nothing to do')
  } finally { await page.close() }
}
;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] })
  try { for (const width of [1280, 390]) await check(browser, width) } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
