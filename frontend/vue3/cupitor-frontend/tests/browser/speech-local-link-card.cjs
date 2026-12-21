// Given a speech subject, when a learner types `local:lesson.wav` as a manual
// card's media link, then the card is a plain link: it is stored as kind
// 'link', its row shows the 🔗 link, and playing the playlist never opens the
// music clip prompt "Pick lesson.wav to play this clip". Real clicks.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

const LINK = 'local:lesson.wav'

async function speechLocalLinkCard(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  page.setDefaultTimeout(15000)
  await page.route('**/*', serveFixtures)
  await page.addInitScript(() => { window.dontConfirmOnRefresh = true; window.PlaylistBridge = { postMessage() {} } })
  await page.goto('http://127.0.0.1:3000/language.html?lang=sv', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async () => Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise]))
  await page.evaluate(() => {
    Object.assign(window._appSettings, { recPlayGapSeconds: 0, recPlaySrcTgtGapSeconds: 0, recPlayShuffle: false,
      recPlayLoop: 'off', recManualPlaybackMode: 'both', recPlayTtsFallback: false })
    window._recordings = { Deck: { items: {} } }
    window.selectRecording('Deck')
    window.openRecordingReviewDialog()
  })

  // Add card, with the typed link.
  await page.locator('#recordingReviewDialog #recRecAddManual').click()
  const editor = page.locator('.ui-dialog:has(#manualEntryEditor)')
  await editor.locator('#meeSource').fill('Hej')
  await editor.locator('.mee-media > summary').click()
  await editor.locator('#meeMedia').fill(LINK)
  await editor.locator('.ui-dialog-buttonpane').getByRole('button', { name: 'Add', exact: true }).click()
  await editor.waitFor({ state: 'hidden' })

  const card = await page.evaluate(() => JSON.parse(JSON.stringify(window._recordings.Deck.items.Manual.Card[0])))
  assert.equal(card.mediaUrl, LINK)
  assert.equal(card.mediaKind, 'link', 'a speech card stores a local: link as a plain link')
  assert.equal(card.mediaVideoId, undefined)

  await page.evaluate(() => window.openRecordingReviewDialog())
  const row = page.locator('#recordingReviewDialog .rec-item-manual').first()
  await row.waitFor()
  assert.equal(await row.locator('.rec-item-local').count(), 0, 'no "On this device" tag in a speech subject')

  // Play from the card (a real click).
  const before = await page.evaluate(() => window._recPlaySessionToken)
  await page.locator('#recordingReviewDialog .rec-play-from').first().click()
  await page.waitForFunction(t => window._recPlaySessionToken !== t, before)
  await page.waitForTimeout(1500)
  const prompt = await page.evaluate(() => {
    const $d = window.$('#localClipPrompt')
    return $d.length && $d.hasClass('ui-dialog-content') && $d.dialog('isOpen') ? $d.text() : ''
  })
  assert.equal(prompt, '', 'no music clip prompt in a speech subject')
  assert.equal(await page.getByText('Pick lesson.wav to play this clip').count(), 0)
  assert.deepEqual(errors, [])
  await page.evaluate(() => window.stopPlayingRecording && window.stopPlayingRecording())
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    await speechLocalLinkCard(browser)
    console.log('A typed local: link on a speech card is a plain link and never opens the clip prompt')
  } finally { await browser.close() }
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1 })
