// AI exchange for playlists in a real browser: copy a playlist for an AI with
// the clipboard blocked, paste an edited reply, review and apply it, and fill
// a new playlist from a pasted block, at desktop and phone widths.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 const errors=[],alerts=[];let promptAnswer=''
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>{if(d.type()==='prompt')d.accept(promptAnswer);else{alerts.push(d.message());d.dismiss()}})
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const dialog=page.locator('#aiExchangeDialog')
 const headings=()=>dialog.locator('.ai-exchange-section h3').allInnerTexts()
 const fenced=text=>'Here is the playlist with your changes.\n\n```json\n'+JSON.stringify(text,null,2)+'\n```\n\nLet me know if you want more.'
 try{
  await page.goto('http://127.0.0.1:3000/language.html',{waitUntil:'networkidle'})
  await page.evaluate(async()=>{
   await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])
   const card=(id,source,target)=>({manual:true,id,source,target,enabled:true})
   window._recordings={
    Directions:{items:{
     Manual:{Card:[card('mc-1','¿Dónde está la estación?','Where is the station?'),card('mc-2','Gira a la derecha.','Turn right.')]},
     'la estación':{estación:[{id:'vid1',searchText:'la estación',word:'estación',lineIndex:3,timeStart:10,timeEnd:12,source:'YouTube',target:'the station',targetAuto:true,enabled:true}]},
    }},
    'Shared example':{items:{},readOnly:true,owner:'alice'},
    'App book':{items:{},external:true,extId:44},
   }
   window.selectRecording('Directions');window.openRecordingReviewDialog()
  })

  // 1. The toolbar button opens the dialog on this playlist; only own playlists are offered.
  await page.locator('#recRecAiExchange').click()
  assert.equal(await dialog.locator('h2').innerText(),'AI exchange')
  const scopes=await dialog.locator('select.ai-exchange-scope option').evaluateAll(os=>os.filter(o=>!o.dataset.newScope).map(o=>o.value))
  assert.deepEqual(scopes,['Directions'])
  assert.equal(await dialog.locator('select.ai-exchange-scope').inputValue(),'Directions')

  // 2. A blocked clipboard leaves the text in a read-only box.
  await dialog.getByRole('button',{name:'Copy for AI',exact:true}).click()
  const box=dialog.locator('textarea.ai-exchange-copy-text')
  await box.waitFor({state:'visible'})
  assert.equal(await box.evaluate(el=>el.readOnly),true)
  const copied=await box.inputValue()
  const block=JSON.parse(copied.match(/```json\n([\s\S]*?)\n```/)[1])
  assert.deepEqual(block.cards.map(c=>c.type),['card','card','clip'])

  // 3. The AI edits one card, drops one, retranslates the clip and adds two.
  const [first,,clip]=block.cards
  block.cards=[{...first,target:'Where is the train station?'},{...clip,translation:'the train station'},
   {type:'card',source:'Gira a la izquierda.',target:'Turn left.'},{type:'card',source:'Sigue recto.',target:'Go straight on.'}]
  await dialog.locator('textarea.ai-exchange-paste').fill(fenced(block))
  await dialog.getByRole('button',{name:'Review changes',exact:true}).click()

  // 4. Review shows what changes; the removal waits for a tick.
  assert.deepEqual(await headings(),['Added (2)','Changed (2)','Removed (1)'])
  const removal=dialog.locator('.ai-exchange-removed input[type=checkbox]')
  assert.equal(await removal.isChecked(),false)
  const apply=dialog.locator('button.ai-exchange-apply')
  assert.equal(await apply.innerText(),'Apply 4 changes')
  const geometry=await dialog.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(geometry.scroll<=geometry.width+1,JSON.stringify(geometry))
  fs.mkdirSync(shots,{recursive:true})
  await page.screenshot({path:path.join(shots,`ai-exchange-review-${width}.png`)})

  // 5. Applying changes the playlist in place and marks it for Sync.
  await removal.check()
  assert.equal(await apply.innerText(),'Apply 5 changes')
  await apply.click()
  assert.match(await dialog.locator('[role=status]').innerText(),/Added 2, changed 2 and removed 1 cards in "Directions"/)
  const after=await page.evaluate(()=>window._recordings.Directions.items)
  assert.deepEqual(after.Manual.Card.map(c=>[c.source,c.target]),[
   ['¿Dónde está la estación?','Where is the train station?'],['Gira a la izquierda.','Turn left.'],['Sigue recto.','Go straight on.']])
  assert(after.Manual.Card.slice(1).every(c=>c.manual===true&&/^mc-/.test(c.id)),JSON.stringify(after.Manual.Card))
  const changedClip=after['la estación'].estación[0]
  assert.deepEqual([changedClip.target,'targetAuto' in changedClip],['the train station',false])
  // Sync turns on once the local save has finished.
  await page.waitForFunction(()=>!document.querySelector('#recRecSync').disabled)
  await page.screenshot({path:path.join(shots,`ai-exchange-after-${width}.png`)})

  // 6. A new playlist filled from a pasted block of cards without ids.
  promptAnswer='Bulk cards'
  await dialog.locator('select.ai-exchange-scope').selectOption({label:'＋ New playlist…'})
  await page.waitForFunction(()=>document.querySelector('#aiExchangeDialog select.ai-exchange-scope').value==='Bulk cards')
  assert.equal(await page.locator('#recRecSelect').inputValue(),'Bulk cards','the open Playlists panel shows the new playlist')
  const bulk={cupitor:'playlist',version:1,language:block.language,scope:{playlist:'Bulk cards'},exportId:'from-ai',
   cards:['Uno','Dos','Tres'].map(source=>({type:'card',source,target:source+'!'}))}
  await dialog.locator('textarea.ai-exchange-paste').fill(fenced(bulk))
  await dialog.getByRole('button',{name:'Review changes',exact:true}).click()
  assert.deepEqual(await headings(),['Added (3)'])
  await dialog.getByRole('button',{name:'Apply 3 changes',exact:true}).click()
  assert.deepEqual(await page.evaluate(()=>window._recordings['Bulk cards'].items.Manual.Card.map(c=>c.source)),['Uno','Dos','Tres'])

  await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
  await dialog.waitFor({state:'detached'})
  assert.deepEqual(errors,[]);assert.deepEqual(alerts,[])
  console.log(width+'px: copy with a blocked clipboard, review, apply and a new playlist from pasted cards passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
