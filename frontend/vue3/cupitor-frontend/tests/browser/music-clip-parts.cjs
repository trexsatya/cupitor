// A music clip made of several parts: ticking lines that are not next to each
// other in the list makes one card with `clipParts`; the Playlist player and
// Practice play each part in turn and skip what lies between, for a local song
// and for a YouTube song; Loop returns to the first part. Real clicks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml } = require('./music-page.cjs')

const STEM = 'Moon River - parts'
const LINK = 'local:' + STEM
const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const wav = (name, seconds = 20) => ({ name, mimeType: 'audio/wav', buffer: makeWav(seconds) })
const PLAYER_EL = '#recPlayingAudio .rec-pa-el'
const AUDIO = '#practiceAudio .rec-pa-clip'

const lastCard = page => page.evaluate(() => {
  const cards = Object.values(window._recordings).flatMap(r => (r.items && r.items.Manual && r.items.Manual.Card) || [])
  return JSON.parse(JSON.stringify(cards[cards.length - 1]))
})

async function seedSong(page) {
  const name = baseOf(STEM)
  await fakeScoreRepo(page, { [DIR + name + '.notation.json']: JSON.stringify(stored, null, 1) + '\n' })
  await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), [LINK, name])
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlaySrcTgtGapSeconds: 0, recPlayShuffle: false,
    recPlayLoop: 'off', recManualPlaybackMode: 'both', practiceSpeedOptions: [1, 0.75], practicePlaybackRate: 1, playbackSpeed: 1, practiceLoopSilenceSeconds: 0 }))
}

async function pickSong(page) {
  await page.setInputFiles('#localFiles', [wav(STEM + '.wav')])
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.link === l && document.body.classList.contains('local-media-mode'), LINK)
  await page.locator('#localMedia audio').evaluate(a => a.pause())
}

async function playFrom(page, idx) {
  await page.evaluate(() => window.openRecordingReviewDialog())
  const btn = page.locator('#recordingReviewDialog .rec-play-from').nth(idx)
  const before = await page.evaluate(() => window._recPlaySessionToken)
  await btn.scrollIntoViewIfNeeded()
  await btn.click()
  await page.waitForFunction(() => window._playingRecording)
  await page.waitForFunction(t => window._recPlaySessionToken !== t, before)
}

// Ticks the lines (by position in the list) and sends them to the playlist.
async function sendLines(page, positions) {
  const panel = page.locator('#localCaptionPanel')
  await panel.locator('.cup-sub-cue').nth(3).waitFor()
  const boxes = panel.locator('.cup-sub-cue input[type=checkbox]')
  if (!(await boxes.nth(0).isVisible())) await panel.locator('[data-act=pick]').click()
  for (let i = 0; i < 4; i++) {
    const want = positions.includes(i)
    if ((await boxes.nth(i).isChecked()) !== want) await (want ? boxes.nth(i).check() : boxes.nth(i).uncheck())
  }
  await panel.locator('[data-act=send]').click()
  const dialog = page.locator('.ui-dialog', { hasText: 'Make a clip' })
  await dialog.waitFor({ state: 'visible' })
  await dialog.getByRole('button', { name: 'Add card' }).click()
  await dialog.waitFor({ state: 'hidden' })
  return lastCard(page)
}

async function trackTimes(page, sel) {
  await page.evaluate(sel => {
    window.__times = []
    clearInterval(window.__timer)
    window.__timer = setInterval(() => { const a = document.querySelector(sel); if (a && !a.paused) window.__times.push(a.currentTime) }, 30)
  }, sel)
}
// The part rule on the times seen: the jump happens at the first part's end,
// and no time lies in the gap more than a poll after it.
function assertSkips(times, gapFrom, gapTo, last, what) {
  assert(times.some(t => t >= gapTo && t <= last + 0.4), `${what}: the second part plays`)
  assert(times.every(t => !(t > gapFrom + 0.3 && t < gapTo - 0.05)), `${what}: nothing plays in the gap ` + JSON.stringify(times.filter(t => t > gapFrom + 0.3 && t < gapTo)))
  assert(Math.max(...times) <= last + 0.45, `${what}: it stops at the last end: ` + Math.max(...times))
}

async function make(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await seedSong(page)
  await pickSong(page)
  // The lines are C 1-3, G 3-5, Am 5-7, F 7-9. C and Am are apart: two parts.
  const apart = await sendLines(page, [0, 2])
  assert.deepEqual(apart.clipParts, [{ start: 1, end: 3 }, { start: 5, end: 7 }])
  assert.equal(apart.startTimestamp, 1)
  assert.equal(apart.endTimestamp, 7)
  assert.equal(apart.source, 'C | Am', 'the title lists the chords of each part')
  // G and Am are next to each other: one part, as before.
  await page.locator('#localMedia audio').evaluate(a => a.pause())
  const together = await sendLines(page, [1, 2])
  assert.equal('clipParts' in together, false, 'adjacent lines make no parts')
  assert.deepEqual([together.startTimestamp, together.endTimestamp], [3, 7])
  // Three runs.
  await page.locator('#localMedia audio').evaluate(a => a.pause())
  const three = await sendLines(page, [0, 1, 3])
  assert.deepEqual(three.clipParts, [{ start: 1, end: 5 }, { start: 7, end: 9 }])
  // The editor shows the parts, read-only.
  await page.evaluate(() => window.openRecordingReviewDialog())
  await page.locator('#recordingReviewDialog .rec-manual-edit').first().click()
  const hint = page.locator('.mee-clip-parts')
  await hint.waitFor({ state: 'visible' })
  assert.equal((await hint.innerText()).trim(), 'Parts: 00:01.00–00:03.00, 00:05.00–00:07.00')
  assert.deepEqual(errors, [])
  await page.close()
}

async function localPlayback(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await seedSong(page)
  await pickSong(page)
  await page.evaluate(([link, xml]) => {
    const name = window._recording.currentName
    const c = window._addMusicClip(name, { videoId: link, start: 1, end: 6, label: 'two', parts: [{ start: 1, end: 2 }, { start: 5, end: 6 }] })
    c.notation = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 1, bpm: 60, marks: [] } }
  }, [LINK, scoreXml])
  assert.equal((await lastCard(page)).clipParts.length, 2)

  // Playlist player: part 1, then part 2, then it ends.
  await trackTimes(page, PLAYER_EL)
  await playFrom(page, 0)
  await page.waitForFunction(() => !window._playingRecording, null, { timeout: 15000 })
  assertSkips(await page.evaluate(() => window.__times), 2, 5, 6, 'playlist')
  assert(Math.min(...(await page.evaluate(() => window.__times))) >= 0.95, 'playlist: it starts at the first part')

  // A seek into the gap moves on to the next part.
  await page.evaluate(() => { window._appSettings.recPlayLoop = 'off' })
  await playFrom(page, 0)
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime > 0 }, PLAYER_EL)
  await trackTimes(page, PLAYER_EL)
  await page.locator(PLAYER_EL).evaluate(a => { a.currentTime = 3.5 })
  await page.waitForFunction(sel => document.querySelector(sel).currentTime >= 4.95, PLAYER_EL, { timeout: 3000 })
  await page.evaluate(() => window.stopPlayingRecording())

  // Practice: the same, and Loop goes back to the first part.
  await page.evaluate(() => window.openRecordingReviewDialog())
  await page.evaluate(() => window.openPracticeMode({}))
  await page.waitForFunction(() => window._practiceActive)
  await page.locator(AUDIO).waitFor({ state: 'visible' })
  await trackTimes(page, AUDIO)
  await page.locator('#practiceMode .practice-play').click()
  await page.waitForFunction(sel => document.querySelector(sel).paused && window.__times.some(t => t >= 5.5), AUDIO, { timeout: 15000 })
  assertSkips(await page.evaluate(() => window.__times), 2, 5, 6, 'practice')

  await trackTimes(page, AUDIO)
  await page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle').click()
  await page.locator('#practiceMode .practice-play').click()
  await page.waitForFunction(() => {
    const t = window.__times, hi = t.findIndex(x => x >= 5.5)
    const back = hi >= 0 ? t.slice(hi).findIndex(x => x < 1.6) : -1
    return back >= 0 && t.slice(hi + back).some(x => x >= 5.5)
  }, null, { timeout: 20000 })
  const looped = await page.evaluate(() => window.__times)
  const back = looped.findIndex((t, i) => i && looped[i - 1] >= 5.5 && t < 1.6)
  assert(back > 0 && looped[back] >= 0.95, 'loop: goes back to the first part start')
  // Loop is watched by the takes' watcher; it skips the gap on every pass too.
  assertSkips(looped, 2, 5, 6, 'practice loop')
  await page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle').click()
  assert.deepEqual(errors, [])
  await page.close()
}

async function youtubePlayback(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlaySrcTgtGapSeconds: 0, recPlayLoop: 'off', recManualPlaybackMode: 'both' }))
  await page.evaluate(() => {
    window.__seeks = []
    const real = window.ytPlayer.seekTo
    window.ytPlayer.seekTo = (t, a) => { window.__seeks.push(t); return real(t, a) }
    window._addMusicClip(window._recording.currentName, { videoId: 'testVideo01', start: 20, end: 32, label: 'yt', parts: [{ start: 20, end: 22 }, { start: 30, end: 32 }] })
  })
  await playFrom(page, 0)
  await page.waitForFunction(() => window.__yt.id === 'testVideo01' && window.__yt.state === 1 && !window.seekRequestProcessing)
  await page.evaluate(() => { window.__seeks = []; window.__yt.time = 22.2 })
  await page.waitForFunction(() => window.__seeks.includes(30), null, { timeout: 5000 })
  assert.equal(await page.evaluate(() => window.__seeks.filter(t => t === 30).length), 1, 'playlist: one jump to the next part')
  await page.evaluate(() => window.stopPlayingRecording())

  // Practice.
  await page.evaluate(() => {
    const rec = window._recordings[window._recording.currentName]
    const queue = rec.items.Manual.Card.map((it, i) => ({ ...it, _recName: window._recording.currentName, _st: 'Manual', _w: 'Card', _idx: i }))
    window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
  })
  await page.waitForFunction(() => window._practiceActive)
  await page.locator('#practiceMode .practice-play').click()
  await page.waitForFunction(() => window.__yt.id === 'testVideo01' && window.__yt.state === 1 && window.__yt.time >= 19.9 && window.__yt.time < 21 && window._practiceClipTimer)
  await page.evaluate(() => { window.__seeks = []; window.__yt.time = 22.2 })
  await page.waitForFunction(() => window.__seeks.includes(30), null, { timeout: 5000 })
  // Past the last end it pauses as for any clip.
  await page.evaluate(() => { window.__yt.time = 32.1 })
  await page.waitForFunction(() => window.__yt.state === 2, null, { timeout: 5000 })
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    await make(browser)
    await localPlayback(browser)
    await youtubePlayback(browser)
    console.log('A music clip of several parts plays each part and skips the gaps')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
