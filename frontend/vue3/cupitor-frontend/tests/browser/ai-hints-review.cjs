// Marking vocabulary lines for AI review, in a real browser: "Mark for AI review" in
// Edit vocabulary hints puts a line's hint words on a list; the hints keep showing;
// "Ask AI to write hints" offers exactly those words (with the category they were
// marked in) in its own mode; saving the AI's answer takes them off the list.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,selectKnownLanguage,chooseAi}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'

async function verify(browser){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true})
 const errors=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>d.accept())
 await page.route('**/*',serveFixtures)
 await page.route('**/vocabulary-hints/languages.txt',r=>r.fulfill({contentType:'text/plain',body:'th'}))
 await page.route('**/vocabulary-hints/th.txt',r=>r.fulfill({contentType:'text/plain',body:'hail = ลูกเห็บ | luuk hep\nhail verb = ลูกเห็บตก\npastures = ทุ่งหญ้า\n'}))
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const editor=page.locator('#vocabularyMeaningEditor')
 const dlg=page.locator('#aiHintsDialog')
 const results=page.locator('#vocabularyResult')
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`ai-hints-review-${name}.png`)})}
 const search=async text=>{
  await page.locator('#searchText').fill(text)
  await page.locator('#searchText').press('Tab')
 }
 const openEditor=async(form='hagel')=>{
  const header=results.locator('.similar-segment-header').filter({hasText:form}).first()
  await header.waitFor()
  const edit=results.locator('.vocab-hint-edit').first()
  await edit.waitFor({state:'visible'})
  await edit.click()
  await editor.waitFor()
 }
 const openAsk=async()=>{
  const menu=page.locator('#vocabAiMenu')
  if(!await menu.isVisible()){await page.evaluate(()=>window.openAddToVocabDialog());await menu.waitFor()}
  await chooseAi(page,'#vocabAiMenu','#hintsAskAiBtn')
  await dlg.waitFor()
  await dlg.locator('.ai-hints-count').filter({hasNotText:'Loading'}).waitFor({state:'attached'})
 }
 const closeAsk=async()=>{
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
  if(await page.locator('#vocabAiMenu').isVisible())await page.evaluate(()=>window.jQuery('#addToVocabularyDialog').dialog('close'))
 }
 const reviewLabel=dlg.locator('label:has(input[value="review"])')
 const reviewMode=dlg.locator('input[name="ai-hints-mode"][value="review"]')
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  await selectKnownLanguage(page,'th')

  // Given nothing is marked, When Ask AI to write hints opens, Then the review mode is off and says why.
  await openAsk()
  assert.equal(await reviewMode.isDisabled(),true)
  assert.equal(await reviewLabel.innerText(),'Hints marked for review (0)')
  assert.equal(await dlg.locator('.ai-hints-review-note').innerText(),'Mark lines in Edit vocabulary hints first.')
  await closeAsk()

  // Given a line with Thai hints, When its editor opens, Then it offers Mark for AI review.
  await page.evaluate(()=>window.jQuery('#searchLanguageSelect').val('known').trigger('change'))
  await page.locator('#searchVocabularyByPrefixBtn').click()
  await page.locator('#showEditVocabulary').check()
  await page.locator('#searchVocabularyByPrefixBtn').click()
  await search('luuk hep')
  await openEditor()
  const mark=editor.getByRole('button',{name:'Mark for AI review',exact:true})
  assert.equal(await mark.isEnabled(),true)
  assert.equal(await editor.locator('small').filter({hasText:"Adds this line's hints to a list you can send from Ask AI to write hints."}).count(),1)
  await shot('editor')

  // Given unsaved edits, Then marking waits until they are saved or cancelled.
  const input=editor.getByRole('textbox',{name:'Thai hints for this line'})
  const original=await input.inputValue()
  await input.fill(original+' | x')
  assert.equal(await mark.isDisabled(),true)
  assert.equal(await mark.getAttribute('title'),'Save or cancel your changes first')
  await input.fill(original)
  assert.equal(await mark.isEnabled(),true)

  // When Mark for AI review is pressed, Then the dialog closes and the hints still show.
  await mark.click()
  await editor.waitFor({state:'detached'})
  assert.match(await results.innerText(),/hagel/)
  assert.match(await results.innerText(),/luuk hep|ลูกเห็บ/)
  assert.equal(await page.evaluate(()=>!!window._vocabHasPendingChanges),false,'marking saves no vocabulary change')

  // Then the editor offers Unmark for it.
  await openEditor()
  assert.equal(await editor.getByRole('button',{name:'Unmark',exact:true}).isVisible(),true)
  assert.equal(await editor.getByRole('button',{name:'Mark for AI review',exact:true}).count(),0)
  await editor.getByRole('button',{name:'Cancel',exact:true}).click()
  await editor.waitFor({state:'detached'})

  // Given a second marked line, Then Ask AI to write hints shows the review mode with both.
  await search('ลูกเห็บตก')
  await openEditor('hagla')
  await editor.getByRole('button',{name:'Mark for AI review',exact:true}).click()
  await editor.waitFor({state:'detached'})
  await openAsk()
  assert.equal(await reviewLabel.innerText(),'Hints marked for review (2)')
  assert.equal(await reviewMode.isDisabled(),false)
  await reviewMode.check()
  assert.equal(await dlg.locator('select.ai-hints-category').isDisabled(),true)
  assert.equal(await dlg.locator('.ai-hints-count').innerText(),'2 words are marked for review, from any category')
  await shot('ask-ai')

  // When the part is exported, Then it holds exactly the marked words with their category.
  await dlg.locator('section.ai-hints-step[data-step="2"] button.ai-hints-step-head').click()
  const [file]=await Promise.all([page.waitForEvent('download'),dlg.getByRole('button',{name:'Download file',exact:true}).click()])
  assert.equal(file.suggestedFilename(),'Marked for review - Thai hints 1 of 1.json')
  const exported=JSON.parse(fs.readFileSync(await file.path(),'utf8'))
  assert.deepEqual(exported.cues.map(c=>[c.cue,c.categories,c.hints]),[['hail verb',['Weather'],['ลูกเห็บตก']],['hail',['Weather'],['ลูกเห็บ','luuk hep']]])
  assert.equal(exported.scope.cues,'review')
  assert.equal(exported.cues[0].lines.length>0,true)

  // When the reply changes only one word (the AI leaves out cues it finds right), Then both words leave the list.
  const {instructions,cues,...header}=exported
  const answer={...header,cues:[{cue:'hail',hints:['ลูกเห็บ','luuk hep','ฝนเห็บ']}]}
  await dlg.locator('section.ai-hints-step[data-step="3"] button.ai-hints-step-head').click()
  await dlg.locator('textarea.ai-hints-answer').fill(fenced(answer))
  await dlg.getByRole('button',{name:'Check the answer',exact:true}).click()
  await dlg.getByRole('button',{name:'Save 1 hint',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('#aiHintsDialog .ai-hints-status').textContent.startsWith('Saved Thai hints'))
  assert.equal(await reviewLabel.innerText(),'Hints marked for review (0)')
  assert.equal(await reviewMode.isDisabled(),true)
  await shot('saved')
  await closeAsk()

  // Then the lines are no longer marked.
  await search('luuk hep')
  await openEditor()
  assert.equal(await editor.getByRole('button',{name:'Mark for AI review',exact:true}).isVisible(),true)
  assert.deepEqual(errors,[])
  console.log('Mark for AI review: marked a line, exported it with its category, saved the reply and cleared the list passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{await verify(browser)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
