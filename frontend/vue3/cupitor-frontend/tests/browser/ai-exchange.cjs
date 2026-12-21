// Editing playlists with AI in a real browser, on the Edit side of Ask AI to
// create or edit a playlist: download a playlist as a file for an AI (and copy
// it with the clipboard blocked), paste a changes-only reply, review and apply
// it, and fill a new playlist from the AI's file, whose card languages are the
// ones the cards are spoken in, at desktop and phone widths.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
 const errors=[],alerts=[];let promptAnswer=''
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>{if(d.type()==='prompt')d.accept(promptAnswer);else{alerts.push(d.message());d.dismiss()}})
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
  // Speech is recorded instead of played, to check the language of each side.
  window.__ttsSpoken=[]
  class Utterance{constructor(text){this.text=text}}
  const synth={speak(u){window.__ttsSpoken.push({text:u.text,lang:u.lang});setTimeout(()=>u.onend?.(),20)},
   cancel(){},pause(){},resume(){},getVoices(){return[]}}
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:synth})
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:Utterance})
 })
 const ask=page.locator('#askAiDialog')
 const dialog=ask.locator('.ask-ai-update')
 const headings=()=>dialog.locator('.ai-exchange-section h3').allInnerTexts()
 const openEdit=async()=>{
  await ask.locator('.ask-ai-mode',{hasText:'Edit'}).click()
  await dialog.waitFor({state:'visible'})
 }
 const fenced=text=>'Here is the playlist with your changes.\n\n```json\n'+JSON.stringify(text,null,2)+'\n```\n\nLet me know if you want more.'
 try{
  await page.goto('http://127.0.0.1:3000/language.html',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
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

  // 1. There is no separate AI exchange. Ask AI in Playlists opens on Create;
  // its Edit side starts on this playlist and offers only own playlists.
  assert.equal(await page.locator('#recRecAiExchange, #headerAiExchangeBtn, #aiExchangeBtn').count(),0)
  await page.evaluate(()=>window.openAskAi('playlist'))
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to create or edit a playlist')
  assert.deepEqual(await ask.locator('.ask-ai-mode').allInnerTexts(),['Create','Edit'])
  assert.equal(await dialog.isHidden(),true)
  await openEdit()
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to create or edit a playlist')
  assert.equal(await dialog.locator('select.ai-exchange-content').isHidden(),true,'one kind of content: no picker')
  const scopes=await dialog.locator('select.ai-exchange-scope option').evaluateAll(os=>os.filter(o=>!o.dataset.newScope).map(o=>o.value))
  assert.deepEqual(scopes,['Directions'])
  assert.equal(await dialog.locator('select.ai-exchange-scope').inputValue(),'Directions')

  // 2. Download file saves the playlist as a JSON file whose rules come first.
  const [download]=await Promise.all([page.waitForEvent('download'),
   dialog.getByRole('button',{name:'Download file',exact:true}).click()])
  assert.equal(download.suggestedFilename(),'Directions - Cupitor playlist.json')
  const file=JSON.parse(fs.readFileSync(await download.path(),'utf8'))
  assert.equal(Object.keys(file)[0],'instructions')
  assert(file.instructions.some(rule=>rule.includes('Cards you leave out stay as they are.')),JSON.stringify(file.instructions))
  assert.deepEqual(file.cards.map(c=>c.type),['card','card','clip'])
  assert(file.cards.filter(c=>c.type==='card').every(c=>c.sourceLanguage===''&&c.targetLanguage===''),
   'every card shows where its languages go, even before one is set')
  assert.match(await dialog.locator('[role=status]').innerText(),/^Saved "Directions - Cupitor playlist\.json"\. Attach it in your AI chat/)
  fs.mkdirSync(shots,{recursive:true})
  await page.screenshot({path:path.join(shots,`ai-exchange-download-${width}.png`)})

  // 3. Copy the text instead, with the clipboard blocked, shows the same file text in a read-only box.
  await dialog.getByRole('button',{name:'Copy the text instead',exact:true}).click()
  const box=dialog.locator('textarea.ai-exchange-copy-text')
  await box.waitFor({state:'visible'})
  assert.equal(await box.evaluate(el=>el.readOnly),true)
  const copied=JSON.parse(await box.inputValue())
  assert.deepEqual(copied.cards,file.cards)

  // 4. The AI replies with changes only: one card edited, one removed, the
  // clip retranslated and two cards added. The rest is left out and stays.
  const {cupitor,version,language,scope,exportId}=copied
  const [first,second,clip]=copied.cards
  const reply={cupitor,version,language,scope,exportId,cards:[
   {id:first.id,target:'Where is the train station?'},{id:clip.id,translation:'the train station'},{id:second.id,remove:true},
   {type:'card',source:'Gira a la izquierda.',target:'Turn left.',sourceLanguage:'es-ES',targetLanguage:'en-GB'},
   {type:'card',source:'Sigue recto.',target:'Go straight on.',sourceLanguage:'spanish',targetLanguage:'en-GB'}]}
  await dialog.locator('textarea.ai-exchange-paste').fill(fenced(reply))
  await dialog.getByRole('button',{name:'Review changes',exact:true}).click()

  // 5. Review shows what changes; the removal the AI asked for is ticked.
  assert.deepEqual(await headings(),['Added (2)','Changed (2)','Removed (1)'])
  assert.equal(await dialog.locator('.ai-exchange-removed input[type=checkbox]').isChecked(),true)
  const apply=dialog.locator('button.ai-exchange-apply')
  assert.equal(await apply.innerText(),'Apply 5 changes')
  const geometry=await dialog.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(geometry.scroll<=geometry.width+1,JSON.stringify(geometry))
  await page.screenshot({path:path.join(shots,`ai-exchange-review-${width}.png`)})

  // 6. Applying changes the playlist in place and marks it for Sync.
  await apply.click()
  assert.match(await dialog.locator('[role=status]').innerText(),/Added 2, changed 2 and removed 1 cards in "Directions"/)
  const after=await page.evaluate(()=>window._recordings.Directions.items)
  assert.deepEqual(after.Manual.Card.map(c=>[c.source,c.target]),[
   ['¿Dónde está la estación?','Where is the train station?'],['Gira a la izquierda.','Turn left.'],['Sigue recto.','Go straight on.']])
  assert(after.Manual.Card.slice(1).every(c=>c.manual===true&&/^mc-/.test(c.id)),JSON.stringify(after.Manual.Card))
  assert.deepEqual(after.Manual.Card.slice(1).map(c=>[c.sourceTtsLocale,c.targetTtsLocale]),[['es-ES','en-GB'],['es-ES','en-GB']],
   'the languages the AI set are the cards\' read-aloud languages')
  const changedClip=after['la estación'].estación[0]
  assert.deepEqual([changedClip.target,'targetAuto' in changedClip],['the train station',false])
  // Sync turns on once the local save has finished.
  await page.waitForFunction(()=>!document.querySelector('#recRecSync').disabled)
  await page.screenshot({path:path.join(shots,`ai-exchange-after-${width}.png`)})

  // 7. A new playlist filled from the AI's file of cards without ids, each
  // with its languages.
  promptAnswer='Bulk cards'
  await dialog.locator('select.ai-exchange-scope').selectOption({label:'＋ New playlist…'})
  await page.waitForFunction(()=>document.querySelector('#askAiDialog select.ai-exchange-scope').value==='Bulk cards')
  assert.equal(await page.locator('#recRecSelect').inputValue(),'Bulk cards','the open Playlists panel shows the new playlist')
  const bulk={cupitor:'playlist',version:1,language,scope:{playlist:'Bulk cards'},exportId:'from-ai',
   cards:['Uno','Dos','Tres'].map(source=>({type:'card',source,target:source+'!',sourceLanguage:'es-ES',targetLanguage:'sv-SE'}))}
  assert.equal(await dialog.getByRole("button",{name:"Import file…",exact:true}).isVisible(),true)
  await dialog.locator('input.ai-exchange-file').setInputFiles({name:'Bulk cards - Cupitor playlist.json',mimeType:'application/json',
   buffer:Buffer.from(JSON.stringify(bulk))})
  await dialog.locator('.ai-exchange-section h3').first().waitFor()
  assert.deepEqual(await headings(),['Added (3)'],'importing the file reviews it at once')
  await page.screenshot({path:path.join(shots,`ai-exchange-file-import-${width}.png`)})
  await dialog.getByRole('button',{name:'Apply 3 changes',exact:true}).click()
  const bulkCards=await page.evaluate(()=>window._recordings['Bulk cards'].items.Manual.Card)
  assert.deepEqual(bulkCards.map(c=>c.source),['Uno','Dos','Tres'])

  // The card's languages decide how each side is spoken.
  await page.evaluate(card=>{
   Object.assign(window._appSettings,{recPlayTtsFallback:true,recPlayShuffle:false,recPlayLoop:'off',recPlayGapSeconds:0,recPlaySrcTgtGapSeconds:0})
   window.playRecording({queue:[{...card,_temporary:true}],shuffle:false,loop:'off',temporary:true})
  },bulkCards[0])
  await page.waitForFunction(()=>window.__ttsSpoken.length>=2)
  assert.deepEqual(await page.evaluate(()=>window.__ttsSpoken.slice(0,2)),[{text:'Uno',lang:'es-ES'},{text:'Uno!',lang:'sv-SE'}])
  await page.evaluate(()=>window.stopPlayingRecording())

  await ask.locator('button.ask-ai-done').click()
  await ask.waitFor({state:'detached'})

  // 8. Inside an installed app without a save bridge, copying is the only hand-off.
  await page.evaluate(()=>{window.AccountBridge={postMessage(){}};window.openAskAi('playlist')})
  await openEdit()
  assert.equal(await dialog.locator('button.ai-exchange-download').isHidden(),true)
  assert.equal(await dialog.locator('button.ai-exchange-copy').innerText(),'Copy the text')
  await page.screenshot({path:path.join(shots,`ai-exchange-in-app-${width}.png`)})
  await ask.locator('button.ask-ai-done').click()
  await ask.waitFor({state:'detached'})

  // 9. An app with a save bridge offers Download file, saved by its own save dialog.
  await page.evaluate(()=>{window.__saved=[];window.FileSaveBridge={postMessage(m){const r=JSON.parse(m);window.__saved.push(r);setTimeout(()=>window.cupitorFileSaved(r.id,'saved'),10)}};window.openAskAi('playlist')})
  await openEdit()
  assert.equal(await dialog.locator('button.ai-exchange-copy').innerText(),'Copy the text instead')
  await dialog.getByRole('button',{name:'Download file',exact:true}).click()
  await page.waitForFunction(()=>window.__saved.length===1)
  const saved=await page.evaluate(()=>window.__saved[0])
  assert.equal(saved.name,'Bulk cards - Cupitor playlist.json')
  assert.equal(JSON.parse(saved.text).scope.playlist,'Bulk cards')
  await page.screenshot({path:path.join(shots,`ai-exchange-in-app-save-${width}.png`)})
  await ask.locator('button.ask-ai-done').click()
  await ask.waitFor({state:'detached'})
  assert.deepEqual(errors,[]);assert.deepEqual(alerts,[])
  console.log(width+'px: download, copy with a blocked clipboard, changes-only review and apply, and a new playlist from the AI\'s file, spoken in its card languages, and saving through the app passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
