// Sync here: type the bar and beat heard now, and the score lines up there. On
// a song in the player (desktop and phone) and on a clip in Practice.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice, scoreXml, fakeScoreRepo, openSyncBar, assertSyncFits } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }
const inView = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 })
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/sync-${name}.png` })

async function song(browser, width, height, mobile) {
  const at = `${width}x${height}`
  const { page, errors } = await openMusicPage(browser, { width, height, mobile, signedIn: true })
  await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
  const file = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
  await fakeScoreRepo(page, { [file]: JSON.stringify(stored, null, 1) + '\n' })
  await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
  await page.waitForFunction(() => document.body.classList.contains('youtube-media-mode'))
  const panel = page.locator('#songNotationPanel')
  if (mobile) { await page.waitForTimeout(800); await page.locator('#songScoreBtn').tap() }
  await panel.locator('.notation-sync-toggle').waitFor({ state: 'visible' })
  assert.equal(await panel.locator('.notation-sync').isVisible(), false, at + ': Sync here waits for the sync bar')
  if (mobile) await page.waitForTimeout(800)
  await openSyncBar(page, panel)
  const bar = panel.locator('.notation-sync-bar'), beat = panel.locator('.notation-sync-beat'), here = panel.locator('.notation-sync-here')
  for (const l of [bar, beat, here]) assert.equal(await inView(l), true, at + ': the sync controls are in view')
  await page.waitForFunction(() => document.querySelector('#songNotationPanel .notation-score svg'))
  await page.evaluate(() => { window.__yt.time = 12 })
  await page.waitForFunction(() => document.querySelector('#songNotationPanel .notation-sync-beat').value === '3')
  assert.equal(await bar.inputValue(), '1', at + ': the boxes follow the song')

  // Jumping while paused moves the chord display too.
  await page.evaluate(() => { window.ytPlayer.pauseVideo() })
  for (const [t, chord] of [[4, 'G'], [8, 'F'], [2, 'C'], [0.5, '']]) {
    await page.evaluate(x => { window.__yt.time = x }, t)
    await page.waitForFunction(c => document.querySelector('#chordNow').textContent.trim() === c, chord)
  }
  await page.evaluate(() => { window.__yt.time = 12 })
  await page.waitForFunction(() => document.querySelector('#songNotationPanel .notation-sync-beat').value === '3')

  // The printed beat counts are dark before the sheet is inverted, so light on screen.
  const ink = await page.evaluate(() => getComputedStyle(document.querySelector('#songNotationPanel .notation-score-inner')).color)
  assert.equal(ink, 'rgb(34, 34, 34)')

  // The note heard at 0:12 is really beat 2.
  await beat.fill('2')
  await page.waitForTimeout(600)
  assert.equal(await beat.inputValue(), '2', at + ': typing is not overwritten')
  await beat.press('Enter')
  await panel.locator('.notation-sync-note', { hasText: 'Bar 1 beat 2 is now at 0:12.00.' }).waitFor({ state: 'visible' })
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY', at + ': Enter leaves the box')
  await panel.locator('.notation-nudge-fwd').click()
  await panel.locator('.notation-sync-note', { hasText: 'Bar 1 beat 2 moved to 0:12.05.' }).waitFor()
  assert.equal(await inView(panel.locator('.notation-sync-note')), true, at + ': the answer is in view')
  assert.equal(await inView(panel.locator('.notation-point')), true, at + ': the readout is in view')
  await shot(page, at)

  // Text that is not a number is refused, not read as an empty box.
  await beat.focus(); await page.keyboard.press('End'); await page.keyboard.type('-'); await here.click()
  await panel.locator('.notation-sync-note', { hasText: 'Type numbers only' }).waitFor()

  // A point before Bar 1 is refused.
  await page.evaluate(() => { window.__yt.time = 5 })
  await bar.fill('1'); await beat.fill('3'); await here.click()
  await panel.locator('.notation-sync-note', { hasText: 'must come after it.' }).waitFor()
  await shot(page, at + '-refused')
  if (!mobile) {
    // B taps a bar in the song player, but not while typing in a box.
    await page.evaluate(() => { document.activeElement.blur(); window.__yt.time = 14 })
    await page.keyboard.press('b')
    await panel.locator('.notation-sync-note', { hasText: 'Bar 2 is now at 0:14.00.' }).waitFor()
    await panel.locator('.notation-clear').click()
    await page.evaluate(() => { window.__yt.time = 12 }); await page.waitForTimeout(200)
    await bar.fill('1'); await beat.fill('2'); await beat.press('b'); await beat.press('Enter')
    await panel.locator('.notation-nudge-fwd').click()
  }
  await page.locator('#songSaveBtn').click()
  await page.waitForFunction(() => window.__repo.commits.length === 1)
  assert.deepEqual(await page.evaluate(() => window.__repo.commits[0].json.timing), { anchor: 10, bpm: 60, marks: [{ bar: 0, beat: 1, t: 12.05 }] })
  assert.deepEqual(errors, [])
  await page.close()
}

async function practice(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
  await openMusicClipPractice(page)
  const panel = page.locator('#practiceMode .practice-notation')
  await assertSyncFits(page, '#practiceMode .practice-notation', '1280x720 practice')
  await panel.locator('.notation-sync').waitFor({ state: 'visible' })
  await shot(page, 'practice-sync')
  await panel.locator('.notation-sync-bar').click()
  await page.keyboard.type('1')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#practiceMode').isVisible(), true, 'Escape in a box does not close Practice')
  await shot(page, 'practice')
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await song(browser, 1280, 720, false)
    await song(browser, 390, 844, true)
    await song(browser, 360, 640, true)
    await practice(browser)
    console.log('Sync here lines the score up with the bar and beat heard now')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
