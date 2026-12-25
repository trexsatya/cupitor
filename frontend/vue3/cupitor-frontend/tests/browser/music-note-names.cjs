// Note names in the notation panel are sized per staff line by the renderer:
// 8 to 11.5 screen px from the room between that line's notes, letters only
// ("F#") for a whole line where even 8 px would touch. They never overlap or
// get cut off, stay as fitted after the window changes size, keep room above
// the first line without moving the play cursor off the staff, and have a
// white patch only where a staff or ledger line runs through them. Dragging
// the Practice divider stays cheap on a long score. The music app's own
// labels are unchanged.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMenu, openMusicPage, openMusicClipPractice, fakeScoreRepo, serveMusicApp, openScoreMenu, clickInScoreMenu } = require('./music-page.cjs')

const eighths = fs.readFileSync(path.join(__dirname, 'fixtures/moon-river-eighths.musicxml'), 'utf8')
// 48 bars of a real solo: lines of half and quarter notes, and lines of eighth-note runs.
const long = fs.readFileSync(path.join(__dirname, 'fixtures/alice-solo-48-bars.musicxml'), 'utf8')
const screenshots = path.resolve(process.env.SCREENSHOT_DIR || 'test-results/music-note-names')
const PRACTICE = '#practiceMode .practice-notation'

// A bar of a very high note and very low ones (ledger lines above and below), then a middle C and an A5.
const n = (step, oct, dur, type, alter = 0) => `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`
const extremes = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${n('D', 6, 2, 'quarter')}${n('G', 2, 2, 'quarter')}${n('E', 2, 2, 'quarter')}</measure>
<measure number="2">${n('C', 4, 4, 'half')}${n('A', 5, 2, 'quarter')}</measure></part></score-partwise>`

// Every label as drawn (screen box of its text, size on screen, background), the staff line it
// belongs to, and the staff and ledger lines of the score.
const measure = (page, scope) => page.evaluate(scope => {
  const root = document.querySelector(scope), score = root.querySelector('.notation-score')
  const svg = [...score.querySelectorAll('svg')].find(s => s.getBoundingClientRect().width > 0)
  score.scrollTop = 0
  const a = svg.getScreenCTM().a, box = score.getBoundingClientRect()
  const flat = el => [...el.querySelectorAll('path')].map(p => p.getBoundingClientRect()).filter(r => r.height < 2 && r.width > 0)
  const systems = [...svg.querySelectorAll('g.staffline')].map(g => g.getBoundingClientRect())
  // Staff lines run the width of a bar; ledger lines are the short ones drawn with a note.
  const rules = [...flat(svg).filter(r => r.width > 40), ...[...svg.querySelectorAll('.vf-ledgers')].flatMap(flat)]
  const labels = [...root.querySelectorAll('.note-name-layer foreignObject')].map(fo => {
    const div = fo.firstElementChild, range = document.createRange(); range.selectNodeContents(div)
    const t = range.getBoundingClientRect(), cs = getComputedStyle(div)
    let line = 0, best = Infinity
    systems.forEach((s, i) => { const d = t.bottom < s.top ? s.top - t.bottom : t.bottom > s.bottom ? t.bottom - s.bottom : 0; if (d < best) { best = d; line = i } })
    return { text: div.textContent, px: parseFloat(cs.fontSize) * a, left: t.left, right: t.right, top: t.top, bottom: t.bottom, line,
      patch: cs.backgroundColor !== 'rgba(0, 0, 0, 0)',
      outside: t.top < box.top - 0.5 || t.left < box.left - 0.5 || t.right > box.right + 0.5  // lower systems scroll, so only the top and sides can cut a label
    }
  })
  return { a, labels, rules: rules.map(r => ({ y: r.top + r.height / 2, left: r.left, right: r.right })), lines: systems.length }
}, scope)

const short = l => !/\d$/.test(l.text)
// Per staff line: its sizes and whether its labels are letters only.
function byLine({ labels }) {
  const out = []
  for (const l of labels) {
    const o = out[l.line] = out[l.line] || { px: new Set(), short: new Set(), texts: [] }
    o.px.add(Math.round(l.px * 10) / 10); o.short.add(short(l)); o.texts.push(l.text)
  }
  return out.filter(Boolean)
}

function check(m, at) {
  assert(m.labels.length >= 5, `${at}: labels are drawn (${m.labels.length})`)
  for (const l of m.labels) {
    assert(l.px >= 7.9 && l.px <= 11.6, `${at}: ${l.text} reads at ${l.px.toFixed(2)}px`)
    assert(!l.outside, `${at}: ${l.text} is not clipped ${JSON.stringify(l)}`)
  }
  for (let i = 0; i < m.labels.length; i++) for (let j = i + 1; j < m.labels.length; j++) {
    const p = m.labels[i], q = m.labels[j]
    assert(!(p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom), `${at}: ${p.text} and ${q.text} overlap`)
  }
  for (const [i, line] of byLine(m).entries()) {
    assert.equal(line.px.size, 1, `${at}: line ${i + 1} has one size (${[...line.px]})`)
    assert.equal(line.short.size, 1, `${at}: line ${i + 1} is all full names or all letters (${line.texts.join(' ')})`)
  }
}

// These checks need the whole score on screen, not just the bars of the clip.
async function wholeScorePractice(page, xml) {
  await page.evaluate(() => localStorage.setItem('cupitor:notationClipBars', '0'))
  await openMusicClipPractice(page, xml)
}

async function practiceAt(browser, width, xml, { height } = {}) {
  const mobile = width < 600
  const { page, errors } = await openMusicPage(browser, { width, height: height || (mobile ? 844 : 720), mobile })
  await wholeScorePractice(page, xml)
  const click = s => mobile ? page.locator(s).tap() : page.locator(s).click()
  // Note names is in the ⋯ menu at every width.
  await openScoreMenu(page, PRACTICE)
  assert.equal(await page.locator(`${PRACTICE} .notation-names`).isVisible(), true, 'Note names is shown')
  await click(`${PRACTICE} .notation-names`)
  await page.locator(`${PRACTICE} .note-name-layer foreignObject`).first().waitFor({ state: 'attached' })
  await page.waitForTimeout(600)
  return { page, errors, m: await measure(page, PRACTICE) }
}

async function musicApp(browser) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
  await page.route('**/*', serveMusicApp(eighths))
  try {
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
    await page.locator('#osmdPreview svg').first().waitFor()
    await openMenu(page, 'view')
    await page.locator('[data-for="noteNameChk"]').click()
    await page.locator('#osmdPreview .note-name-layer foreignObject > div').first().waitFor({ state: 'attached' })
    const m = await page.evaluate(() => {
      const d = document.querySelector('#osmdPreview .note-name-layer foreignObject > div'), cs = getComputedStyle(d)
      const svg = document.querySelector('#osmdPreview svg')
      return { fs: cs.fontSize, display: cs.display, transform: cs.transform, bg: cs.backgroundColor, fo: d.parentNode.getAttribute('height'),
        text: d.textContent, margin: getComputedStyle(svg.parentElement).marginTop, overflow: getComputedStyle(svg).overflow }
    })
    assert.deepEqual(m, { fs: '7px', display: 'block', transform: 'none', bg: 'rgba(0, 0, 0, 0)', fo: '12', text: 'C5', margin: '0px', overflow: 'visible' })
  } finally { await page.close() }
}

// Times every ResizeObserver callback on the page, and records long tasks.
const timedPage = browser => ({ newPage: async o => {
  const p = await browser.newPage(o)
  await p.addInitScript(() => {
    const RO = window.ResizeObserver
    window.__roMs = []
    window.ResizeObserver = class extends RO { constructor(cb) { super((...a) => { const t = performance.now(); try { cb(...a) } finally { window.__roMs.push(performance.now() - t) } }) } }
  })
  return p
} })

// Each check runs on a fresh page; all of them run, and every failure is reported at the end.
const failures = []
async function step(name, fn) {
  try { await fn(); console.log('ok   ' + name) } catch (e) { failures.push(name); console.log('FAIL ' + name + '\n     ' + String(e && e.message).split('\n').join('\n     ')) }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    fs.mkdirSync(screenshots, { recursive: true })
    await step('a long score at 1280: a line with room keeps big full names, a busy line gets smaller ones', async () => {
      const { page, errors, m } = await practiceAt(browser, 1280, long)
      check(m, 'long score at 1280')
      const lines = byLine(m), sizes = lines.map(l => [...l.px]).join(' | ')
      assert(lines.length >= 4, `the long score has several lines (${lines.length})`)
      assert(lines.some(l => [...l.px][0] >= 11 && !l.short.has(true)), `a line with room keeps full names at 11 px or more (${sizes})`)
      assert(lines.some(l => [...l.px][0] < 11), `a busy line is smaller (${sizes})`)
      await page.locator(PRACTICE).screenshot({ path: path.join(screenshots, 'practice-long-1280.png') })
      assert.deepEqual(errors, []); await page.close()
    })
    for (const [name, xml] of [['eighths', eighths], ['long', long]]) {
      for (const width of [1280, 900, 768, 390, 360]) {
        await step(`${name} at ${width}: no overlap, nothing cut off, one size and one form per line`, async () => {
          const { page, errors, m } = await practiceAt(browser, width, xml)
          if (width === 1280 || width === 390) await page.locator(PRACTICE).screenshot({ path: path.join(screenshots, `practice-${name}-${width}.png`) })
          check(m, `${name} at ${width}`)
          assert.deepEqual(errors, []); await page.close()
        })
      }
    }
    for (const [name, xml] of [['eighths', eighths], ['long', long]]) {
      await step(`${name} at 360: after the window changes size, letters-only lines stay letters only and nothing overlaps`, async () => {
        const { page, m } = await practiceAt(browser, 360, xml, { height: 740 })
        const before = byLine(m).map(l => [...l.short][0])
        assert(before.includes(true), `${name} at 360 has a line of letters only (${before})`)
        await page.setViewportSize({ width: 360, height: 680 })
        await page.waitForTimeout(500)   // past the renderer's own redraw after a resize
        const after = await measure(page, PRACTICE)
        check(after, `${name} at 360 after the window changed size`)
        assert.deepEqual(byLine(after).map(l => [...l.short][0]), before, `${name} at 360: each line keeps its form`)
        await page.close()
      })
    }
    await step('a very high note on the first line is not cut off', async () => {
      const { page, m } = await practiceAt(browser, 1280, extremes)
      check(m, 'extremes at 1280')
      const d6 = m.labels.find(l => l.text === 'D6')
      assert(d6 && !d6.outside, 'the D6 label is inside the score box')
      await page.close()
    })
    await step('only labels with a staff or ledger line through them get a white patch', async () => {
      const { page, m } = await practiceAt(browser, 1280, extremes)
      const crosses = (l, inset) => {
        const top = l.top + inset * (l.bottom - l.top), bottom = l.bottom - inset * (l.bottom - l.top)
        return m.rules.some(r => r.y > top && r.y < bottom && r.left < l.right && r.right > l.left)
      }
      const marked = m.labels.map(l => l.text + (l.patch ? '*' : '')).join(' ')
      for (const l of m.labels) {
        if (l.patch) assert(crosses(l, 0), `${l.text} has a patch, so a line runs through it (${marked})`)
        if (crosses(l, 0.2)) assert(l.patch, `${l.text} has a line through it, so it has a patch (${marked})`)
      }
      assert(m.labels.some(l => l.patch) && m.labels.some(l => !l.patch), `some labels have a patch and some do not (${marked})`)
      await page.close()
    })
    await step('with room kept above the score, the play cursor still starts at the top staff line', async () => {
      const { page } = await practiceAt(browser, 1280, extremes)
      await page.evaluate(() => { window.__yt.time = 1.5; window.__yt.state = 1 })
      await page.waitForTimeout(1200)
      const c = await page.evaluate(() => {
        const sc = document.querySelector('#practiceMode .notation-score')
        const img = [...sc.querySelectorAll('img[id^=cursorImg]')].find(i => i.getBoundingClientRect().height > 0)
        const svg = [...sc.querySelectorAll('svg')].find(s => s.getBoundingClientRect().width > 0)
        const staff = [...svg.querySelectorAll('g.staffline path')].map(p => p.getBoundingClientRect()).filter(r => r.height < 2 && r.width > 40).map(r => r.top + r.height / 2)
        const labels = [...svg.querySelectorAll('.note-name-layer foreignObject > div')].map(d => d.getBoundingClientRect().top)
        return { cursor: img && img.getBoundingClientRect().top, staffTop: Math.min(...staff), svgTop: svg.getBoundingClientRect().top, labelTop: Math.min(...labels) }
      })
      assert(c.labelTop < c.svgTop, `the D6 label reaches above the drawing, so room is kept for it ${JSON.stringify(c)}`)
      assert(c.cursor != null && Math.abs(c.cursor - c.staffTop) <= 2, `the play cursor starts at the top staff line ${JSON.stringify(c)}`)
      await page.close()
    })
    await step('hide, draw again, show: the sizes are the fitted ones', async () => {
      const { page } = await practiceAt(browser, 390, eighths)
      const before = (await measure(page, PRACTICE)).labels.map(l => l.px)
      await page.locator('#practiceMode .practice-minimize').tap()
      // The card is drawn again while Practice is minimised, then restored.
      await page.evaluate(() => { const s = document.querySelector('#practiceMode .practice-reveal-select'); s.value = 'both'; s.dispatchEvent(new Event('change', { bubbles: true })) })
      await page.locator('#practiceMode .practice-restore-btn').tap()
      await page.waitForTimeout(800)
      const m = await measure(page, PRACTICE)
      check(m, 'after hide and show')
      assert.deepEqual(m.labels.map(l => Math.round(l.px * 10)), before.map(p => Math.round(p * 10)), 'the same fitted sizes as before')
      await page.close()
    })
    await step('20 drags of the Practice divider on the long score each take under 30 ms', async () => {
      const { page, errors } = await openMusicPage(timedPage(browser), { width: 1280, height: 720 })
      await wholeScorePractice(page, long)
      await clickInScoreMenu(page, PRACTICE, '.notation-names')
      await page.locator(`${PRACTICE} .note-name-layer foreignObject`).first().waitFor({ state: 'attached' })
      await page.waitForTimeout(800)
      await page.evaluate(() => { window.__roMs = []; window.__long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(e.duration))).observe({ type: 'longtask' }) })
      const h0 = await page.locator(`${PRACTICE} .notation-score`).evaluate(e => e.clientHeight)
      const d = await page.locator('#studyMediaDivider').boundingBox()
      const x = d.x + d.width / 2, y = d.y + d.height / 2
      await page.mouse.move(x, y); await page.mouse.down()
      // Upward, so the score box grows: downward it soon stops at the room kept for one line of music.
      for (let i = 1; i <= 20; i++) { await page.mouse.move(x, y - i * 4); await page.waitForTimeout(60) }
      await page.mouse.up(); await page.waitForTimeout(500)
      const t = await page.evaluate(() => ({ ro: window.__roMs, long: window.__long }))
      const h1 = await page.locator(`${PRACTICE} .notation-score`).evaluate(e => e.clientHeight)
      assert(Math.abs(h1 - h0) >= 40, `the drag changed the score box height (${h0} -> ${h1})`)
      assert(t.ro.length >= 10, `the score box was re-checked on the drag (${t.ro.length})`)
      assert(Math.max(...t.ro) < 30, `each re-check takes under 30 ms (max ${Math.max(...t.ro).toFixed(1)} ms)`)
      // Slow work on a drag shows as a long task on most of the 20 steps. A shared test machine can
      // pause the browser once on its own, so one short pause is allowed.
      const pauses = t.long.map(Math.round)
      assert(pauses.length <= 1 && pauses.every(ms => ms < 100), `no long tasks while dragging (${pauses.join(', ')} ms)`)
      assert.deepEqual(errors, []); await page.close()
    })
    await step('the song panel', async () => {
      const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720, signedIn: true })
      await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo01'))
      const file = 'db/language/music/srts/' + await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name) + '.notation.json'
      await fakeScoreRepo(page, { [file]: JSON.stringify({ source: null, xml: eighths, timing: { anchor: 1, bpm: 60, marks: [] } }, null, 1) + '\n' })
      await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
      const panel = page.locator('#songNotationPanel')
      await clickInScoreMenu(page, panel, '.notation-names')
      await panel.locator('.note-name-layer foreignObject').first().waitFor({ state: 'attached' })
      await page.waitForTimeout(600)
      check(await measure(page, '#songNotationPanel'), 'song panel')
      await panel.screenshot({ path: path.join(screenshots, 'song-note-names-1280.png') })
      assert.deepEqual(errors, []); await page.close()
    })
    await step('the music app keeps its own plain labels', () => musicApp(browser))
  } finally { await browser.close() }
  if (failures.length) throw new Error(`${failures.length} failed:\n  ${failures.join('\n  ')}`)
  console.log('Note names fit each staff line at 1280 to 360 px, stay fitted after a resize, keep the cursor on the staff, patch only line-crossed labels, drag cheaply, and leave the music app unchanged')
}
if (require.main === module) main().catch(e => { console.error(e.message || e); process.exitCode = 1 })
