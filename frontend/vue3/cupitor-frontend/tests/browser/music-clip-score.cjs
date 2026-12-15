// A clip made from a song that has a score carries a copy of that score.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, scoreXml, fakeScoreRepo } = require('./music-page.cjs')

const stored = { source: { kind: 'file', name: 'study.musicxml' }, xml: scoreXml, timing: { anchor: 10, bpm: 70, marks: [{ bar: 2, time: 14 }] } }

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
    await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
    const path = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
    await fakeScoreRepo(page, { [path]: JSON.stringify(stored, null, 1) + '\n' })
    await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
    const panel = page.locator('#youtubeCaptionPanel')
    await panel.locator('.cup-sub-cue').nth(3).waitFor()
    await panel.locator('[data-act=pick]').click()
    await panel.locator('.cup-sub-cue').nth(1).locator('input[type=checkbox]').check()
    await panel.locator('[data-act=send]').click()
    const dialog = page.locator('.ui-dialog', { hasText: 'Make a clip' })
    await dialog.waitFor({ state: 'visible' })
    await dialog.getByRole('button', { name: 'Add card' }).click()
    await dialog.waitFor({ state: 'hidden' })
    const clip = await page.evaluate(() => {
      const cards = Object.values(window._recordings).flatMap(r => (r.items && r.items.Manual && r.items.Manual.Card) || [])
      return cards[cards.length - 1]
    })
    assert.deepEqual(clip.notation, stored, 'the clip holds the song score, source and timing')
    assert.deepEqual(errors, [])
    console.log('A clip carries a copy of the song score')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
