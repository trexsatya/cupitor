// Chords and scores of a local song wait on the device and Save changes writes
// them to GitHub like a YouTube song's: the first save creates its index entry
// and its files in one commit. Local files are picked
// through "Open audio or video" and open as a song keyed by their stem; chords
// are tapped with real clicks in the local view's chord row.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { openMusicPage, fakeScoreRepo, makeWav, openChordEdit } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const hex8 = stem => crypto.createHash('sha256').update(stem.normalize('NFC').toLowerCase()).digest('hex').slice(0, 8)
const baseOf = stem => `On this device || ${stem} || local-${hex8(stem)}`
const score = { source: { kind: 'file', name: 's.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }

// Opens a file and returns the link the app gave the song.
async function open(page, name, { edit = true } = {}) {
  const before = await page.evaluate(() => window.mediaBeingPlayed)
  await page.setInputFiles('#localFiles', { name, mimeType: /mp3$/.test(name) ? 'audio/mpeg' : 'audio/wav', buffer: makeWav(5) })
  await page.waitForFunction(b => window.mediaBeingPlayed && window.mediaBeingPlayed !== b && window.mediaBeingPlayed.source === 'local' &&
    document.body.classList.contains('local-media-mode'), before)
  if (edit) {
    await openChordEdit(page)
    await page.locator('#tapChordsBtn').waitFor({ state: 'visible' })
  }
  await page.evaluate(() => { const a = document.querySelector('#localMedia audio'); a.pause() })
  return page.evaluate(() => window.mediaBeingPlayed.link)
}
const at = (page, t) => page.evaluate(x => { document.querySelector('#localMedia audio').currentTime = x }, t)
// Done keeps the chords on the device; Save changes writes them.
async function tap(page, chord, from, to) {
  await openChordEdit(page)
  await page.locator('#tapChordsBtn').click()
  await page.locator('#tapChord').waitFor({ state: 'visible' })
  await at(page, from)
  await page.locator('#tapChord').fill(chord)
  await page.getByRole('button', { name: 'Tap (Enter)' }).click()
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

    // Tapped chords wait on the device; Save changes writes one commit with the chord track and the index entry.
    const moon = await open(page, 'Moon River - practice.wav')
    assert.equal(moon, 'local:Moon River - practice', 'the app keys the song by its stem')
    await tap(page, 'G', 1, 3)
    await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#songSaveBtn').innerText(), 'Save changes (1)')
    await page.waitForTimeout(500)
    const repo = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__repo)))
    let r = await repo()
    assert.equal(r.batches.length, 0, 'Done writes nothing')
    await page.locator('#songSaveBtn').click()
    await page.waitForFunction(() => window.__repo.batches.length >= 1)
    r = await repo()
    assert.equal(r.batches.length, 1, 'one commit')
    const chordPath = DIR + baseOf('Moon River - practice') + '.music.srt'
    assert(r.batches[0].includes(chordPath), 'chord track written: ' + r.batches[0])
    assert.match(r.files[chordPath], /00:00:01,000 --> 00:00:03,000\nG\n/)
    const index = JSON.parse(r.files[DIR + 'index.json'])
    assert.deepEqual(index.filter(e => e.link === moon).map(e => ({ link: e.link, name: e.name, source: e.source })),
      [{ link: moon, name: baseOf('Moon River - practice'), source: 'local' }])
    assert(!urls.some(u => u.includes('youtube.com/oembed')), 'no oembed request')
    assert.equal(await page.evaluate(l => window.srts.some(s => s.link === l && s.source === 'local'), moon), true)
    await page.locator('#songSaveMsg', { hasText: 'Saved 1 change.' }).waitFor({ state: 'visible' })

    // A second song with no chords: a chosen score waits; Save changes writes the empty chord track, the score and the entry in one commit.
    const autumn = await open(page, 'Autumn Leaves.wav')
    assert.equal(autumn, 'local:Autumn Leaves')
    const autumnBase = DIR + baseOf('Autumn Leaves')
    await page.evaluate(async ([l, n, name]) => { await window._songChanges.open(l); window._songChanges.editScore(l, n, { name, source: 'local' }) }, [autumn, score, baseOf('Autumn Leaves')])
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 1, 'a chosen score writes nothing')
    await page.evaluate(() => window.saveSongChanges())
    await page.waitForFunction(() => window.__repo.batches.length >= 2)
    r = await repo()
    assert.deepEqual(r.batches[1], [autumnBase + '.music.srt', autumnBase + '.notation.json', DIR + 'index.json'], 'entry, chord track and score in one commit')
    assert.equal(r.files[autumnBase + '.music.srt'].trim(), '', 'an empty chord track')
    assert.equal(JSON.parse(r.files[DIR + 'index.json']).find(e => e.link === autumn).source, 'local')
    assert.equal(await page.evaluate(() => document.body.innerText.includes('Save a chord first')), false)

    // Chords can be added to that empty track.
    await tap(page, 'Am', 2, 4)
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 2, 'Done writes nothing')
    await page.locator('#songSaveBtn').click()
    await page.waitForFunction(() => window.__repo.batches.length >= 3)
    r = await repo()
    assert.deepEqual(r.batches[2], [autumnBase + '.music.srt'])
    assert.match(r.files[autumnBase + '.music.srt'], /00:00:02,000 --> 00:00:04,000\nAm\n/)
    assert(!urls.some(u => u.includes('youtube.com/oembed')), 'no oembed request')
    assert.deepEqual(errors, [])

    // Signed out, and a song from the other library: refused, nothing created.
    const out = await openMusicPage(browser, { width: 1280, height: 720 })
    await fakeScoreRepo(out.page)
    await out.page.evaluate(() => { window.cupitorShowSetupPrompt = m => { window.__prompt = m } })
    const outLink = await open(out.page, 'Quiet Song.wav', { edit: false })
    assert.equal(await out.page.locator('#chordEditToggle').isVisible(), true, 'without an own repo Edit chords is offered')
    await out.page.locator('#chordEditToggle').click()
    assert.equal(await out.page.locator('#chordEditBar').isVisible(), false, 'the bar stays closed')
    await out.page.waitForFunction(() => window.__prompt)
    assert.equal(await out.page.evaluate(() => window.__prompt), 'Set up your repo to save changes.', "today's sign-in prompt shows")
    assert.equal(await out.page.locator('#tapPanel').isVisible(), false, 'tap mode did not start')
    await out.page.evaluate(() => { window.__prompt = '' })
    const added = await out.page.evaluate(l => window._addChordLines(l, [{ start: 1, end: 2, text: 'C' }]).then(() => 'added', e => e.message), outLink)
    assert.equal(added, 'Set up your repo to save changes.')
    assert.equal((await out.page.evaluate(() => window.__repo.commits.length)), 0, 'signed out: no commit')
    // A score save signed out is refused the same way, with no commit and no entry.
    await out.page.evaluate(() => { window.__prompt = '' })
    await out.page.evaluate(async l => {
      await window._songChanges.open(l)
      window._songChanges.editScore(l, { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, { name: 'x || y || z', source: 'local' })
      await window.saveSongChanges()
    }, outLink)
    assert.equal(await out.page.evaluate(() => window.__prompt), 'Set up your repo to save changes.')
    assert.equal(await out.page.evaluate(() => window.__repo.commits.length), 0, 'signed out score: no commit')
    assert.equal(await out.page.evaluate(l => window.srts.some(s => s.link === l), outLink), false, 'signed out score: no entry')

    await fakeScoreRepo(page)
    await page.evaluate(() => window.srts.push({ link: 'local:Theirs', name: 'x || y || z', source: 'local', readOnly: true }))
    const refusal = await page.evaluate(() => window._addChordLines('local:Theirs', [{ start: 1, end: 2, text: 'C' }]).then(() => 'added', e => e.message))
    assert.equal(refusal, "This song is from the other user's library and is read-only.")
    assert.equal(await page.evaluate(() => window.__repo.commits.length), 0, 'read-only: no commit')
    // Opened from its file, a read-only song's Score panel cannot be edited, and a save is refused.
    assert.equal(await open(page, 'theirs.WAV', { edit: false }), 'local:Theirs', "the other library's entry is found by its stem")
    await page.evaluate(() => window.srts.push({ link: 'local:Others', name: 'p || q || r', source: 'local', readOnly: true }))
    assert.equal(await open(page, 'Others.mp3', { edit: false }), 'local:Others')
    await page.locator('#songScoreBtn[aria-pressed="false"]').click()
    await page.locator('#songNotationPanel .notation-empty').waitFor({ state: 'visible' })
    await page.evaluate(async () => {
      await window._songChanges.open('local:Others')
      window._songChanges.editScore('local:Others', { source: null, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }, null)
      await window.saveSongChanges()
    })
    await page.locator('#songSaveMsg', { hasText: "This song is from the other user's library and is read-only." }).waitFor({ state: 'visible' })
    assert.equal(await page.evaluate(() => window.__repo.commits.length), 0, 'read-only from the panel: no commit')
    // A stem that ends in an extension is its own song, under its own link.
    await fakeScoreRepo(page)
    const intro = await open(page, 'Intro.wav.mp3')
    assert.equal(intro, 'local:Intro.wav')
    await tap(page, 'F', 1, 2)
    await page.locator('#songSaveBtn').click()
    await page.waitForFunction(() => window.__repo.batches.length >= 1)
    const ri = await repo()
    assert.deepEqual(JSON.parse(ri.files[DIR + 'index.json']).map(e => e.link), ['local:Intro.wav'])
    assert(ri.batches[0].includes(DIR + baseOf('Intro.wav') + '.music.srt'), 'chord file is named by the full stem: ' + ri.batches[0])
    console.log('Chords and scores of a local song save to GitHub')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
