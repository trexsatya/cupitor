// "Refine with AI" in a real browser, at desktop and phone widths: the wand in a
// Practice card's row of line buttons opens a four-step window; the line and its
// context go to the AI as a file (or as copied text), the AI's answer is pasted,
// the changed line is reviewed and kept, and the edit waits on this device for
// Sync. The Playlists window has the playlist version of the button.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,chooseAi,checkAiMenu}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'
const KEPT='Kept 2 lines on this device. Press Sync to send them to GitHub.'
const CLIP={id:'testVideo01',word:'färgsprakande',source:'YouTube',timeStart:1,timeEnd:3,lineIndex:1}
const BEFORE='En färgsprakande kväll. Han är en översittare.'
const AFTER='En färgsprakande kväll. Han är en översittare!'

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
  window.__copied=[]
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:t=>{window.__copied.push(t);return Promise.resolve()}}})
 })
 const dlg=page.locator('#aiSubtitleRefineDialog')
 const step=n=>dlg.locator(`section.ai-refine-step[data-step="${n}"]`)
 const status=()=>dlg.locator('.ai-refine-status').innerText()
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`ai-refine-${name}-${width}.png`)})}
 const fits=async()=>{
  const g=await dlg.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(g.scroll<=g.width+1,JSON.stringify(g))
 }
 const download=async()=>{
  const [file]=await Promise.all([page.waitForEvent('download'),dlg.getByRole('button',{name:'Download file',exact:true}).click()])
  return {name:file.suggestedFilename(),json:JSON.parse(fs.readFileSync(await file.path(),'utf8'))}
 }
 const pending=()=>page.evaluate(()=>{
  const values=window.cupitorUserData.exportData().values,key=Object.keys(values).find(k=>/pendingSrtEdits/.test(k))
  return key?JSON.parse(values[key]):{}
 })
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])})
  await page.evaluate(clip=>{
   // A silent stand-in for the YouTube player.
   window.ytPlayer={isMuted:()=>true,mute(){},unMute(){},pauseVideo(){},playVideo(){},loadVideoById(){},cueVideoById(){},seekTo(){},
    getPlayerState:()=>5,getCurrentTime:()=>0,getDuration:()=>1000,getVideoUrl:()=>'',getVideoData:()=>({video_id:''}),
    getIframe:()=>document.getElementById('youtubePlayer'),getAvailablePlaybackRates:()=>[1],getPlaybackRate:()=>1,setPlaybackRate(){},addEventListener(){}}
   window._appSettings.practiceRevealMode='both'
   window._recordings={Cooking:{items:{[clip.word]:{[clip.word]:[{...clip,searchText:clip.word,target:'colourful',enabled:true}]}}}}
   window._recording={currentName:'Cooking',items:window._recordings.Cooking.items}
   window.openPracticeMode({queue:[{...clip,_recName:'Cooking'}],single:true})
  },CLIP)
  await page.locator('#practiceMode').waitFor({state:'visible'})
  await page.waitForFunction(()=>!document.querySelector('#practiceMode .practice-loading')&&document.querySelector('#practiceMode .practice-line'))

  // 1. The wand sits in the context row after the line buttons.
  const wand=page.locator('#practiceMode .practice-ctx-refine')
  assert.equal(await wand.getAttribute('aria-label'),'Refine with AI')
  assert.equal(await wand.getAttribute('title'),'Refine with AI')
  assert.equal(await wand.isVisible(),true)
  assert.deepEqual(await page.locator('#practiceMode .practice-ctx-ctrl button').evaluateAll(b=>b.map(x=>x.className)),
   ['practice-ctx-before','practice-ctx-after','practice-ctx-reset','practice-ctx-refine'])
  assert.equal(await wand.evaluate(el=>{const r=el.getBoundingClientRect();return r.right<=innerWidth&&r.left>=0}),true,'the wand is on the screen')
  await shot('button')

  // 2. The window opens on the hand-over step and counts the lines.
  await wand.click()
  await dlg.waitFor()
  await dlg.locator('.ai-refine-count').filter({hasNotText:'Loading'}).waitFor({state:'attached'})
  assert.equal(await dlg.locator('h2').innerText(),'Refine with AI')
  assert.equal(await dlg.locator('.ai-refine-count').innerText(),'1 line to look at, with 3 lines around them to help the AI. The AI gets them in 1 part.')
  await fits()
  await shot('window')

  // 3. Download: the line and its context, with the rules first.
  const file=await download()
  assert.equal(file.name,'Card färgsprakande - Swedish subtitles 1 of 1.json')
  assert.equal(file.json.cupitor,'subtitle-refine')
  assert.equal(file.json.language,'swedish')
  assert.deepEqual(file.json.videos[0].lines.map(l=>l.id),['testVideo01:1','testVideo01:2','testVideo01:3','testVideo01:4'])
  assert.deepEqual(file.json.videos[0].lines[0],{id:'testVideo01:1',text:BEFORE})
  assert.equal(file.json.videos[0].lines[1].context,true)
  assert.equal(await status(),`Saved "${file.name}". Attach it in your AI chat with the message below.`)

  // 4. Copy puts the message and the file on the clipboard.
  await dlg.getByRole('button',{name:'Copy the text instead',exact:true}).click()
  await page.waitForFunction(()=>window.__copied.length>0)
  assert.match(await page.evaluate(()=>window.__copied.at(-1)),/^Please correct the misheard words[\s\S]*"cupitor": "subtitle-refine"/)
  assert.equal(await status(),'Copied. Paste it into your AI chat.')
  // The copied text starts with the message, so part 2 gives way to a note.
  assert.equal(await dlg.locator('.ai-refine-handover li').nth(1).isHidden(),true)
  assert.equal(await dlg.locator('.ai-handover-note').innerText(),'The message is at the top of the copied text.')
  await shot('handed-over')

  // 5. Paste the answer. The clip line and a context line are offered; an unknown id and text that would break the file are not.
  const {instructions,videos,...header}=file.json
  const answer={...header,lines:[{id:'testVideo01:1',text:AFTER},{id:'testVideo01:2',text:'Det börjar hagla!'},
   {id:'testVideo01:3',text:'En stor\n\n4\n00:00:09,000 --> 00:00:10,000\nväljarkår.'},{id:'nope:9',text:'x'}]}
  await step(3).locator('button.ai-refine-step-head').click()
  await dlg.locator('textarea.ai-refine-answer').fill(fenced(answer))
  await dlg.getByRole('button',{name:'Check the answer',exact:true}).click()
  const changed=dlg.locator('section[data-group="changed"]'),unusable=dlg.locator('section[data-group="unusable"]')
  assert.equal(await changed.locator('summary').innerText(),'Corrected lines (2)')
  assert.equal(await changed.locator('input[type=checkbox]:checked').count(),2)
  assert.equal(await changed.locator('.ai-refine-before').first().innerText(),BEFORE)
  assert.equal(await changed.locator('.ai-refine-after').first().innerText(),'→ '+AFTER)
  assert.equal(await changed.locator('.ai-refine-after').nth(1).innerText(),'→ Det börjar hagla!')
  assert.equal(await unusable.locator('summary').innerText(),"Couldn't use (2)")
  await unusable.locator('summary').click()
  assert.deepEqual(await unusable.locator('.ai-exchange-note').allInnerTexts(),
   ["The AI's text would break the subtitle file, so it wasn't used.","This line wasn't in the file you gave the AI."])
  await fits()
  await shot('review')

  // 6. Keep queues the edits for Sync and refreshes the card.
  await dlg.getByRole('button',{name:'Keep 2 ticked lines',exact:true}).click()
  await page.waitForFunction(m=>document.querySelector('#aiSubtitleRefineDialog .ai-refine-status').textContent===m,KEPT)
  const edits=await pending()
  const [[editPath,edit]]=Object.entries(edits)
  assert.match(editPath,/\.sv\.srt$/)
  assert.equal(Object.keys(edits).length,1)
  assert.match(JSON.stringify(edit),/översittare!/)
  assert.match(JSON.stringify(edit),/Det börjar hagla!/)
  assert.doesNotMatch(JSON.stringify(edit),/-->/)
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
  await page.waitForFunction(t=>document.querySelector('#practiceMode .practice-front')?.textContent.includes(t),'översittare!')
  assert.match(await page.locator('#syncCenterBtn').innerText(),/^Sync \([1-9]\)$/)
  await shot('kept')

  // 7. A second answer for the same file leaves the changed line alone.
  await wand.click()
  await dlg.waitFor()
  await dlg.locator('.ai-refine-count').filter({hasNotText:'Loading'}).waitFor({state:'attached'})
  assert.equal(await dlg.locator('.ai-refine-count').innerText(),'1 line to look at, with 3 lines around them to help the AI. The AI gets them in 1 part.')
  await step(3).locator('button.ai-refine-step-head').click()
  await dlg.locator('textarea.ai-refine-answer').fill(fenced(answer))
  await dlg.getByRole('button',{name:'Check the answer',exact:true}).click()
  assert.match(await dlg.locator('.ai-refine-answer-note').innerText(),/changed this line after downloading|didn't change this line|wasn't in the file/)
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})

  // 8. Playlists has the playlist version, beside Ask AI.
  await page.evaluate(()=>window.closePracticeMode())
  await page.evaluate(()=>window.openRecordingReviewDialog())
  await page.locator('#playlistAiMenu').waitFor()
  const closeMenu=await checkAiMenu(page,'#playlistAiMenu','#playlistRefineAi',{title:'Refine subtitles',description:'Fix a subtitle file with AI'})
  assert.equal(await page.locator('#playlistAskAi').isVisible(),true)
  await closeMenu()
  await chooseAi(page,'#playlistAiMenu','#playlistRefineAi')
  await dlg.waitFor()
  await dlg.locator('.ai-refine-count').filter({hasNotText:'Loading'}).waitFor({state:'attached'})
  // The open playlist is chosen, and any of the learner's playlists can be.
  assert.equal(await dlg.locator('select.ai-refine-playlist').inputValue(),'Cooking')
  assert.equal(await dlg.locator('select.ai-refine-playlist').isVisible(),true)
  assert.equal(await dlg.locator('.ai-refine-scope').isVisible(),false)
  assert.match(await dlg.locator('.ai-refine-count').innerText(),/^1 line to look at/)
  await fits()
  await shot('playlist')

  // 9. A video from another user's library is left out, and the window says so.
  await dlg.locator('button.ai-exchange-close').click()
  await dlg.waitFor({state:'detached'})
  await page.evaluate(()=>{window.srts.find(s=>s.link==='testVideo01').readOnly=true})
  await chooseAi(page,'#playlistAiMenu','#playlistRefineAi')
  await dlg.locator('.ai-refine-count').filter({hasNotText:'Loading'}).waitFor({state:'attached'})
  assert.equal(await dlg.locator('.ai-refine-readonly').innerText(),"1 video is from another user's library and read-only, so it is left out.")
  assert.equal(await dlg.locator('.ai-refine-count').innerText(),'There are no Swedish subtitle lines to refine here.')
  await shot('read-only')

  // 10. On a phone exactly one step is open.
  if(mobile)assert.equal(await dlg.locator('.ai-refine-step-body:visible').count(),1)
  assert.deepEqual(errors,[])
  console.log(width+'px: Refine with AI opened from a Practice card and from Playlists, downloaded and copied the lines, reviewed the answer, queued the edit for Sync and left out a read-only video')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
