// The player stays put while the song plays: neither the length of the chord
// name nor a repeated bar in the score may wrap a row and move what is below.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMusicPage, fakeScoreRepo, makeWav, openChordEdit } = require('./music-page.cjs')

const CHORDS = ['C', 'F#m7b5', 'G', 'AAAA', 'Bbmaj7/D', 'A-E-', 'C#m7b5', 'G7']
const at = s => `00:00:${String(s).padStart(2, '0')},000`
const srt = CHORDS.map((c, i) => `${i + 1}\n${at(i * 3)} --> ${at(i * 3 + 3)}\n${c}\n`).join('\n')
// Printed bars 1 2 1 2 3.
const xml = fs.readFileSync(path.join(__dirname, '../../public/language/fixtures/notation/repeat.musicxml'), 'utf8')
const stored = { source: { kind: 'file', name: 'r.musicxml' }, xml, timing: { anchor: 0, bpm: 60, marks: [] } }

async function steady(browser, width, height, mobile) {
  const label = `${width}x${height}`
  const { page, errors } = await openMusicPage(browser, { width, height, mobile, signedIn: true })
  const name = 'On this device || Steady || local-00000000', base = 'db/language/music/srts/' + name
  await page.route(/\.music\.srt/, r => r.fulfill({ body: srt, contentType: 'text/plain' }))
  await fakeScoreRepo(page, { [base + '.notation.json']: JSON.stringify(stored), [base + '.music.srt']: srt })
  await page.evaluate(n => window.srts.push({ link: 'local:Steady', name: n, source: 'local' }), name)
  await page.setInputFiles('#localFiles', [{ name: 'Steady.wav', mimeType: 'audio/wav', buffer: makeWav(40) }])
  await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'local:Steady')
  await page.waitForTimeout(1000)
  await openChordEdit(page)
  const measure = async (what, selectors) => {
    const seen = new Map()
    for (let i = 0; i < CHORDS.length; i++) {
      await page.locator('#localMedia audio').evaluate((a, t) => { a.pause(); a.currentTime = t }, i * 3 + 1)
      await page.waitForFunction(c => document.querySelector('#chordEditRow .chord-edit-name').textContent === c, CHORDS[i])
      await page.waitForTimeout(350)
      const key = await page.evaluate(list => list.map(s => { const r = document.querySelector(s).getBoundingClientRect(); return `${s} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}` }).join(' | '), selectors)
      seen.set(key, [...(seen.get(key) || []), CHORDS[i]])
    }
    assert.equal(seen.size, 1, `${label}: ${what} moves ${JSON.stringify([...seen])}`)
  }
  if (!mobile) {
    await page.locator('#songNotationPanel .notation-score svg').first().waitFor()
    await measure('the player or the score controls', ['#mediaChordRow', '#localMedia .mejs__container', '#chordClearBtn', '#songNotationPanel .notation-sync-toggle', '#songNotationPanel .notation-play', '#songNotationPanel .notation-score'])
  } else await measure('the player', ['#mediaChordRow', '#localMedia .mejs__container', '#chordClearBtn'])
  assert.deepEqual(errors, [])
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    for (const [w, h, m] of [[1600, 900], [1280, 720], [1010, 760], [820, 1100, true], [390, 844, true], [360, 740, true]]) await steady(browser, w, h, !!m)
    console.log('The player stays put for every chord name and repeated bar')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
