// A music clip's speak-over bar has a Loop switch beside the record button
// that flips the same mode as Practice settings -> Speakover mode.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { openMusicPage, openMusicClipPractice } = require('./music-page.cjs')

// On a phone the sides of the bar must stay clear of the centred record button.
async function phone(browser) {
  const { page, errors } = await openMusicPage(browser, { width: 390, height: 844, mobile: true })
  try {
    await openMusicClipPractice(page)
    const loop = page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle')
    await loop.waitFor({ state: 'visible' })
    const hit = await loop.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el })
    assert.equal(hit, true, 'the phone Loop switch is what a tap reaches')
    const boxes = await page.locator('#practiceMode .prec-side button:visible, #practiceMode .prec-toggle').evaluateAll(n => n.map(e => { const r = e.getBoundingClientRect(); return { cls: e.className, l: r.left, r: r.right } }))
    const rec = boxes.find(b => b.cls.includes('prec-toggle'))
    for (const b of boxes.filter(b => b !== rec)) assert(b.r <= rec.l + 1 || b.l >= rec.r - 1, b.cls + ' stays clear of the record button')
    await loop.tap()
    await page.waitForFunction(() => document.querySelector('#practiceMode .practice-speakover-mode').value === 'loop')
    assert.equal(await page.locator('#practiceMode .prec-toggle.on').count(), 0, 'turning Loop on does not start a recording')
    assert.deepEqual(errors, [])
  } finally { await page.close() }
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await phone(browser)
    const { page, errors } = await openMusicPage(browser, { width: 1280, height: 720 })
    await openMusicClipPractice(page)
    const loop = page.locator('#practiceMode .practice-rec-bar .prec-loop-toggle')
    await loop.waitFor({ state: 'visible' })
    const mode = () => page.locator('#practiceMode .practice-speakover-mode').inputValue()
    assert.equal(await mode(), 'takes', 'the default stays timestamped takes')
    assert.equal(await loop.getAttribute('aria-pressed'), 'false')
    const rec = await page.locator('#practiceMode .prec-toggle').boundingBox(), lb = await loop.boundingBox()
    assert(lb.x + lb.width <= rec.x || lb.x >= rec.x + rec.width, 'the Loop switch does not sit under the record button')
    await loop.click()
    await page.waitForFunction(() => document.querySelector('#practiceMode .practice-speakover-mode').value === 'loop')
    assert.equal(await loop.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('#practiceMode .prec-keep').isVisible(), false, 'Keep is for takes mode')
    await loop.click()
    await page.waitForFunction(() => document.querySelector('#practiceMode .practice-speakover-mode').value === 'takes')
    assert.equal(await loop.getAttribute('aria-pressed'), 'false')
    // The settings select still drives the same mode and the switch follows it.
    await page.evaluate(() => { const s = document.querySelector('#practiceMode .practice-speakover-mode'); s.value = 'loop'; s.dispatchEvent(new Event('change', { bubbles: true })) })
    await page.waitForFunction(() => document.querySelector('#practiceMode .prec-loop-toggle')?.getAttribute('aria-pressed') === 'true')
    assert.deepEqual(errors, [])
    console.log('Loop switch on the speak-over bar flips play-along mode')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
