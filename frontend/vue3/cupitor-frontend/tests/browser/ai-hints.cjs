// "Ask AI to write hints" in a real browser, at desktop and phone widths: the wand in
// Add to Vocabulary opens a four-step window; a part of the Weather
// words goes to the AI as a file, the AI's answer comes back, and the hints
// are saved on this device for Sync, found by search, and kept
// across a reload. Phones show one step at a time.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,selectKnownLanguage}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'
const SAVED='Saved Thai hints for 2 words on this device. Press Sync to send them to GitHub.'
const DONE='Done: 2 of 3 words in Weather now have Thai hints. 1 still has none.'

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
 const errors=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>d.accept())
 await page.route('**/*',serveFixtures)
 // Later routes win.
 await page.route('**/vocabulary-hints/languages.txt',r=>r.fulfill({contentType:'text/plain',body:'th'}))
 await page.route('**/vocabulary-hints/th.txt',r=>r.fulfill({contentType:'text/plain',body:'colorful = มีสีสัน | mii sii san\n'}))
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const dlg=page.locator('#aiHintsDialog')
 const step=n=>dlg.locator(`section.ai-hints-step[data-step="${n}"]`)
 const status=()=>dlg.locator('.ai-hints-status').innerText()
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`ai-hints-${name}-${width}.png`)})}
 const checkButton=async(button,name)=>{
  assert.equal(await button.getAttribute('aria-label'),name)
  assert.equal(await button.getAttribute('title'),name)
  assert.equal(await button.locator('i.fa-magic').isVisible(),true)
  // The hints button keeps its words on phones too.
  assert.equal(await button.locator('.ask-ai-btn-label').isVisible(),true,`${name} label at ${width}px`)
 }
 const fits=async()=>{
  const g=await dlg.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(g.scroll<=g.width+1,JSON.stringify(g))
 }
 const download=async()=>{
  const [file]=await Promise.all([page.waitForEvent('download'),dlg.getByRole('button',{name:'Download file',exact:true}).click()])
  return {name:file.suggestedFilename(),json:JSON.parse(fs.readFileSync(await file.path(),'utf8'))}
 }
 // The wand sits in Add to Vocabulary, beside Ask AI to write vocabulary.
 const reveal=async()=>{
  const wand=page.locator('#hintsAskAiBtn')
  if(await wand.isVisible())return wand
  await page.evaluate(()=>window.openAddToVocabDialog())
  await wand.waitFor()
  return wand
 }
 const hide=async()=>{
  if(await page.locator('#hintsAskAiBtn').isVisible())await page.evaluate(()=>window.jQuery('#addToVocabularyDialog').dialog('close'))
 }
 const open=async()=>{
  const wand=await reveal()
  await wand.click()
  await dlg.waitFor()
  // The picker labels are filled once the Thai hints have loaded.
  await dlg.locator('.ai-hints-count').filter({hasNotText:'Loading'}).waitFor({state:'attached'})
 }
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})

  // 1. The wand in Add to Vocabulary opens the window.
  // 0. A hint table that fails to download is an error, not "no hints yet".
  const failTh=r=>r.abort()
  await page.route('**/vocabulary-hints/th.txt',failTh)
  await selectKnownLanguage(page,'th')
  await (await reveal()).click()
  await dlg.waitFor()
  await dlg.locator('.ai-hints-status').filter({hasText:'Could not load Thai hints.'}).waitFor()
  assert.equal(await dlg.locator('.ai-hints-count').textContent(),'')
  assert.equal(await dlg.locator('section[data-group]').count(),0)
  assert.equal(await dlg.locator('button.ai-hints-check').isDisabled(),true)
  await shot('load-failed')
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
  await hide()
  await page.unroute('**/vocabulary-hints/th.txt',failTh)

  await checkButton(await reveal(),'Ask AI to write hints')
  await shot('wand')
  await open()
  assert.equal(await dlg.locator('h2').innerText(),'Ask AI to write hints')
  assert.equal(await dlg.locator('select.ai-hints-language').inputValue(),'th')

  // 2. Weather has three words and none has Thai hints.
  await dlg.locator('select.ai-hints-category').selectOption('Weather')
  assert.equal(await dlg.locator('.ai-hints-count').innerText(),'3 words have no Thai hints')
  assert.equal(await dlg.locator('.ai-hints-split').innerText(),'The AI gets them in 1 part of up to 150 words.')
  await fits()
  await shot('counts')

  // 3. Download twice: each hand-over is the same part again.
  await step(2).locator('button.ai-hints-step-head').click()
  const first=await download()
  assert.equal(first.name,'Weather - Thai hints 1 of 1.json')
  assert.deepEqual(first.json.cues.map(c=>c.cue),['hail verb','hail','pastures'])
  assert.equal(await status(),'Saved "Weather - Thai hints 1 of 1.json". Attach it in your AI chat with the message below.')
  const second=await download()
  assert.deepEqual(second.json.cues.map(c=>c.cue),['hail verb','hail','pastures'])
  await shot('downloaded')

  // 4. Paste the answer; the third row is outside the part.
  const {instructions,cues,...header}=second.json
  const answer={...header,cues:[
   {cue:'hail',hints:['ลูกเห็บ','luuk hep']},{cue:'pastures',hints:['ทุ่งหญ้า','thung yaa']},{cue:'colorful',hints:['สีสด']}]}
  await step(3).locator('button.ai-hints-step-head').click()
  await dlg.locator('textarea.ai-hints-answer').fill(fenced(answer))
  await dlg.getByRole('button',{name:'Check the answer',exact:true}).click()
  const added=dlg.locator('section[data-group="added"]'),check=dlg.locator('section[data-group="check"]')
  assert.equal(await added.locator('summary').innerText(),'New hints (2)')
  assert.equal(await check.locator('summary').innerText(),'Please check (1)')
  await added.locator('summary').click()
  assert.equal(await added.locator('input[type=checkbox]:checked').count(),2)
  assert.equal(await check.locator('input[type=checkbox]:checked').count(),0)
  assert.equal(await step(3).locator('.ai-hints-answer-note').innerText(),'This is the answer for part 1.')
  assert.equal(await dlg.locator('section[data-group="added"] .ai-exchange-line').first().innerText(),'hail — hagel')
  const saveBox=await dlg.getByRole('button',{name:'Save 2 hints',exact:true}).evaluate(el=>{
   el.scrollIntoView({block:'end'})
   const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
   return {covered:!(hit===el||el.contains(hit)),bottom:r.bottom,height:innerHeight}
  })
  assert.equal(saveBox.covered,false,'Save is not covered')
  assert(saveBox.bottom<=saveBox.height,JSON.stringify(saveBox))
  const ticks=await added.locator('.ai-hints-tick').evaluateAll(b=>b.map(x=>{const r=x.getBoundingClientRect();return {top:r.top,width:r.width}}))
  assert.equal(ticks.length,2)
  assert.equal(ticks[0].top,ticks[1].top,'Tick all and Untick all share a line')
  assert(ticks.every(t=>t.width<220),JSON.stringify(ticks))
  assert.deepEqual(await dlg.locator('.ai-hints-step-number').allInnerTexts(),['1','2','3','4'])
  await fits()
  await shot('review')

  // 5. Saving stages the hints for Sync.
  await dlg.getByRole('button',{name:'Save 2 hints',exact:true}).click()
  await page.waitForFunction(m=>document.querySelector('#aiHintsDialog .ai-hints-status').textContent===m,SAVED)
  assert.match(await page.locator('#syncCenterBtn').innerText(),/^Sync \([1-9]\)$/)

  // 6. Step 2 says how far the words have come.
  await step(2).locator('button.ai-hints-step-head').waitFor()
  assert.equal(await step(2).locator('.ai-hints-note:not([hidden])').innerText(),DONE)
  assert.equal(await dlg.locator('.ai-hints-progress').innerText(),'Thai hints · Weather · 1 of 1 part saved')
  assert.equal(await dlg.getByRole('button',{name:'Try that word again',exact:true}).isVisible(),true)
  await shot('saved')

  // 7. The new hints are found by search.
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
  await hide()
  await page.evaluate(()=>window.jQuery('#searchLanguageSelect').val('known').trigger('change'))
  await page.locator('#searchText').fill('luuk hep')
  await page.locator('#searchText').press('Tab')
  await page.locator('#vocabularyResult .similar-segment-header').filter({hasText:'hagel'}).first().waitFor()
  await shot('search')

  // 8. After a reload the window opens on Weather with its part done.
  await page.reload({waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  await open()
  assert.equal(await dlg.locator('select.ai-hints-category').inputValue(),'Weather')
  assert.equal(await step(2).locator('.ai-hints-note:not([hidden])').innerText(),DONE)

  // 9. Another language and back: the counts are the same.
  const counts=()=>dlg.locator('.ai-hints-count').innerText()
  await step(1).locator('button.ai-hints-step-head').click()
  const before=await counts()
  assert.match(before,/^1 word has no Thai hints/)
  await dlg.locator('select.ai-hints-language').selectOption('hi')
  await dlg.locator('.ai-hints-count').filter({hasNotText:'Loading'}).waitFor()
  await dlg.locator('select.ai-hints-language').selectOption('th')
  await dlg.locator('.ai-hints-count').filter({hasNotText:'Loading'}).waitFor()
  await page.waitForFunction(b=>document.querySelector('#aiHintsDialog .ai-hints-count').textContent===b,before)
  assert.equal(await counts(),before)
  assert.equal(await step(2).locator('.ai-hints-note:not([hidden])').innerText(),DONE)

  // 10. On a phone exactly one step is open.
  if(mobile){
   assert.equal(await dlg.locator('.ai-hints-step-body:visible').count(),1)
   await step(1).locator('button.ai-hints-step-head').click()
   assert.equal(await dlg.locator('.ai-hints-step-body:visible').count(),1)
  }
  await fits()
  await shot('reopened')

  // 11. Discard changes drops the saved hints and loads the GitHub version.
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
  await hide()
  const syncButton=page.locator('#syncCenterBtn')
  if(mobile&&!await syncButton.isVisible())await page.locator('#mobileSearchToolsBtn').click()
  await syncButton.waitFor()
  await syncButton.click()
  const row=page.locator('#syncCenterDialog .sync-center-row[data-kind="vocabulary"]')
  await row.waitFor()
  assert.match(await row.innerText(),/Vocabulary\n2 changes/)
  await shot('discard')
  const confirmText=page.waitForEvent('dialog').then(d=>d.message())
  await Promise.all([page.waitForEvent('load'),row.getByRole('button',{name:'Discard…',exact:true}).click()])
  assert.equal(await confirmText,"Discard the vocabulary changes on this device? Your vocabulary and hint changes are lost, and the page reloads to show the saved version from GitHub. This can't be undone.")
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  assert.equal(await page.evaluate(()=>!!window._vocabHasPendingChanges),false)
  assert.deepEqual(errors,[])
  console.log(width+'px: AI hints window opened from Add to Vocabulary, downloaded a part, saved the answer for Sync, resumed after a reload and discarded it passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
