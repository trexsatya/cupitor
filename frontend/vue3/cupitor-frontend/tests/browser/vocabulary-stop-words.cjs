const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { serveFixtures } = require('./language-dialogs.cjs')

async function checkVocabularyStopWords(browser, mobile) {
  const cases = [
    { study: 'swedish', query: 'te med och vatten', words: ['te', 'vatten'], common: ['med', 'och'] },
    { study: 'spanish', query: 'café con el agua', words: ['café', 'agua'], common: ['con', 'el'] },
    { study: 'french', query: 'café avec une eau', words: ['café', 'eau'], common: ['avec', 'une'] },
    { study: 'german', query: 'tee mit dem wasser', words: ['tee', 'wasser'], common: ['mit', 'dem'] },
    { study: 'portuguese', query: 'café com uma água', words: ['café', 'água'], common: ['com', 'uma'] },
    { study: 'chinese', query: '茶和水', words: ['茶', '水'], common: ['和', '的'] },
    { study: 'thai', query: 'ข้าวและน้ำ', words: ['ข้าว', 'น้ำ'], common: ['และ', 'กับ'] },
    { study: 'swedish', lookup: 'en', query: 'tea and the water', words: ['tea', 'water'], common: ['and', 'the'] },
    { study: 'swedish', lookup: 'hi', query: 'चाय और पानी', words: ['चाय', 'पानी'], common: ['और', 'में'] },
    { study: 'swedish', lookup: 'hi', query: 'chai aur paani', words: ['chai', 'paani'], common: ['aur', 'hai'] },
    { study: 'swedish', lookup: 'el', query: 'τσάι και νερό', words: ['τσάι', 'νερό'], common: ['και', 'με'] },
  ]
  for (const sample of cases) {
    const page = await browser.newPage({ viewport: { width: mobile ? 390 : 1280, height: 900 }, isMobile: mobile, hasTouch: mobile })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const native = sample.lookup ? ['teprov', 'vattenprov'] : sample.words
    const cues = sample.lookup ? ['tea', 'water'] : sample.words
    const vocabulary = '#Words\n' + native.map((word, index) => '(' + cues[index] + ')|' + word + '|').join('\n') + '\n' +
      sample.common.map((word, index) => '(' + (sample.lookup ? 'noise' + index : word) + ')|forbidden' + index + '|').join('\n')
    await page.route('**/*', route => {
      const pathname = new URL(route.request().url()).pathname
      if (pathname.endsWith('/vocabulary.txt')) return route.fulfill({ contentType: 'text/plain', body: vocabulary })
      if (pathname.endsWith('/vocabulary-hints/languages.txt')) return route.fulfill({ contentType: 'text/plain', body: 'hi\nel' })
      if (sample.lookup && pathname.endsWith('/vocabulary-hints/' + sample.lookup + '.txt')) {
        return route.fulfill({ contentType: 'text/plain', body: [...sample.words.map((word, index) => cues[index] + ' = ' + word),
          ...sample.common.map((word, index) => 'noise' + index + ' = ' + word)].join('\n') })
      }
      return serveFixtures(route)
    })
    await page.addInitScript(() => { window.dontConfirmOnRefresh = true })
    try {
      await page.goto('http://127.0.0.1:3000/language.html?lang=' + sample.study, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
      await page.evaluate(async lookup => {
        await Promise.all([window._vocabularyReadyPromise, window._subtitlesReadyPromise])
        window._appSettings.includeSrtsInSearch = false
        if (lookup) {
          window.jQuery('#vocabularyLookupLanguage').val(lookup).trigger('change')
          window.jQuery('#searchLanguageSelect').val(lookup === 'en' ? 'en' : 'known').trigger('change')
        }
      }, sample.lookup)
      const input = page.locator('#searchText'), results = page.locator('#vocabularyResult')
      for (const query of [sample.query, [sample.words[0], ...sample.common, sample.words[1]].join('|')]) {
        await input.fill(query)
        await input.press('Tab')
        for (const word of native) await results.locator('.similar-segment-header').filter({ hasText: word }).first().waitFor()
        assert.doesNotMatch(await results.innerText(), /forbidden/)
        assert.equal(await input.inputValue(), query)
      }
      assert.deepEqual(errors, [])
    } catch (error) {
      console.error({ sample, mobile, results: await page.locator('#vocabularyResult').innerText() })
      throw error
    } finally { await page.close() }
  }
  console.log(`${mobile ? 'Mobile' : 'Desktop'}: ten-language vocabulary stop words, English/familiar query routing and unspaced Chinese/Thai passed`)
}

module.exports = { checkVocabularyStopWords }
if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] })
  try { for (const mobile of [false, true]) await checkVocabularyStopWords(browser, mobile) }
  finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
