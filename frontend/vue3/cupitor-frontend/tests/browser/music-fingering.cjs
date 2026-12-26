// Guitar fingering on music.html: the Fingering chip plans a fingering for the open piece and the
// Fretboard panel shows it; "Fingering on sheet" writes finger/string marks onto the sheet. A click on a
// mark locks that note's finger; "Keep this fingering" saves the plan (and the locks) with the piece.
// Given a scale piece: the fretboard dot of step 1 shows its finger, the sheet has one mark per note, the
// marks survive a transpose, a mark click locks a finger, Keep is off while the sheet is transposed, and a
// kept fingering is the first option after a reload. A kept fingering for a different note count is
// ignored with a message. With a pickup bar (measure 0) the step band lands on the right bar.
// With the Fretboard panel fullscreen, the Left and Right keys step through the fingering and the
// settings menu opens below its button. The first-step button goes back to step 1.
// In fullscreen the title of a step also names the chord the sheet shows there.
// Given the fullscreen panel at step 3, when 2 is pressed, then the second fingering option is selected
// and the step stays; 1 goes back to the first; a number with no option, or any number out of
// fullscreen, changes nothing. The keys also work while the Fingering list has the focus.
// Given the Fingering source, when the fretboard's Note names is turned on, then step 1's dot shows the
// note name with the finger in a badge; turned off, the dot shows the finger again.
// Given a piece with two or more fingering options, when All fingerings is ticked, then the neck shows the
// current step's notes of every option in its own colour and a legend lists every option of the list;
// choosing another option moves the ring and the bold legend entry; unticked, the dots are one colour again.
// At a step that options play the same way, their dot is drawn once, split into their colours.
// The tick is still there after a reload.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMenu, openFbMenu, openDrawerTab, serveMusicApp } = require('./music-page.cjs')

const note = (step, oct) => `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>1</duration><type>quarter</type></note>`
const rest = '<note><rest/><duration>1</duration><type>quarter</type></note>'
const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>'
const wrap = measures => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`
// C3 D3 E3 F3 | G3 A3 B3 C4 : eight notes.
const scale = wrap(`<measure number="1">${attrs}${['C', 'D', 'E', 'F'].map(s => note(s, 3)).join('')}</measure><measure number="2">${['G', 'A', 'B'].map(s => note(s, 3)).join('')}${note('C', 4)}</measure>`)
const NOTES = 8
// Three bars of E4 G4 E4 G4: a phrase a player might keep on one string.
const phrases = wrap([1, 2, 3].map(m => `<measure number="${m}">${m === 1 ? attrs : ''}${['E', 'G', 'E', 'G'].map(s => note(s, 4)).join('')}</measure>`).join(''))
// A one-beat pickup (measure 0), then two full bars.
const pickup = wrap(`<measure number="0" implicit="yes">${attrs.replace('<beats>4', '<beats>4')}${note('G', 3)}</measure><measure number="1">${['C', 'D', 'E', 'F'].map(s => note(s, 3)).join('')}</measure><measure number="2">${['G', 'A', 'B'].map(s => note(s, 3)).join('')}${rest}</measure>`)
// Thirty bars of G3 A3 B3 C4, long enough to run past the window's height, then a bar of rests.
const long = wrap(Array.from({ length: 30 }, (_, i) => `<measure number="${i + 1}">${i === 0 ? attrs : ''}${['G', 'A', 'B'].map(s => note(s, 3)).join('')}${note('C', 4)}</measure>`).join('')
  + `<measure number="31">${rest.repeat(4)}</measure>`)
// C major and G major for two beats each, then A minor for a bar.
const stack = (names, dur, type) => names.map(([s, o], i) => `<note>${i ? '<chord/>' : ''}<pitch><step>${s}</step><octave>${o}</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`).join('')
const chords = wrap(`<measure number="1">${attrs}${stack([['C', 3], ['E', 3], ['G', 3]], 2, 'half')}${stack([['G', 2], ['B', 2], ['D', 3]], 2, 'half')}</measure><measure number="2">${stack([['A', 2], ['C', 3], ['E', 3]], 4, 'whole')}</measure>`)
// Four bars' worth of dyads in one bar, which can be fingered in three places on the neck.
const dyads = wrap(`<measure number="1">${attrs}${[[['G', 3], ['E', 4]], [['A', 3], ['F', 4]], [['B', 3], ['G', 4]], [['C', 4], ['A', 4]]].map(d => stack(d, 1, 'quarter')).join('')}</measure>`)
const screenshots = process.env.SCREENSHOT_FILE || path.join(require('node:os').tmpdir(), 'fingering-sheet.png')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const open = async (xml, { fingering = null, ctx = null } = {}) => {
      const context = ctx || await browser.newContext({ viewport: { width: 1400, height: 1100 } })
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      page.setDefaultTimeout(20000)
      await page.route('**/*', serveMusicApp(xml))
      if (fingering) await page.route('**/details/moon-eighths.json', r => r.fulfill({ json: { format: 'musicxml', source: xml, voices: [], meta: { id: 'moon-eighths', title: 'Eighths', tempo: 90 }, fingering } }))
      await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
      await page.locator('#osmdPreview svg').first().waitFor()
      return { context, page, errors }
    }
    const marks = page => page.evaluate(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent))
    const dots = page => page.evaluate(() => [...document.querySelectorAll('#fbSvg .fb-dot-label')].map(e => e.textContent))
    const settle = page => page.waitForFunction(() => !document.querySelector('#osmdPreview.loading'))
    const openPanel = async page => {
      await page.locator('#fretboardPanel > summary').click()
      await page.locator('#fbSrcFingering').click()
      await page.locator('#fbFingerRow').waitFor({ state: 'visible' })
      await page.locator('#fbFingerOpts option').first().waitFor({ state: 'attached' })
    }

    // Fullscreen: Right and Left step like Next and Prev; out of fullscreen the keys leave the step alone.
    {
      const { context, page, errors } = await open(scale)
      await openPanel(page)
      const label = () => page.locator('#fbStepLabel').textContent()
      await page.waitForFunction(() => /^1 \/ 8 /.test(document.getElementById('fbStepLabel').textContent))
      await page.locator('#fbFullscreen').focus()   // where the focus is after a click on the button
      await page.keyboard.press('ArrowRight')
      assert.match(await label(), /^1 \/ 8 /, 'not fullscreen: the key does not step')
      const option = () => page.locator('#fbFingerOpts').inputValue()
      const optionCount = await page.locator('#fbFingerOpts option').count()
      assert(optionCount >= 2, 'the scale has at least two fingering options: ' + optionCount)
      await page.keyboard.press('2')
      assert.equal(await option(), '0', 'not fullscreen: the number key does not pick an option')
      // A headless browser does not grant fullscreen, so the page is told the panel is the fullscreen element.
      await page.evaluate(() => Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.getElementById('fretboardPanel') }))
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('ArrowRight')
      assert.match(await label(), /^3 \/ 8 /)
      await page.keyboard.press('2')
      assert.equal(await option(), '1', 'fullscreen: 2 picks the second option')
      assert.match(await label(), /^3 \/ /, 'the step stays')
      await page.keyboard.press('1')
      assert.equal(await option(), '0')
      assert.match(await label(), /^3 \/ /)
      if (optionCount < 4) {
        await page.keyboard.press(String(optionCount + 1))
        assert.equal(await option(), '0', 'no option of that number: nothing changes')
      } else console.log('SKIPPED: four or more options (missing-option check)')
      await page.locator('#fbFingerOpts').focus()   // where the focus is after picking from the list
      await page.keyboard.press('2')
      assert.equal(await option(), '1', 'the Fingering list has the focus: 2 picks the second option')
      assert.match(await label(), /^3 \/ /)
      await page.keyboard.press('1')
      assert.equal(await option(), '0')
      await page.locator('#fbFullscreen').focus()
      await page.keyboard.press('ArrowLeft')
      assert.match(await label(), /^2 \/ 8 /)
      // The settings menu opens below its button, inside the window. (:fullscreen cannot match here, so the rule is read from the style sheet.)
      const menuRule = await page.evaluate(() => [...document.styleSheets].flatMap(sh => { try { return [...sh.cssRules] } catch (_) { return [] } })
        .filter(r => r.selectorText === '#fretboardPanel:fullscreen #fbSettingsMenu').map(r => [r.style.top, r.style.bottom]))
      assert.deepEqual(menuRule, [['100%', 'auto']])
      if (process.env.FULLSCREEN_SCREENSHOT_FILE) await page.screenshot({ path: process.env.FULLSCREEN_SCREENSHOT_FILE })
      // The first-step button goes back to step 1.
      await page.locator('#fbFirst').click()
      assert.match(await label(), /^1 \/ 8 /)
      await page.keyboard.press('ArrowRight')
      assert.match(await label(), /^2 \/ 8 /)
      await page.evaluate(() => { delete document.fullscreenElement })
      await page.keyboard.press('ArrowRight')
      assert.match(await label(), /^2 \/ 8 /, 'out of fullscreen again: the key does not step')
      assert.equal(errors.length, 0, errors.join('\n'))
      await context.close()
    }

    // Fullscreen hides the sheet, so the title of a step also names the chord the sheet shows there.
    {
      const { context, page, errors } = await open(chords)
      await openPanel(page)
      const title = () => page.locator('#fbSvg .fb-title').textContent()
      const fullscreen = on => page.evaluate(on => {
        if (on) Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.getElementById('fretboardPanel') })
        else delete document.fullscreenElement
        document.dispatchEvent(new Event('fullscreenchange'))
      }, on)
      await page.waitForFunction(() => /^1 \/ 3 /.test(document.getElementById('fbStepLabel').textContent))
      assert.equal(await title(), 'm1 · beat 1', 'with the sheet in view the title is the bar and beat')
      await fullscreen(true)
      assert.equal(await title(), 'C — m1 · beat 1')
      await page.locator('#fbNext').click()
      assert.equal(await title(), 'G — m1 · beat 3')
      await page.locator('#fbNext').click()
      assert.equal(await title(), 'Amin — m2 · beat 1')
      if (process.env.CHORD_SCREENSHOT_FILE) await page.screenshot({ path: process.env.CHORD_SCREENSHOT_FILE })
      await fullscreen(false)
      assert.equal(await title(), 'm2 · beat 1')
      assert.equal(errors.length, 0, errors.join('\n'))
      await context.close()
    }

    // All fingerings: every option of the list on the neck at once, one colour each.
    {
      let { context, page, errors } = await open(dyads)
      await openPanel(page)
      await page.waitForFunction(() => /^1 \/ 4 /.test(document.getElementById('fbStepLabel').textContent))
      const options = await page.locator('#fbFingerOpts option').allTextContents()
      assert(options.length >= 2, 'the piece has at least two fingering options: ' + options.length)
      // The colours of the dots: a split dot has one per slice.
      const fills = sel => page.evaluate(sel => [...new Set([...document.querySelectorAll(sel)].flatMap(e => e.matches('.fb-dot-split') ? [...e.querySelectorAll('path')] : [e]).map(e => e.getAttribute('fill')))].sort(), sel)
      const legend = () => page.locator('#fbSvg .fb-legend-item').allTextContents()
      const bold = () => page.locator('#fbSvg .fb-legend-item.selected').allTextContents()
      assert.equal(await page.locator('#fbFingerAll').isChecked(), false, 'off until ticked')
      assert.deepEqual(await legend(), [])
      await page.locator('#fbFingerAll').check()
      assert((await fills('#fbSvg .fb-dot')).length >= 2, 'dots in two or more colours')
      assert.deepEqual(await legend(), options.map((o, i) => `${i + 1} ${o}`))
      assert.deepEqual(await bold(), [`1 ${options[0]}`])
      // Step 1 is two open strings, the same in every option: one split dot each.
      const slices = () => page.evaluate(() => [...document.querySelectorAll('#fbSvg .fb-dot-split')].map(d => d.querySelectorAll('path').length))
      assert.deepEqual(await slices(), [options.length, options.length])
      assert.equal(await page.locator('#fbSvg .fb-dot').count(), 2)
      if (process.env.SPLIT_DOT_SCREENSHOT_FILE) await page.locator('#fretboardPanel').screenshot({ path: process.env.SPLIT_DOT_SCREENSHOT_FILE })
      await page.locator('#fbNext').click()   // a step every option plays differently
      assert.deepEqual(await slices(), [])
      assert.deepEqual(await fills('#fbSvg .fb-dot.selected'), ['#1565c0'])
      await page.locator('#fbFingerOpts').selectOption({ index: 1 })
      assert.deepEqual(await bold(), [`2 ${options[1]}`])
      assert.deepEqual(await fills('#fbSvg .fb-dot.selected'), ['#e8820c'], 'the ring moves with the choice')
      await page.locator('#fbNext').click()
      assert((await fills('#fbSvg .fb-dot')).length >= 2, 'the next step also shows every option')
      await page.locator('#fbFirst').click()
      if (process.env.ALL_FINGERINGS_SCREENSHOT_FILE) {
        await page.locator('#fbSettingsMenuBtn').click()
        await page.locator('[data-for="fbNoteName"]').click()
        await page.locator('#fbSettingsMenuBtn').click()
        await page.locator('#fbNext').click()   // a step with fretted notes
        // A headless browser does not grant fullscreen: the panel is laid over the whole window as it looks there.
        const style = await page.addStyleTag({ content: '#fretboardPanel.fb-wrap{position:fixed;inset:0;z-index:9999;overflow:auto;padding:24px;margin:0}#fbSvg{width:100%!important;height:auto!important;max-width:none!important;max-height:none!important}.fb-scroll{max-height:none!important}' })
        await page.screenshot({ path: process.env.ALL_FINGERINGS_SCREENSHOT_FILE })
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await page.screenshot({ path: process.env.ALL_FINGERINGS_SCREENSHOT_FILE.replace('.png', '-dark.png') })
        await page.evaluate(() => { delete document.documentElement.dataset.theme })
        await style.evaluate(e => e.remove())
        await page.locator('#fbFirst').click()
      }
      await page.locator('#fbFingerAll').uncheck()
      assert.deepEqual(await fills('#fbSvg .fb-dot'), ['#1565c0'], 'unticked: one colour')
      assert.deepEqual(await legend(), [])
      await page.locator('#fbFingerAll').check()
      await page.close()
      ;({ page, errors } = await open(dyads, { ctx: context }))
      await openPanel(page)
      assert.equal(await page.locator('#fbFingerAll').isChecked(), true, 'still ticked after a reload')
      assert((await legend()).length >= 2)
      assert.equal(errors.length, 0, errors.join('\n'))
      await context.close()
    }

    // The Fingering chip: step 1 (C3) shows a finger number on its dot.
    let { context, page, errors } = await open(scale)
    await openPanel(page)
    assert.deepEqual(await dots(page), ['3'], 'C3 is played with the ring finger')
    // Note names: the dot shows the name and the finger moves to a badge.
    const badges = () => page.evaluate(() => [...document.querySelectorAll('#fbSvg .fb-dot-finger')].map(e => e.textContent))
    await openFbMenu(page, 'Settings')
    await page.locator('[data-for="fbNoteName"]').click()
    assert.deepEqual(await dots(page), ['C'], 'note names on: the dot shows the note')
    assert.deepEqual(await badges(), ['3'], 'note names on: the badge shows the finger')
    if (process.env.NOTE_NAMES_SCREENSHOT_FILE) await page.screenshot({ path: process.env.NOTE_NAMES_SCREENSHOT_FILE })
    await page.locator('[data-for="fbNoteName"]').click()
    assert.deepEqual(await dots(page), ['3'], 'note names off: the finger is back in the dot')
    assert.deepEqual(await badges(), [])
    await page.locator('#fbSettingsMenuBtn').click()
    await page.locator('#fbSettingsMenu').waitFor({ state: 'hidden' })
    // The chip turns "Fingering on sheet" on: the marks are on the sheet without ticking anything.
    assert.equal(await page.locator('#fbFingerSheet').isChecked(), true, 'the switch is on with the chip')

    // The sheet switch: marks appear, one per note (fingering and string numbers together).
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)
    const first = await marks(page)
    assert(first.length >= NOTES, `a mark per note: ${first.length}`)

    // Dim beams/stems does not grey the marks.
    assert.equal(await page.locator('#dimConnChk').isChecked(), true, 'dim is on by default')
    const fills = await page.evaluate(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].map(g => [g, ...g.querySelectorAll('text, tspan, path')].map(e => getComputedStyle(e).fill)).flat())
    assert(fills.length > 0 && fills.every(f => f !== 'rgb(214, 214, 214)'), 'marks are not dimmed: ' + [...new Set(fills)])
    // Phrase align redraws the sheet: the marks are still there, then still there when it is turned off.
    await openDrawerTab(page, 'phrases')
    for (const [name, bar] of [['A', 1], ['B', 2]]) {
      await page.locator('#phraseInput').fill(name)
      await page.locator('#phraseFrom').fill('' + bar)
      await page.locator('#phraseTo').fill('' + bar)
      await page.locator('#addPhraseBtn').click()
    }
    // The marks stay when the Phrases panel opens: the fretboard keeps the fingering source.
    assert((await marks(page)).length >= NOTES, 'marks stay after the Phrases panel opens')
    assert.equal(await page.locator('#fbFingerRow').isVisible(), true)
    await page.locator('#phraseAlignBtn').click()
    await page.waitForFunction(() => document.getElementById('phraseAlignBtn').getAttribute('aria-pressed') === 'true')
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)
    assert((await marks(page)).length >= NOTES, 'marks stay after phrase align')
    await page.locator('#phraseAlignBtn').click()
    await page.waitForFunction(() => document.getElementById('phraseAlignBtn').getAttribute('aria-pressed') === 'false')
    await page.locator('#toolDrawer .drawer-close').click()   // close the drawer, which sits over the sheet
    await page.locator('#phrasePanel').waitFor({ state: 'hidden' })
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)

    // A mark click opens the picker; picking 1 makes that note's mark 1.
    const target = page.locator('#osmdPreview .cf-fingering').filter({ hasText: /^[0-4]$/ }).nth(2)
    await target.click()
    await page.locator('#fingerPicker').waitFor({ state: 'visible' })
    assert.deepEqual(await page.locator('#fingerPicker button').allTextContents(), ['0', '1', '2', '3', '4', 'Clear'])
    assert.equal(await page.locator('#fingerPicker').getAttribute('aria-modal'), null, 'the finger picker is a light-dismiss popover, not a modal')
    assert.equal(await page.locator('#fingerPicker').getAttribute('data-owns-escape'), 'true', 'the picker owns its Escape')
    await page.locator('#fingerPicker button', { hasText: /^1$/ }).click()
    await page.waitForFunction(() => !document.getElementById('fingerPicker') || document.getElementById('fingerPicker').hidden)
    await page.waitForFunction(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].filter(e => /^[0-4]$/.test(e.textContent))[2]?.textContent === '1')
    // Escape closes the picker without a change.
    await page.locator('#osmdPreview .cf-fingering').filter({ hasText: /^[0-4]$/ }).nth(0).click()
    await page.locator('#fingerPicker').waitFor({ state: 'visible' })
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#fingerPicker').isVisible(), false)

    // Keep is on while the sheet is the saved source; after Keep the plan is the first option, "Kept".
    assert.equal(await page.locator('#fbFingerKeep').isDisabled(), false)
    await page.locator('#fbFingerKeep').click()
    await page.waitForFunction(() => /Kept/.test(document.getElementById('fbFingerOpts').selectedOptions[0].textContent))
    await page.screenshot({ path: screenshots, fullPage: true })
    // A lock set while "Kept" is selected plans again: Kept stays as saved, a new plan is shown with the lock.
    const fingerMarks = () => page.locator('#osmdPreview .cf-fingering').filter({ hasText: /^[0-4]$/ })
    await fingerMarks().nth(4).click()
    await page.locator('#fingerPicker button', { hasText: /^2$/ }).click()
    await page.waitForFunction(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].filter(e => /^[0-4]$/.test(e.textContent))[4]?.textContent === '2')
    assert.doesNotMatch(await page.locator('#fbFingerOpts option:checked').textContent(), /^Kept/)
    assert.match(await page.locator('#fbFingerOpts option').first().textContent(), /^Kept/)
    await page.locator('#fbFingerKeep').click()
    await page.waitForFunction(() => /^Kept/.test(document.getElementById('fbFingerOpts').selectedOptions[0].textContent))
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)
    const before = await marks(page)
    assert.equal(before.filter(t => /^[0-4]$/.test(t))[4], '2')
    // What was saved is a playable fingering: finger 0 only on open strings, fretted notes 1-4.
    const saved = await page.evaluate(async () => (await (await import('./music-local-store.js')).createMusicStore().getDetail('western', 'moon-eighths')).fingering)
    assert.equal(saved.noteCount, NOTES)
    assert.equal(saved.notes.length, NOTES)
    for (const n of saved.notes) assert(n.fret === 0 ? n.finger === 0 : n.finger >= 1 && n.finger <= 4, 'playable: ' + JSON.stringify(n))
    assert.equal(saved.notes.filter(n => n.locked).length, 2)

    // A transposed sheet keeps its marks and cannot be kept. The marks are drawn by the one load that
    // shows the transposed score (the marks writer runs once), and locks made on the saved sheet do not follow.
    await page.evaluate(() => {
      window.__markWrites = 0
      window.__sheetLoads = 0
      const proto = opensheetmusicdisplay.OpenSheetMusicDisplay.prototype
      const load = proto.load
      proto.load = function (...a) { window.__sheetLoads++; return load.apply(this, a) }
      const orig = XMLSerializer.prototype.serializeToString
      XMLSerializer.prototype.serializeToString = function (d) {
        const out = orig.call(this, d)
        if (out.includes('<fingering placement="above">')) window.__markWrites++
        return out
      }
    })
    await openMenu(page, 'play')
    await page.selectOption('#transposeKey', { index: 3 })
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__markWrites), 1, 'transpose writes the marks once')
    assert.equal(await page.evaluate(() => window.__sheetLoads), 1, 'transpose loads the sheet once, marks included')
    await fingerMarks().nth(4).click()
    await page.locator('#fingerPicker').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#fingerPicker button.on').count(), 0, 'a lock made on the saved sheet does not follow to the transposed one')
    await page.locator('#fingerPicker button', { hasText: /^3$/ }).click()   // a lock made here belongs to the transposed sheet
    await page.waitForFunction(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].filter(e => /^[0-4]$/.test(e.textContent))[4]?.textContent === '3')
    assert.equal(await page.locator('#fbFingerKeep').isDisabled(), true)
    assert.equal(await page.locator('#fbFingerKeep').getAttribute('title'), 'Reset the transpose and combine to keep a fingering')
    assert.doesNotMatch(await page.locator('#fbFingerOpts option').first().textContent(), /^Kept/, 'Kept is for the saved sheet only')
    // Back at the saved key, Kept is offered again and Keep is on.
    await openMenu(page, 'play')
    await page.selectOption('#transposeKey', await page.locator('#transposeKey option', { hasText: 'original' }).getAttribute('value'))
    await page.waitForFunction(() => /^Kept/.test(document.getElementById('fbFingerOpts').options[0].textContent) && !document.getElementById('fbFingerKeep').disabled)
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)
    await fingerMarks().nth(4).click()
    await page.locator('#fingerPicker').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#fingerPicker button.on').allTextContents().then(t => t.join()), '2', 'back on the saved sheet only the kept lock is back, not the one made on the transposed sheet')
    await page.keyboard.press('Escape')

    assert.equal(errors.length, 0, errors.join('\n'))

    // Reload: the kept fingering is the first option, the marks show, the lock is kept.
    page = await (async () => { await page.close(); return null })() || (await (async () => {
      const r = await open(scale, { ctx: context }); errors = r.errors; return r.page
    })())
    await openPanel(page)
    assert.match(await page.locator('#fbFingerOpts option').first().textContent(), /^Kept/)
    await page.locator('#fbFingerSheet').check()
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length >= n, NOTES)
    assert.deepEqual(await marks(page), before, 'the kept marks come back unchanged, with the locked finger')
    assert.equal(await page.locator('#fbFingerKeep').isDisabled(), false)
    await context.close()

    // A kept fingering for another piece (different note count) is ignored with a message.
    ;({ context, page, errors } = await open(scale, { fingering: { noteCount: 3, notes: [{ noteIdx: 0, string: 5, fret: 3, finger: 3, locked: true }] } }))
    await openPanel(page)
    assert.equal((await page.locator('#fbFingerMsg').textContent()).includes('Kept fingering no longer matches this piece'), true, await page.locator('#fbFingerMsg').textContent())
    assert.doesNotMatch(await page.locator('#fbFingerOpts option').first().textContent(), /^Kept/)
    assert.equal(errors.length, 0, errors.join('\n'))
    await context.close()

    // A kept fingering that lifts a note early: its finger number carries the lift mark, and Keep saves the lift again.
    {
      const places = [[5, 3, 3], [4, 0, 0], [4, 2, 2], [4, 3, 3], [3, 0, 0], [3, 2, 2], [2, 0, 0], [2, 1, 1]]   // C3 D3 E3 F3 G3 A3 B3 C4
      const kept = { noteCount: NOTES, notes: places.map(([string, fret, finger], noteIdx) => ({ noteIdx, string, fret, finger, locked: false })), releases: [{ noteIdx: 0, at: 48 }] }
      ;({ context, page, errors } = await open(scale, { fingering: kept }))
      await openPanel(page)
      assert.match(await page.locator('#fbFingerOpts option:checked').textContent(), /^Kept/)
      await page.locator('#fbFingerSheet').check()
      const lifted = () => page.evaluate(() => [...document.querySelectorAll('#osmdPreview .cf-lifted')].map(g => [g.querySelector('text').textContent, g.querySelector('title').textContent, g.querySelectorAll('.cf-lift-sign').length]))
      await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-lifted').length === 1)
      assert.deepEqual(await lifted(), [['3', 'Lifted early: stops at bar 1, beat 2', 1]])
      await page.locator('#fbFingerKeep').click()
      await page.waitForFunction(async () => { const f = (await (await import('./music-local-store.js')).createMusicStore().getDetail('western', 'moon-eighths')); return !!(f && f.fingering) })
      const saved = await page.evaluate(async () => (await (await import('./music-local-store.js')).createMusicStore().getDetail('western', 'moon-eighths')).fingering)
      assert.deepEqual(saved.releases, [{ noteIdx: 0, at: 48 }])
      await settle(page)
      await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-lifted').length === 1)
      // Another plan holds every note: no lift mark.
      await page.locator('#fbFingerOpts').selectOption({ index: 1 })
      await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length >= 8 && document.querySelectorAll('#osmdPreview .cf-lifted').length === 0)
      assert.equal(errors.length, 0, errors.join('\n'))
      await context.close()
    }

    // Phrase locks: the chord window selects the first bar, the panel lists suggestions, a pick changes the
    // marks and adds a chip, the chip removes it again; Keep saves it, a reload brings it back, a transpose drops it.
    ;({ context, page, errors } = await open(phrases))
    await openPanel(page)
    await page.locator('#fbFingerSheet').check()
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length >= 12)
    assert.equal(await page.locator('#fbLockRow').isVisible(), false, 'no suggestions without a selection')
    await openDrawerTab(page, 'chords')
    await page.locator('.btn.toggle[data-for="chordWindowChk"]').click()
    await page.locator('#fbLockRow').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#fbLockLabel').textContent(), 'Lock selection (m1):')
    const options = () => page.locator('#fbLockList button.fb-lock-opt')
    const lines = await options().allTextContents()
    assert.match(lines[0], /^✓ As planned now \(/)
    assert(lines.length >= 2 && lines.length <= 5, 'suggestions: ' + lines.join(' | '))
    assert(lines.slice(1).every(l => /^(String [1-6] · around fret \d+|Position \d+) · effort \d+ · (all notes fit|\d+ notes don't fit)$/.test(l)), lines.join(' | '))
    assert.equal(await options().first().getAttribute('aria-pressed'), 'true', 'As planned now is pressed')
    assert.equal(await page.locator('#fbLockList input').count(), 0, 'the suggestions are buttons, not radios')
    const plain = await marks(page)
    const plainOpts = await page.locator('#fbFingerOpts option').allTextContents()
    await page.screenshot({ path: process.env.PHRASE_SHOT || path.join(require('node:os').tmpdir(), 'phrase-locks-list.png'), fullPage: true })
    const stringLine = options().filter({ hasText: 'String 2 ·' })
    assert.equal(await stringLine.count(), 1, 'String 2 is offered: ' + lines.join(' | '))
    const chipText = 'm1 · string 2 ✕'
    const pressedLine = () => page.evaluate(() => [...document.querySelectorAll('#fbLockList button.fb-lock-opt[aria-pressed="true"]')].map(b => b.textContent.trim()))
    const pick = async () => { await options().filter({ hasText: 'String 2 ·' }).click(); await page.locator('#fbLockChips button').waitFor({ state: 'visible' }) }
    await pick()   // the list is drawn again from the new plan
    assert.equal(await page.locator('#fbLockChips button').textContent(), chipText)
    await page.waitForFunction(before => JSON.stringify([...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent)) !== before, JSON.stringify(plain))
    // after the redraw the picked line, not "As planned now", is the pressed one, with a ✕ beside it
    await page.waitForFunction(() => { const c = [...document.querySelectorAll('#fbLockList button.fb-lock-opt[aria-pressed="true"]')]; return c.length === 1 && /^✓ String 2 ·/.test(c[0].textContent.trim()) && document.querySelectorAll('#fbLockList .fb-lock-x').length === 1 })
    assert.equal((await pressedLine()).length, 1)
    const lockedMarks = await marks(page)
    await page.screenshot({ path: process.env.PHRASE_SHOT_CHIP || path.join(require('node:os').tmpdir(), 'phrase-locks-chip.png'), fullPage: true })
    // The lock shows as a bracket over its bar on the sheet; clicking it removes the lock like the ✕.
    assert.equal(await page.locator('#osmdPreview .lock-bracket-layer').count(), 1, 'a bracket marks the locked bar')
    // A click on a bracket stays with the bracket: the sheet's own click and pointer handlers do not see it.
    await page.evaluate(() => { window.__sheetEvents = 0; for (const ev of ['click', 'pointerdown', 'mousedown']) document.getElementById('osmdPreview').addEventListener(ev, () => window.__sheetEvents++) })
    await page.locator('#osmdPreview .lock-bracket-layer').click()
    assert.equal(await page.evaluate(() => window.__sheetEvents), 0, 'the bracket click does not reach the sheet')
    await page.waitForFunction(() => document.getElementById('fbLockChips').hidden)
    await page.waitForFunction(before => JSON.stringify([...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent)) === before, JSON.stringify(plain))
    assert.equal(await page.locator('#osmdPreview .lock-bracket-layer').count(), 0, 'the bracket goes with its lock')
    await page.waitForFunction(() => { const c = [...document.querySelectorAll('#fbLockList button.fb-lock-opt[aria-pressed="true"]')]; return c.length === 1 && /^✓ As planned now/.test(c[0].textContent.trim()) })
    // The ✕ beside the pressed line removes the lock too.
    await pick()
    await page.waitForFunction(() => document.querySelectorAll('#fbLockList .fb-lock-x').length === 1)
    await page.locator('#fbLockList .fb-lock-x').click()
    await page.waitForFunction(() => document.getElementById('fbLockChips').hidden)
    await page.waitForFunction(before => JSON.stringify([...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent)) === before, JSON.stringify(plain))
    await pick()
    await page.waitForFunction(() => document.querySelectorAll('#fbLockList .fb-lock-x').length === 1)
    // Keep saves the phrase lock; a transposed sheet has none.
    await page.locator('#fbFingerKeep').click()
    await page.waitForFunction(async () => { const d = await (await import('./music-local-store.js')).createMusicStore().getDetail('western', 'moon-eighths'); return d.fingering && d.fingering.phraseLocks && d.fingering.phraseLocks.length === 1 })
    const savedLocks = await page.evaluate(async () => (await (await import('./music-local-store.js')).createMusicStore().getDetail('western', 'moon-eighths')).fingering.phraseLocks)
    assert.deepEqual(savedLocks, [{ fromNoteIdx: 0, toNoteIdx: 3, string: 2 }])
    await openMenu(page, 'play')
    await page.selectOption('#transposeKey', { index: 3 })
    await page.waitForFunction(() => document.getElementById('fbLockChips').hidden)
    assert.equal(await page.locator('#osmdPreview .lock-bracket-layer').count(), 0, 'a transposed sheet has no lock brackets')
    await openMenu(page, 'play')
    await page.selectOption('#transposeKey', await page.locator('#transposeKey option', { hasText: 'original' }).getAttribute('value'))
    await page.locator('#fbLockChips button').waitFor({ state: 'visible' })
    // the chip's remove button restores the plan
    await page.locator('#fbLockChips button').click()
    await page.waitForFunction(() => document.getElementById('fbLockChips').hidden)
    await page.waitForFunction(() => { const c = [...document.querySelectorAll('#fbLockList button.fb-lock-opt[aria-pressed="true"]')]; return c.length === 1 && /^✓ As planned now/.test(c[0].textContent.trim()) })
    // The plan is back to the one without the lock: the same options, and the lock's marks are gone.
    await page.waitForFunction(({ before, opts }) => JSON.stringify([...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent)) !== before
      && JSON.stringify([...document.querySelectorAll('#fbFingerOpts option')].map(o => o.textContent.replace(/^Kept$/, '')).filter(Boolean)) === opts, { before: JSON.stringify(lockedMarks), opts: JSON.stringify(plainOpts) })
    assert.equal(errors.length, 0, errors.join('\n'))
    // A reload brings the kept phrase lock back.
    await page.reload()
    await page.locator('#osmdPreview svg').first().waitFor()
    await openPanel(page)
    await page.locator('#fbLockChips button').waitFor({ state: 'visible' })
    assert.equal(await page.locator('#fbLockChips button').textContent(), chipText)
    await context.close()

    // A pickup bar (printed number 0): the step band shades the bar the note is in.
    ;({ context, page, errors } = await open(pickup))
    await openPanel(page)
    await page.locator('#fbFingerSheet').check()
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length >= 8)
    await page.locator('#fbNext').click()   // step 2 = C3, the first note of printed bar 1 (drawn second)
    assert.match(await page.locator('#fbStepLabel').textContent(), /m1\b/)
    const band = await page.evaluate(() => {
      const r = document.querySelector('#osmdPreview .step-hl-layer')
      const inBand = [...document.querySelectorAll('#osmdPreview .cf-fingering')].filter(m => {
        const b = m.getBoundingClientRect(), x = r.getBoundingClientRect()
        return b.left >= x.left - 1 && b.right <= x.right + 1 && Math.abs(b.top - x.top) < 300
      }).map(m => m.getAttribute('data-measure-index'))
      return { bands: document.querySelectorAll('#osmdPreview .step-hl-layer').length, inBand }
    })
    assert.equal(band.bands, 1)
    assert(band.inBand.length > 0 && band.inBand.every(i => i === '1'), 'the band holds only bar 1 (second drawn bar): ' + JSON.stringify(band))
    // A click on the 3rd note of bar 1 (E3) locks that note, not its neighbour, in a bar that starts after the pickup.
    const m1 = page.locator('#osmdPreview .cf-fingering[data-measure-index="1"]').filter({ hasText: /^[0-4]$/ })
    await m1.nth(2).click()
    await page.locator('#fingerPicker button', { hasText: /^4$/ }).click()
    await page.waitForFunction(() => [...document.querySelectorAll('#osmdPreview .cf-fingering[data-measure-index="1"]')].filter(e => /^[0-4]$/.test(e.textContent))[2]?.textContent === '4')
    assert.equal((await m1.allTextContents())[2], '4')
    assert.equal(errors.length, 0, errors.join('\n'))
    await context.close()
    // Stepping follows on the sheet. Given a long piece with bars 5-6 shown, the fingering steps those
    // bars only, from step 1, and the sheet cursor sits on each step's note. Full brings every bar back,
    // and stepping far down scrolls the page so the cursor stays above the docked strip.
    ;({ context, page, errors } = await open(long))
    const cursor = () => page.evaluate(() => {
      const c = document.querySelector('#osmdPreview [id^="cursorImg"]'), r = c && c.getBoundingClientRect()
      const strip = document.getElementById('fretboardPanel').getBoundingClientRect(), bar = document.getElementById('playbackBar').getBoundingClientRect()
      return { shown: !!c && c.style.display !== 'none' && r.height > 0, top: r && r.top, bottom: r && r.bottom, x: r && Math.round(r.left), stripTop: strip.top, barBottom: bar.bottom }
    })
    await page.locator('#segMenuBtn').click()
    await page.fill('#segFrom', '5'); await page.fill('#segTo', '6')
    await page.locator('#previewSegBtn').click()
    await page.keyboard.press('Escape')
    await settle(page)
    await openPanel(page)
    await page.waitForFunction(() => /^1 \/ 8 — m5 · beat 1$/.test(document.getElementById('fbStepLabel').textContent))
    // Step 1 has its cursor too, after the reload that writes the marks on the sheet.
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length >= 8)
    await settle(page)
    await page.waitForFunction(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return c && c.style.display !== 'none' })
    const xs = [(await cursor()).x]
    const labels = []
    for (let i = 1; i < 8; i++) {
      await page.locator('#fbNext').click()
      labels.push((await page.locator('#fbStepLabel').textContent()).replace(/^\d+ \/ \d+ — /, ''))
      await page.waitForFunction(x => Math.round(document.querySelector('#osmdPreview [id^="cursorImg"]').getBoundingClientRect().left) !== x, xs[xs.length - 1])
      xs.push((await cursor()).x)
    }
    assert.deepEqual(labels, ['m5 · beat 2', 'm5 · beat 3', 'm5 · beat 4', 'm6 · beat 1', 'm6 · beat 2', 'm6 · beat 3', 'm6 · beat 4'])
    assert.equal(new Set(xs).size, 8, 'the cursor moves to a new note on every step: ' + JSON.stringify(xs))
    await page.locator('#segMenuBtn').click()
    await page.locator('#previewFullBtn').click()
    await page.keyboard.press('Escape')
    await settle(page)
    // Full keeps the note you were on.
    await page.waitForFunction(() => /^24 \/ 120 — m6 · beat 4$/.test(document.getElementById('fbStepLabel').textContent))
    for (let i = 24; i < 100; i++) await page.locator('#fbNext').click()
    assert.match(await page.locator('#fbStepLabel').textContent(), /^100 \/ 120 — m25 · beat 4$/)
    await page.waitForFunction(() => {
      const r = document.querySelector('#osmdPreview [id^="cursorImg"]').getBoundingClientRect()
      return r.top >= document.getElementById('playbackBar').getBoundingClientRect().bottom && r.bottom <= document.getElementById('fretboardPanel').getBoundingClientRect().top
    }, null, { timeout: 5000 }).catch(async () => assert.fail('the cursor is between the bar and the strip: ' + JSON.stringify(await cursor())))
    // Given bars 5-6 again: picking another fingering option, or closing the strip, changing the bars and
    // opening it again, still steps the drawn bars only.
    const showBars = async (from, to) => {
      await page.locator('#segMenuBtn').click()
      await page.fill('#segFrom', String(from)); await page.fill('#segTo', String(to))
      await page.locator('#previewSegBtn').click()
      await page.keyboard.press('Escape')
      await settle(page)
    }
    await showBars(5, 6)
    await page.waitForFunction(() => / \/ 8 — m[56] · /.test(document.getElementById('fbStepLabel').textContent))
    const optCount = await page.locator('#fbFingerOpts option').count()
    if (optCount > 1) {
      await page.selectOption('#fbFingerOpts', '1')
      await page.waitForFunction(() => / \/ 8 — m[56] · /.test(document.getElementById('fbStepLabel').textContent))
    } else console.log('SKIPPED: one fingering option only (option-change check)')
    await page.locator('#fretboardPanel > summary').click()
    await showBars(9, 9)
    await page.locator('#fretboardPanel > summary').click()
    await page.waitForFunction(() => /^1 \/ 4 — m9 · beat 1$/.test(document.getElementById('fbStepLabel').textContent))
    await page.waitForFunction(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return c && c.style.display !== 'none' })
    // A bar with nothing to finger: the strip says so, with no step and no cursor; stepping does nothing.
    await showBars(31, 31)
    await page.waitForFunction(() => document.getElementById('fbMsg').textContent === 'No fingered notes in the shown bars.')
    assert.equal(await page.locator('#fbStepLabel').textContent(), '—')
    await page.locator('#fbNext').click()
    assert.equal(await page.locator('#fbStepLabel').textContent(), '—')
    assert.equal(await page.evaluate(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return !c || c.style.display === 'none' }), true)
    assert.equal(errors.length, 0, errors.join('\n'))
    await context.close()
    console.log('music-fingering: ok')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exit(1) })
