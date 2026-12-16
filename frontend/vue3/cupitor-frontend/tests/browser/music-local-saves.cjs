// Chords and scores of a local song save to GitHub like a YouTube song's: the
// first save creates its index entry and its files. Local files are picked
// through "Open audio or video" and open as a song keyed by their stem; chords
// are tapped with real clicks in the local view's chord row.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const score = { source: { kind: 'file', name: 's.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }

// Opens a file and returns the link the app gave the song.
async function open(page, name) {
  const before = await page.evaluate(() => window.mediaBeingPlayed)
  await page.setInputFiles('#localFiles', { name, mimeType: /mp3$/.test(name) ? 'audio/mpeg' : 'audio/wav', buffer: makeWav(5) })
  await page.waitForFunction(b => window.mediaBeingPlayed && window.mediaBeingPlayed !== b && window.mediaBeingPlayed.source === 'local' &&
    document.body.classList.contains('local-media-mode'), before)
  await page.locator('#tapChordsBtn').waitFor({ state: 'visible' })
  await page.evaluate(() => { const a = document.querySelector('#localMedia audio'); a.pause() })
  return page.evaluate(() => window.mediaBeingPlayed.link)
}
const at = (page, t) => page.evaluate(x => { document.querySelector('#localMedia audio').currentTime = x }, t)
// A click on Done does not wait for the save, so a save that never finishes
// fails the test instead of hanging it.
async function tap(page, chord, from, to) {
  await page.locator('#tapChordsBtn').click()
  await page.locator('#tapChord').waitFor({ state: 'visible' })
  await at(page, from)
  await page.locator('#tapChord').fill(chord)
  await page.getByRole('button', { name: 'Tap (Space)' }).click()
  await at(page, to)
  await page.locator('#tapDoneBtn').click()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    const urls = []
    page.on('request', r => urls.push(r.url()))
    // A song of this device has no chord file on the CDN yet.
    await page.route(/On(%20| )this(%20| )device/, route => route.fulfill({ status: 404, body: '' }))
    await fakeScoreRepo(page)

    // First chord save: one commit with the chord track and the index entry.
    const moon = await open(page, 'Moon River - practice.wav')
    assert.equal(moon, 'local:Moon River - practice', 'the app keys the song by its stem')
    await tap(page, 'G', 1, 3)
    await page.waitForFunction(() => window.__repo.batches.length >= 1)
    const repo = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__repo)))
    let r = await repo()
    assert.equal(r.batches.length, 1, 'one commit')
    const chordPath = DIR + baseOf('Moon River - practice') + '.music.srt'
    assert(r.batches[0].includes(chordPath), 'chord track written: ' + r.batches[0])
    assert.match(r.files[chordPath], /00:00:01,000 --> 00:00:03,000\nG\n/)
    const index = JSON.parse(r.files[DIR + 'index.json'])
    assert.deepEqual(index.filter(e => e.link === moon).map(e => ({ link: e.link, name: e.name, source: e.source })),
      [{ link: moon, name: baseOf('Moon River - practice'), source: 'local' }])
    assert(!urls.some(u => u.includes('youtube.com/oembed')), 'no oembed request')
    assert.equal(await page.evaluate(l => window.srts.some(s => s.link === l && s.source === 'local'), moon), true)

    // A second song with no chords: choosing a score creates its entry first.
    const autumn = await open(page, 'Autumn Leaves.wav')
    assert.equal(autumn, 'local:Autumn Leaves')
    const opened = await page.evaluate(l => window._songScores.open(l), autumn)
    await page.evaluate(([l, n, g]) => window._songScores.replace(l, n, g), [autumn, score, opened.gen])
    await page.waitForFunction(() => window.__repo.batches.length >= 3)
    r = await repo()
    const autumnBase = DIR + baseOf('Autumn Leaves')
    assert(r.batches[1].includes(autumnBase + '.music.srt') && r.batches[1].includes(DIR + 'index.json'), 'entry created in one commit: ' + r.batches[1])
    assert.deepEqual(r.batches[2], [autumnBase + '.notation.json'], 'then the score')
    assert.equal(r.files[autumnBase + '.music.srt'].trim(), '', 'an empty chord track')
    assert.equal(JSON.parse(r.files[DIR + 'index.json']).find(e => e.link === autumn).source, 'local')
    assert.equal(await page.evaluate(() => document.body.innerText.includes('Save a chord first')), false)

    // Chords can be added to that empty track.
    await tap(page, 'Am', 2, 4)
    await page.waitForFunction(() => window.__repo.batches.length >= 4)
    r = await repo()
    assert.match(r.files[autumnBase + '.music.srt'], /00:00:02,000 --> 00:00:04,000\nAm\n/)
    assert(!urls.some(u => u.includes('youtube.com/oembed')), 'no oembed request')
    assert.deepEqual(errors, [])

    // Signed out, and a song from the other library: refused, nothing created.
    const out = await openMusicPage(browser, { width: 1280, height: 720 })
    await fakeScoreRepo(out.page)
    await out.page.evaluate(() => { window.cupitorShowSetupPrompt = m => { window.__prompt = m } })
    const outLink = await open(out.page, 'Quiet Song.wav')
    assert.equal(await out.page.evaluate(l => window._saveChordLines(l, [{ start: 1, end: 2, text: 'C' }]), outLink), false)
    assert.equal((await out.page.evaluate(() => window.__repo.commits.length)), 0, 'signed out: no commit')
    assert.equal(await out.page.evaluate(() => window.__prompt), 'Set up your repo to save changes.', 'today\'s sign-in prompt shows')
    // A score save signed out is refused the same way, with no commit and no entry.
    await out.page.evaluate(() => { window.__prompt = '' })
    const o = await out.page.evaluate(async l => window._songScores.replace(l, { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, (await window._songScores.open(l)).gen).then(() => 'ok', e => e.message), outLink)
    await out.page.waitForFunction(() => window.__prompt)
    assert.equal(await out.page.evaluate(() => window.__prompt), 'Set up your repo to save changes.')
    assert.equal(await out.page.evaluate(() => window.__repo.commits.length), 0, 'signed out score: no commit')
    assert.equal(await out.page.evaluate(l => window.srts.some(s => s.link === l), outLink), false, 'signed out score: no entry')

    await fakeScoreRepo(page)
    await page.evaluate(() => window.srts.push({ link: 'local:Theirs', name: 'x || y || z', source: 'local', readOnly: true }))
    const refusal = await page.evaluate(() => window._saveChordLines('local:Theirs', [{ start: 1, end: 2, text: 'C' }]).then(() => 'saved', e => e.message))
    assert.equal(refusal, "This song is from the other user's library and is read-only.")
    // A score save for it is refused with the same message, and nothing is created.
    const notices = await page.evaluate(async () => {
      const seen = []
      const l = 'local:Theirs', score = { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }
      const opened = await window._songScores.open(l)
      const before = window.srts.length
      await window._songScores.replace(l, score, opened.gen)
      return { before, after: window.srts.length }
    })
    assert.equal(notices.before, notices.after, 'read-only score: no entry added')
    assert.equal(await page.evaluate(() => window.__repo.commits.length), 0, 'read-only: no commit')
    // Opened from its file, a read-only song's Score panel shows the refusal of a score save.
    assert.equal(await open(page, 'theirs.WAV'), 'local:Theirs', 'the other library\'s entry is found by its stem')
    await page.evaluate(() => window.srts.push({ link: 'local:Others', name: 'p || q || r', source: 'local', readOnly: true }))
    assert.equal(await open(page, 'Others.mp3'), 'local:Others')
    await page.locator('#songScoreBtn[aria-pressed="false"]').click()
    await page.locator('#songNotationPanel .notation-empty').waitFor({ state: 'visible' })
    await page.evaluate(async () => {
      const opened = await window._songScores.open('local:Others')
      await window._songScores.replace('local:Others', { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, opened.gen)
    })
    await page.locator('#songNotationPanel .notation-msg', { hasText: "This song is from the other user's library and is read-only." }).waitFor({ state: 'visible' })
    assert.equal(await page.evaluate(() => window.__repo.commits.length), 0, 'read-only from the panel: no commit')
    // A stem that ends in an extension is its own song, under its own link.
    await fakeScoreRepo(page)
    const intro = await open(page, 'Intro.wav.mp3')
    assert.equal(intro, 'local:Intro.wav')
    await tap(page, 'F', 1, 2)
    await page.waitForFunction(() => window.__repo.batches.length >= 1)
    const ri = await repo()
    assert.deepEqual(JSON.parse(ri.files[DIR + 'index.json']).map(e => e.link), ['local:Intro.wav'])
    assert(ri.batches[0].includes(DIR + baseOf('Intro.wav') + '.music.srt'), 'chord file is named by the full stem: ' + ri.batches[0])
    console.log('Chords and scores of a local song save to GitHub')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
