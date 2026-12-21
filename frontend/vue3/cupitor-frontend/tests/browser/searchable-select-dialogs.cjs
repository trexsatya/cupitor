// Searchable drop-downs inside dialogs, in a real browser, at desktop and
// phone widths. Given a drop-down inside its <label>, when the learner taps
// the box or the label, then the search box opens and the hidden <select>
// gets neither the click nor focus (Safari and the app's web view would open
// the native list over it). Given a scrolled dialog, when the list opens,
// then it sits right under its box. Given a jQuery UI dialog, when the list
// opens, then none of it is cut off and its search field can be typed in.
// Runs in Chromium, and in WebKit too when
// Playwright's WebKit is installed.
const pw=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'

async function verify(browser,engine,width){
 const mobile=width<700
 const page=await browser.newPage({viewport:{width,height:mobile?780:560},hasTouch:mobile,...(engine==='chromium'?{isMobile:mobile}:{})})
 const errors=[]
 page.setDefaultTimeout(10000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{window.dontConfirmOnRefresh=true})
 const where=`${engine} ${width}px`
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  await page.evaluate(()=>window.openAskAi('playlist'))
  const select=page.locator('select.ask-ai-destination')
  await select.waitFor({state:'attached'})
  await page.evaluate(()=>{
   const select=document.querySelector('select.ask-ai-destination')
   window.__reached=[]
   for(const type of ['click','focus'])select.addEventListener(type,()=>window.__reached.push(type))
  })
  const box=page.locator('.ask-ai-destination-field .select2-selection')
  // Scrolls the dialog to bring the box into view, as a learner would.
  await box.evaluate(node=>node.scrollIntoView({block:'center'}))
  const scrolled=await page.evaluate(()=>document.querySelector('select.ask-ai-destination').closest('dialog').scrollTop)
  assert(scrolled>0,`${where}: the dialog is scrolled (${scrolled})`)
  const tap=async locator=>{
   const b=await locator.boundingBox()
   if(mobile)await page.touchscreen.tap(b.x+Math.min(20,b.width/2),b.y+b.height/2)
   else await page.mouse.click(b.x+Math.min(20,b.width/2),b.y+b.height/2)
  }
  const state=()=>page.evaluate(()=>{
   const s=document.querySelector('select.ask-ai-destination')
   const c=$(s).data('select2').$container[0].getBoundingClientRect()
   const d=document.querySelector('.select2-container--open .select2-dropdown')?.getBoundingClientRect()
   return {open:$(s).data('select2').isOpen(),reached:window.__reached.join(','),gap:d?[Math.round(d.top-c.bottom),Math.round(d.left-c.left)]:null}
  })
  const close=()=>page.evaluate(()=>$('select.ask-ai-destination').select2('close'))

  // 1. Tapping the box opens the list right under it, in the scrolled dialog.
  await tap(box)
  await page.waitForFunction(()=>document.activeElement?.classList.contains('select2-search__field'))
  let now=await state()
  fs.mkdirSync(shots,{recursive:true})
  await page.screenshot({path:path.join(shots,`searchable-select-dialogs-${engine}-${width}.png`)})
  assert.equal(now.open,true,where)
  assert(now.gap&&now.gap.every(n=>Math.abs(n)<=1),`${where}: the list sits under its box (dialog scrolled ${scrolled}px, gap ${JSON.stringify(now.gap)})`)
  assert.equal(now.reached,'',`${where}: the hidden select is left alone`)
  await close()

  // 2. Tapping the label's words opens the search box, not the native list.
  await tap(page.locator('.ask-ai-destination-field > span').first())
  await page.waitForFunction(()=>document.activeElement?.classList.contains('select2-search__field'))
  now=await state()
  assert.equal(now.open,true,where)
  assert.equal(now.reached,'',`${where}: the hidden select is left alone`)
  await close()
  await page.evaluate(()=>document.querySelector('select.ask-ai-destination').closest('dialog').querySelector('.ask-ai-done').click())

  // 3. In a jQuery UI dialog (Move playlist), the list is not cut off by the
  // dialog: every option can be seen, typing filters it, and Enter chooses.
  await page.evaluate(()=>{
   window._recordings={'Mat och matlagning':{items:{},folder:''},'Resor':{items:{},folder:'Resor/Europa'},'Ord':{items:{},folder:'Ord'}}
   window.selectRecording('Mat och matlagning');window.openRecordingReviewDialog()
  })
  const move=page.locator('#playlistMove')
  if(!await move.isVisible())await page.locator('#playlistBrowserPanel > summary').click()
  await move.click()
  await tap(page.locator('.pl-folder-editor .select2-selection'))
  await page.waitForFunction(()=>document.activeElement?.classList.contains('select2-search__field'))
  const shown=await page.evaluate(()=>[...document.querySelectorAll('.select2-container--open .select2-results__option')].map(o=>{
   const b=o.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)
   return o.textContent+(o.contains(hit)?'':' (hidden)')
  }))
  assert(shown.length>1&&shown.every(s=>!s.endsWith('(hidden)')),`${where}: every folder can be seen: ${JSON.stringify(shown)}`)
  await page.keyboard.type('Ord')
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.pl-folder-editor select').inputValue(),'Ord',`${where}: typing and Enter choose the folder`)
  assert.deepEqual(errors.filter(e=>!/Infinitive must end/.test(e)),[],where)
  console.log(`ok searchable drop-downs in dialogs: ${where}`)
 }finally{await page.close()}
}

;(async()=>{
 const engines=[['chromium',{headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']}]]
 if(fs.existsSync(pw.webkit.executablePath()))engines.push(['webkit',{headless:true}])
 for(const [engine,options] of engines){
  const browser=await pw[engine].launch(options)
  try{for(const width of [1280,390])await verify(browser,engine,width)}finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1})
