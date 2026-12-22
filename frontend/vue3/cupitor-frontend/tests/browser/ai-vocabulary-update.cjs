// "Update" in Ask AI to write vocabulary, in a real browser at desktop and
// phone widths: the toggle swaps the prompt for four steps; the Sleep lines
// go to the AI as a file with a related line from Life; its answer brings a
// fixed form, a merge inside the category, a merge across categories (left
// unticked), a split, a move and a new English hint. Saving keeps the lines
// for Sync; the reworded line's hints in four languages (more
// than the app keeps loaded at once) are then checked with AI, a later
// forms-only change keeps them, and all of it survives a reload.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,selectKnownLanguage,chooseAi}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'
const VOCABULARY='#Sleep\n(sleep)|sova|sover|\n(wake up)|vakna|\n(wake)|vakna|vaknar|\n(kind, type)|snäll|sort|\n(doze)|slumra|\n(fry)|steka|\n(night)|natt|\n'+
 '#Life\n(nap)|slumra|\n(eat)|äta|\n#Food\n(cook)|laga mat|\n#Expansions\nsova=sova,sover,sov,sovit\n'
// Shared hint tables: "night" has hints in four languages.
const HINT_TABLES={'languages.txt':'th\nfr\nde\nes','th.txt':'sleep = นอน | non\nnight = กลางคืน | klaang khuen\n',
 'fr.txt':'night = nuit\n','de.txt':'night = Nacht\n','es.txt':'night = noche\n'}
const NIGHT={th:['กลางคืน','klaang khuen'],fr:['nuit'],de:['Nacht'],es:['noche']}
const SAVED='Saved 5 changes on this device. Press Sync to send them to GitHub. 1 line got a new English hint, so their hints in other languages need checking.'

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
 const errors=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>d.accept())
 await page.route('**/*',serveFixtures)
 // Later routes win.
 await page.route('**/vocabulary.txt',r=>r.fulfill({contentType:'text/plain',body:VOCABULARY}))
 // The learner has no hint file of their own yet.
 await page.route('**/vocabulary-meanings.json',r=>r.fulfill({status:404,body:''}))
 await page.route('**/vocabulary-hints/*.txt',r=>r.fulfill({contentType:'text/plain',body:HINT_TABLES[new URL(r.request().url()).pathname.split('/').pop()]||''}))
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const ask=page.locator('#askAiDialog')
 const upd=ask.locator('.ai-vocabulary-update')
 const step=n=>upd.locator(`section.ai-vocabulary-update-step[data-step="${n}"]`)
 // Buttons fade their background, so a shot waits for fades to finish.
 const shot=async name=>{
  fs.mkdirSync(shots,{recursive:true})
  await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'))
  await page.screenshot({path:path.join(shots,`ai-vocabulary-update-${name}-${width}.png`)})
 }
 const fits=async()=>{
  const g=await ask.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(g.scroll<=g.width+1,JSON.stringify(g))
 }
 const download=async()=>{
  if(await step(2).locator('.ai-vocabulary-update-step-body').isHidden())await step(2).locator('button.ai-vocabulary-update-step-head').click()
  const [file]=await Promise.all([page.waitForEvent('download'),upd.getByRole('button',{name:'Download file',exact:true}).click()])
  return {name:file.suggestedFilename(),json:JSON.parse(fs.readFileSync(await file.path(),'utf8'))}
 }
 const checkAnswer=async value=>{
  await step(3).locator('button.ai-vocabulary-update-step-head').click()
  await upd.locator('textarea.ai-vocabulary-update-answer').fill(fenced(value))
  await upd.getByRole('button',{name:'Check the answer',exact:true}).click()
 }
 const saveWith=async(name,message)=>{
  await upd.getByRole('button',{name,exact:true}).click()
  await page.waitForFunction(m=>document.querySelector('#askAiDialog .ai-vocabulary-update-status').textContent===m,message)
 }
 const openUpdate=async()=>{
  await page.waitForFunction(()=>!document.querySelector('#addToVocabBtn').disabled)
  await page.evaluate(()=>window.openAddToVocabDialog())
  await chooseAi(page,'#vocabAiMenu','#vocabAskAiBtn')
  await ask.waitFor()
 }
 const closeAll=async()=>{
  await ask.locator('button.ask-ai-close').click()
  await ask.waitFor({state:'detached'})
  await page.evaluate(()=>window.jQuery('#addToVocabularyDialog').dialog('close'))
 }
 const findsByThai=async(text,form)=>{
  await page.evaluate(()=>window.jQuery('#searchLanguageSelect').val('known').trigger('change'))
  await page.locator('#searchText').fill(text)
  await page.locator('#searchText').press('Tab')
  await page.locator('#vocabularyResult .similar-segment-header').filter({hasText:form}).first().waitFor()
 }
 const sleep=()=>page.evaluate(()=>[...window.vocabulary.Sleep])
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  await selectKnownLanguage(page,'th')
  await shot('before')

  // 1. Ask AI to write vocabulary opens on New; Update swaps in the steps.
  await openUpdate()
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to write vocabulary')
  assert.deepEqual(await ask.locator('.ask-ai-mode').allInnerTexts(),['New','Update'])
  assert.equal(await ask.locator('textarea.ask-ai-prompt').isVisible(),true)
  await shot('new')
  await ask.getByRole('button',{name:'Update',exact:true}).click()
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to update vocabulary')
  assert.equal(await ask.locator('textarea.ask-ai-prompt').isVisible(),false)
  assert.equal(await upd.locator('select.ai-vocabulary-update-category').inputValue(),'Sleep')
  assert.equal(await upd.locator('.ai-vocabulary-update-split').innerText(),'The AI gets the 7 lines in Sleep in 1 part of up to 100.')
  assert.equal(await upd.locator('input[name="ai-vocabulary-update-job"]:checked').count(),5)
  await fits()
  await shot('step-1')

  // 2. The file holds the part's lines and the related line from Life.
  const {name,json}=await download()
  assert.equal(name,'Sleep - vocabulary edit 1 of 1.json')
  assert.equal(json.lines.length,7)
  assert.deepEqual(json.related.map(l=>[l.category,l.line]),[['Life','(nap)|slumra|']])
  assert.deepEqual(json.categories,['Sleep','Life','Food'])
  const id=line=>[...json.lines,...json.related].find(l=>l.line===line).id
  await shot('step-2')

  // 3. The answer is checked in groups; the merge across categories waits for a tick.
  await checkAnswer({cupitor:'vocabulary',version:1,language:'swedish',scope:json.scope,exportId:json.exportId,changes:[
   {id:id('(sleep)|sova|sover|'),line:'(sleep)|sova|sover|sov|sovit|'},
   {id:id('(wake)|vakna|vaknar|'),mergeInto:id('(wake up)|vakna|')},
   {id:id('(wake up)|vakna|'),line:'(wake up)|vakna|vaknar|vaknade|'},
   {id:id('(nap)|slumra|'),mergeInto:id('(doze)|slumra|')},
   {id:id('(kind, type)|snäll|sort|'),line:'(kind)|snäll|'},
   {splitFrom:id('(kind, type)|snäll|sort|'),line:'(type)|sort|'},
   {id:id('(fry)|steka|'),category:'Food'},
   {id:id('(night)|natt|'),line:'(night time)|natt|natten|'},
  ]})
  await step(4).locator('.ai-vocabulary-update-groups section').first().waitFor()
  assert.deepEqual(await upd.locator('.ai-vocabulary-update-group').evaluateAll(s=>s.map(x=>x.dataset.group)),['changed','moved','merged','split','check'])
  assert.match(await upd.locator('[data-group="check"]').textContent(),/This merges lines from different categories\./)
  assert.match(await upd.locator('[data-group="changed"]').textContent(),/Its hints in Thai, French and 2 more languages will need checking\./)
  await fits()
  await shot('step-4')

  // 4. Saving keeps the ticked changes for Sync.
  await saveWith('Save 5 changes',SAVED)
  assert.deepEqual(await sleep(),['(sleep)|sova|sover|sov|sovit|','(wake up)|vakna|vaknar|vaknade|','(kind)|snäll|','(type)|sort|','(doze)|slumra|','(night time)|natt|natten|'])
  assert.deepEqual(await page.evaluate(()=>[window.vocabulary.Food,window.vocabulary.Life,window._vocabHasPendingChanges]),
   [['(cook)|laga mat|','(fry)|steka|'],['(nap)|slumra|','(eat)|äta|'],true])
  assert.match(await page.locator('#syncCenterBtn').innerText(),/^Sync \([1-9]\d*\)$/)
  await shot('saved')

  // 5. The reworded line's hints are checked with AI in every language.
  await upd.getByRole('button',{name:'Check their hints with AI',exact:true}).click()
  assert.equal(await upd.locator('input[name="ai-vocabulary-update-kind"][value="hints"]').isChecked(),true)
  assert.match(await upd.locator('.ai-vocabulary-update-hint-line').innerText(),/\(night time\)\|natt\|natten\| was \(night\)/)
  const hintFile=await download()
  assert.equal(hintFile.name,'Vocabulary - hint check.json')
  assert.deepEqual(hintFile.json.lines.map(l=>[l.before,l.line,l.hints]),[['(night)|natt|','(night time)|natt|natten|',NIGHT]])
  await checkAnswer({cupitor:'vocabulary-hint-check',version:1,language:'swedish',scope:hintFile.json.scope,exportId:hintFile.json.exportId,
   checks:[{id:hintFile.json.lines[0].id,hints:{...NIGHT,th:['กลางคืน','klaang khuen','yaam kham']}}]})
  await step(4).locator('[data-group="changed"]').waitFor()
  await shot('hint-check')
  await saveWith('Save 4 hints','Checked hints for 1 line on this device. Press Sync to send them to GitHub.')
  assert.equal(await upd.locator('.ai-vocabulary-update-kinds').isVisible(),false)

  // 6. A later change that only adds forms keeps the line's own hints.
  await step(1).locator('button.ai-vocabulary-update-step-head').click()
  await upd.locator('details.ai-vocabulary-update-more summary').click()
  await upd.getByRole('button',{name:'Start from the beginning',exact:true}).click()
  const again=await download()
  await checkAnswer({cupitor:'vocabulary',version:1,language:'swedish',scope:again.json.scope,exportId:again.json.exportId,
   changes:[{id:again.json.lines.find(l=>l.line==='(night time)|natt|natten|').id,line:'(night time)|natt|natten|nätter|'}]})
  await saveWith('Save 1 change','Saved 1 change on this device. Press Sync to send them to GitHub.')
  await closeAll()
  await findsByThai('yaam kham','natt')
  await findsByThai('non','sova')
  await shot('search')

  // 7. After a reload the lines and the checked hints are still there.
  await page.reload({waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  assert.deepEqual(await sleep(),['(sleep)|sova|sover|sov|sovit|','(wake up)|vakna|vaknar|vaknade|','(kind)|snäll|','(type)|sort|','(doze)|slumra|','(night time)|natt|natten|nätter|'])
  await selectKnownLanguage(page,'th')
  await findsByThai('yaam kham','natt')
  await openUpdate()
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to update vocabulary')
  if(mobile)assert.equal(await upd.locator('.ai-vocabulary-update-step-body:visible').count(),1)
  await fits()
  await shot('reopened')

  assert.deepEqual(errors,[])
  console.log(width+'px: Update in Ask AI to write vocabulary saved line changes for Sync, checked the reworded line\'s hints and kept them across a reload passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
