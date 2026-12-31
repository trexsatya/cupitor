// Fretboard "Also at" chips: given a piece is open and the Fretboard shows a shape for the step's notes,
// when the "Other frets" switch is on (it is at first), then chips list the shape's own place and every other
// fret where the same shape, moved as it is, still sounds notes of the piece's key. A click shows the shape
// there; the chips stay where they are and the one shown is pressed. With the Fingering source too. Off hides the row, and the choice is kept over a reload. On a phone the chips stay
// on one line.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { serveMusicApp, openFbMenu } = require('./music-page.cjs')

const note = (step, octave, chord) => `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration><type>half</type></note>`
const stack = notes => notes.map(([s, o], i) => note(s, o, i > 0)).join('')
// C major: bar 1 is C, then a low E alone; bar 2 is F, G; bar 3 is G7; bar 4 ends on C.
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + `<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>`
  + stack([['C', 3], ['E', 3], ['G', 3]]) + stack([['E', 2]]) + `</measure>`
  + `<measure number="2">${stack([['F', 3], ['A', 3], ['C', 4]])}${stack([['G', 3], ['B', 3], ['D', 4]])}</measure>`
  + `<measure number="3">${stack([['G', 2], ['B', 2], ['D', 3], ['F', 3]])}${stack([['G', 2], ['B', 2], ['D', 3], ['F', 3]])}</measure>`
  + `<measure number="4">${stack([['C', 3], ['E', 3], ['G', 3]])}${stack([['C', 3], ['E', 3], ['G', 3]])}</measure></part></score-partwise>`

const shot = name => process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR, name) : null

async function open(browser, { phone = false } = {}) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } })
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(20000); await page.route('**/*', serveMusicApp(piece))
  await showFretboard(page, phone)
  return { page, errors }
}

// Opens the piece and the Fretboard on its chords: each guessed chord is a step.
async function showFretboard(page, phone) {
  await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
  await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
  if (phone) { await page.locator('#toolsBtn').click(); await page.locator('#fbTabBtn').click() }
  else await page.locator('#fretboardPanel > summary').click()
  await page.locator('#fbSource').selectOption('guessed')
  await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
}

// Where the dots of the current step are drawn on the neck.
const dots = page => page.evaluate(() => [...document.querySelectorAll('#fbSvg .fb-dot[data-age="0"]')]
  .map(d => d.getAttribute('cx') + ',' + d.getAttribute('cy')).sort().join(' '))

// The numbers in the dots of the current step, in fret order. With chords they are the frets.
const dotNumbers = page => page.evaluate(() => [...document.querySelectorAll('#fbSvg .fb-dot-label')].map(d => +d.textContent).sort((a, b) => a - b))

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const { page, errors } = await open(browser)
    const row = page.locator('#fbOtherFrets'), chips = row.locator('button[data-shift]')
    const toggle = page.locator('#fbOtherFretsChk')   // in the ⋯ menu
    const texts = () => chips.allTextContents()
    const pressed = () => row.locator('button[aria-pressed="true"]').allTextContents()
    const ALL = ['3 · C', '8 · F', '10 · G']

    // On at first. The piece is in C major and step 1 is the open C shape (x32000 on three strings): the
    // same shape is F five frets up and G seven frets up. Two frets up it would be D, with an F sharp.
    await row.waitFor({ state: 'visible' })
    assert.deepEqual(await dotNumbers(page), [0, 2, 3])
    assert.deepEqual(await texts(), ALL)
    assert.deepEqual(await pressed(), ['3 · C'], 'at first the step\'s own place is the one shown')
    assert.equal(await row.locator('span').first().textContent(), 'Also at fret (C major)', 'the row names the key it keeps to')
    if (shot('other-frets-on.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-on.png') })

    // A click moves the whole shape: every dot five frets on. The chips stay where they are, also on the
    // screen; only the pressed one changes.
    const lefts = () => chips.evaluateAll(list => list.map(b => Math.round(b.getBoundingClientRect().left)))
    const places = await lefts()
    await chips.filter({ hasText: /^8 · F$/ }).click()
    assert.deepEqual(await dotNumbers(page), [5, 7, 8])
    assert.equal(await page.locator('#fbSvg .fb-title').textContent(), 'Cmaj → F', 'the title says what the shape sounds there')
    assert.deepEqual(await texts(), ALL)
    assert.deepEqual(await lefts(), places, 'no chip moved')
    assert.deepEqual(await pressed(), ['8 · F'])
    if (shot('other-frets-clicked.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-clicked.png') })
    await chips.filter({ hasText: /^10 · G$/ }).click()
    assert.deepEqual(await dotNumbers(page), [7, 9, 10])
    assert.deepEqual(await texts(), ALL)
    assert.deepEqual(await pressed(), ['10 · G'])
    await chips.filter({ hasText: /^3 · C$/ }).click()
    assert.deepEqual(await dotNumbers(page), [0, 2, 3])
    assert.equal(await page.locator('#fbSvg .fb-title').textContent(), 'Cmaj')
    assert.deepEqual(await texts(), ALL)
    assert.deepEqual(await lefts(), places)
    assert.deepEqual(await pressed(), ['3 · C'])

    // The next step lists the frets for its own shape, and the first step is still where it was left.
    await chips.filter({ hasText: /^8 · F$/ }).click()
    await page.locator('#fbNext').click()
    await page.waitForFunction(() => /^2 \/ /.test(document.getElementById('fbStepLabel').textContent))
    const second = await pressed()
    assert.equal(second.length, 1, 'the second step is at its own place')
    assert.ok(!second[0].endsWith('· C'), 'and it is another chord')
    await page.locator('#fbFirst').click()
    assert.deepEqual(await pressed(), ['8 · F'])

    // Fingering: the planned shape moves the same way and is fingered where it is shown. A chip brings the plan back.
    await page.locator('#fbSource').selectOption('fingering')
    await page.waitForFunction(() => /^1 \/ .*beat/.test(document.getElementById('fbStepLabel').textContent))
    const open1 = await page.locator('#fbFingerOpts option').evaluateAll(list => list.findIndex(o => o.textContent.startsWith('Open position')))
    assert.ok(open1 >= 0, 'the plan in the open position is offered')
    await page.locator('#fbFingerOpts').selectOption({ index: open1 })
    await row.waitFor({ state: 'visible' })
    await page.waitForFunction(() => document.querySelectorAll('#fbOtherFrets button[data-shift]').length > 0)
    const planned = await dots(page), fingerPlaces = await texts()
    assert.deepEqual(fingerPlaces, ALL)
    if (shot('other-frets-fingering.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-fingering.png') })
    await chips.filter({ hasText: /^8 · F$/ }).click()
    assert.notEqual(await dots(page), planned)
    // every dot shows the finger that plays it there (the open string now needs one), never a fret
    assert.deepEqual(await dotNumbers(page), [1, 3, 4])
    assert.deepEqual(await texts(), ALL)
    assert.deepEqual(await pressed(), ['8 · F'])
    if (shot('other-frets-fingering-clicked.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-fingering-clicked.png') })
    await row.locator('button[data-shift="0"][data-part="all"]').click()
    assert.equal(await dots(page), planned)
    assert.deepEqual(await texts(), ALL)
    await page.locator('#fbSource').selectOption('guessed')
    await page.waitForFunction(() => /^1 \/ \d+ — C/.test(document.getElementById('fbStepLabel').textContent))
    await row.waitFor({ state: 'visible' })

    // A chip names the fret of the chord's root. With "Root fret on chips" off (⋯ menu) it names the first
    // pressed fret; the chips keep their order and the choice is remembered.
    const rootFret = page.locator('#fbRootFretChk')
    const byRoot = await chips.allTextContents()
    await openFbMenu(page, 'More')
    assert.equal(await rootFret.isChecked(), true)
    await rootFret.click()
    await page.keyboard.press('Escape')
    const byPressed = await chips.allTextContents()
    assert.deepEqual(byPressed.map(t => t.replace(/^\d+ · /, '')), byRoot.map(t => t.replace(/^\d+ · /, '')), 'the same chips in the same order')
    assert.notDeepEqual(byPressed, byRoot, 'numbered by the first pressed fret')
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:music:fbChipRootFret')), '0')
    if (shot('other-frets-first-pressed.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-first-pressed.png') })
    await openFbMenu(page, 'More')
    await rootFret.click()
    await page.keyboard.press('Escape')
    assert.deepEqual(await chips.allTextContents(), byRoot)

    // A chord of four different notes (G7): with "3-note shapes" on (it is at first; the switch is in the ⋯ menu) its three-note parts are
    // chips too. The triad part shows three dots; the whole chord comes back from its own chip. Off: no parts.
    const three = page.locator('#fbThreeNotesChk')   // in the ⋯ menu
    while (!/— G7/.test(await page.locator('#fbStepLabel').textContent())) {
      const before = await page.locator('#fbStepLabel').textContent()
      await page.locator('#fbNext').click()
      assert.notEqual(await page.locator('#fbStepLabel').textContent(), before, 'the piece has a G7 step')
    }
    const parts = row.locator('button[data-part="triad"], button[data-part="no5"]')
    const dotCount = () => page.locator('#fbSvg .fb-dot[data-age="0"]').count()
    assert.equal(await dotCount(), 4)
    assert.ok((await row.locator('button[data-part="triad"]').allTextContents()).some(t => / · C$/.test(t)), 'the triad of G7 is C somewhere')
    assert.ok((await row.locator('button[data-part="no5"]').allTextContents()).includes(await row.locator('button[data-part="no5"][data-shift="0"]').textContent()))
    assert.match(await row.locator('button[data-part="no5"][data-shift="0"]').textContent(), /· G7 no 5$/)
    if (shot('other-frets-g7.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-g7.png') })
    await row.locator('button[data-part="triad"]').filter({ hasText: '· C' }).first().click()
    assert.equal(await dotCount(), 3)
    assert.equal(await page.locator('#fbSvg .fb-title').textContent(), 'G7 → C')
    if (shot('other-frets-g7-triad.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-g7-triad.png') })
    await openFbMenu(page, 'More')
    assert.equal(await three.isChecked(), true)
    await three.click()
    assert.equal(await three.isChecked(), false)
    await page.keyboard.press('Escape')
    assert.equal(await parts.count(), 0, 'off: no three-note chips')
    assert.equal(await dotCount(), 4, 'off: the whole chord is back')
    assert.equal(await page.locator('#fbSvg .fb-title').textContent(), 'G7')
    await showFretboard(page, false)
    assert.equal(await three.isChecked(), false, 'the choice is kept')
    await openFbMenu(page, 'More')
    await three.click()
    await page.keyboard.press('Escape')

    // The switch is in the ⋯ menu, on. Off hides the row, also after a reload; on brings it back.
    await openFbMenu(page, 'More')
    assert.equal(await toggle.isChecked(), true)
    if (shot('other-frets-menu.png')) await page.screenshot({ path: shot('other-frets-menu.png') })
    await toggle.click()
    assert.equal(await toggle.isChecked(), false)
    await row.waitFor({ state: 'hidden' })
    await page.keyboard.press('Escape')
    if (shot('other-frets-off.png')) await page.locator('#fretboardPanel').screenshot({ path: shot('other-frets-off.png') })
    await showFretboard(page, false)
    assert.equal(await toggle.isChecked(), false, 'the choice is kept')
    assert.equal(await row.isVisible(), false)
    await openFbMenu(page, 'More')
    await toggle.click()
    await row.waitFor({ state: 'visible' })
    assert.deepEqual(await texts(), ALL)
    assert.deepEqual(errors, [])
    await page.context().close()

    // A phone: the chips are one line, and a tap moves the shape; the window of frets follows it.
    const phone = await open(browser, { phone: true })
    const prow = phone.page.locator('#fbOtherFrets'), pchips = prow.locator('button[data-shift]')
    await prow.waitFor({ state: 'visible' })
    const tops = await pchips.evaluateAll(list => list.map(b => Math.round(b.getBoundingClientRect().top)))
    assert.ok(tops.length > 1 && new Set(tops).size === 1, 'one line of chips')
    await pchips.filter({ hasText: /^10 · G$/ }).click()
    assert.deepEqual(await dotNumbers(phone.page), [7, 9, 10])
    if (shot('other-frets-phone.png')) await phone.page.screenshot({ path: shot('other-frets-phone.png') })
    assert.deepEqual(phone.errors, [])
    console.log('Fretboard chips list the frets the shape can move to within the key, a click moves it, and the switch is kept')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
