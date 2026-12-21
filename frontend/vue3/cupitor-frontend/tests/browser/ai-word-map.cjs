// "Edit with AI" for word maps in a real browser, at desktop and phone
// widths: a saved map opens in Read mode, More → Edit with AI grows it from
// the Weather words, the AI's changes-only answer is checked in groups and
// applied as one undo step, Undo takes it back, the same answer applies again,
// and Save map keeps it across a reload.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'
const word=(id,text,x,y)=>({id,word:text,x,y})
const MAP={version:1,name:'Väder',nodes:[word('n1','väder',1200,800),word('n2','hagel',760,560)],edges:[{id:'e1',from:'n1',to:'n2',relation:'association'}]}
const APPLIED='Applied 5 changes to "Väder". Press Save map to keep them, then Sync.'

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
 const errors=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>d.accept())
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const maps=page.locator('#wordMapsDialog')
 const dlg=page.locator('#aiWordMapDialog')
 const step=n=>dlg.locator(`section.ai-word-map-step[data-step="${n}"]`)
 const status=()=>dlg.locator('.ai-word-map-status').innerText()
 const shownWords=()=>maps.locator('.wm-viewport [data-node]').count()
 const toggle=maps.getByRole('switch',{name:'Edit mode'})
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`ai-word-map-${name}-${width}.png`)})}
 const fits=async()=>{
  const g=await dlg.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(g.scroll<=g.width+1,JSON.stringify(g))
 }
 const more=async name=>{
  await maps.getByRole('button',{name:'More map actions'}).click()
  await maps.getByRole('button',{name,exact:true}).click()
 }
 const openEdit=async()=>{
  await more('Edit with AI')
  await dlg.waitFor()
 }
 const close=async()=>{
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
 }
 const checkAnswer=async(text,name)=>{
  await step(3).locator('button.ai-word-map-step-head').click()
  await dlg.locator('textarea.ai-word-map-answer').fill(text)
  if(name){await fits();await shot(name)}
  await dlg.getByRole('button',{name:'Check the answer',exact:true}).click()
 }
 // Saving finishes in the background; the status says when it is done.
 const save=async()=>{
  await maps.getByRole('button',{name:'Save map',exact:true}).click()
  await maps.locator('.wm-status').filter({hasText:'Saved locally'}).waitFor()
 }
 const groups=()=>dlg.locator('section[data-group] summary').allInnerTexts()
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})

  // 1. A saved map with two words, one of them from Weather.
  await page.evaluate(()=>window.openWordMaps())
  await maps.waitFor()
  await more('JSON')
  await maps.locator('textarea.wm-script').fill(JSON.stringify(MAP))
  await maps.getByRole('button',{name:'Import as new map',exact:true}).click()
  await save()
  if(await toggle.isChecked())await toggle.click({force:true})
  assert.equal(await toggle.isChecked(),false,'Read mode')

  // 2. Edit with AI opens in Read mode; grow from Weather.
  await openEdit()
  assert.equal(await dlg.locator('h2').innerText(),'Edit "Väder" with AI')
  assert.equal(await dlg.locator('input[name="ai-word-map-job"][value="grow"]').isChecked(),true)
  assert.equal(await dlg.locator('input[name="ai-word-map-job"][value="fix"]').isChecked(),true)
  await dlg.locator('select.ai-word-map-category').selectOption('Weather')
  assert.equal(await dlg.locator('.ai-word-map-split').innerText(),"The AI gets Weather's 2 words in 1 part of up to 150.")
  await fits()
  await shot('step1')

  // 3. The file holds only the Weather lines the map doesn't have.
  await step(2).locator('button.ai-word-map-step-head').click()
  const [file]=await Promise.all([page.waitForEvent('download'),dlg.getByRole('button',{name:'Download file',exact:true}).click()])
  assert.equal(file.suggestedFilename(),'Väder - word map edit 1 of 1.json')
  const json=JSON.parse(fs.readFileSync(await file.path(),'utf8'))
  assert.deepEqual(json.material,['(hail verb)|hagla|','(pastures)|hagar|'])
  assert.equal(json.map.nodes.length,2)
  assert.equal(await status(),'Saved "Väder - word map edit 1 of 1.json". Attach it in your AI chat with the message below.')
  await fits()
  await shot('step2')

  // 4. Two new words with their connections, a note, and a move nobody asked for.
  const {instructions,map,material,...header}=json
  const answer=fenced({...header,
   nodes:[{id:'new1',word:'hagla',x:400,y:300,note:'hail verb'},{id:'new2',word:'hagar',note:'pastures'},{id:'n1',note:'the weather'},{id:'n2',x:900,y:500}],
   edges:[{from:'new1',to:'n2',relation:'association'},{from:'new2',to:'n1',relation:'association'}]})
  await checkAnswer(answer,'step3')
  assert.deepEqual(await groups(),['New words (2)','Changed words (1)','New connections (2)','Please check (1)'])
  assert.equal(await dlg.locator('section[data-group="check"] input:checked').count(),0)
  assert.equal(await step(3).locator('.ai-word-map-answer-note').innerText(),'This is the answer for part 1.')
  await fits()
  await shot('step4')

  // 5. Apply: the map switches to Edit with four words, unsaved.
  await dlg.getByRole('button',{name:'Apply 5 changes',exact:true}).click()
  await page.waitForFunction(m=>document.querySelector('#aiWordMapDialog .ai-word-map-status').textContent===m,APPLIED)
  assert.equal(await dlg.locator('.ai-word-map-progress').innerText(),'Väder · Weather · 1 of 1 part done')
  await close()
  assert.equal(await toggle.isChecked(),true,'Edit mode after applying')
  assert.equal(await shownWords(),4)
  await shot('applied')

  // 6. One Undo takes it all back; the same answer applies again.
  await more('Undo')
  assert.equal(await shownWords(),2)
  await openEdit()
  await checkAnswer(answer)
  assert.deepEqual(await groups(),['New words (2)','Changed words (1)','New connections (2)','Please check (1)'])
  await dlg.getByRole('button',{name:'Apply 5 changes',exact:true}).click()
  await page.waitForFunction(m=>document.querySelector('#aiWordMapDialog .ai-word-map-status').textContent===m,APPLIED)
  await close()
  assert.equal(await shownWords(),4)

  // 7. Save map keeps it across a reload.
  await save()
  await page.reload({waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  await page.evaluate(()=>window.openWordMaps())
  await maps.waitFor()
  assert.equal(await shownWords(),4)
  // The canvas is SVG: its words are text content, not rendered text.
  const words=await maps.locator('.wm-viewport [data-node]').evaluateAll(nodes=>nodes.map(node=>node.textContent.trim()))
  assert.deepEqual(words.sort(),['hagar','hagel','hagla','väder'])

  // Inside the installed app, Download file saves through the app's save dialog.
  if(await dlg.count())await close()
  await page.evaluate(()=>{window.AccountBridge={postMessage(){}}})
  await openEdit()
  // Without a save bridge, copying is the only hand-off, and part 2 is not shown.
  assert.deepEqual(await dlg.locator('.ai-word-map-handover').evaluate(box=>[box.classList.contains('ai-handover-single'),box.querySelectorAll('li')[1].hidden]),[true,true])
  await close()
  await page.evaluate(()=>{window.__saved=[];window.FileSaveBridge={postMessage(m){const r=JSON.parse(m);window.__saved.push(r);setTimeout(()=>window.cupitorFileSaved(r.id,'saved'),10)}}})
  await openEdit()
  // Weather has no new words left for the map, so the AI only fixes it.
  await step(1).locator('button.ai-word-map-step-head').click()
  await dlg.locator('input[name="ai-word-map-job"][value="grow"]').uncheck()
  await dlg.locator('input[name="ai-word-map-job"][value="fix"]').check()
  await step(2).locator('button.ai-word-map-step-head').click()
  await dlg.getByRole('button',{name:'Download file',exact:true}).click()
  await page.waitForFunction(()=>window.__saved.length===1)
  const saved=await page.evaluate(()=>window.__saved[0])
  assert.match(saved.name,/^Väder - word map edit.*\.json$/)
  assert.equal(await dlg.locator('.ai-word-map-handover li').nth(1).evaluate(li=>li.hidden),false)
  assert.equal(Array.isArray(JSON.parse(saved.text).map.nodes),true)
  await shot('in-app-save')

  assert.deepEqual(errors,[])
  console.log(width+'px: Edit with AI grew a saved map from Weather in Read mode, applied as one undo step, applied again after Undo and kept it with Save map, and saved its file through the app passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
