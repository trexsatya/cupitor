// Note names in the notation panel are fitted to their score: readable (8 to
// 11.5 screen px), never overlapping or clipped at any width, with room for the
// highest note, a white background against ledger lines, and kept right after
// the panel is hidden and shown again. The music app's own labels are unchanged.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMusicPage, openMusicClipPractice, fakeScoreRepo, serveMusicApp } = require('./music-page.cjs')

const eighths = fs.readFileSync(path.join(__dirname, 'fixtures/moon-river-eighths.musicxml'), 'utf8')
const screenshots = path.resolve(process.env.SCREENSHOT_DIR || 'test-results/music-note-names')

// A bar of a very high note and very low ones (ledger lines above and below), then eighths.
const n = (step, oct, dur, type, alter = 0) => `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`
const extremes = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${n('D', 6, 2, 'quarter')}${n('G', 2, 2, 'quarter')}${n('E', 2, 2, 'quarter')}</measure>
<measure number="2">${n('C', 4, 4, 'half')}${n('A', 5, 2, 'quarter')}</measure></part></score-partwise>`

// Every label as drawn: screen box of its text, font size on screen, and its look.
const measure = (page, scope) => page.evaluate(scope => {
  const root = document.querySelector(scope), score = root.querySelector('.notation-score'), svg = score.querySelector('svg')
  score.scrollTop = 0
  const a = svg.getScreenCTM().a, box = score.getBoundingClientRect()
  return { a, labels: [...root.querySelectorAll('.note-name-layer foreignObject')].map(fo => {
    const div = fo.firstElementChild, range = document.createRange(); range.selectNodeContents(div)
    const t = range.getBoundingClientRect(), cs = getComputedStyle(div)
    return { text: div.textContent, px: parseFloat(cs.fontSize) * a, left: t.left, right: t.right, top: t.top, bottom: t.bottom,
      bg: cs.backgroundColor, outside: t.top < box.top - 0.5 || t.left < box.left - 0.5 || t.right > box.right + 0.5  // lower systems scroll, so only the top and sides can cut a label
    }
  }) }
}, scope)

function check({ labels }, at, { min = 8, max = 11.5 } = {}) {
  assert(labels.length >= 5, `${at}: labels are drawn (${labels.length})`)
  for (const l of labels) {
    assert(l.px >= min - 0.1 && l.px <= max + 0.1, `${at}: ${l.text} reads at ${l.px.toFixed(2)}px`)
    assert(!l.outside, `${at}: ${l.text} is not clipped ${JSON.stringify(l)}`)
  }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const p = labels[i], q = labels[j]
    assert(!(p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom), `${at}: ${p.text} and ${q.text} overlap`)
  }
}

async function practiceAt(browser, width, xml, name) {
  const mobile = width < 600
  const { page, errors } = await openMusicPage(browser, { width, height: mobile ? 844 : 720, mobile })
  await openMusicClipPractice(page, xml)
  const click = s => mobile ? page.locator(s).tap() : page.locator(s).click()
  await click('#practiceMode .notation-names')
  await page.locator('#practiceMode .note-name-layer foreignObject').first().waitFor({ state: 'attached' })
  await page.waitForTimeout(600)
  return { page, errors, m: await measure(page, '#practiceMode .practice-notation'), name }
}

async function musicApp(browser) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
  await page.route('**/*', serveMusicApp(eighths))
  try {
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await page.locator('[data-for="noteNameChk"]').click()
    await page.locator('#osmdPreview .note-name-layer foreignObject > div').first().waitFor({ state: 'attached' })
    const m = await page.evaluate(() => {
      const d = document.querySelector('#osmdPreview .note-name-layer foreignObject > div'), cs = getComputedStyle(d)
      return { fs: cs.fontSize, display: cs.display, transform: cs.transform, bg: cs.backgroundColor, fo: d.parentNode.getAttribute('height') }
    })
    assert.deepEqual(m, { fs: '7px', display: 'block', transform: 'none', bg: 'rgba(0, 0, 0, 0)', fo: '12' })
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    fs.mkdirSync(screenshots, { recursive: true })
    // Eighth-note bars at every width: no overlap, nothing clipped, sizes 8 to 11.5.
    for (const width of [1280, 900, 768, 390, 360]) {
      const { page, errors, m } = await practiceAt(browser, width, eighths)
      check(m, `eighths at ${width}`)
      if (width === 1280 || width === 390) await page.locator('#practiceMode .practice-notation').screenshot({ path: path.join(screenshots, `practice-note-names-${width}.png`) })
      assert.deepEqual(errors, []); await page.close()
    }
    // A very high note on the first line is not cut; low ledger-line notes get a white background.
    {
      const { page, m } = await practiceAt(browser, 1280, extremes)
      check(m, 'extremes at 1280')
      const d6 = m.labels.find(l => l.text === 'D6'), low = m.labels.filter(l => /^[GE]2$/.test(l.text))
      assert(d6 && !d6.outside, 'the D6 label is inside the score box')
      assert.equal(low.length, 2, 'both ledger-line notes are labelled')
      for (const l of m.labels) assert.equal(l.bg, 'rgb(255, 255, 255)', `${l.text} has a white background`)
      await page.close()
    }
    // Hide the panel, draw again, show it: the size is still a fitted one (the hidden scale is never kept).
    {
      const { page } = await practiceAt(browser, 390, eighths)
      const before = (await measure(page, '#practiceMode .practice-notation')).labels.map(l => l.px)
      await page.locator('#practiceMode .practice-minimize').tap()
      // The card is drawn again while Practice is minimised, then restored.
      await page.evaluate(() => { const s = document.querySelector('#practiceMode .practice-reveal-select'); s.value = 'both'; s.dispatchEvent(new Event('change', { bubbles: true })) })
      await page.locator('#practiceMode .practice-restore-btn').tap()
      await page.waitForTimeout(800)
      const m = await measure(page, '#practiceMode .practice-notation')
      check(m, 'after hide and show')
      assert.deepEqual(m.labels.map(l => Math.round(l.px * 10)), before.map(p => Math.round(p * 10)), 'the same fitted sizes as before')
      await page.close()
    }
    // The song's panel too.
    {
      const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
      await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
      const file = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
      await fakeScoreRepo(page, { [file]: JSON.stringify({ source: null, xml: eighths, timing: { anchor: 1, bpm: 60, marks: [] } }, null, 1) + '\n' })
      await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
      const panel = page.locator('#songNotationPanel')
      await panel.locator('.notation-names').waitFor({ state: 'visible' })
      await panel.locator('.notation-names').click()
      await panel.locator('.note-name-layer foreignObject').first().waitFor({ state: 'attached' })
      await page.waitForTimeout(600)
      check(await measure(page, '#songNotationPanel'), 'song panel')
      await panel.screenshot({ path: path.join(screenshots, 'song-note-names-1280.png') })
      assert.deepEqual(errors, []); await page.close()
    }
    await musicApp(browser)
    console.log('Note names fit their score at 1280 to 360 px, show the highest note, survive hide and show, and leave the music app unchanged')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
