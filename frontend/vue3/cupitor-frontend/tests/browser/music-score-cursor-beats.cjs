// The score cursor in the song player steps on every beat, with the real score drawing:
// Given a score of one whole note per bar, bar 1 at 0:00 and its tempo at 60,
// when the song is at beats 1 to 4 of a bar,
// then the cursor moves on every beat, evenly, inside that bar, and on beat 1 of
// the next bar it is on that bar's note. In the last bar it still moves on every beat.
// Play notation steps the cursor on every beat too.
// When the panel is resized while paused between notes, the cursor stays there.
// In a score with a 1st and 2nd ending, a held note in either ending keeps the cursor in that bar.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, makeWav } = require('./music-page.cjs')

const whole = (step) => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>`
const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
const scoreOf = (measures) => `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">` +
  measures.map((m, i) => `<measure number="${i + 1}">${m}</measure>`).join('') + '</part></score-partwise>'
const plain = scoreOf([attrs + whole('C'), whole('D'), whole('E'), whole('F')])
// Played: bar 1, bar 2 (1st ending), bar 1, bar 3 (2nd ending), bar 4.
const endings = scoreOf([
  attrs + '<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>' + whole('C'),
  '<barline location="left"><ending number="1" type="start"/></barline>' + whole('D') + '<barline location="right"><bar-style>light-heavy</bar-style><ending number="1" type="stop"/><repeat direction="backward"/></barline>',
  '<barline location="left"><ending number="2" type="start"/></barline>' + whole('E') + '<barline location="right"><ending number="2" type="discontinue"/></barline>',
  whole('F'),
])
const srt = '1\n00:00:00,000 --> 00:00:30,000\nC\n'
const panel = '#songNotationPanel'

// Opens a local song with `xml` as its score (bar 1 at 0:00, tempo 60).
async function openScore(browser, xml, key) {
  const { page, errors } = await openMusicPage(browser, { width: 1400, height: 900, signedIn: true })
  const name = `On this device || ${key} || local-0000000${key.length}`, base = 'db/language/music/srts/' + name
  const stored = { source: { kind: 'file', name: 's.musicxml' }, xml, timing: { anchor: 0, bpm: 60, marks: [] } }
  await page.route(/\.music\.srt/, r => r.fulfill({ body: srt, contentType: 'text/plain' }))
  await fakeScoreRepo(page, { [base + '.notation.json']: JSON.stringify(stored), [base + '.music.srt']: srt })
  await page.evaluate(({ n, k }) => window.srts.push({ link: 'local:' + k, name: n, source: 'local' }), { n: name, k: key })
  await page.setInputFiles('#localFiles', [{ name: key + '.wav', mimeType: 'audio/wav', buffer: makeWav(30) }])
  await page.waitForFunction(k => window.mediaBeingPlayed?.link === 'local:' + k, key)
  await page.locator(`${panel} .notation-score svg`).first().waitFor()
  const audio = page.locator('#localMedia audio')
  const x = () => page.evaluate(p => document.querySelector(`${p} [id^="cursorImg"]`).getBoundingClientRect().left, panel)
  // Where the cursor is at song time `t`: its left edge, once it has moved there.
  let last = null
  const cursorAt = async (t) => {
    await audio.evaluate((a, s) => { a.currentTime = s }, t)
    await page.waitForFunction(({ p, was }) => {
      const c = document.querySelector(`${p} [id^="cursorImg"]`)
      return c && c.style.display !== 'none' && c.getBoundingClientRect().left !== was
    }, { p: panel, was: last })
    last = await x()
    return last
  }
  // The drawn bars, left to right (one line), and the note heads.
  const layout = () => page.evaluate(p => ({
    bars: [...document.querySelectorAll(`${p} .vf-measure`)].map(b => b.getBoundingClientRect()).map(r => ({ left: r.left, right: r.right, top: r.top })).sort((a, b) => a.left - b.left),
    notes: [...document.querySelectorAll(`${p} .vf-notehead`)].map(n => n.getBoundingClientRect().left).sort((a, b) => a - b),
  }), panel)
  return { page, errors, cursorAt, layout, x }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] })
  try {
    const { page, errors, cursorAt, layout, x } = await openScore(browser, plain, 'Beats')
    const { bars, notes } = await layout()

    const bar1 = []
    for (const t of [0.1, 1.1, 2.1, 3.1]) bar1.push(await cursorAt(t))
    for (let i = 1; i < 4; i++) assert.ok(bar1[i] > bar1[i - 1] + 5, `beat ${i + 1} is right of beat ${i}: ${bar1}`)
    const gaps = bar1.slice(1).map((x, i) => x - bar1[i])
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 2, `the beats are evenly spaced: ${gaps}`)
    assert.ok(bar1[3] < bars[1].left, 'beat 4 is still in bar 1')
    const bar2 = await cursorAt(4.1)
    assert.ok(Math.abs(bar2 - notes[1]) < 12, `beat 1 of bar 2 is at its note: ${bar2} vs ${notes[1]}`)

    const bar4 = []
    for (const t of [12.1, 13.1, 14.1, 15.1]) bar4.push(await cursorAt(t))
    for (let i = 1; i < 4; i++) assert.ok(bar4[i] > bar4[i - 1] + 5, `last bar, beat ${i + 1} is right of beat ${i}: ${bar4}`)
    assert.ok(bar4[3] < bars[3].right, 'beat 4 of the last bar is inside it')

    // Play notation (tempo 60, a beat a second): the cursor takes four places in bar 1, not one.
    await page.click(`${panel} .notation-play`)
    const seen = new Set()
    for (let i = 0; i < 40; i++) {
      const v = await x()
      if (v < bars[1].left) seen.add(Math.round(v))
      await page.waitForTimeout(100)
    }
    await page.click(`${panel} .notation-play`)
    assert.ok(seen.size >= 4, `Play notation steps on the beats of bar 1: ${[...seen]}`)

    // Paused on beat 3 of bar 1, the panel gets narrower: the cursor stays between the notes.
    await cursorAt(2.1)
    const svgWidth = () => page.evaluate(p => document.querySelector(`${p} .notation-score svg`).getBoundingClientRect().width, panel)
    const wide = await svgWidth()
    await page.setViewportSize({ width: 600, height: 900 })
    await page.waitForFunction(({ p, w }) => document.querySelector(`${p} .notation-score svg`).getBoundingClientRect().width !== w, { p: panel, w: wide })
    await page.waitForTimeout(600)
    // Bar 1 is the drawn bar holding the first note (C).
    const inBar1 = await page.evaluate(p => {
      const c = document.querySelector(`${p} [id^="cursorImg"]`).getBoundingClientRect()
      const note = document.querySelector(`${p} .vf-notehead`).getBoundingClientRect()
      const bar = [...document.querySelectorAll(`${p} .vf-measure`)].map(b => b.getBoundingClientRect())
        .find(r => note.left >= r.left && note.left < r.right && note.top + 1 >= r.top - 40 && note.top <= r.bottom + 40)
      const mid = (c.top + c.bottom) / 2
      return { ok: !!bar && c.left > note.left + 5 && c.left < bar.right && mid > bar.top - 40 && mid < bar.bottom + 40, c: [c.left, c.top], note: [note.left, note.top], bar }
    }, panel)
    assert.ok(inBar1.ok, `after a resize the cursor is still inside bar 1, after its note: ${JSON.stringify(inBar1)}`)
    assert.deepEqual(errors, [])
    await page.close()

    // A held note in the 1st ending, then in the 2nd: the cursor stays in that bar.
    const e = await openScore(browser, endings, 'Endings')
    const el = await e.layout()
    await e.cursorAt(0.1) // the cursor starts on the first note
    const first = await e.cursorAt(5.1), second = await e.cursorAt(13.1)
    assert.ok(first > el.notes[1] + 5 && first < el.bars[2].left, `beat 2 of the 1st ending is in bar 2: ${first} in ${JSON.stringify(el)}`)
    assert.ok(second > el.notes[2] + 5 && second < el.bars[3].left, `beat 2 of the 2nd ending is in bar 3: ${second} in ${JSON.stringify(el)}`)
    assert.deepEqual(e.errors, [])
    console.log('The score cursor steps on every beat, inside the bar, lands on the next note, survives a resize and stays in an ending')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
