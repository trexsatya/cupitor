// Duplicate (⎘) keeps a manual card's id, so a playlist can hold two cards
// with the same id. Editing either one from the Playlists panel (✎) must
// change that card and leave its copy alone, also after a reload.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {serveFixtures}=require('./language-dialogs.cjs')
const out='test-results/manual-card-duplicate-edit'
async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 const errors=[],alerts=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>{alerts.push(d.message());d.dismiss()})
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>window.dontConfirmOnRefresh=true)
 const cards=()=>page.evaluate(()=>window._recordings.Deck.items.Manual.Card.map(({id,source,target})=>({id,source,target})))
 const rows=()=>page.locator('#recordingReviewDialog .rec-item-manual').allInnerTexts()
 const edit=async(idx,source)=>{
   await page.locator(`#recordingReviewDialog .rec-manual-edit[data-idx="${idx}"]`).click()
   const editor=page.locator('.ui-dialog:has(#manualEntryEditor)')
   await editor.locator('#meeSource').fill(source)
   await editor.locator('.ui-dialog-buttonpane button',{hasText:'Save'}).click()
   await editor.waitFor({state:'hidden'})
   await page.locator('#recordingReviewDialog .rec-item-manual').first().waitFor()
 }
 try{
  await page.goto('http://127.0.0.1:3000/language.html',{waitUntil:'networkidle'})
  await page.evaluate(async()=>{
   await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])
   window._recordings={Deck:{items:{Manual:{Card:[{manual:true,id:'mc-dup',source:'Hej',target:'Hello',enabled:true}]}}}}
   window.selectRecording('Deck');window.openRecordingReviewDialog()
  })
  await page.locator('#recordingReviewDialog .rec-dup').click()
  assert.deepEqual(await cards(),[{id:'mc-dup',source:'Hej',target:'Hello'},{id:'mc-dup',source:'Hej',target:'Hello'}],
    'the copy keeps the original id')

  // Given two cards sharing an id, when the second is edited, then only the second changes.
  await edit(1,'Hej då')
  fs.mkdirSync(out,{recursive:true})
  await page.screenshot({path:`${out}/${width}.png`})
  assert.deepEqual((await cards()).map(c=>c.source),['Hej','Hej då'])
  assert.deepEqual(await rows(),['📝 Hej → Hello','📝 Hej då → Hello'])

  // When the first is edited, then only the first changes.
  await edit(0,'Hej igen')
  assert.deepEqual((await cards()).map(c=>c.source),['Hej igen','Hej då'])

  // The edits are what was stored, not only what is in memory.
  await page.evaluate(()=>window.cupitorUserData.flush())
  await page.reload({waitUntil:'networkidle'})
  assert.deepEqual(await cards(),[{id:'mc-dup',source:'Hej igen',target:'Hello'},{id:'mc-dup',source:'Hej då',target:'Hello'}])

  assert.deepEqual(errors,[]);assert.deepEqual(alerts,[])
  console.log(width+'px: editing either copy of a duplicated card changes only that copy, also after reload')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
