// Deleting a song from the Songs dialog: one commit removes the index entry,
// chord file and score file; clips stay; device edits and tap mode for the song
// go; the player closes; a failed commit changes nothing. Real clicks throughout.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, chordSrt, scoreXml, openChordEdit } = require('./music-page.cjs')

const DIR = 'db/language/music/srts/'
const PENDING = 'cupitor:songChanges:trexsatya/trexsatya.github.io:music'
const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 60, marks: [] } }
const confirmText = title => `Delete "${title}" from GitHub? This removes its chords and score and can't be undone here.`

// Runs before the page's scripts: the page keeps its own copy of alert.
const stubDialogs = () => {
  window.__confirms = []; window.__alerts = []; window.__confirmAnswer = true
  window.confirm = m => { window.__confirms.push(m); return window.__confirmAnswer }
  window.alert = m => { window.__alerts.push(m) }
}
const openSongs = async page => {
  // The header button is hidden while a player view is open; the dialog opens the same way.
  if (await page.locator('#headerAddSongBtn').isVisible()) await page.locator('#headerAddSongBtn').click()
  else await page.evaluate(() => window.openSongsDialog())
  const dialog = page.locator('#songsDialog')
  await dialog.waitFor({ state: 'visible' })
  return dialog
}
const closeSongs = page => page.evaluate(() => $('#songsDialog').dialog('close'))

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true, init: [stubDialogs, null] })
    await page.waitForFunction(() => ['testVideo01', 'testVideo02', 'testVideo03'].every(l => (window.srts || []).some(s => s.link === l)))
    const names = await page.evaluate(() => Object.fromEntries(window.srts.map(s => [s.link, s.name.normalize('NFC')])))
    const own = await page.evaluate(() => window.srts.filter(s => /^testVideo0[123]$/.test(s.link)))
    const chord = l => `${DIR}${names[l]}.music.srt`, score = l => `${DIR}${names[l]}.notation.json`
    await fakeScoreRepo(page, {
      [DIR + 'index.json']: JSON.stringify(own, null, 2) + '\n',
      [chord('testVideo03')]: chordSrt, [chord('testVideo02')]: chordSrt,
      [score('testVideo03')]: JSON.stringify(stored, null, 1) + '\n',
    })
    await page.evaluate(() => {
      window.srts.push({ link: 'otherSong01', name: 'Ch || Other Song || otherSong01', readOnly: true, src: 'other' })
      window._recordings['Songs'] = { items: { Manual: { Card: [{ manual: true, id: 'mc-del-1', source: 'C G', target: '', enabled: true,
        mediaUrl: 'https://www.youtube.com/watch?v=testVideo03', mediaKind: 'youtube', mediaVideoId: 'testVideo03', startTimestamp: 1, endTimestamp: 9 }] } } }
    })

    // 1. A Delete button on each own song, none on the other library's.
    let dialog = await openSongs(page)
    assert.equal(await dialog.locator('.song-delete').count(), 3)
    assert.equal(await dialog.locator('.song-item', { hasText: 'Other Song (other library)' }).locator('.song-delete').count(), 0)
    assert.deepEqual((await dialog.locator('.song-row').allTextContents()).sort(), ['HARRY POTTER och FÅNGEN FRÅN AZKABAN', 'Höns i trädgård', 'Other Song (other library)', 'ROBINSON CRUSOE'])

    // 2. Cancel changes nothing and does not open the song.
    await page.evaluate(() => { window.__confirmAnswer = false })
    await dialog.locator('.song-item', { hasText: 'ROBINSON CRUSOE' }).locator('.song-delete').click()
    assert.deepEqual(await page.evaluate(() => window.__confirms), [confirmText('ROBINSON CRUSOE')])
    assert.deepEqual(await page.evaluate(() => window.__repo.batches), [])
    assert.equal(await dialog.isVisible(), true)
    assert.notEqual(await page.evaluate(() => window.mediaBeingPlayed?.link), 'testVideo03')

    // 3. Open it, give it a waiting score change, turn tap mode on.
    await dialog.locator('.song-row', { hasText: 'ROBINSON CRUSOE' }).click()
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'testVideo03' && document.body.classList.contains('youtube-media-mode'))
    await page.evaluate(async notation => {
      await window._songChanges.open('testVideo03')
      window._songChanges.editScore('testVideo03', { ...notation, timing: { ...notation.timing, anchor: 33 } })
      window._songChanges.editChords('testVideo03', '1\n00:00:01,000 --> 00:00:02,000\nX\n', 1, null)
    }, stored)
    assert.ok(await page.evaluate(k => (JSON.parse(localStorage.getItem(k) || '{}')).testVideo03, PENDING), 'the changes are kept on the device')
    assert.equal(await page.evaluate(() => window._songChanges.count('testVideo03')), 2)
    await openChordEdit(page)
    await page.locator('#tapChordsBtn').click()
    await page.locator('#tapPanel').waitFor({ state: 'visible' })

    // 4. Delete it from a freshly opened dialog.
    await page.evaluate(() => { window.__confirmAnswer = true; window.__confirms = [] })
    dialog = await openSongs(page)
    await dialog.locator('.song-item', { hasText: 'ROBINSON CRUSOE' }).locator('.song-delete').click()
    await page.waitForFunction(() => window.__repo.batches.length === 1)
    assert.deepEqual(await page.evaluate(() => window.__confirms), [confirmText('ROBINSON CRUSOE')])
    const batch = await page.evaluate(() => window.__repo.batches[0])
    assert.deepEqual([...batch].sort(), [DIR + 'index.json', chord('testVideo03'), score('testVideo03')].sort())
    const files = await page.evaluate(() => window.__repo.files)
    const index = JSON.parse(files[DIR + 'index.json']).map(e => e.link)
    assert.deepEqual(index.sort(), ['testVideo01', 'testVideo02'])
    assert.equal(chord('testVideo03') in files, false)
    assert.equal(score('testVideo03') in files, false)
    assert.equal(await dialog.locator('.song-row', { hasText: 'ROBINSON CRUSOE' }).count(), 0)
    assert.equal(await page.evaluate(() => window.srts.some(s => s.link === 'testVideo03' && !s.readOnly)), false)
    assert.equal(await page.evaluate(() => document.body.classList.contains('youtube-media-mode') || document.body.classList.contains('local-media-mode')), false)
    assert.equal(await page.evaluate(() => window.mediaBeingPlayed), null)
    assert.equal(await page.locator('#returnToMediaPlayer').isVisible(), false)
    assert.equal(await page.locator('#tapPanel').isVisible(), false)
    assert.equal(await page.evaluate(k => 'testVideo03' in JSON.parse(localStorage.getItem(k) || '{}'), PENDING), false)
    assert.equal(await page.evaluate(() => window._recordings['Songs'].items.Manual.Card.length), 1, 'the clip stays')

    // 5. The waiting chord and score changes never come back.
    await page.waitForTimeout(6000)
    assert.equal(await page.evaluate(() => window._songChanges.count('testVideo03')), 0, 'no waiting chord or score changes remain')
    assert.equal(await page.evaluate(() => window._songChanges.shown('testVideo03')), null)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 1)
    assert.equal(score('testVideo03') in (await page.evaluate(() => window.__repo.files)), false)

    // 6. Search no longer finds it.
    await closeSongs(page)
    await page.locator('#searchText').click()
    await page.keyboard.type('robin')
    await page.locator('#result .song-list-empty').waitFor()
    assert.equal((await page.locator('#result .song-list-empty').innerText()).trim(), 'No songs match')
    assert.equal(await page.locator('#result .song-delete').count(), 0)
    await page.locator('#searchText').fill('')

    // 7. A file already gone, with the player minimized.
    dialog = await openSongs(page)
    await dialog.locator('.song-row', { hasText: 'Höns' }).click()
    await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'testVideo02' && document.body.classList.contains('youtube-media-mode'))
    await page.locator('#youtubeClosePlayer').click()
    await page.locator('#returnToMediaPlayer').waitFor({ state: 'visible' })
    await page.evaluate(() => { window.__alerts = [] })
    dialog = await openSongs(page)
    await dialog.locator('.song-item', { hasText: 'Höns' }).locator('.song-delete').click()
    await page.waitForFunction(() => window.__repo.batches.length === 2)
    assert.deepEqual([...(await page.evaluate(() => window.__repo.batches[1]))].sort(), [DIR + 'index.json', chord('testVideo02')].sort())
    assert.deepEqual(await page.evaluate(() => window.__alerts), [])
    await page.locator('#returnToMediaPlayer').waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => window.mediaBeingPlayed), null)

    // 8. A failed commit leaves everything as it was, and the song's waiting changes stay.
    await page.evaluate(async () => {
      await window._songChanges.open('testVideo01')
      window._songChanges.editChords('testVideo01', '1\n00:00:01,000 --> 00:00:02,000\nX\n', 1, null)
    })
    await page.evaluate(() => { window.__repo.failNext = true })
    await dialog.locator('.song-item', { hasText: 'HARRY POTTER' }).locator('.song-delete').click()
    await page.waitForFunction(() => window.__alerts.length === 1)
    assert.equal((await page.evaluate(() => window.__alerts)).at(-1), "Couldn't delete this song. Nothing was changed on GitHub.")
    assert.equal(await dialog.locator('.song-row', { hasText: 'HARRY POTTER' }).count(), 1)
    assert.equal(await page.evaluate(() => window.srts.some(s => s.link === 'testVideo01')), true)
    assert.equal(await page.evaluate(() => window.__repo.batches.length), 2)
    assert.equal(await page.evaluate(() => window._songChanges.count('testVideo01')), 1, 'the waiting changes are kept')
    assert.ok(await page.evaluate(k => (JSON.parse(localStorage.getItem(k) || '{}')).testVideo01, PENDING), 'the device copy is kept')
    assert.deepEqual(errors, [])

    // 9. Signed out: the setup prompt, no confirm.
    const out = await openMusicPage(browser, { width: 1280, height: 720, init: [stubDialogs, null] })
    await out.page.waitForFunction(() => (window.srts || []).length >= 3)
    // Signed out, every song is the other library's; one is made editable to reach the check (as when the account is removed with the page open).
    await out.page.evaluate(() => { window.srts[0].readOnly = false })
    await out.page.evaluate(() => { window.__prompts = []; window.cupitorShowSetupPrompt = m => window.__prompts.push(m) })
    const outDialog = await openSongs(out.page)
    await outDialog.locator('.song-delete').first().click()
    assert.deepEqual(await out.page.evaluate(() => window.__prompts), ['Set up your repo to save changes.'])
    assert.deepEqual(await out.page.evaluate(() => window.__confirms), [])
    assert.deepEqual(out.errors, [])
    console.log('Delete removes a song, its chords and score in one commit; clips stay; failures and signed-out change nothing')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
