// Fingering on a score that has its own TAB staff (tests/browser/fixtures/guitar-notation-tab.musicxml).
// Given such a piece: String numbers start unchecked and "Follow the score's tab" is shown, checked; the chord
// names leave the sheet while the marks are on and come back when they go off (Show chords keeps its state);
// the planned strings are the tab's for every tab note that is consistent with its pitch; a tab note that is not
// is ignored and counted; with the switch off the plan is made without the tab.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { openMenu, openFbMenu, serveMusicApp, setFbOption } = require('./music-page.cjs')

const xml = fs.readFileSync(path.join(__dirname, 'fixtures/guitar-notation-tab.musicxml'), 'utf8')
const STD = [64, 59, 55, 50, 45, 40]
// The open high E is played at string 2 fret 5 in this tab: consistent with its pitch, but not what a plan alone picks.
const moved = xml.replace(/<string>1<\/string>(\s*)<fret>0<\/fret>/g, '<string>2</string>$1<fret>5</fret>')

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    const open = async (source, theme = 'dark') => {
      const page = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage()
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      page.setDefaultTimeout(20000)
      await page.addInitScript(t => localStorage.setItem('cupitor:music:theme', t), theme)
      await page.addInitScript(() => localStorage.setItem('cupitor:music:libEditMode', '1'))   // Keep this fingering shows in edit mode
      await page.route('**/*', serveMusicApp(source))
      await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths')
      await page.locator('#osmdPreview svg').first().waitFor()
      await page.locator('#fretboardPanel > summary').click()
      await page.locator('#fbSource').selectOption('fingering')
      await page.locator('#fbFingerRow').waitFor({ state: 'visible' })
      await page.locator('#fbFingerOpts option').first().waitFor({ state: 'attached' })
      return { page, errors }
    }
    const chordTexts = page => page.evaluate(() => [...document.querySelectorAll('#osmdPreview .chord-area-layer')].reduce((n, g) => n + g.textContent.trim().length, 0))
    const settle = page => page.waitForFunction(() => !document.querySelector('#osmdPreview.loading'))
    // Keep the plan, read what was saved: [{ noteIdx, string, fret, finger }]
    const planned = async page => {
      await page.locator('#fbFingerKeep').click()
      await page.waitForFunction(() => /^Kept/.test(document.getElementById('fbFingerOpts').selectedOptions[0].textContent))
      return page.evaluate(async () => (await (await import('./music-local-store.js')).createMusicStore().getDetail('western', 'moon-eighths')).fingering.notes)
    }
    // For each noteIdx the string the tab gives it: the first tab note with the same onset and pitch, when its fret fits its string.
    const tabStrings = (page, source) => page.evaluate(async ({ source, STD }) => {
      const { fingeringNotesFromXml } = await import('./fingering-notes.js')
      const doc = new DOMParser().parseFromString(source, 'application/xml')
      const els = [...doc.getElementsByTagName('part')[0].children].filter(m => m.tagName === 'measure').flatMap(m => [...m.children].filter(c => c.tagName === 'note'))
      const all = fingeringNotesFromXml(source, { withTab: true })
      const queue = new Map()
      all.filter(n => n.tab).forEach(n => {
        const k = n.onset + ':' + n.midi
        const s = +els[n.noteIdx].getElementsByTagName('string')[0].textContent, f = +els[n.noteIdx].getElementsByTagName('fret')[0].textContent
        if (STD[s - 1] + f !== n.midi) return
        if (!queue.has(k)) queue.set(k, [])
        queue.get(k).push(s)
      })
      const out = {}
      all.filter(n => !n.tab).sort((a, b) => a.noteIdx - b.noteIdx).forEach(n => { const q = queue.get(n.onset + ':' + n.midi); if (q && q.length) out[n.noteIdx] = q.shift() })
      return out
    }, { source, STD })

    // A piece with a TAB staff.
    let { page, errors } = await open(moved)
    await openFbMenu(page, 'More')
    assert.equal(await page.locator('#fbFingerString').isChecked(), false, 'String numbers start unchecked')
    assert.equal(await page.locator('#fbFingerTab').isVisible(), true, 'Follow the score\'s tab is shown')
    assert.equal(await page.locator('#fbFingerTab').isChecked(), true, 'and checked')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#fbFingerSheet').isChecked(), true, 'marks are on with the chip')
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length > 3)
    await settle(page)
    assert.equal(await chordTexts(page), 0, 'no chord names while the marks are on')
    assert.equal(await page.locator('#chordChk').isChecked(), true, 'Show chords keeps its state')
    assert.equal(await page.locator('[data-for=chordChk]').getAttribute('aria-pressed'), 'true')
    const strings = await page.evaluate(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].filter(e => e.textContent.trim()).length)
    assert(strings > 0)
    const followed = await planned(page)
    const tab = await tabStrings(page, moved)
    const consistent = followed.filter(n => tab[n.noteIdx])
    assert(consistent.length > 10, 'notes follow the tab: ' + consistent.length)
    for (const n of consistent) assert.equal(n.string, tab[n.noteIdx], `note ${n.noteIdx}: planned string ${n.string}, tab ${tab[n.noteIdx]}`)
    assert.doesNotMatch(await page.locator('#fbFingerMsg').textContent(), /tab note/, 'nothing to ignore in this tab')
    await page.screenshot({ path: process.env.SCREENSHOT_FILE || path.join(require('node:os').tmpdir(), 'fingering-tab.png') })

    // Follow off: the plan is made without the tab, so some strings differ.
    await openFbMenu(page, 'More')
    await page.locator('#fbFingerTab').uncheck()
    await page.keyboard.press('Escape')
    await settle(page)
    await page.locator('#fbFingerOpts').selectOption({ index: 1 })   // the saved plan stays first; the new plans follow it
    const free = await planned(page)
    assert(free.some(n => tab[n.noteIdx] && n.string !== tab[n.noteIdx]), 'without the tab some strings differ from it')

    // Marks off: the chord names come back.
    const markCount = await page.evaluate(() => document.querySelectorAll('#osmdPreview .cf-fingering').length)
    await setFbOption(page, 'fbFingerSheet', false)
    await page.waitForFunction(n => document.querySelectorAll('#osmdPreview .cf-fingering').length < n, markCount)   // the score's own printed fingers stay
    await settle(page)
    assert((await chordTexts(page)) > 0, 'chord names are back when the marks are off')
    assert.equal(await page.locator('#chordChk').isChecked(), true)
    assert.deepEqual(errors, [])
    await page.context().close()

    // A transposed piece with no kept fingering still follows the saved tab: none of its tab notes is ignored.
    ;({ page, errors } = await open(moved))
    await openMenu(page, 'play')
    await page.selectOption('#transposeKey', { index: 3 })
    await settle(page)
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length > 3)
    assert.doesNotMatch(await page.locator('#fbFingerMsg').textContent(), /tab note/, 'the saved tab applies to the transposed sheet')
    assert.deepEqual(errors, [])
    await page.context().close()

    // A tab note whose fret does not give its pitch is ignored and counted.
    const broken = moved.replace(/(<staff>2<\/staff>[\s\S]*?<fret>)(\d+)(<\/fret>)/, (m, a, f, c) => a + (+f + 1) + c)
    assert.notEqual(broken, moved)
    ;({ page, errors } = await open(broken))
    assert.match(await page.locator('#fbFingerMsg').textContent(), /1 tab note doesn't match its pitch and was ignored/)
    await openFbMenu(page, 'More')
    await page.locator('#fbFingerTab').uncheck()
    await page.waitForFunction(() => !/tab note/.test(document.getElementById('fbFingerMsg').textContent))
    assert.deepEqual(errors, [])
    console.log('music-fingering-tab OK')
  } finally { await browser.close() }
}
main().catch(e => { console.error(e); process.exit(1) })
