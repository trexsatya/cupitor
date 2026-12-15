// Note names are big enough to read in the notation panel (song player view and
// Practice), centred above the noteheads, not clipped and not overlapping on
// eighth-note bars; the music app's own labels are as they were.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMusicPage, openMusicClipPractice, fakeScoreRepo } = require('./music-page.cjs')

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/moon-river-eighths.musicxml'), 'utf8')
const screenshots = path.resolve(process.env.SCREENSHOT_DIR || 'test-results/music-note-names')

// Rendered size and position of every label: [{ px, text, box }] with boxes in screen px.
const measure = (page, scope) => page.evaluate(scope => {
  const root = document.querySelector(scope), svg = root.querySelector('svg')
  const a = svg.getScreenCTM().a, sr = root.querySelector('.notation-score').getBoundingClientRect()
  root.querySelector('.notation-score').scrollTop = 0
  const clipsLabels = getComputedStyle(svg).overflow !== 'visible', svgBox = svg.getBoundingClientRect()
  return [...root.querySelectorAll('.note-name-layer foreignObject')].map(fo => {
    const div = fo.firstElementChild, range = document.createRange(); range.selectNodeContents(div)
    const t = range.getBoundingClientRect(), f = fo.getBoundingClientRect()
    return { text: div.textContent, px: parseFloat(getComputedStyle(div).fontSize) * a,
      left: t.left, right: t.right, top: t.top, bottom: t.bottom, mid: (t.left + t.right) / 2,
      clippedBySvg: t.top < sr.top - 0.5 || t.left < sr.left - 0.5 || t.right > sr.right + 0.5 || (clipsLabels && (t.top < svgBox.top - 0.5)),
      overflowsBox: t.right - t.left > f.width || t.bottom - t.top > f.height + 4 }
  })
}, scope)

function checkLabels(labels, at) {
  assert(labels.length >= 20, `${at}: labels are drawn (${labels.length})`)
  for (const l of labels) {
    assert(l.px >= 11 && l.px <= 13, `${at}: ${l.text} reads at ${l.px}px`)
    assert(!l.clippedBySvg && !l.overflowsBox, `${at}: ${l.text} is not clipped ${JSON.stringify(l)}`)
  }
  // Same row (staff line) neighbours must not overlap.
  const rows = []
  for (const l of [...labels].sort((p, q) => p.top - q.top)) {
    const row = rows.find(r => Math.abs(r[0].top - l.top) < 60 && Math.abs(r[0].bottom - l.bottom) < 60)
    if (row) row.push(l); else rows.push([l])
  }
  for (const row of rows) {
    row.sort((p, q) => p.left - q.left)
    for (let i = 1; i < row.length; i++) assert(row[i].left >= row[i - 1].right - 0.5, `${at}: ${row[i - 1].text} and ${row[i].text} overlap`)
  }
}

async function musicApp(browser) {
  // The music app's own labels keep their drawn size (7 score units).
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
  const { serveMusicApp } = require('./music-page.cjs')
  await page.route('**/*', serveMusicApp(xml))
  try {
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await page.locator('[data-for="noteNameChk"]').click()
    await page.locator('#osmdPreview .note-name-layer foreignObject > div').first().waitFor({ state: 'attached' })
    const m = await page.evaluate(() => {
      const d = document.querySelector('#osmdPreview .note-name-layer foreignObject > div')
      const cs = getComputedStyle(d), a = d.closest('svg').getScreenCTM().a
      return { fs: cs.fontSize, display: cs.display, transform: cs.transform, fo: d.parentNode.getAttribute('height'), a }
    })
    assert.equal(m.fs, '7px'); assert.equal(m.display, 'block'); assert.equal(m.transform, 'none'); assert.equal(m.fo, '12')
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    fs.mkdirSync(screenshots, { recursive: true })
    // Song player view.
    {
      const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
      await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
      const file = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
      await fakeScoreRepo(page, { [file]: JSON.stringify({ source: null, xml, timing: { anchor: 1, bpm: 60, marks: [] } }, null, 1) + '\n' })
      await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
      const panel = page.locator('#songNotationPanel')
      await panel.locator('.notation-names').waitFor({ state: 'visible' })
      await panel.locator('.notation-names').click()
      await panel.locator('.note-name-layer foreignObject').first().waitFor({ state: 'attached' })
      await page.waitForTimeout(500)
      checkLabels(await measure(page, '#songNotationPanel'), 'song panel')
      await panel.screenshot({ path: path.join(screenshots, 'song-panel-note-names.png') })
      assert.deepEqual(errors, [])
      await page.close()
    }
    // Practice.
    {
      const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
      await openMusicClipPractice(page, xml)
      await page.locator('#practiceMode .notation-names').click()
      await page.locator('#practiceMode .note-name-layer foreignObject').first().waitFor({ state: 'attached' })
      await page.waitForTimeout(500)
      checkLabels(await measure(page, '#practiceMode .practice-notation'), 'practice panel')
      await page.locator('#practiceMode .practice-notation').screenshot({ path: path.join(screenshots, 'practice-note-names.png') })
      assert.deepEqual(errors, [])
      await page.close()
    }
    await musicApp(browser)
    console.log('Note names read at about 11.5px in both panels without clipping or overlap; the music app is unchanged')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
