// A music panel steers the player of what it shows. After a local file was
// opened with "Open audio or video", a YouTube clip in Practice still seeks and
// pauses the YouTube player, and the local element is left alone.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice } = require('./music-page.cjs')

function wav(seconds = 2, rate = 8000) {
  const n = seconds * rate, b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  return b
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
    await page.setInputFiles('#localFiles', { name: 'tone.wav', mimeType: 'audio/wav', buffer: wav() })
    // Today a subtitle picker asks first; once music skips it, there is nothing to click.
    const without = page.getByRole('button', { name: 'Play without subtitles' })
    await without.waitFor({ timeout: 2000 }).then(() => without.click(), () => {})
    await page.waitForFunction(() => window.mediaBeingPlayed && window.mediaBeingPlayed.source === 'local')
    await page.evaluate(() => { const a = document.querySelector('#localMedia audio'); a.pause(); a.currentTime = 0.5 })

    await openMusicClipPractice(page)
    await page.evaluate(() => { window.__yt.time = 7; window.__yt.state = 1 })
    // Playing the notation pauses and mutes the video the card shows, and can mute it.
    await page.locator('#practiceMode .notation-mute').check()
    await page.getByRole('button', { name: 'Play notation' }).click()
    await page.waitForFunction(() => window.__yt.muted)
    const after = await page.evaluate(() => {
      const a = document.querySelector('#localMedia audio')
      return { yt: { ...window.__yt }, local: { time: a.currentTime, muted: a.muted, paused: a.paused } }
    })
    assert.equal(after.yt.state, 2, 'the YouTube player is paused')
    assert.ok(Math.abs(after.local.time - 0.5) < 0.01, 'the local element was not seeked: ' + after.local.time)
    assert.equal(after.local.muted, false, 'the local element is not muted')
    assert.deepEqual(errors, [])
    console.log('Practice steers the YouTube player after a local file was opened')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
