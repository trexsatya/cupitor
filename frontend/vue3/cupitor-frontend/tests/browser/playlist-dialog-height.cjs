// The Playlists dialog follows the visible screen: adding a manual card while
// the viewport is briefly shorter (phone keyboard) does not leave it short, and
// on a short screen it fits with its Close button reachable and scrolls inside.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { serveFixtures } = require('./language-dialogs.cjs')

const out = process.env.SCREENSHOT_DIR || 'test-results/playlist-dialog-height'

async function open(browser, width, height, cards) {
  const mobile = width < 700
  const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  page.setDefaultTimeout(10000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true; window.PlaylistBridge = { postMessage() {} } })
  await page.goto('http://127.0.0.1:3000/language.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(() => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await page.evaluate(n => {
    window._recordings = { Deck: { items: { Manual: { Card: Array.from({ length: n }, (_, i) =>
      ({ manual: true, id: 'c' + i, source: 'Hej ' + i, target: 'Hello ' + i, enabled: true })) } } } }
    window.selectRecording('Deck'); window.openRecordingReviewDialog()
  }, cards)
  await page.locator('#recordingReviewDialog .rec-item-manual').first().waitFor()
  await page.waitForTimeout(300)
  const dialog = () => page.evaluate(() => {
    const r = $('#recordingReviewDialog').closest('.ui-dialog')[0].getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, height: Math.round(r.height), vh: innerHeight }
  })
  return { page, errors, dialog }
}

async function checkKeyboard(browser, width, height) {
  const { page, errors, dialog } = await open(browser, width, height, 1)
  try {
    // Given the Playlists dialog is open
    const before = await dialog()
    // When a manual card is added while the viewport is shorter (keyboard up)
    await page.locator('#recRecAddManual').click()
    const editor = page.locator('.ui-dialog:has(#manualEntryEditor)')
    await editor.locator('#meeSource').fill('Ny')
    await editor.locator('#meeTarget').fill('New')
    await page.setViewportSize({ width, height: Math.round(height * 0.55) })
    await editor.locator('.ui-dialog-buttonpane button', { hasText: 'Add' }).click()
    await editor.waitFor({ state: 'hidden' })
    await page.waitForTimeout(100)
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(500)
    // Then the dialog is as tall as before
    const after = await dialog()
    await page.screenshot({ path: path.join(out, `keyboard-${width}x${height}.png`) })
    assert(Math.abs(after.height - before.height) <= 2, `${width}x${height}: dialog height before=${before.height} after=${after.height}`)
    assert.equal(await page.locator('#recordingReviewDialog .rec-item-manual').count(), 2, 'the card was added')
    assert.deepEqual(errors, [])
    console.log(`${width}x${height}: dialog height before=${before.height} after=${after.height}`)
  } finally { await page.close() }
}

async function checkShortScreen(browser) {
  const { page, errors, dialog } = await open(browser, 390, 500, 30)
  try {
    // Given a short screen and a long playlist
    const d = await dialog()
    // Then the dialog fits the screen, and its Close button is reachable
    assert(d.top >= 0 && d.bottom <= d.vh + 1, `dialog (${d.top}..${d.bottom}) is inside the ${d.vh}px screen`)
    const close = page.locator('.ui-dialog:has(#recordingReviewDialog) .ui-dialog-buttonpane button', { hasText: 'Close' })
    const box = await close.boundingBox()
    assert(box && box.y >= 0 && box.y + box.height <= d.vh + 1, 'Close button is inside the screen')
    // And the content scrolls inside the dialog
    const scroll = await page.evaluate(() => {
      const el = [document.getElementById('recordingReviewDialog'), ...document.querySelectorAll('#recordingReviewDialog *')]
        .find(e => e.scrollHeight > e.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY))
      return el ? { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight } : null
    })
    assert(scroll && scroll.scrollHeight > scroll.clientHeight, 'long content scrolls inside the dialog')
    await page.screenshot({ path: path.join(out, 'short-screen-390x500.png') })
    assert.deepEqual(errors, [])
    console.log(`390x500: dialog ${d.top}..${d.bottom} of ${d.vh}, Close at y=${Math.round(box.y)}, content ${scroll.scrollHeight} > ${scroll.clientHeight}`)
  } finally { await page.close() }
}

;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] })
  try {
    await checkKeyboard(browser, 1280, 900)
    await checkKeyboard(browser, 390, 844)
    await checkShortScreen(browser)
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
