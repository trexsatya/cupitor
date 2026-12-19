// The song view's chord controls: read by default, edit in its own bar, with
// Export in the ⋯ menu. Opened under a YouTube song at desktop and phone width.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, fakeScoreRepo, chordSrt, openChordEdit, openChordMenu } = require('./music-page.cjs')

const SHOTS = process.env.CHORD_SHOTS || ''
const shot = (page, name) => SHOTS ? page.screenshot({ path: require('node:path').join(SHOTS, name + '.png') }) : null

async function open(browser, opts = {}, link = 'testVideo01') {
  const { page, errors } = await openMusicPage(browser, { signedIn: true, ...opts })
  await page.waitForFunction(() => (window.srts || []).some(s => s.link === 'testVideo02'))
  const name = await page.evaluate(() => window.srts.find(s => s.link === 'testVideo01').name)
  await fakeScoreRepo(page, { ['db/language/music/srts/' + name + '.music.srt']: chordSrt })
  await page.evaluate(l => { window.prompt = () => 'https://www.youtube.com/watch?v=' + l; window.addSongFromLink() }, link)
  await page.waitForFunction(l => window.mediaBeingPlayed?.link === l && document.body.classList.contains('youtube-media-mode'), link)
  await page.waitForFunction(() => document.querySelector('#chordNow .chord'))
  return { page, errors }
}
const editButtons = ['#tapChordsBtn', '#importChordsBtn', '#chordClearBtn', '#chordEditRow', '#chordEditBar']
const expanded = page => page.locator('#chordEditToggle').getAttribute('aria-expanded')
// Nothing in the chord controls sits under something else.
async function assertNothingCovered(page, scope) {
  const covered = await page.evaluate(scope => [...document.querySelectorAll(scope + ' button, ' + scope + ' summary')].filter(b => b.getClientRects().length).filter(b => {
    const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !(hit === b || b.contains(hit))
  }).map(b => b.id || b.className), scope)
  assert.deepEqual(covered, [], 'covered controls in ' + scope)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll')
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const failures = []
  const run = async (name, scenario) => { try { await scenario() } catch (e) { failures.push(name + ': ' + e.stack) } }
  try {
    await run('readThenEdit', async () => {
      const { page, errors } = await open(browser, { width: 1280, height: 720 })
      await page.evaluate(() => { window.__yt.time = 3.5 })
      await page.waitForTimeout(500)
      // Given the song view, then it shows no edit buttons by default
      assert.equal(await page.locator('#chordEditToggle').isVisible(), true)
      assert.equal(await page.locator('#chordEditToggle').innerText(), 'Edit chords')
      assert.equal(await expanded(page), 'false')
      for (const s of editButtons) assert.equal(await page.locator(s).isVisible(), false, s + ' is hidden in the read view')
      assert.equal(await page.locator('#chordMenu').evaluate(e => e.open), false)
      await shot(page, 'desktop-read')
      // When Edit chords is clicked, then the bar opens with the Add and Fix controls
      await page.locator('#chordEditToggle').click()
      assert.equal(await expanded(page), 'true')
      for (const s of ['#chordEditBar', '#tapChordsBtn', '#importChordsBtn', '#chordEditRow', '#chordClearBtn', '#chordEditDone']) assert.equal(await page.locator(s).isVisible(), true, s + ' shows in the bar')
      assert.equal(await page.locator('#chordEditToggle').getAttribute('aria-controls'), 'chordEditBar')
      assert.equal(await page.locator('#exportChordsBtn').isVisible(), false, 'Export is in the menu, not the bar')
      await assertNothingCovered(page, '#mediaChordRow')
      await shot(page, 'desktop-edit')
      // When Done is clicked, then the bar closes and focus is back on Edit chords
      await page.locator('#chordEditDone').click()
      assert.equal(await expanded(page), 'false')
      assert.equal(await page.locator('#chordEditBar').isVisible(), false)
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'chordEditToggle')
      // An idle song view does not touch the page: no attribute changes while the interval runs
      const mutations = await page.evaluate(() => new Promise(resolve => {
        let n = 0
        const o = new MutationObserver(list => { n += list.length })
        o.observe(document.body, { attributes: true, attributeFilter: ['hidden', 'disabled', 'aria-expanded'], subtree: true })
        setTimeout(() => { o.disconnect(); resolve(n) }, 1200)
      }))
      assert.equal(mutations, 0, 'no attribute writes while nothing changes')
      // Save changes shows in both modes once a change waits
      await page.locator('#chordEditToggle').click()
      await page.locator('#chordRenameBtn').waitFor({ state: 'visible' })
      await page.evaluate(() => { window.prompt = () => 'G7' })
      await page.locator('#chordRenameBtn').click()
      await page.locator('#songSaveBtn').waitFor({ state: 'visible' })
      await page.locator('#chordEditDone').click()
      assert.equal(await page.locator('#songSaveBtn').isVisible(), true, 'Save changes stays visible in the read view')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('menuExport', async () => {
      const { page, errors } = await open(browser, { width: 1280, height: 720 })
      assert.equal(await page.locator('#exportChordsBtn').isVisible(), false)
      await openChordMenu(page)
      await shot(page, 'desktop-menu')
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportChordsBtn').click()])
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SUMMARY', 'focus returns to the menu button')
      assert.equal(await page.locator('#chordMenu').evaluate(e => e.open), false)
      assert.match(download.suggestedFilename(), /\.srt$/)
      assert.equal(require('node:fs').readFileSync(await download.path(), 'utf8').includes('Am'), true, 'the file holds the chords')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('songChangeCloses', async () => {
      const { page, errors } = await open(browser, { width: 1280, height: 720 })
      await openChordEdit(page)
      await page.locator('#tapChordsBtn').focus()
      await page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo02'; window.addSongFromLink() })
      await page.waitForFunction(() => window.mediaBeingPlayed?.link === 'testVideo02')
      await page.waitForFunction(() => document.getElementById('chordEditToggle').getAttribute('aria-expanded') === 'false')
      assert.equal(await page.locator('#chordEditBar').isVisible(), false, 'the bar closes for the other song')
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'chordEditToggle', 'focus moves to Edit chords')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('notOfferedWhenReadOnly', async () => {
      const { page, errors } = await open(browser, { width: 1280, height: 720 })
      await openChordEdit(page)
      await page.evaluate(() => { window.srts.find(s => s.link === 'testVideo01').readOnly = true })
      await page.waitForFunction(() => document.getElementById('chordEditToggle').hidden)
      assert.equal(await page.locator('#chordEditToggle').isVisible(), false, 'no Edit chords on a read-only song')
      assert.equal(await page.locator('#chordEditBar').isVisible(), false)
      assert.equal(await page.locator('#chordMenu summary').isVisible(), true, 'Export stays available')
      const guest = await openMusicPage(browser, { width: 1280, height: 720 })
      await guest.page.evaluate(() => { window.cupitorShowSetupPrompt = m => { window.__prompt = m } })
      await guest.page.evaluate(() => { window.prompt = () => 'https://www.youtube.com/watch?v=testVideo01'; window.addSongFromLink() })
      await guest.page.waitForFunction(() => document.querySelector('#chordNow .chord'))
      await guest.page.waitForTimeout(400)
      // The song a guest sees is the other user's: read-only. (A song without an own repo that is not read-only: see music-local-saves.cjs.)
      assert.equal(await guest.page.locator('#chordEditToggle').isVisible(), false, 'no Edit chords for a guest on the other user\'s song')
      assert.deepEqual([...errors, ...guest.errors], [])
      await guest.page.close()
      await page.close()
    })
    await run('tapReplacesBar', async () => {
      const { page, errors } = await open(browser, { width: 1280, height: 720 })
      await openChordEdit(page)
      await page.locator('#tapChordsBtn').click()
      await page.locator('#tapPanel').waitFor({ state: 'visible' })
      assert.equal(await page.locator('#chordEditBar').isVisible(), false, 'the tap panel takes the bar\'s place')
      await shot(page, 'desktop-tap')
      await page.locator('#tapPanel button', { hasText: 'Cancel' }).click()
      await page.locator('#tapPanel').waitFor({ state: 'hidden' })
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'tapChordsBtn', 'focus goes back into the bar')
      assert.equal(await page.locator('#chordEditBar').isVisible(), true, 'the bar is back after Cancel')
      assert.equal(await expanded(page), 'true')
      await page.locator('#tapChordsBtn').click()
      await page.locator('#tapPanel').waitFor({ state: 'visible' })
      await page.locator('#tapDoneBtn').click()
      await page.locator('#tapPanel').waitFor({ state: 'hidden' })
      assert.equal(await page.locator('#chordEditBar').isVisible(), true, 'the bar is back after Done')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await run('phone', async () => {
      const { page, errors } = await open(browser, { width: 390, height: 844, mobile: true })
      await page.evaluate(() => { window.__yt.time = 3.5 })
      await page.waitForTimeout(500)
      await assertNothingCovered(page, '#mediaChordRow')
      await shot(page, 'phone-read')
      await openChordEdit(page)
      await page.locator('#chordEditRow').waitFor({ state: 'visible' })
      await assertNothingCovered(page, '#mediaChordRow')
      await shot(page, 'phone-edit')
      await page.locator('#chordEditDone').click()
      await openChordMenu(page)
      await shot(page, 'phone-menu')
      assert.equal(await page.locator('#exportChordsBtn').evaluate(el => {
        const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return hit === el && r.left >= 0 && r.right <= window.innerWidth
      }), true, 'the open menu is whole and clickable')
      assert.deepEqual(errors, [])
      await page.close()
    })
  } finally { await browser.close() }
  if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
  console.log('music chord bar: ok')
}
main().catch(e => { console.error(e); process.exit(1) })
