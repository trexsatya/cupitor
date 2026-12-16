// Clips of a local song in Practice: Play runs the clip from its start to its
// end in Practice's own element (the compact audio bar for a WAV, a video for
// an MP4), Speed and Loop apply, the score panel steers that element, and a
// speak-over take records and plays back over it. Opening Practice stops the
// Playlist player's clip, and the Practice panel never reads the player's
// element. After a reload, Play shows the clip prompt; picking the file plays
// the clip. Real clicks throughout; at 1280x720 and on a 390x844 phone.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, scoreXml, stubYoutube } = require('./music-page.cjs')

const STEM = 'Moon River - practice'
const LINK = 'local:' + STEM
const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 1, bpm: 60, marks: [] } }
const wav = (name, seconds = 20) => ({ name, mimeType: 'audio/wav', buffer: makeWav(seconds) })
const PROMPT = `Pick ${STEM} to play this clip`

const AUDIO = '#practiceAudio .rec-pa-clip'
const VIDEO = '#practiceAudio .rec-pa-video'
const PLAYER_EL = '#recPlayingAudio .rec-pa-el'

// A fake native recorder, as local-speakover.cjs uses: no real microphone.
const bridge = [data => {
  window.AudioBridge = {
    postMessage(raw) {
      const request = JSON.parse(raw)
      window.__bridgeCalls = window.__bridgeCalls || []
      window.__bridgeCalls.push(request.op)
      const results = { ensureMicPerm: 'granted', recordStart: 'file:///test-take.m4a', recordStop: 'file:///test-take.m4a',
        load: data, delete: true, recordCancel: true }
      queueMicrotask(() => { if (window.__cupAudio) window.__cupAudio({ rid: request.rid, result: results[request.op] }) })
    },
  }
}, 'data:audio/wav;base64,' + makeWav(1).toString('base64')]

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
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlaySrcTgtGapSeconds: 0, recPlayShuffle: false,
    recPlayLoop: 'off', recManualPlaybackMode: 'both', practiceSpeedOptions: [1, 0.75], practicePlaybackRate: 1, playbackSpeed: 1,
    practiceSpeakOver: true, practiceLoopSilenceSeconds: 0 }))
}

async function pickSong(page, file, link = LINK) {
  await page.setInputFiles('#localFiles', [file])
  await page.waitForFunction(l => window.mediaBeingPlayed && window.mediaBeingPlayed.link === l && document.body.classList.contains('local-media-mode'), link)
  await page.locator('#localMedia audio, #localMedia video').evaluateAll(els => els.forEach(a => a.pause()))
}

// Clips of the song with a score: A (1 s to 3 s), B of a song whose file is not picked.
async function addClips(page, link = LINK) {
  await page.evaluate(([link, xml]) => {
    const name = window._recording.currentName
    const score = anchor => ({ xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor, bpm: 60, marks: [] } })
    window._addMusicClip(name, { videoId: link, start: 1, end: 3, label: 'A' }).notation = score(1)
    window._addMusicClip(name, { videoId: 'local:Blue Bossa', start: 1, end: 3, label: 'B' }).notation = score(1)
  }, [link, scoreXml])
}

async function playFrom(page, idx) {
  await page.evaluate(() => window.openRecordingReviewDialog())
  await page.locator('#recordingReviewDialog .rec-play-from').nth(idx).click()
  await page.waitForFunction(() => window._playingRecording)
}

// The practice element's times while it plays, every 30 ms.
async function trackTimes(page, sel) {
  await page.evaluate(sel => {
    window.__times = []
    clearInterval(window.__timer)
    window.__timer = setInterval(() => { const a = document.querySelector(sel); if (a && !a.paused) window.__times.push(a.currentTime) }, 30)
  }, sel)
}
// Practice fades its controls while a clip plays; a tap on the card brings them back.
async function control(page, sel) {
  if (await page.evaluate(() => document.body.classList.contains('study-controls-hidden'))) {
    const card = await page.locator('#practiceMode .practice-card').boundingBox()
    await page.mouse.click(card.x + 8, card.y + 8)
    await page.waitForFunction(() => !document.body.classList.contains('study-controls-hidden'))
  }
  await page.locator(sel).click()
}
const anchorOf = (page, label) => page.evaluate(l => window._recording.items.Manual.Card.find(c => c.source === l).notation.timing.anchor, label)
const playing = (page, sel) => page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime > 0 }, sel)

async function desktop(browser, shots) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true, init: bridge })
  await spyYoutube(page)
  await seedSong(page)
  await pickSong(page, wav(STEM + '.wav'))
  await addClips(page)

  // The Playlist player plays A; opening Practice from it stops that clip.
  await playFrom(page, 0)
  await playing(page, PLAYER_EL)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('p')
  await page.waitForFunction(() => window._practiceActive)
  await page.waitForFunction(sel => document.querySelector(sel).paused, PLAYER_EL)
  await page.waitForTimeout(300)
  assert.equal(await page.locator(PLAYER_EL).evaluate(a => a.paused), true, "Practice stops the player's clip")
  const panel = page.locator('#practiceMode .practice-notation')
  await panel.locator('.notation-bar1').waitFor({ state: 'visible' })
  // The Practice panel never reads the player's element, even for the same card.
  await page.locator(AUDIO).waitFor({ state: 'visible' })
  await page.locator(PLAYER_EL).evaluate(a => { a.currentTime = 15 })
  await page.waitForTimeout(200)
  await panel.locator('.notation-bar1').click()
  await page.waitForTimeout(400)
  assert.notEqual(await anchorOf(page, 'A'), 15, "Bar 1 in Practice does not save the player's time")

  // Play: from 1 s to 3 s in the compact audio bar.
  await trackTimes(page, AUDIO)
  await page.locator('#practiceMode .practice-play').click()
  await playing(page, AUDIO)
  const startedAt = await page.locator(AUDIO).evaluate(a => a.currentTime)
  assert(startedAt >= 0.95 && startedAt < 1.6, 'the clip starts at 1 s: ' + startedAt)
  assert.equal(await page.locator(VIDEO).isVisible(), false, 'no video for a WAV')
  assert.equal(await page.locator('#youtubePlayer').isVisible(), false, 'no YouTube slot')
  await shots(page, '1280-wav')
  await page.waitForFunction(sel => document.querySelector(sel).paused, AUDIO, { timeout: 8000 })
  const last = await page.evaluate(() => Math.max(...window.__times))
  assert(last >= 2.8 && last <= 3.35, 'the clip stops at 3 s: ' + last)

  // Speed 0.75×.
  await control(page, '#practiceMode .practice-speed')
  assert.equal((await page.locator('#practiceMode .practice-speed').innerText()).trim(), '0.75×')
  const remembered = await page.evaluate(() => window._appSettings.recAudioPlaybackRate)
  await page.locator('#practiceMode .practice-play').click()
  await playing(page, AUDIO)
  assert.equal(await page.locator(AUDIO).evaluate(a => a.playbackRate), 0.75, 'Speed applies')
  // A guard: Practice's elements do not save hand speed changes today, so this
  // fails only if one is ever wired to and the clip's rate is not set as applied.
  assert.equal(await page.evaluate(() => window._appSettings.recAudioPlaybackRate), remembered, 'the clip speed is not saved as a hand change')
  await control(page, '#practiceMode .practice-speed')
  assert.equal(await page.locator(AUDIO).evaluate(a => a.playbackRate), 1, 'a speed change applies at once')
  await page.waitForFunction(sel => document.querySelector(sel).paused, AUDIO, { timeout: 8000 })

  // Loop: it goes back to the start at the end.
  await trackTimes(page, AUDIO)
  await page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle').click()
  await page.waitForFunction(() => {
    const t = window.__times, hi = t.findIndex(x => x >= 2.7)
    return hi >= 0 && t.slice(hi).some(x => x < 1.6)
  }, null, { timeout: 10000 })
  await page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle').click()
  await page.waitForFunction(sel => document.querySelector(sel).paused, AUDIO)

  // The score panel: Bar 1 reads the element, Play notation mutes and pauses it, Note names show.
  await page.locator(AUDIO).evaluate(a => { a.currentTime = 2 })
  await panel.locator('.notation-bar1').click()
  await page.waitForFunction(() => window._recording.items.Manual.Card.find(c => c.source === 'A').notation.timing.anchor === 2)
  await page.evaluate(() => { window.__yt.state = 1 })
  await page.locator('#practiceMode .practice-play').click()
  await playing(page, AUDIO)
  await panel.locator('.notation-mute').check()
  const yt = await page.evaluate(() => ({ ...window.__yt }))
  await panel.getByRole('button', { name: 'Play notation' }).click()
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a.paused && a.muted }, AUDIO)
  const after = await page.evaluate(() => ({ ...window.__yt }))
  assert.deepEqual([after.muted, after.state], [yt.muted, yt.state], 'YouTube is left alone')
  const stop = panel.getByRole('button', { name: 'Stop' })
  if (await stop.count()) await stop.click()
  await page.waitForFunction(sel => !document.querySelector(sel).muted, AUDIO)
  await panel.locator('.notation-names').check()
  await panel.locator('.note-name-layer foreignObject').first().waitFor()

  // A speak-over take: Rec pauses the clip, Stop keeps the take, and it plays back at its mark.
  await page.locator('#practiceMode .practice-play').click()
  await page.waitForFunction(sel => document.querySelector(sel).currentTime >= 1.5, AUDIO)
  await page.locator('#practiceMode .prec-toggle').click()
  await page.waitForFunction(() => (window.__bridgeCalls || []).includes('recordStart'))
  await page.waitForFunction(sel => document.querySelector(sel).paused, AUDIO)
  const mark = await page.locator(AUDIO).evaluate(a => a.currentTime)
  await page.waitForTimeout(300)
  await page.evaluate(() => { window.__bridgeCalls = [] })
  await page.locator('#practiceMode .prec-toggle').click()
  await page.locator('#practiceMode .prec-take').first().waitFor()
  // The replay rewinds and plays the clip, then the take sounds at its mark and the clip carries on.
  await page.waitForFunction(() => (window.__bridgeCalls || []).includes('load'), null, { timeout: 8000 })
  await page.waitForFunction(([sel, m]) => { const a = document.querySelector(sel); return !a.paused && a.currentTime > m + 0.2 }, [AUDIO, mark], { timeout: 8000 })

  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [], 'no YouTube call names a local link')
  assert.deepEqual(errors, [])
  await page.close()
}

// B's file is not picked: Bar 1 saves nothing, and Play shows the clip prompt
// over Practice; picking the file plays the clip. Then a reload: the same for A.
async function missing(browser, shots, { width, height, mobile }) {
  const { page, errors } = await openMusicPage(browser, { width, height, mobile, signedIn: true, init: bridge })
  await spyYoutube(page)
  await seedSong(page)
  await pickSong(page, wav(STEM + '.wav'))
  await addClips(page)
  // The player plays A, then Practice opens and goes on to B.
  await playFrom(page, 0)
  await playing(page, PLAYER_EL)
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('p')
  await page.waitForFunction(() => window._practiceActive)
  await page.locator('#practiceMode .practice-next').click()
  await page.waitForFunction(() => window._practiceCards[window._practiceIdx].source === 'B')
  const bar1 = page.locator('#practiceMode .practice-notation .notation-bar1')
  await bar1.waitFor({ state: 'visible' })
  // Every element (the player's and A's in Practice) stands at 7 s; none is B's.
  await page.waitForTimeout(500)
  await page.evaluate(() => document.querySelectorAll('audio, video').forEach(a => { if (a.readyState >= 1) a.currentTime = 7 }))
  await bar1.click()
  await page.waitForTimeout(500)
  assert.equal(await anchorOf(page, 'B'), 1, "Bar 1 does not save another clip's time to B")
  await page.locator('#practiceMode .practice-play').click()
  const prompt = page.locator('#localClipPrompt')
  await prompt.waitFor({ state: 'visible' })
  assert.equal((await prompt.locator('.local-song-prompt-text').innerText()).trim(), 'Pick Blue Bossa to play this clip')
  // The prompt is on top of Practice: a real click reaches its button.
  const pick = prompt.locator('button', { hasText: 'Pick file' })
  const hit = await pick.evaluate(b => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === b })
  assert(hit, 'the prompt sits above Practice')
  const box = await page.locator('.ui-dialog:has(#localClipPrompt)').boundingBox()
  assert(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0, 'the prompt fits ' + JSON.stringify(box))
  await prompt.locator('input[type=file]').setInputFiles(wav('Blue Bossa.wav'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime >= 0.95 }, AUDIO)
  await control(page, '#practiceMode .practice-close')
  await page.waitForFunction(() => !window._practiceActive)
  await page.evaluate(() => window.stopPlayingRecording())

  // A reload empties the file list: Play on A shows the prompt; picking the file plays A.
  await page.waitForFunction(() => !(window.cupitorUserData && window.cupitorUserData.status && window.cupitorUserData.status.pending))
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await stubYoutube(page)
  await spyYoutube(page)
  await seedSong(page)
  await page.evaluate(() => {
    const queue = window._recording.items.Manual.Card.map((it, i) => Object.assign(it, { _recName: window._recording.currentName, _st: 'Manual', _w: 'Card', _idx: i }))
    window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
  })
  await page.locator('#practiceMode .practice-notation .notation-bar1').waitFor({ state: 'visible' })
  await page.locator('#practiceMode .practice-play').click()
  await prompt.waitFor({ state: 'visible' })
  assert.equal((await prompt.locator('.local-song-prompt-text').innerText()).trim(), PROMPT)
  await shots(page, `${width}-prompt`)
  await prompt.locator('input[type=file]').setInputFiles(wav('Other song.wav'))
  await page.waitForFunction(t => document.querySelector('#localClipPrompt .local-song-prompt-text').textContent === t,
    `That is Other song.wav; this song needs ${STEM}.`)
  await prompt.locator('input[type=file]').setInputFiles(wav('MOON RIVER - Practice.WAV'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime >= 0.95 && a.currentTime < 3.4 }, AUDIO)
  if (mobile) await shots(page, `${width}-wav`)
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// An MP4 clip shows its video where the clip's video shows; the audio bar gives way.
async function videoFile(browser, shots, { width, height, mobile }) {
  const { page, errors } = await openMusicPage(browser, { width, height, mobile, signedIn: true, init: bridge })
  await spyYoutube(page)
  await page.evaluate(() => Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlayLoop: 'off' }))
  // A WAV under an .mp4 name: the browser sniffs the bytes, the app goes by the name.
  await page.setInputFiles('#localFiles', [{ name: 'Film.mp4', mimeType: 'video/mp4', buffer: makeWav(20) }])
  await page.waitForFunction(() => window.mediaBeingPlayed && window.mediaBeingPlayed.link === 'local:Film')
  await page.locator('#localMedia video').evaluate(v => v.pause())
  await page.evaluate(xml => {
    const c = window._addMusicClip(window._recording.currentName, { videoId: 'local:Film', start: 1, end: 3, label: 'C' })
    c.notation = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 1, bpm: 60, marks: [] } }
    const queue = window._recording.items.Manual.Card.map((it, i) => Object.assign(it, { _recName: window._recording.currentName, _st: 'Manual', _w: 'Card', _idx: i }))
    window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
  }, scoreXml)
  await page.locator('#practiceMode .practice-notation .notation-bar1').waitFor({ state: 'visible' })
  await page.locator('#practiceMode .practice-play').click()
  await playing(page, VIDEO)
  assert(await page.locator(VIDEO).evaluate(v => v.currentTime >= 0.95), 'the video starts at the clip start')
  assert.equal(await page.locator(VIDEO).isVisible(), true, 'the video shows')
  assert.equal(await page.locator(AUDIO).isVisible(), false, 'the audio bar gives way to the video')
  // The card starts below the video, not under it.
  const m = await page.evaluate(() => ({ v: document.querySelector('#practiceAudio').getBoundingClientRect().bottom,
    n: document.querySelector('#practiceMode .practice-notation').getBoundingClientRect().top }))
  assert(m.n >= m.v - 1, 'the score starts below the video: ' + JSON.stringify(m))
  await shots(page, `${width}-mp4`)
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// The prompt belongs to the run that opened it: a second Play, or X then Play,
// leaves the prompt up, and picking the file plays the card.
async function promptOwner(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true, init: bridge })
  await spyYoutube(page)
  await page.evaluate(xml => {
    Object.assign(window._appSettings, { practiceSpeakOver: true })
    const score = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 1, bpm: 60, marks: [] } }
    window._addMusicClip(window._recording.currentName, { videoId: 'local:Blue Bossa', start: 1, end: 3, label: 'B' }).notation = score
    window._addMusicClip(window._recording.currentName, { videoId: 'local:Night Train', start: 1, end: 3, label: 'N' }).notation = { ...score }
    const queue = window._recording.items.Manual.Card.map((it, i) => Object.assign(it, { _recName: window._recording.currentName, _st: 'Manual', _w: 'Card', _idx: i }))
    window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
  }, scoreXml)
  await page.locator('#practiceMode .practice-notation .notation-bar1').waitFor({ state: 'visible' })
  const prompt = page.locator('#localClipPrompt')
  // Play twice.
  await page.locator('#practiceMode .practice-play').click()
  await prompt.waitFor({ state: 'visible' })
  await page.locator('#practiceMode .practice-play').click()
  await page.waitForTimeout(900)
  assert.equal(await prompt.isVisible(), true, 'a second Play keeps the prompt up')
  await prompt.locator('input[type=file]').setInputFiles(wav('Blue Bossa.wav'))
  await prompt.waitFor({ state: 'hidden' })
  await playing(page, AUDIO)
  // The next card: X, then Play.
  await control(page, '#practiceMode .practice-next')
  await page.waitForFunction(() => window._practiceCards[window._practiceIdx].source === 'N')
  await page.locator('#practiceMode .practice-play').click()
  await prompt.waitFor({ state: 'visible' })
  await page.locator('.ui-dialog:has(#localClipPrompt) .ui-dialog-titlebar-close').click()
  await prompt.waitFor({ state: 'hidden' })
  await page.locator('#practiceMode .practice-play').click()
  await prompt.waitFor({ state: 'visible' })
  await page.waitForTimeout(900)
  assert.equal(await prompt.isVisible(), true, 'X then Play brings the prompt back for good')
  await prompt.locator('input[type=file]').setInputFiles(wav('Night Train.wav'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return a && !a.paused && a.currentTime >= 0.95 }, AUDIO)
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

// Given a reload (no file picked), when Loop is pressed on a local card before
// Play, then its pick prompt shows. Moving to the next card, or closing
// Practice, closes that prompt: it never stays over another card.
async function loopPrompt(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true, init: bridge })
  await spyYoutube(page)
  const open = () => page.evaluate(xml => {
    const score = { xml, source: { kind: 'file', name: 'study.musicxml' }, timing: { anchor: 1, bpm: 60, marks: [] } }
    if (!window._recording.items.Manual) {
      Object.assign(window._appSettings, { practiceSpeakOver: true })
      window._addMusicClip(window._recording.currentName, { videoId: 'local:Blue Bossa', start: 1, end: 3, label: 'B' }).notation = score
      window._addMusicClip(window._recording.currentName, { videoId: 'local:Night Train', start: 1, end: 3, label: 'N' }).notation = { ...score }
    }
    const queue = window._recording.items.Manual.Card.map((it, i) => Object.assign(it, { _recName: window._recording.currentName, _st: 'Manual', _w: 'Card', _idx: i }))
    window.openPracticeMode({ resumeQueue: { queue, pos: 0 }, single: true })
  }, scoreXml)
  await open()
  await page.locator('#practiceMode .practice-notation .notation-bar1').waitFor({ state: 'visible' })
  const prompt = page.locator('#localClipPrompt')
  const loop = page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle')

  // Loop on B, then the next card.
  await loop.click()
  await prompt.waitFor({ state: 'visible' })
  assert.equal((await prompt.locator('.local-song-prompt-text').innerText()).trim(), 'Pick Blue Bossa to play this clip')
  await control(page, '#practiceMode .practice-next')
  await page.waitForFunction(() => window._practiceCards[window._practiceIdx].source === 'N')
  await prompt.waitFor({ state: 'hidden' })

  // Loop on N, then close Practice.
  await page.locator('#practiceMode .practice-notation .notation-bar1').waitFor({ state: 'visible' })
  await loop.click()
  await prompt.waitFor({ state: 'visible' })
  assert.equal((await prompt.locator('.local-song-prompt-text').innerText()).trim(), 'Pick Night Train to play this clip')
  // The prompt sits over Practice's ✕, so Practice is closed the way the app's
  // other exits close it.
  await page.evaluate(() => window.closePracticeMode())
  await page.waitForFunction(() => !window._practiceActive)
  await prompt.waitFor({ state: 'hidden' })

  // A prompt from Loop that is still for the card on screen stays up.
  await open()
  await page.locator('#practiceMode .practice-notation .notation-bar1').waitFor({ state: 'visible' })
  await loop.click()
  await prompt.waitFor({ state: 'visible' })
  await page.waitForTimeout(600)
  assert.equal(await prompt.isVisible(), true, 'the prompt stays for its own card')
  await prompt.locator('input[type=file]').setInputFiles(wav('Blue Bossa.wav'))
  await prompt.waitFor({ state: 'hidden' })
  await page.waitForFunction(sel => { const a = document.querySelector(sel); return !!a && a.readyState >= 1 }, AUDIO)
  assert.deepEqual(await page.evaluate(() => window.__ytLocal), [])
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const dir = process.env.CUPITOR_SHOTS
  const shots = async (page, name) => { if (dir) await page.screenshot({ path: require('node:path').join(dir, name + '.png') }) }
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    await loopPrompt(browser)
    await promptOwner(browser)
    await desktop(browser, shots)
    await missing(browser, shots, { width: 1280, height: 720, mobile: false })
    await missing(browser, shots, { width: 390, height: 844, mobile: true })
    await videoFile(browser, shots, { width: 1280, height: 720, mobile: false })
    await videoFile(browser, shots, { width: 390, height: 844, mobile: true })
    console.log('Local clips play in Practice with Speed, Loop, the score panel and takes, and wait on the pick prompt')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
