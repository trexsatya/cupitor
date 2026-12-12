// Saving files inside the installed app: its web view can't save downloads,
// so where the app offers FileSaveBridge every save button goes through it.
// Then Ask AI writes study calls, which land in Study calls' import review.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```'

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 const errors=[]
 page.setDefaultTimeout(10000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>d.accept())
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  // The app's save dialog: remembers the file, answers "saved".
  window.__saved=[]
  window.FileSaveBridge={postMessage(raw){
   const m=JSON.parse(raw);window.__saved.push(m)
   setTimeout(()=>window.cupitorFileSaved(m.id,'saved'),10)
  }}
  // A browser download would make this fail: the app can't save those.
  HTMLAnchorElement.prototype.click=function(){if(this.download)window.__browserDownloads=(window.__browserDownloads||0)+1}
  let calls=[],n=0
  window.CallBridge={postMessage(raw){
   const r=JSON.parse(raw)
   if(r.op==='scheduleBatch')r.calls.forEach(c=>calls.push({...c,id:'c'+n++,status:'scheduled'}))
   const data=r.op==='getCapabilities'?{supported:true,permission:'granted',batch_schedule:true,pending_limit:50,pending_count:calls.length}
    :r.op==='getCalls'?{version:1,calls}:{}
   window.dispatchEvent(new CustomEvent('cupitorCallAck',{detail:{...r,ok:true,data}}))
  }}
 })
 const saved=()=>page.evaluate(()=>window.__saved)
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`app-file-save-${name}-${width}.png`)})}
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.evaluate(()=>window._vocabularyReadyPromise)
  const calls=page.locator('#studyCallsDialog')
  await page.evaluate(()=>window._openStudyCalls())
  await calls.locator('[data-call-open-import]').click()

  // 1. Given the app, when Download example JSON is pressed, then the app saves it.
  await calls.locator('[data-call-import-example]').click()
  await page.waitForFunction(()=>window.__saved.length===1)
  const example=(await saved())[0]
  assert.equal(example.name,'study-calls-example.json')
  assert.equal(JSON.parse(example.text).version,1)
  await calls.locator('[data-call-status]',{hasText:'Saved study-calls-example.json.'}).waitFor()
  await shot('example-saved')

  // 2. Export edited calls goes the same way.
  await calls.locator('[data-call-import-load-example]').click()
  await calls.locator('[data-call-import-export]').click()
  await page.waitForFunction(()=>window.__saved.length===2)
  assert.equal((await saved())[1].name,'study-calls-edited.json')
  assert(JSON.parse((await saved())[1].text).calls.length>0)
  await calls.locator('[data-call-back-top]').click()

  // 3. Ask AI: the prompt can list my vocabulary, and a pasted reply becomes calls to review.
  await calls.locator('[data-call-ask-ai]').click()
  const ask=page.locator('#askAiDialog')
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to write study calls')
  const material=ask.locator('select.ask-ai-material')
  const labels=await material.locator('option').allInnerTexts()
  assert.equal(labels[0],'What I tell the AI')
  const vocab=labels.find(l=>l.startsWith('My vocabulary: Weather'))
  assert(vocab,labels.join(' | '))
  await material.selectOption({label:vocab})
  assert((await ask.locator('textarea.ask-ai-prompt').inputValue()).includes('hagla'))
  await shot('ask-ai-calls')
  const reply={version:1,defaults:{language:'sv-SE',response_type:'choice'},calls:[
   {title:'Weather',question:'Vad betyder hagla?',choices:['to hail','to rain'],correct_choice_index:0},
   {title:'Weather',question:'Säg ordet för hail.',response_type:'text',accepted_answers:['hagel']}]}
  await ask.locator('textarea.ask-ai-reply').fill(fenced(reply))
  await ask.getByRole('button',{name:'Import pasted reply',exact:true}).click()
  await ask.waitFor({state:'detached'})
  await calls.locator('[data-call-view=import]').waitFor()
  assert.match(await calls.locator('[data-call-status]').innerText(),/Imported 2 calls/)
  assert.match(await calls.locator('[data-call-view=import]').innerText(),/Vad betyder hagla\?/)
  await shot('ai-calls-imported')
  await page.evaluate(()=>jQuery('#studyCallsDialog').dialog('close'))

  // 4. Device data: Export device data is saved by the app too.
  await page.evaluate(()=>window.openDeviceDataDialog())
  await page.locator('#deviceDataDialog button',{hasText:'Export device data'}).click()
  await page.waitForFunction(()=>window.__saved.length===3)
  assert.equal((await saved())[2].name,'cupitor-device-data.json')
  await page.locator('#deviceDataDialog [role=status]',{hasText:'Saved cupitor-device-data.json.'}).waitFor()
  await page.locator('#deviceDataDialog button',{hasText:'Close'}).click()

  // 5. Word maps Export, where the app has no WordMapsHost (Android).
  await page.evaluate(()=>window.openWordMaps())
  const maps=page.locator('#wordMapsDialog')
  await maps.getByRole('button',{name:'More map actions'}).click()
  await maps.getByRole('button',{name:'Export',exact:true}).click()
  await page.waitForFunction(()=>window.__saved.length===4)
  assert.match((await saved())[3].name,/\.json$/)

  assert.equal(await page.evaluate(()=>window.__browserDownloads||0),0,'no browser download')
  assert.deepEqual(errors,[])
 }finally{await page.close()}
}

;(async()=>{
 const browser=await chromium.launch(process.env.CUPITOR_CHROME_PATH?{executablePath:process.env.CUPITOR_CHROME_PATH}:{})
 try{for(const width of [1280,390])await verify(browser,width);console.log('app-file-save: ok')}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
