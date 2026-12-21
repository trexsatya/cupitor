// Duplicate (⎘) gives the copy its own id, so everything that finds a card by
// id picks the copy the learner chose: Practice ✎ and 🗑, and a caption capture
// merged into an existing card. Cards that already share an id still take a
// Playlists-panel edit (✎) on the one that was opened, also after a reload.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {serveFixtures}=require('./language-dialogs.cjs')
const out='test-results/manual-card-duplicate-edit'
const cap={source:'page',title:'Sida',url:'https://example.org/sida',lines:[{start:0,text:'Tack så mycket.'}]}
async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 const errors=[],alerts=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 // Practice asks before deleting a card; anything else is unexpected.
 page.on('dialog',d=>{if(d.type()==='confirm')return d.accept();alerts.push(d.message());d.dismiss()})
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{window.dontConfirmOnRefresh=true;window.PlaylistBridge={postMessage(){}}})
 const cards=()=>page.evaluate(()=>window._recordings.Deck.items.Manual.Card.map(({id,source,target})=>({id,source,target})))
 const sources=async()=>(await cards()).map(c=>c.source)
 const rows=()=>page.locator('#recordingReviewDialog .rec-item-manual').allInnerTexts()
 const seed=list=>page.evaluate(list=>{
   window._recordings={Deck:{items:{Manual:{Card:list.map(([id,source])=>({manual:true,id,source,target:'Hello',enabled:true}))}}}}
   window.selectRecording('Deck');window.openRecordingReviewDialog()
 },list)
 const editInPlaylist=async(idx,source)=>{
   await page.locator(`#recordingReviewDialog .rec-manual-edit[data-idx="${idx}"]`).click()
   const editor=page.locator('.ui-dialog:has(#manualEntryEditor)')
   await editor.locator('#meeSource').fill(source)
   await editor.locator('.ui-dialog-buttonpane button',{hasText:'Save'}).click()
   await editor.waitFor({state:'hidden'})
   await page.locator('#recordingReviewDialog .rec-item-manual').first().waitFor()
 }
 // Practice on the stored card at `idx`, settings panel open.
 const practice=async idx=>{
   await page.evaluate(idx=>{
     const stored=window._recordings.Deck.items.Manual.Card[idx]
     window.openPracticeMode({single:true,queue:[{...stored,_recName:'Deck',_st:'Manual',_w:'Card',_idx:idx}]})
   },idx)
   await page.locator('#practiceMode .practice-settings').waitFor({state:'visible'})
   if(!(await page.locator('#practiceMode .practice-settings-panel').isVisible()))
     await page.locator('#practiceMode .practice-settings').evaluate(el=>el.click())
   await page.locator('#practiceMode .practice-settings-panel').waitFor({state:'visible'})
 }
 try{
  fs.mkdirSync(out,{recursive:true})
  await page.goto('http://127.0.0.1:3000/language.html',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(()=>Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise]))

  // Given one card, when it is duplicated, then the copy has the same text.
  await seed([['mc-one','Hej']])
  await page.locator('#recordingReviewDialog .rec-dup[data-idx="0"]').click()
  assert.deepEqual(await sources(),['Hej','Hej'])

  // When the copy is edited in Practice, then only the copy changes.
  await practice(1)
  await page.locator('#practiceMode .practice-edit').evaluate(el=>el.click())
  await page.locator('#manualEntryEditor #meeSource').fill('Hej då')
  await page.locator('#manualEntryEditor').locator('..').getByRole('button',{name:'Save',exact:true}).click()
  await page.waitForFunction(()=>!$('#manualEntryEditor').dialog('isOpen'))
  await page.evaluate(()=>window.closePracticeMode())
  await page.evaluate(()=>window.openRecordingReviewDialog())
  await page.screenshot({path:`${out}/practice-edit-${width}.png`})
  assert.deepEqual(await sources(),['Hej','Hej då'],'Practice ✎ changes the copy that was on screen')

  // When lines captured from a page are merged into the copy, then they land on the copy.
  await page.evaluate(detail=>window.dispatchEvent(new CustomEvent('cupitorCaptionCapture',{detail})),cap)
  await page.locator('#captionCaptureDialog').waitFor({state:'visible'})
  await page.locator('#capCapPlaylist').selectOption('Deck')
  await page.locator('#capCapItem').selectOption({label:'Merge into 2: Hej då'})
  await page.locator('#capCapSave').click()
  await page.locator('#captionCaptureDialog').waitFor({state:'hidden'})
  assert.deepEqual(await sources(),['Hej','Hej då\nTack så mycket.'],'a caption merged into the copy lands on the copy')

  // When the copy is deleted in Practice, then the original stays.
  await practice(1)
  await page.locator('#practiceMode .practice-delete').evaluate(el=>el.click())
  await page.waitForFunction(()=>window._recordings.Deck.items.Manual.Card.length===1)
  await page.evaluate(()=>{window.closePracticeMode();window.openRecordingReviewDialog()})
  assert.deepEqual(await sources(),['Hej'],'Practice 🗑 deletes the copy that was on screen')

  // The copy has an id of its own, and copying a card into a playlist that
  // already holds its id gives that copy its own id too.
  await page.locator('#recordingReviewDialog .rec-dup[data-idx="0"]').click()
  const [one,two]=await cards()
  assert.equal(one.id,'mc-one')
  assert.match(two.id,/^mc-/)
  assert.notEqual(two.id,one.id)
  const copied=await page.evaluate(()=>{
    window._recordings.Other={items:{},createdAt:1,updatedAt:1}
    window.copyItemToPlaylist('Deck','Manual','Card',0,'Other')
    window.copyItemToPlaylist('Deck','Manual','Card',0,'Other')
    return window._recordings.Other.items.Manual.Card.map(c=>c.id)
  })
  assert.equal(copied[0],'mc-one','a card copied into another playlist keeps its id')
  assert.match(copied[1],/^mc-/)
  assert.notEqual(copied[1],'mc-one','a second copy into the same playlist gets its own id')

  // Given two cards that already share an id, when the second is edited in
  // the Playlists panel, then only the second changes.
  await seed([['mc-dup','Hej'],['mc-dup','Hej']])
  await editInPlaylist(1,'Hej då')
  await page.screenshot({path:`${out}/${width}.png`})
  assert.deepEqual(await sources(),['Hej','Hej då'])
  assert.deepEqual(await rows(),['📝 Hej → Hello','📝 Hej då → Hello'])
  // When the first is edited, then only the first changes.
  await editInPlaylist(0,'Hej igen')
  assert.deepEqual(await sources(),['Hej igen','Hej då'])
  // The edits are what was stored, not only what is in memory.
  await page.evaluate(()=>window.cupitorUserData.flush())
  await page.reload({waitUntil:'networkidle'})
  assert.deepEqual(await cards(),[{id:'mc-dup',source:'Hej igen',target:'Hello'},{id:'mc-dup',source:'Hej då',target:'Hello'}])

  assert.deepEqual(errors,[]);assert.deepEqual(alerts,[])
  console.log(width+'px: a duplicated card is its own card in Practice, caption capture and the Playlists panel, also after reload')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
