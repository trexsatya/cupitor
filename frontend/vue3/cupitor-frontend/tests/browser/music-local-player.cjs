// The local player view in music: a picked file opens as a song keyed by its
// stem. It shows the same chord row, Score button and song score as the
// YouTube view, with no subtitle picker and no "Open an SRT file" option.
// Real clicks throughout; at 1280x720 and on a 390x844 phone.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml, openSyncBar, openScoreMenu, clickInScoreMenu, assertSyncFits, openChordEdit } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }
const wav = (name, seconds = 5) => ({ name, mimeType: 'audio/wav', buffer: makeWav(seconds) })
const srt = { name: 'song.srt', mimeType: 'text/plain', buffer: Buffer.from('1\n00:00:00,000 --> 00:00:02,000\nHej\n') }

const audio = page => page.locator('#localMedia audio')
const at = (page, t) => audio(page).evaluate((a, x) => { a.pause(); a.currentTime = x }, t)
const inView = (page, sel) => page.locator(sel).evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 })

async function pick(page, files, link) {
  await page.setInputFiles('#localFiles', files)
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.source === 'local' && window.mediaBeingPlayed.link === l &&
    document.body.classList.contains('local-media-mode'), link)
  await audio(page).evaluate(a => a.pause())
}

// A song of this device with a score and the shared chord track (C G Am F, ending at 9 s).
async function seedScoredSong(page, stem) {
  const name = baseOf(stem)
  await fakeScoreRepo(page, { [DIR + name + '.notation.json']: JSON.stringify(stored, null, 1) + '\n' })
  await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), ['local:' + stem, name])
}

async function desktop(browser, shots) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  const urls = []
  page.on('request', r => urls.push(r.url()))
  // A new song of this device has no chord file on the CDN yet.
  await page.route(/On(%20| )this(%20| )device(%20| )(%7C|\|){2}(%20| )song/i, route => route.fulfill({ status: 404, body: '' }))
  await fakeScoreRepo(page)

  // A WAV picked with an SRT: no subtitle picker, the chord row and Score are there.
  await pick(page, [wav('song.wav'), srt], 'local:song')
  await page.locator('#mediaChordRow').waitFor({ state: 'visible' })
  await page.locator('#songScoreBtn').waitFor({ state: 'visible' })
  assert.equal(await page.getByRole('button', { name: 'Play without subtitles' }).count(), 0, 'the subtitle picker does not open')
  assert.equal(await page.locator('#localCaptionPanel [data-act=open-srt]').isVisible(), false, 'no Open SRT option')
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Open an SRT file')), false, 'no "Open an SRT file" notice')
  assert.equal(await page.locator('#localMediaName').innerText(), 'song.wav')

  // Tap G from 1 s to 3 s with real clicks; Done keeps it on the device and Save changes creates the song.
  await openChordEdit(page)
  await page.locator('#tapChordsBtn').click()
  await page.locator('#tapChord').waitFor({ state: 'visible' })
  await at(page, 1)
  await page.locator('#tapChord').fill('G')
  await page.getByRole('button', { name: 'Tap (Enter)' }).click()
  await at(page, 3)
  await page.locator('#tapDoneBtn').click()
  await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
  assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (1)')
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.__repo.batches.length), 0, 'Done writes nothing')
  await page.locator('#songSaveBtn').click()
  await page.waitForFunction(() => window.__repo.batches.length >= 1)
  const repo = await page.evaluate(() => JSON.parse(JSON.stringify(window.__repo)))
  assert(repo.batches[0].includes(DIR + baseOf('song') + '.music.srt'), 'chord track saved: ' + repo.batches[0])

  // Playing past 1 s shows G in the chord display.
  const playTo = async t => {
    await audio(page).evaluate((a, x) => { a.currentTime = x; return a.play() }, t)
    await page.waitForFunction(() => (document.getElementById('chordNow').textContent || '').trim() === 'G', null, { timeout: 5000 })
    await audio(page).evaluate(a => a.pause())
  }
  await playTo(1.2)
  assert.equal(await page.locator('#chordNow').isVisible(), true, 'the chord display is visible')

  // The same song from Song.WAV: same link, its chords show.
  await page.evaluate(() => { document.getElementById('chordNow').textContent = '' })
  await pick(page, [wav('Song.WAV')], 'local:song')
  await playTo(1.4)
  // The caption panel lists the chord track.
  assert.match(await page.locator('#localCaptionPanel').innerText(), /\bG\b/)

  // A song with a score: the panel shows under the player on a desktop.
  await seedScoredSong(page, 'Blue Bossa')
  await pick(page, [wav('Blue Bossa.wav', 20)], 'local:Blue Bossa')
  const panel = page.locator('#songNotationPanel')
  await panel.locator('.notation-menu-btn').waitFor({ state: 'visible' })
  await page.waitForTimeout(500)
  await shots(page, '1280-default')
  await openScoreMenu(page, panel)
  await shots(page, '1280-menu')
  await panel.locator('.notation-menu-btn').click()
  const vidH = () => page.evaluate(() => document.body.style.getPropertyValue('--cup-vid-h'))
  const vidBefore = await vidH()
  await assertSyncFits(page, '#songNotationPanel', '1280x720 song', { twoSteps: true })
  assert.equal(await vidH(), '70vh', 'the top pane makes room while the sync bar is open')
  await shots(page, '1280-sync')
  await page.locator('#songNotationPanel .notation-sync-done').click()
  assert.equal(await vidH(), vidBefore, 'the top pane height is back after Done')
  assert.equal(await page.evaluate(() => localStorage.getItem('cupSubVidH')), null, 'the temporary height is not saved')
  assert.equal(await page.locator('#songScoreBtn').getAttribute('aria-pressed'), 'true')
  await shots(page, '1280-score')

  // Playing a song again while the sync bar is open: the next sync bar makes room again.
  await openSyncBar(page, panel)
  assert.equal(await vidH(), '70vh')
  await pick(page, [wav('Blue Bossa.wav', 20)], 'local:Blue Bossa')
  await panel.locator('.notation-menu-btn').waitFor({ state: 'visible' })
  await openSyncBar(page, panel)
  assert.equal(await vidH(), '70vh', 'the sync bar makes room again after the song was played again')
  await page.locator('#songNotationPanel .notation-sync-done').click()

  // Bar 1 at 2 s reads the local element's time, not the YouTube player's.
  await page.evaluate(() => { window.__yt.time = 33 })
  await at(page, 2)
  await openSyncBar(page, panel)
  await panel.locator('.notation-bar1').click()
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.__repo.commits.length), 0, 'bar 1 writes nothing until Save changes')
  await page.locator('#songSaveBtn').click()
  await page.waitForFunction(() => window.__repo.commits.length >= 1, null, { timeout: 9000 })
  const saved = await page.evaluate(() => window.__repo.commits.at(-1).json)
  assert.equal(saved.timing.anchor, 2, 'bar 1 is at the local time')

  // Play notation pauses (and mutes, when asked) the local element.
  await audio(page).evaluate(a => a.play())
  await panel.locator('.notation-mute').check()
  await panel.getByRole('button', { name: 'Play notation' }).click()
  await page.waitForFunction(() => { const a = document.querySelector('#localMedia audio'); return a.paused && a.muted })
  assert.equal(await page.evaluate(() => window.__yt.state), 2, 'the YouTube stub is untouched')
  const stop = panel.getByRole('button', { name: 'Stop' })
  if (await stop.count()) await stop.click()

  // Note names draw in the score and go away.
  await clickInScoreMenu(page, panel, '.notation-names')
  await panel.locator('.note-name-layer').first().waitFor({ state: 'attached' })
  await clickInScoreMenu(page, panel, '.notation-names')
  await page.waitForFunction(() => !document.querySelector('#songNotationPanel .note-name-layer'))

  // Metadata not loaded (duration NaN): Fill offers the chords, unclamped.
  await audio(page).evaluate(a => Object.defineProperty(a, 'duration', { configurable: true, get: () => NaN }))
  await at(page, 10)
  await openSyncBar(page, panel)
  await panel.locator('.notation-bar1').click()
  await openScoreMenu(page, panel)
  await panel.locator('.notation-fill:not([disabled])').waitFor()
  await openScoreMenu(page, panel)
  await panel.locator('.notation-fill').click()
  await panel.locator('.notation-fill-box').waitFor({ state: 'visible' })
  assert((await panel.locator('.notation-fill-list li').count()) > 0, 'Fill lines are not clamped away')

  assert(!urls.some(u => /youtube\.com\/(oembed|watch|embed)/.test(u) && /local/.test(u)), 'no YouTube URL for a local link')
  assert.deepEqual(errors, [])
  await page.close()
}

async function phone(browser, shots) {
  const { page, errors } = await openMusicPage(browser, { width: 390, height: 844, mobile: true, signedIn: true })
  await seedScoredSong(page, 'Blue Bossa')
  await pick(page, [wav('Blue Bossa.wav', 20)], 'local:Blue Bossa')
  await page.locator('#songScoreBtn').waitFor({ state: 'visible' })
  assert.equal(await page.getByRole('button', { name: 'Play without subtitles' }).count(), 0, 'phone: no subtitle picker')
  assert.equal(await inView(page, '#mediaChordRow'), true, 'phone: the chord row is in view')
  assert.equal(await inView(page, '#songScoreBtn'), true, 'phone: Score is in view')
  await page.waitForTimeout(500)
  assert.equal(await page.locator('#songNotationPanel').isVisible(), false, 'phone: the score waits for the Score button')
  await shots(page, '390-player')
  await page.locator('#songScoreBtn').tap()
  await page.locator('#songNotationPanel .notation-menu-btn').waitFor({ state: 'visible' })
  await page.waitForTimeout(500)
  assert.equal(await page.locator('#songNotationPanel .notation-more').count(), 0, 'phone: there is no More button')
  for (const c of ['.notation-play', '.notation-metro', '.notation-mute', '.notation-menu-btn']) {
    assert.equal(await inView(page, '#songNotationPanel ' + c), true, `phone: ${c} is in view`)
  }
  assert.equal(await inView(page, '#songScoreBtn'), true, 'phone: Score stays in view')
  const sb = await page.locator('#songNotationPanel .notation-score').boundingBox()
  assert(sb && sb.y < 844 - 30 && sb.height >= 30, 'phone: the score box is in view ' + JSON.stringify(sb))
  // Nothing covers the notation controls (the speak-over bar included).
  const covered = await page.evaluate(() => [...document.querySelectorAll('#songNotationPanel .notation-controls button')].filter(b => {
    const r = b.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return r.width > 0 && !(hit && b.contains(hit))
  }).map(b => b.className))
  assert.deepEqual(covered, [], 'phone: notation controls are not covered')
  await shots(page, '390-default')
  await openScoreMenu(page, '#songNotationPanel')
  await shots(page, '390-menu')
  for (const c of ['.notation-names', '.notation-sync-toggle', '.notation-fill', '.notation-change']) assert.equal(await inView(page, '#songNotationPanel ' + c), true, `phone: ${c} is in the menu, in view`)
  await page.locator('#songNotationPanel .notation-menu-btn').tap()
  await openSyncBar(page, '#songNotationPanel')
  await shots(page, '390-sync')
  const open = await page.locator('#songNotationPanel .notation-score').boundingBox()
  assert(open && open.height >= 60, 'phone: the score keeps 60 px with the sync bar open ' + JSON.stringify(open))
  await shots(page, '390-score')
  await page.locator('#songNotationPanel .notation-bar1').tap()
  await page.locator('#songScoreBtn').tap()
  assert.equal(await page.locator('#songNotationPanel').isVisible(), false)
  assert.deepEqual(errors, [])
  await page.close()
}

// A signed-out guest gets the read-only panel a guest sees for a YouTube song:
// no way to import or change a score, and no score is held for the song.
async function guest(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
  await pick(page, [wav('guest.wav')], 'local:guest')
  await page.locator('#songScoreBtn[aria-pressed="false"]').click()
  const panel = page.locator('#songNotationPanel')
  await panel.locator('.notation-empty').waitFor({ state: 'visible' })
  assert.equal(await panel.locator('.notation-sources').isVisible(), false, 'guest: no score sources')
  assert.equal(await panel.getByRole('button', { name: /Import score/ }).filter({ visible: true }).count(), 0, 'guest: no Import score')
  for (const c of ['.notation-sync-toggle', '.notation-bar1', '.notation-tap', '.notation-menu']) assert.equal(await panel.locator(c).isVisible(), false, 'guest: no ' + c)
  assert.equal(await page.evaluate(() => window._songChanges.open('local:guest').then(o => o.notation)), null, 'guest: no score is held')
  assert.equal(await page.evaluate(() => window.srts.some(s => s.link === 'local:guest')), false, 'guest: no entry')
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const dir = process.env.CUPITOR_SHOTS
  const shots = async (page, name) => { if (dir) await page.screenshot({ path: require('node:path').join(dir, name + '.png') }) }
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    await guest(browser)
    await desktop(browser, shots)
    await phone(browser, shots)
    console.log('The local player shows the chord row and the song score in music')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
