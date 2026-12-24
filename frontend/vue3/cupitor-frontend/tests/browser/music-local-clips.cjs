// Clips of a local song: made from the local view, they play in the Playlist
// player from the session file list, from the clip start to the clip end. The
// Player panel's score controls steer the local element for a local card and
// YouTube for a YouTube card. After a reload the file list is empty: the player
// stops on the card with the pick prompt and never skips it; picking the right
// file plays that card. Real clicks throughout; at 1280x720 and on a 390x844 phone.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml, stubYoutube, openSyncBar, openScoreMenu, clickInScoreMenu, openMusicClipPractice } = require('./music-page.cjs')

const STEM = 'Moon River - practice'
const LINK = 'local:' + STEM
const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const wav = (name, seconds = 20) => ({ name, mimeType: 'audio/wav', buffer: makeWav(seconds) })
const PROMPT = `Pick ${STEM} to play this clip`

const clipEl = '#recPlayingAudio .rec-pa-el'
const lastCard = page => page.evaluate(() => {
  const cards = Object.values(window._recordings).flatMap(r => (r.items && r.items.Manual && r.items.Manual.Card) || [])
  return JSON.parse(JSON.stringify(cards[cards.length - 1]))
})

// No YouTube call ever names a local link.
async function spyYoutube(page) {
  await page.evaluate(() => {
    window.__ytLocal = []
    for (const k of ['loadVideoById', 'cueVideoById']) {
      const real = window.ytPlayer[k]
      window.ytPlayer[k] = v => { const id = typeof v === 'string' ? v : v && v.videoId; if (String(id).startsWith('local:')) window.__ytLocal.push(k + ' ' + id); return real(v) }
    }
  })
}

async function seedSong(page) {
  const name = baseOf(STEM)
  await fakeScoreRepo(page, { [DIR + name + '.notation.json']: JSON.stringify(stored, null, 1) + '\n' })
  await page.evaluate(([l, n]) => window.srts.push({ link: l, name: n, source: 'local' }), [LINK, name])
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlaySrcTgtGapSeconds: 0, recPlayShuffle: false, recPlayLoop: 'off', recManualPlaybackMode: 'both' }))
}

async function pickSong(page, file) {
  await page.setInputFiles('#localFiles', [file])
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.link === l && document.body.classList.contains('local-media-mode'), LINK)
  await page.locator('#localMedia audio').evaluate(a => a.pause())
}

// Opens the playlist and presses ▶ on its card number `idx` (a real click).
async function playFrom(page, idx) {
  await page.evaluate(() => window.openRecordingReviewDialog())
  const btn = page.locator('#recordingReviewDialog .rec-play-from').nth(idx)
  const before = await page.evaluate(() => window._recPlaySessionToken)
  await btn.scrollIntoViewIfNeeded()
  await btn.click()
  await page.waitForFunction(() => window._playingRecording)
  // The click landed: it started a new session at once.
  await page.waitForFunction(t => window._recPlaySessionToken !== t, before)
}

async function makeClips(page) {
  // Select lines and Send: the C line, 1 s to 3 s.
  const panel = page.locator('#localCaptionPanel')
  await panel.locator('.cup-sub-cue').nth(3).waitFor()
  await panel.locator('[data-act=pick]').click()
  await panel.locator('.cup-sub-cue').nth(0).locator('input[type=checkbox]').check()
  await panel.locator('[data-act=send]').click()
  const dialog = page.locator('.ui-dialog', { hasText: 'Make a clip' })
  await dialog.waitFor({ state: 'visible' })
  // The playlist list opens above the dialog, and an option can be picked with a real click.
  await dialog.locator('.select2-selection').click()
  const option = page.locator('.select2-container--open .select2-results__option').first()
  await option.waitFor({ state: 'visible' })
  assert.equal(await option.evaluate(o => { const b = o.getBoundingClientRect(); return o.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)) }), true,
    'the playlist list is not hidden behind the dialog')
  await option.click()
  assert.equal(await page.locator('.select2-container--open').count(), 0, 'picking closes the list')
  await dialog.getByRole('button', { name: 'Add card' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const clip = await lastCard(page)
  assert.equal(clip.mediaKind, 'local')
  assert.equal(clip.mediaUrl, LINK)
  assert.equal(clip.mediaVideoId, LINK)
  assert.equal(clip.startTimestamp, 1)
  assert.equal(clip.endTimestamp, 3)
  assert.equal(clip.source, 'C')
  assert.deepEqual(clip.notation, stored, 'the clip holds a copy of the song score')

  // A second clip: the G line, 3 s to 5 s.
  await page.locator('#localMedia audio').evaluate(a => a.pause())
  const boxes = panel.locator('.cup-sub-cue input[type=checkbox]')
  if (!(await boxes.nth(1).isVisible())) await panel.locator('[data-act=pick]').click()
  if (await boxes.nth(0).isChecked()) await boxes.nth(0).uncheck()
  await boxes.nth(1).check()
  await panel.locator('[data-act=send]').click()
  await dialog.waitFor({ state: 'visible' })
  await dialog.getByRole('button', { name: 'Add card' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const second = await lastCard(page)
  assert.deepEqual([second.mediaKind, second.mediaUrl, second.startTimestamp, second.endTimestamp], ['local', LINK, 3, 5])
  assert.equal(await page.evaluate(() => document.body.innerText.includes('Clips work for YouTube songs.')), false, 'no YouTube-only message for a local song')
}

async function desktop(browser, shots) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await spyYoutube(page)
  await seedSong(page)
  await pickSong(page, wav(STEM + '.wav'))
  await makeClips(page)

  // Clips 2 and 3 are the ones just made. A third card: a later stretch of the
  // same song (for the score controls), and a YouTube clip with a score.
  await page.evaluate(([link, xml]) => {
    const name = window._recording.currentName
    const late = window._addMusicClip(name, { videoId: link, start: 10, end: 16, label: 'late' })
    late.notation = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 10, bpm: 60, marks: [] } }
    const yt = window._addMusicClip(name, { videoId: 'testVideo01', start: 20, end: 40, label: 'yt' })
    yt.notation = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 20, bpm: 60, marks: [] } }
  }, [LINK, scoreXml])
  const cards = await page.evaluate(() => window._recording.items.Manual.Card.map(c => c.source))
  assert.deepEqual(cards, ['C', 'G', 'late', 'yt'])

  // The playlist plays clip 1 in the player's own element: 1 s to 3 s.
  await page.evaluate(sel => {
    window.__clipTimes = []
    setInterval(() => { const a = document.querySelector(sel); if (a && window._playingRecording && window._recPlayIndex === 0) window.__clipTimes.push(a.currentTime) }, 30)
  }, clipEl)
  await playFrom(page, 0)
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime > 0 }, clipEl)
  const startedAt = await page.locator(clipEl).evaluate(a => a.currentTime)
  assert(startedAt >= 0.95 && startedAt < 1.6, 'the clip starts at 1 s: ' + startedAt)
  await openSyncBar(page, '#notationPanel')
  assert.match(await page.locator('#recPlayingBanner').innerText(), /\bC\b/, 'the clip title (its chords) shows')
  assert.equal(await page.locator('#recPlayingAudio').isVisible(), true, 'the compact audio bar shows')
  await shots(page, '1280-player')
  // It stops at 3 s and the player moves on to the next card.
  await page.waitForFunction(() => window._recPlayIndex === 1, null, { timeout: 8000 })
  const latest = await page.evaluate(() => Math.max(...window.__clipTimes))
  assert(latest >= 2.8 && latest <= 3.35, 'the clip stops at 3 s: ' + latest)
  // While the player shows, Copy card's playlist list opens above its dialog too.
  await page.evaluate(() => { window._recordings['Other list'] = { items: {} }; window.openRecordingReviewDialog() })
  await page.locator('#recordingReviewDialog .rec-copy-to').first().click()
  const copy = page.locator('.ui-dialog', { hasText: 'Copy card' })
  await copy.waitFor({ state: 'visible' })
  await copy.locator('.select2-selection').click()
  const pick = page.locator('.select2-container--open .select2-results__option').first()
  await pick.waitFor({ state: 'visible' })
  assert.equal(await pick.evaluate(o => { const b = o.getBoundingClientRect(); return o.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)) }), true,
    'the Copy card playlist list is not hidden behind its dialog')
  await page.keyboard.press('Escape')
  await copy.getByRole('button', { name: 'Cancel' }).click()
  await copy.waitFor({ state: 'hidden', timeout: 2000 })   // one click closes it
  await page.evaluate(() => { $('#recordingReviewDialog').dialog('close'); delete window._recordings['Other list'] })
  // Two dialogs over the player: one click on a button of the older one counts.
  await page.evaluate(() => {
    window.__liftClicks = 0
    ;[['A', 10], ['B', 420]].forEach(([n, x]) => {
      $(`<div id="liftTest${n}">${n}</div>`).dialog({ title: 'Lift ' + n, width: 300, buttons: [{ text: 'Count ' + n, click() { window.__liftClicks++ } }] })
      $(`#liftTest${n}`).closest('.ui-dialog').css({ left: x + 'px', top: '80px' })
    })
  })
  const at = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent === 'Count A').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] })
  await page.mouse.click(at[0], at[1])
  assert.equal(await page.evaluate(() => window.__liftClicks), 1, 'one click on the older dialog counts')
  await page.evaluate(() => { $('#liftTestA, #liftTestB').dialog('destroy').remove() })
  // The clips may have played to the end meanwhile.
  if (await page.locator('#recPlayingCloseBtn').isVisible()) await page.locator('#recPlayingCloseBtn').click()
  await page.waitForFunction(() => !window._playingRecording)

  // Score controls of the Player panel act on the local element for a local card.
  await playFrom(page, 2)
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && a.currentTime >= 10 }, clipEl)
  await page.locator('#recPlayingPauseBtn').click()
  await page.waitForFunction(() => window._recPlayPaused)
  await page.evaluate(sel => { window.__yt.time = 33; document.querySelector(sel).currentTime = 12 }, clipEl)
  const panel = page.locator('#notationPanel')
  await openSyncBar(page, panel)
  await openSyncBar(page, panel)
  await panel.locator('.notation-bar1').click()
  await page.waitForFunction(() => window._recording.items.Manual.Card[2].notation.timing.anchor !== 10)
  assert.equal(await page.evaluate(() => window._recording.items.Manual.Card[2].notation.timing.anchor), 12, 'bar 1 reads the local element time')
  // Fill reads the local element's length: NaN leaves the chords unclamped.
  await page.locator(clipEl).evaluate(a => Object.defineProperty(a, 'duration', { configurable: true, get: () => NaN }))
  await openScoreMenu(page, panel)
  await panel.locator('.notation-fill:not([disabled])').waitFor()
  await openScoreMenu(page, panel)
  await panel.locator('.notation-fill').click()
  await panel.locator('.notation-fill-box').waitFor({ state: 'visible' })
  const unclamped = await panel.locator('.notation-fill-list li').count()
  assert(unclamped > 2, 'Fill lines are not clamped away: ' + unclamped)
  await panel.locator('.notation-fill-box button', { hasText: 'Cancel' }).click()
  // A real length clamps them to it.
  await page.locator(clipEl).evaluate(a => Object.defineProperty(a, 'duration', { configurable: true, get: () => 30 }))
  await openScoreMenu(page, panel)
  await panel.locator('.notation-fill').click()
  await panel.locator('.notation-fill-box').waitFor({ state: 'visible' })
  const clamped = await panel.locator('.notation-fill-list li').count()
  assert(clamped > 0 && clamped < unclamped, `Fill clamps to the local length: ${clamped} of ${unclamped}`)
  await panel.locator('.notation-fill-box button', { hasText: 'Cancel' }).click()
  // Play notation pauses and mutes the local element; YouTube is untouched.
  await page.evaluate(() => { window.__yt.state = 1 })
  await page.locator('#recPlayingPauseBtn').click()
  await page.waitForFunction(sel => !document.querySelector(sel).paused, clipEl)
  await panel.locator('.notation-mute').check()
  await panel.getByRole('button', { name: 'Play notation' }).click()
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a.paused && a.muted }, clipEl)
  assert.equal(await page.evaluate(() => window.__yt.state), 1, 'the YouTube stub is untouched')
  assert.equal(await page.evaluate(() => window.__yt.muted), false, 'YouTube is not muted')
  const stop = panel.getByRole('button', { name: 'Stop' })
  if (await stop.count()) await stop.click()
  await page.waitForFunction(sel => !document.querySelector(sel).muted, clipEl)

  // Next: the YouTube card in the same session steers YouTube, not the element.
  await page.locator('#recPlayingNextBtn').click()
  await page.waitForFunction(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source === 'yt')
  await page.waitForFunction(() => window.__yt.id === 'testVideo01' && !window.seekRequestProcessing)
  await page.locator('#recPlayingPauseBtn').click()
  await page.waitForFunction(() => window._recPlayPaused)
  const localTime = await page.locator(clipEl).evaluate(a => a.currentTime)
  await page.evaluate(() => { window.__yt.time = 25 })
  await openSyncBar(page, panel)
  await panel.locator('.notation-bar1').click()
  await page.waitForFunction(() => window._recording.items.Manual.Card[3].notation.timing.anchor === 25)
  assert.equal(await page.evaluate(() => window._recording.items.Manual.Card[3].notation.timing.anchor), 25, 'bar 1 reads YouTube for a YouTube card')
  await page.evaluate(() => { window.__yt.state = 1 })
  await panel.getByRole('button', { name: 'Play notation' }).click()
  await page.waitForFunction(() => window.__yt.state === 2 && window.__yt.muted)
  const el = await page.locator(clipEl).evaluate(a => ({ muted: a.muted, time: a.currentTime }))
  assert.equal(el.muted, false, 'the local element is not muted for a YouTube card')
  assert(Math.abs(el.time - localTime) < 0.01, 'the local element is not seeked for a YouTube card')
  if (await stop.count()) await stop.click()
  await page.evaluate(() => window.stopPlayingRecording())
  await page.waitForFunction(() => !window._playingRecording)

  // A reload empties the file list. The player stops on the card with the prompt.
  // The device store syncs the playlist first; a reload while it is pending asks to leave.
  await page.waitForFunction(() => !(window.cupitorUserData && window.cupitorUserData.status && window.cupitorUserData.status.pending))
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await stubYoutube(page)
  await spyYoutube(page)
  await seedSong(page)
  assert.deepEqual(await page.evaluate(() => window._recording.items.Manual.Card.map(c => c.source)), ['C', 'G', 'late', 'yt'], 'the cards survive the reload')
  await playFrom(page, 0)
  const prompt = page.locator('#localClipPrompt')
  await prompt.waitFor({ state: 'visible' })
  assert.equal((await prompt.locator('.local-song-prompt-text').innerText()).trim(), PROMPT)
  await page.waitForTimeout(1500)
  assert.equal(await page.evaluate(() => window._recPlayIndex), 0, 'the player does not advance')
  assert.equal(await page.evaluate(() => window._playingRecording), true, 'the player keeps waiting')
  await shots(page, '1280-prompt')
  // A wrong file keeps the prompt with the wrong-file message.
  await prompt.locator('input[type=file]').setInputFiles(wav('Other song.wav'))
  await page.waitForFunction(t => document.querySelector('#localClipPrompt .local-song-prompt-text').textContent === t,
    `That is Other song.wav; this song needs ${STEM}.`)
  assert.equal(await prompt.isVisible(), true, 'the prompt stays open')
  assert.equal(await page.evaluate(() => window._recPlayIndex), 0)
  // The right file, in another case and extension, plays that card from 1 s.
  await prompt.locator('input[type=file]').setInputFiles(wav('MOON RIVER - Practice.WAV'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime >= 0.95 }, clipEl)
  assert.equal(await page.evaluate(() => window._recPlayIndex), 0, 'the same card plays')
  await page.waitForFunction(() => window._recPlayIndex === 1, null, { timeout: 8000 })
  await page.evaluate(() => window.stopPlayingRecording())

  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [], 'no YouTube call names a local link')
  assert.deepEqual(errors, [])
  await page.close()
}

// The phone: the player and the prompt fit.
async function phone(browser, shots) {
  const { page, errors } = await openMusicPage(browser, { width: 390, height: 844, mobile: true, signedIn: true })
  await spyYoutube(page)
  await seedSong(page)
  await page.evaluate(([link, xml]) => {
    const name = window._recording.currentName
    const c = window._addMusicClip(name, { videoId: link, start: 1, end: 3 })
    c.notation = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 1, bpm: 60, marks: [] } }
  }, [LINK, scoreXml])
  await playFrom(page, 0)
  const prompt = page.locator('#localClipPrompt')
  await prompt.waitFor({ state: 'visible' })
  const box = await page.locator('.ui-dialog:has(#localClipPrompt)').boundingBox()
  assert(box && box.x >= 0 && box.x + box.width <= 391 && box.y >= 0, 'phone: the prompt fits ' + JSON.stringify(box))
  await shots(page, '390-prompt')
  await prompt.locator('input[type=file]').setInputFiles(wav(STEM + '.wav'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime >= 0.95 }, clipEl)
  await openSyncBar(page, '#notationPanel')
  await shots(page, '390-player')
  await page.evaluate(() => window.stopPlayingRecording())
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// An MP4 clip plays in the panel's <video>, where the audio bar would be.
async function videoFile(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await spyYoutube(page)
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlayLoop: 'off' }))
  // A WAV under an .mp4 name: the browser sniffs the bytes, the app goes by the name.
  await page.setInputFiles('#localFiles', [{ name: 'Film.mp4', mimeType: 'video/mp4', buffer: makeWav(20) }])
  await page.waitForFunction(() => window.mediaBeingPlayed && window.mediaBeingPlayed.link === 'local:Film')
  await page.evaluate(() => window._addMusicClip(window._recording.currentName, { videoId: 'local:Film', start: 1, end: 3, label: 'C' }))
  await playFrom(page, 0)
  await page.waitForFunction(() => { const v = document.querySelector('#recPlayingAudio .rec-pa-video'); return v && !v.paused && v.currentTime >= 0.95 })
  assert.equal(await page.locator('#recPlayingAudio .rec-pa-video').isVisible(), true, 'the video shows')
  assert.equal(await page.locator(clipEl).isVisible(), false, 'the audio bar gives way to the video')
  await page.evaluate(() => window.stopPlayingRecording())
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// Clip A played, then clip B of a file not picked: B's prompt shows and the
// Player panel has no media, so Bar 1 saves nothing to B and the bar is empty.
// A corrupt file shows an error and the player moves on, also on a replay.
async function staleAndCorrupt(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await spyYoutube(page)
  await seedSong(page)
  await pickSong(page, wav(STEM + '.wav'))
  await page.evaluate(([link, xml]) => {
    const name = window._recording.currentName
    const score = anchor => ({ xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor, bpm: 60, marks: [] } })
    window._addMusicClip(name, { videoId: link, start: 1, end: 3, label: 'A' }).notation = score(1)
    window._addMusicClip(name, { videoId: 'local:Blue Bossa', start: 1, end: 3, label: 'B' }).notation = score(1)
    window._addMusicClip(name, { videoId: 'local:Broken', start: 1, end: 3, label: 'C' })
    window._addMusicClip(name, { videoId: 'testVideo01', start: 20, end: 40, label: 'D' })
    window.__toasts = []
    new MutationObserver(() => { const t = document.getElementById('recPlayNavToast'); if (t && t.textContent) window.__toasts.push(t.textContent) })
      .observe(document.body, { subtree: true, childList: true, characterData: true })
  }, [LINK, scoreXml])
  const now = () => page.evaluate(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source)
  await playFrom(page, 0)
  // A plays to its end; then B has no file.
  const prompt = page.locator('#localClipPrompt')
  await prompt.waitFor({ state: 'visible' })
  assert.equal(await now(), 'B')
  assert.equal((await prompt.locator('.local-song-prompt-text').innerText()).trim(), 'Pick Blue Bossa to play this clip')
  const bar1 = page.locator('#notationPanel .notation-bar1')
  await openSyncBar(page, '#notationPanel')
  await bar1.click()
  await page.waitForTimeout(600)
  const b = await page.evaluate(() => window._recording.items.Manual.Card.find(c => c.source === 'B').notation.timing.anchor)
  assert.equal(b, 1, "Bar 1 does not save clip A's time to clip B")
  assert.equal(await page.locator(clipEl).evaluate(a => a.getAttribute('src')), null, "the empty bar holds no other clip's file")
  // Next leaves B; C's prompt takes a corrupt file: an error shows and the player moves on.
  await page.locator('#recPlayingNextBtn').click()
  await page.waitForFunction(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source === 'C')
  await page.waitForFunction(() => document.querySelector('#localClipPrompt .local-song-prompt-text').textContent === 'Pick Broken to play this clip')
  await prompt.locator('input[type=file]').setInputFiles({ name: 'Broken.wav', mimeType: 'audio/wav', buffer: Buffer.from('not a wav file at all') })
  await page.waitForFunction(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source === 'D', null, { timeout: 15000 })
  assert(await page.evaluate(() => window.__toasts.includes("Couldn't play Broken.wav.")), 'the error shows')
  // Replaying C (the element still holds the failed file) fails again and moves on, never hangs.
  await page.evaluate(() => { window.__toasts = [] })
  await page.locator('#recPlayingPrevBtn').click()
  await page.waitForFunction(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source === 'C')
  await page.waitForFunction(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source === 'D', null, { timeout: 15000 })
  assert(await page.evaluate(() => window.__toasts.includes("Couldn't play Broken.wav.")), 'the error shows on a replay')
  await page.evaluate(() => window.stopPlayingRecording())
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// A newer run's prompt is its own: playing the waiting card again, or going
// on from one waiting card to another, keeps the prompt up; picking plays it.
async function promptOwner(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
  await spyYoutube(page)
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlayLoop: 'off' }))
  await page.evaluate(() => {
    window._addMusicClip(window._recording.currentName, { videoId: 'local:Blue Bossa', start: 1, end: 3, label: 'B' })
    window._addMusicClip(window._recording.currentName, { videoId: 'local:Night Train', start: 1, end: 3, label: 'N' })
  })
  const prompt = page.locator('#localClipPrompt')
  const text = () => prompt.locator('.local-song-prompt-text').innerText()
  await playFrom(page, 0)
  await prompt.waitFor({ state: 'visible' })
  assert.equal((await text()).trim(), 'Pick Blue Bossa to play this clip')
  // The same card again.
  await playFrom(page, 0)
  await page.waitForTimeout(900)
  assert.equal(await prompt.isVisible(), true, 'playing the card again keeps the prompt up')
  // On to the next waiting card.
  await page.evaluate(() => { const $d = $('#recordingReviewDialog'); if ($d.dialog('isOpen')) $d.dialog('close') })
  await page.locator('#recPlayingNextBtn').click()
  await page.waitForFunction(() => window._recPlayCurrentItem && window._recPlayCurrentItem.source === 'N')
  await page.waitForTimeout(900)
  assert.equal(await prompt.isVisible(), true, "the next card's prompt stays up")
  assert.equal((await text()).trim(), 'Pick Night Train to play this clip')
  await prompt.locator('input[type=file]').setInputFiles(wav('Night Train.wav'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime >= 0.95 }, clipEl)
  await page.evaluate(() => window.stopPlayingRecording())
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// Under a clip the score shows only the bars the clip plays (bars 1 and 2 of 24 here), until Clip bars only is
// unticked. The choice is kept across a reload. A score that is not synced shows whole and has no such checkbox.
async function clipBarsOnly(browser, shots) {
  const P = '#practiceMode .practice-notation'
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
  const bars = () => page.locator(`${P} .notation-score-inner:not([hidden]) .vf-measure`).count()
  const settled = async want => { await page.waitForFunction(([sel, want]) => { const n = document.querySelectorAll(sel).length; return want === 'few' ? n > 0 && n <= 4 : n >= 24 }, [`${P} .notation-score-inner:not([hidden]) .vf-measure`, want]) }
  const toggle = page.locator(`${P} .notation-clip-bars`)
  await page.evaluate(() => localStorage.removeItem('cupitor:notationClipBars'))
  await openMusicClipPractice(page)
  await openScoreMenu(page, P)
  await toggle.waitFor({ state: 'visible' })
  assert.equal(await toggle.isChecked(), true, 'Clip bars only is on by default')
  assert.match(await page.locator(`${P} .notation-clip-bars-label`).innerText(), /Clip bars only/)
  await settled('few')
  assert.equal(await bars(), 2, 'only the two bars of the clip are drawn')
  await page.waitForTimeout(400)
  await shots(page, 'clip-bars-on')
  await openScoreMenu(page, P)
  await toggle.uncheck()
  await settled('all')
  await page.waitForTimeout(400)
  await shots(page, 'clip-bars-off')
  assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:notationClipBars')), '0')
  // Remembered: after a reload the box is still off and the whole score shows.
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await stubYoutube(page)
  await openMusicClipPractice(page)
  await openScoreMenu(page, P)
  await toggle.waitFor({ state: 'visible' })
  assert.equal(await toggle.isChecked(), false, 'the choice is remembered after a reload')
  await settled('all')
  await openScoreMenu(page, P)
  await toggle.check()
  await settled('few')
  // Not synced: no checkbox, the whole score.
  await page.evaluate(() => { window.closePracticeMode && window.closePracticeMode() })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await stubYoutube(page)
  await openMusicClipPractice(page, undefined, { anchor: null, bpm: 60, marks: [] })
  await settled('all')
  await openScoreMenu(page, P)
  assert.equal(await page.locator(`${P} .notation-names`).isVisible(), true, 'the menu is open')
  assert.equal(await page.locator(`${P} .notation-clip-bars-label`).isVisible(), false, 'no checkbox before bar 1 is set')
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const dir = process.env.CUPITOR_SHOTS
  const shots = async (page, name) => { if (dir) await page.screenshot({ path: require('node:path').join(dir, name + '.png') }) }
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    await promptOwner(browser)
    await desktop(browser, shots)
    await clipBarsOnly(browser, shots)
    await phone(browser, shots)
    await videoFile(browser)
    await staleAndCorrupt(browser)
    console.log('Local clips play in the Playlist player and wait on the pick prompt')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
