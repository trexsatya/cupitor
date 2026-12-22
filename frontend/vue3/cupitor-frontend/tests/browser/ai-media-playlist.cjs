// Make a playlist from media with AI, in a real browser at desktop and phone
// widths: the four steps (media, copy prompt, paste reply, preview and
// import), the media-menu entry that uses the subtitles already loaded, a
// draft that survives a reload, a reply with one bad card, the preview with
// untick and a clip that plays, the folder of three playlists, Practise, a
// second import that replaces the first, and a Spotify episode.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,chooseAi,checkAiMenu,clickSearchTool}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
const VIDEO='https://www.youtube.com/watch?v=testVideo01'
const SPOTIFY='https://open.spotify.com/episode/317TI86OHwkAxLtwi1VnXN'
const lines=['Welcome to this talk about sleep.','Most adults need seven to nine hours.','Deep sleep clears waste from the brain.','REM sleep builds long-term memory.','Dreams are most vivid in REM sleep.']
const time=s=>`00:00:${String(s).padStart(2,'0')},000`
const SRT=lines.map((text,i)=>`${i+1}\n${time(5+i*8)} --> ${time(12+i*8)}\n${text}\n`).join('\n')
// A long episode: too much for one message, so the prompt comes in two parts.
const LONG_SRT=Array.from({length:1200},(_,i)=>{const t=n=>{const h=Math.floor(n/3600),m=Math.floor(n%3600/60),sec=n%60;return[h,m,sec].map(x=>String(x).padStart(2,'0')).join(':')+',000'}
 return `${i+1}\n${t(i*10)} --> ${t(i*10+9)}\nLine ${i+1}: the speaker explains point number ${i+1} in some detail here.\n`}).join('\n')
const partReply=(question,start,end)=>reply({practical:[{kind:'qa',question,answer:'An answer.',start,end}]})
// A short silent WAV (8 kHz, 16 bit, mono), served as a media file on the web with range requests.
function wavBytes(seconds){const bytes=8000*2*seconds,wav=Buffer.alloc(44+bytes)
 wav.write('RIFF');wav.writeUInt32LE(36+bytes,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
 wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(bytes,40);return wav}
const WAV=wavBytes(10)
const FILE_URL='https://media.example/talk.wav'
const FILE_SRT='1\n00:00:01,000 --> 00:00:04,000\nFirst line of the talk.\n\n2\n00:00:05,000 --> 00:00:09,000\nSecond line of the talk.\n'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'
const EXTRA=fenced({cupitor:'media-playlist',version:2,language:'swedish',mediaLanguages:['swedish'],cardLanguages:['english'],title:'Sleep',levels:{practical:[{kind:'qa',question:'New one?',answer:'Yes.',start:5,end:8},
 {kind:'point',title:'Welcome',point:'A talk about sleep.',start:5,end:12},{kind:'qa',question:'How much sleep do adults need?',answer:'Seven to nine hours.',start:13,end:20}]}})
const reply=(levels,extra={})=>fenced({cupitor:'media-playlist',version:2,language:'swedish',mediaLanguages:['swedish'],cardLanguages:['english'],title:'Sleep',levels,...extra})
const LIB_SRT=[1,3,5,7,9].map((s,i)=>`${i+1}\n00:00:0${s},000 --> 00:00:${String(s+2).padStart(2,'0')},000\nLine ${i+1}.\n`).join('\n')
const FILE_REPLY=reply({practical:[{kind:'qa',question:'What is first?',answer:'The first line.',start:2,end:4}],concepts:[{kind:'point',title:'Second',point:'The second line.',start:5,end:8}]})
const GOOD=reply({
 practical:[{kind:'point',title:'Welcome',point:'A talk about sleep.',start:5,end:12},
  {kind:'qa',question:'How much sleep do adults need?',answer:'Seven to nine hours.',start:13,end:20},
  {kind:'qa',question:'Where is this said?',answer:'Nowhere.',start:500,end:510}],
 concepts:[{kind:'qa',question:'What does deep sleep do?',answer:'It clears waste from the brain.',start:21,end:30}],
 deep:[{kind:'point',title:'REM',point:'REM sleep builds long-term memory.',start:31,end:40}]})
// The library fixture's subtitles for testVideo01: five lines between 1 and 11 seconds.
const LIBRARY_REPLY=reply({practical:[{kind:'qa',question:'Q one?',answer:'A one.',start:3,end:7}],concepts:[{kind:'point',title:'Two',point:'Point two.',start:7,end:11}]})

async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
 const errors=[],confirms=[],alerts=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>{if(d.type()==='beforeunload'){d.accept();return}if(d.type()==='confirm')confirms.push(d.message());else alerts.push(d.message());d.accept()})
 await page.route('**/*',serveFixtures)
 // A media file on the web, with range requests so the browser can seek in it.
 await page.route('https://media.example/**',route=>{
  const url=route.request().url()
  if(!url.endsWith('/talk.wav'))return route.fulfill({status:404,body:''})
  const range=/bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'')
  if(!range)return route.fulfill({status:200,headers:{'Content-Type':'audio/wav','Accept-Ranges':'bytes'},body:WAV})
  const from=Number(range[1]),to=range[2]?Number(range[2]):WAV.length-1
  return route.fulfill({status:206,headers:{'Content-Type':'audio/wav','Accept-Ranges':'bytes','Content-Range':`bytes ${from}-${to}/${WAV.length}`},body:WAV.subarray(from,to+1)})
 })
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const amp=page.locator('#mediaPlaylistDialog')
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`ai-media-playlist-${name}-${width}.png`)})}
 const step=async()=>Number(await amp.locator('.amp-step[data-state="current"]').getAttribute('data-step'))
 const visiblePanels=()=>amp.locator('.amp-panel:not([hidden])').evaluateAll(list=>list.map(el=>el.dataset.step))
 const fits=async()=>{const g=await amp.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));assert(g.scroll<=g.width+1,JSON.stringify(g))}
 const prepare=async()=>{
  await page.waitForFunction(()=>window._vocabularyReadyPromise&&window._subtitlesReadyPromise)
  await page.evaluate(async()=>{
   await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])
   window._recordings={Basics:{items:{},folder:''}}
   window.selectRecording('Basics')
   // The fake YouTube player records where a clip is played from.
   const s=window.__yt={id:'boot',time:0,state:2,events:[],muted:false}
   const clock=(read,state)=>{let key,at;return()=>{const t=read(),k=t+':'+state();if(k!==key){key=k;at=Date.now()}return t+(state()===1?(Date.now()-at)/20000:0)}}
   window.ytPlayer={getIframe:()=>document.getElementById('youtubePlayer'),getVideoData:()=>({video_id:s.id}),
    getVideoUrl:()=>'https://youtube.com/watch?v='+s.id,getPlayerState:()=>s.state,getCurrentTime:clock(()=>s.time,()=>s.state),
    getDuration:()=>2000,getPlaybackRate:()=>1,setPlaybackRate:()=>{},getAvailablePlaybackRates:()=>[1],addEventListener:()=>{},
    mute:()=>{s.muted=true},unMute:()=>{s.muted=false},isMuted:()=>s.muted,
    loadVideoById:v=>{s.id=v.videoId;s.time=v.startSeconds||0;s.state=1},seekTo:v=>{s.time=v},playVideo:()=>{s.state=1},
    pauseVideo:()=>{s.state=2},cueVideoById:v=>{s.id=v.videoId;s.time=v.startSeconds||0;s.state=5}}
   window.ytPlayerReady=true
  })
 }
 const openFromPlaylists=async()=>{
  await page.evaluate(()=>window.openRecordingReviewDialog())
  if(!await page.locator('#playlistBrowserPanel').evaluate(el=>el.open))await page.locator('#playlistBrowserPanel > summary').click()
  await chooseAi(page,'#playlistAiMenu','#playlistAskMedia')
  await amp.waitFor()
 }
 // What this device keeps of drafts: the ids and the characters of every key that belongs to this tool.
 const drafts=()=>page.evaluate(()=>{const keys=Object.keys(localStorage).filter(k=>k.includes('aiMediaPlaylist'));return{keys:keys.length,chars:keys.reduce((n,k)=>n+localStorage[k].length,0),ids:keys.flatMap(k=>{try{return JSON.parse(localStorage[k]).drafts.map(d=>d.id)}catch(_){return[]}})}})
 // The Playlists button continues the last draft: scenarios that start fresh forget the drafts first.
 const forgetDrafts=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('aiMediaPlaylist')).forEach(k=>localStorage.removeItem(k)))
 const pasteReply=async text=>{await amp.locator('textarea.amp-reply').fill(text)}
 const toStep=async n=>{while(await step()<n)await amp.locator('button.amp-next').click()}
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await prepare()

  // 1. The button sits beside Ask AI in Playlists; step 1 starts empty and only its controls are usable.
  await page.evaluate(()=>window.openRecordingReviewDialog())
  if(!await page.locator('#playlistBrowserPanel').evaluate(el=>el.open))await page.locator('#playlistBrowserPanel > summary').click()
  const closeMenu=await checkAiMenu(page,'#playlistAiMenu','#playlistAskMedia',{title:'Playlist from a video or audio',description:'Cards at three levels from its subtitles'})
  await shot('0-ai-menu')
  await closeMenu()
  await chooseAi(page,'#playlistAiMenu','#playlistAskMedia')
  assert.equal(await amp.locator('h2').innerText(),'Make a playlist from media with AI')
  assert.deepEqual(await amp.locator('.amp-step-t').allInnerTexts(),['Media','Copy prompt','Paste reply','Preview & import'])
  assert.equal(await step(),1)
  assert.deepEqual(await visiblePanels(),['1'])
  assert.equal(await amp.locator('button.amp-next').isDisabled(),true)
  assert.equal(await amp.locator('button.amp-back').isHidden(),true)
  await shot('1-media-empty')

  // 2. The link is checked and its kind shown; subtitles come from a file.
  await amp.locator('input.amp-url').fill('sleep')
  assert.match(await amp.locator('.amp-kind').innerText(),/Use a link that starts with https/)
  await amp.locator('input.amp-url').fill('')
  await amp.locator('input.amp-url').pressSequentially(VIDEO)
  assert.match(await amp.locator('.amp-kind').innerText(),/^YouTube video/)
  assert.deepEqual(await drafts(),{keys:0,chars:0,ids:[]},'typing a link letter by letter keeps nothing')
  await amp.locator('input.amp-file').setInputFiles({name:'Sleep talk.srt',mimeType:'text/plain',buffer:Buffer.from(SRT)})
  await page.waitForFunction(()=>/5 lines/.test(document.querySelector('#mediaPlaylistDialog .amp-cues-info').textContent))
  assert.equal(await amp.locator('input.amp-title').getAttribute('placeholder'),'Sleep talk')
  assert.deepEqual((await drafts()).ids,[VIDEO],'one draft once the subtitles are chosen')
  assert.equal(await amp.locator('button.amp-next').isDisabled(),false)
  await fits()
  await shot('1-media-filled')

  // 3. Step 2: the prompt has everything; copying (blocked here) selects it.
  await amp.locator('button.amp-next').click()
  assert.equal(await step(),2)
  assert.deepEqual(await visiblePanels(),['2'])
  const prompt=await amp.locator('textarea.amp-prompt').inputValue()
  for(const text of ['I\'m learning Swedish','Talk to me in English.','Write the cards in the language or languages I choose.',VIDEO,'Practical: useful things I can remember without any technical detail',
   'Related concepts:','Deep dive: goes deep','A question card ("qa")','A key-point card ("point")','"cupitor":"media-playlist","version":2,"language":"swedish"',
   '3 to 6 Practical cards','[5-12] Welcome to this talk about sleep.','[37-44] Dreams are most vivid in REM sleep.'])assert(prompt.includes(text),text)
  assert.equal(await amp.locator('button.amp-copy').isVisible(),true)
  await amp.locator('button.amp-copy').click()
  assert.equal(await amp.locator('.amp-status').innerText(),'Your browser blocked copying. The prompt is selected: copy it.')
  assert.equal(await amp.locator('textarea.amp-prompt').evaluate(el=>el.selectionEnd-el.selectionStart),prompt.length)
  await amp.locator('button.amp-next').click()
  await amp.locator('button.amp-back').click()
  assert.equal(await amp.locator('textarea.amp-prompt').evaluate(el=>el.scrollTop),0,'the prompt box starts at the start of the prompt')
  assert.equal(await amp.locator('button.amp-share').isVisible(),await page.evaluate(()=>typeof navigator.share==='function'))
  assert.deepEqual(await amp.locator('a.amp-site').evaluateAll(list=>list.map(a=>[a.textContent,a.target,a.rel])),
   [['ChatGPT','_blank','noopener noreferrer'],['Claude','_blank','noopener noreferrer'],['Gemini','_blank','noopener noreferrer']])
  const [download]=await Promise.all([page.waitForEvent('download'),amp.locator('button.amp-download').click()])
  assert.equal(download.suggestedFilename(),'media - prompt.txt')
  assert.equal(fs.readFileSync(await download.path(),'utf8'),prompt)
  await fits()
  await shot('2-copy-prompt')

  // 4. Step 3: a reply that is not JSON is refused and nothing before it is lost.
  await amp.locator('button.amp-next').click()
  assert.equal(await step(),3)
  assert.deepEqual(await visiblePanels(),['3'])
  assert.equal(await amp.locator('button.amp-next').isDisabled(),true)
  await pasteReply('Sorry, I cannot do that.')
  await amp.locator('button.amp-check').click()
  assert.equal(await amp.locator('.amp-status').innerText(),"The reply isn't valid JSON — paste it again.")
  assert.equal(await amp.locator('button.amp-next').isDisabled(),true)
  await amp.locator('button.amp-back').click()
  assert.equal(await step(),2)
  assert.equal(await amp.locator('textarea.amp-prompt').inputValue(),prompt)
  await amp.locator('button.amp-next').click()
  await pasteReply(GOOD)

  // 5. Leaving and coming back, even after a reload, continues at step 3 with the reply.
  await page.evaluate(()=>window.cupitorUserData.flush())
  await page.reload({waitUntil:'networkidle'})
  await prepare()
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  assert.equal(await step(),3)
  assert.equal(await amp.locator('input.amp-url').inputValue(),VIDEO)
  assert.equal(await amp.locator('textarea.amp-reply').inputValue(),GOOD)
  assert.equal(await amp.locator('.amp-status').innerText(),'Welcome back. Continuing at step 3: Paste reply.')
  await shot('3-paste-reply')
  await amp.locator('button.amp-check').click()
  assert.equal(await amp.locator('.amp-status').innerText(),'The reply is usable: 4 cards.')
  await amp.locator('button.amp-next').click()

  // 6. Step 4: cards by level with counts, the bad card named, untick, and a clip that plays.
  assert.equal(await step(),4)
  assert.deepEqual(await visiblePanels(),['4'])
  assert.deepEqual(await amp.locator('.amp-level-head strong').allInnerTexts(),['1 Practical','2 Concepts','3 Deep dive'])
  assert.deepEqual(await amp.locator('.amp-level-count').allInnerTexts(),['2 of 2','1 of 1','1 of 1'])
  assert.deepEqual(await amp.locator('.amp-problem').allInnerTexts(),['1 card skipped: time outside the media'])
  assert.deepEqual(await amp.locator('.amp-level[data-level="practical"] .amp-card-time').allInnerTexts(),['0:05–0:12','0:13–0:20'])
  assert.equal(await amp.locator('.amp-level[data-level="practical"] .amp-card[data-kind="qa"] .amp-card-back').innerText(),'Seven to nine hours.')
  assert.equal(await amp.locator('button.amp-import').innerText(),'Create playlists (4 cards)')
  await amp.locator('.amp-level[data-level="practical"] .amp-card-check').first().uncheck()
  assert.equal(await amp.locator('button.amp-import').innerText(),'Create playlists (3 cards)')
  assert.equal(await amp.locator('.amp-level[data-level="practical"] .amp-level-count').innerText(),'1 of 2')
  assert.equal(await amp.locator('.amp-level[data-level="practical"] .amp-level-check').evaluate(el=>el.indeterminate),true)
  await fits()
  await shot('4-preview')
  await amp.locator('.amp-level[data-level="practical"] .amp-play').nth(1).click()
  await amp.waitFor({state:'detached'})
  await page.waitForFunction(()=>window.__yt.id==='testVideo01'&&window.__yt.time===13&&window.__yt.state===1)
  await page.evaluate(()=>window.stopPlayingRecording())

  // 7. Playing the clip leaves the draft: the preview comes back with the untick kept.
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  assert.equal(await step(),4)
  assert.equal(await amp.locator('button.amp-import').innerText(),'Create playlists (3 cards)')
  assert.equal(await amp.locator('.amp-level[data-level="practical"] .amp-card-check').first().isChecked(),false)
  // Pasting the reply again with another card first keeps the same cards unticked.
  await amp.locator('button.amp-back').click()
  await pasteReply(EXTRA)
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  const practical=amp.locator('.amp-level[data-level="practical"] .amp-card')
  assert.deepEqual(await practical.evaluateAll(list=>list.map(li=>[li.querySelector('.amp-card-front').textContent,li.querySelector('.amp-card-check').checked])),
   [['New one?',true],['Welcome',false],['How much sleep do adults need?',true]])
  await amp.locator('button.amp-back').click()
  await pasteReply(GOOD)
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  assert.equal(await amp.locator('button.amp-import').innerText(),'Create playlists (3 cards)')

  // 8. Import: one folder named after the media, three playlists, cards that link the clip.
  await amp.locator('button.amp-import').click()
  assert.equal(await amp.locator('.amp-summary').innerText(),
   'Created the folder "Sleep" with 1 Practical (1 card), 2 Concepts (1 card), 3 Deep dive (1 card). 1 card was skipped. Press Sync to save them to GitHub.')
  assert.deepEqual(await page.evaluate(()=>Object.entries(window._recordings).filter(([,p])=>p.folder==='Sleep').map(([n,p])=>[n,p.items.Manual.Card.length]).sort()),
   [['Sleep - 1 Practical',1],['Sleep - 2 Concepts',1],['Sleep - 3 Deep dive',1]])
  const card=await page.evaluate(()=>window._recordings['Sleep - 1 Practical'].items.Manual.Card[0])
  assert.deepEqual({...card,id:'x'},{manual:true,id:'x',source:'How much sleep do adults need?',target:'Seven to nine hours.',enabled:true,
   mediaUrl:VIDEO,mediaKind:'youtube',mediaVideoId:'testVideo01',startTimestamp:13,endTimestamp:20,playlistOrder:0,sourceTtsLocale:'en-US',targetTtsLocale:'en-US',clipLines:[{start:13,end:20,text:'Most adults need seven to nine hours.'}],clipLinesLanguage:'sv-SE'})
  assert.deepEqual(await drafts(),{keys:0,chars:0,ids:[]},'the draft is cleared after import')
  assert.equal(await amp.locator('.amp-step[data-state="done"]').count(),4)
  await fits()
  await shot('5-imported')
  await amp.locator('button.amp-open-folder').click()
  await amp.waitFor({state:'detached'})
  await page.locator('#recordingReviewDialog').waitFor()
  assert.equal(await page.locator('.pl-playlist-row[data-playlist="Sleep - 1 Practical"]').count(),1)
  assert.equal(await page.locator('.pl-playlist-row').count(),3)
  await shot('6-folder')

  // 9. After an import there is no draft to continue.
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  assert.equal(await step(),1)
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  // 10. The library video's subtitles, typed in as an SRT, for the replace case that follows.
  await forgetDrafts()
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  await amp.locator('input.amp-url').fill(VIDEO)
  await amp.locator('textarea.amp-srt').fill(LIB_SRT)
  await amp.locator('button.amp-use-pasted').click()
  await amp.locator('input.amp-title').fill('HARRY POTTER och FÅNGEN FRÅN AZKABAN')

  // 11. The same title again replaces the earlier playlists, after a confirm.
  await toStep(3)
  await pasteReply(LIBRARY_REPLY)
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  assert.equal(await step(),4)
  // A playlist that has this name but was not made from this media is never replaced.
  await page.evaluate(()=>{window._recordings['Mine - 1 Practical']={items:{Manual:{Card:[{manual:true,id:'u',source:'keep me',target:''}]}},folder:'Mine'}})
  await amp.locator('input.amp-folder').fill('Mine')
  assert.match(await amp.locator('.amp-replace').innerText(),/^A playlist called "Mine - 1 Practical" is already in the app and was not made from this media\./)
  assert.equal(await amp.locator('button.amp-import').isDisabled(),true)
  assert.equal(await page.evaluate(()=>window._recordings['Mine - 1 Practical'].items.Manual.Card[0].source),'keep me')
  await amp.locator('input.amp-folder').fill('Sleep')
  assert.match(await amp.locator('.amp-replace').innerText(),/3 playlists from an earlier import of this media are already here/)
  assert.equal(await amp.locator('button.amp-import').innerText(),'Replace and create playlists (2 cards)')
  await amp.locator('button.amp-import').click()
  assert.match(confirms.at(-1),/^Replace "Sleep - 1 Practical", "Sleep - 2 Concepts", "Sleep - 3 Deep dive"\?/)
  assert.match(await amp.locator('.amp-summary').innerText(),/^Created the folder "Sleep" with 1 Practical \(1 card\), 2 Concepts \(1 card\)\./)
  assert.deepEqual(await page.evaluate(()=>Object.keys(window._recordings).filter(n=>n.startsWith('Sleep')).sort()),['Sleep - 1 Practical','Sleep - 2 Concepts'])
  assert.equal(await page.evaluate(()=>window._recordings['Sleep - 1 Practical'].items.Manual.Card[0].source),'Q one?')
  assert.equal(await page.evaluate(()=>window._recordings['Mine - 1 Practical'].items.Manual.Card[0].source),'keep me')

  // 12. Practise 1 Practical opens Practice with that playlist.
  await amp.locator('button.amp-practise').click()
  await amp.waitFor({state:'detached'})
  await page.waitForFunction(()=>window._practiceActive&&window._recording.currentName==='Sleep - 1 Practical')
  assert.deepEqual(await page.evaluate(()=>window._practiceCards.map(c=>c.source)),['Q one?'])
  await page.evaluate(()=>window.closePracticeMode?.())

  // 13. A Spotify episode: subtitles pasted, cards carry the episode and its clip ranges.
  await page.evaluate(()=>{document.getElementById('practiceOverlay')?.remove?.()})
  await page.reload({waitUntil:'networkidle'})
  await prepare()
  await forgetDrafts()
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  await amp.locator('input.amp-url').fill(SPOTIFY+'?si=abc')
  assert.match(await amp.locator('.amp-kind').innerText(),/^Spotify episode/)
  await amp.locator('textarea.amp-srt').fill(SRT)
  await amp.locator('button.amp-use-pasted').click()
  assert.match(await amp.locator('.amp-cues-info').innerText(),/^Pasted SRT: 5 lines, 0:44 long\./)
  await amp.locator('input.amp-title').fill('Podcast on sleep')
  await toStep(3)
  await pasteReply(GOOD)
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  await amp.locator('button.amp-import').click()
  await amp.locator('.amp-summary').waitFor()
  const spotify=await page.evaluate(()=>window._recordings['Podcast on sleep - 2 Concepts'].items.Manual.Card[0])
  assert.deepEqual({...spotify,id:'x',playlistOrder:0},{manual:true,id:'x',source:'What does deep sleep do?',target:'It clears waste from the brain.',enabled:true,
   mediaUrl:SPOTIFY,mediaKind:'spotify',spotifyClipRanges:[{url:SPOTIFY,start:21,end:30}],playlistOrder:0,sourceTtsLocale:'en-US',targetTtsLocale:'en-US',clipLines:[{start:21,end:28,text:'Deep sleep clears waste from the brain.'},{start:29,end:36,text:'REM sleep builds long-term memory.'}],clipLinesLanguage:'sv-SE'})
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  // 14. Start over clears the draft.
  await forgetDrafts()
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  await amp.locator('input.amp-url').fill(VIDEO)
  await amp.locator('textarea.amp-srt').fill(SRT)
  await amp.locator('button.amp-use-pasted').click()
  await toStep(3)
  await pasteReply('draft text')
  await amp.locator('button.amp-restart').click()
  assert.match(confirms.at(-1),/^Start over\?/)
  assert.equal(await step(),1)
  assert.equal(await amp.locator('input.amp-url').inputValue(),'')
  assert.deepEqual((await drafts()).ids.filter(id=>id===VIDEO),[])
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  await forgetDrafts()
  // 15. Subtitles too long for one message are sent in parts: each reply is pasted on its own, a part is ticked once its reply is usable, and the replies are merged.
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  await amp.locator('input.amp-url').fill('https://example.org/talks/long-episode')
  await page.waitForFunction(()=>document.querySelector('#mediaPlaylistDialog .amp-kind').textContent==='Web page — opens in a browser tab')
  await amp.locator('textarea.amp-srt').evaluate((el,text)=>{el.value=text},LONG_SRT)
  await amp.locator('button.amp-use-pasted').click()
  assert.match(await amp.locator('.amp-cues-info').innerText(),/1200 lines, 3:19:59 long\. Too long for one message: the prompt is sent in 2 parts\./)
  await amp.locator('button.amp-next').click()
  assert.deepEqual(await amp.locator('.amp-panel[data-step="2"] .amp-part').allInnerTexts(),['Part 1 of 2','Part 2 of 2'])
  assert.match(await amp.locator('.amp-prompt').inputValue(),/part 1 of 2, from 0:00–/)
  await amp.locator('button.amp-next').click()
  await pasteReply(partReply('First part?',10,19))
  await amp.locator('button.amp-check').click()
  assert.equal(await amp.locator('button.amp-next').innerText(),'Next part')
  await amp.locator('button.amp-next').click()
  assert.equal(await step(),2)
  assert.deepEqual(await amp.locator('.amp-panel[data-step="2"] .amp-part').allInnerTexts(),['✓ Part 1 of 2','Part 2 of 2'])
  assert.match(await amp.locator('.amp-prompt').inputValue(),/part 2 of 2, from /)
  await amp.locator('button.amp-next').click()
  await pasteReply('not json')
  await amp.locator('button.amp-check').click()
  assert.equal(await amp.locator('.amp-status').innerText(),"Reply part 2 isn't valid JSON — paste it again.")
  await pasteReply(partReply('Second part?',11000,11009))
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  assert.equal(await step(),4)
  assert.deepEqual(await amp.locator('.amp-level[data-level="practical"] .amp-card-front').allInnerTexts(),['First part?','Second part?'])
  await amp.locator('input.amp-folder').fill('Long episode')
  await amp.locator('button.amp-import').click()
  assert.deepEqual(await page.evaluate(()=>window._recordings['Long episode - 1 Practical'].items.Manual.Card.map(c=>[c.mediaKind,c.mediaUrl,c.startTimestamp])),
   [['link','https://example.org/talks/long-episode',10],['link','https://example.org/talks/long-episode',11000]])
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  // 16. A link to an audio file plays inside Cupitor: the kind is shown, the cards play as clips in the Player and in Practice.
  await forgetDrafts()
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  await amp.locator('input.amp-url').fill(FILE_URL)
  assert.equal(await amp.locator('.amp-kind').innerText(),'Audio file — plays inside Cupitor')
  await amp.locator('textarea.amp-srt').fill(FILE_SRT)
  await amp.locator('button.amp-use-pasted').click()
  await amp.locator('input.amp-title').fill('Wav talk')
  await shot('8-audio-file-step1')
  await toStep(3)
  await pasteReply(FILE_REPLY)
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  // ▶ in the preview plays the clip too.
  await amp.locator('.amp-level[data-level="practical"] .amp-play').click()
  await amp.waitFor({state:'detached'})
  await page.waitForFunction(()=>{const a=window._recPlayManualAudio;return a&&a.src==='https://media.example/talk.wav'&&!a.paused&&a.currentTime>=1.9})
  await shot('9-file-player')
  await page.waitForFunction(()=>window._recPlayManualAudio.paused)
  await page.evaluate(()=>window.stopPlayingRecording())
  await page.evaluate(()=>window.openAskAi('media-playlist'))
  await amp.waitFor()
  assert.equal(await step(),4)
  await amp.locator('button.amp-import').click()
  await amp.locator('.amp-summary').waitFor()
  assert.deepEqual(await page.evaluate(()=>window._recordings['Wav talk - 1 Practical'].items.Manual.Card.map(c=>({k:c.mediaKind,t:c.mediaFileType,u:c.mediaUrl,s:c.startTimestamp,e:c.endTimestamp}))),
   [{k:'file',t:'audio',u:FILE_URL,s:2,e:4}])
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})
  // Player: the clip starts at its start time and stops at its end.
  await page.evaluate(()=>{
   window.__times=[];clearInterval(window.__timer)
   window.__timer=setInterval(()=>{const a=window._recPlayManualAudio;if(a&&!a.paused)window.__times.push(a.currentTime)},30)
   window.selectRecording('Wav talk - 1 Practical');window.playRecording({shuffle:false,gapSeconds:0})
  })
  await page.waitForFunction(()=>window.__times.length>3)
  await page.waitForFunction(()=>window._recPlayManualAudio.paused)
  const played=await page.evaluate(()=>({first:window.__times[0],last:Math.max(...window.__times)}))
  assert(played.first>=1.9&&played.first<2.6,'the Player clip starts at 2 s: '+played.first)
  assert(played.last>=3.7&&played.last<=4.5,'the Player clip stops at 4 s: '+played.last)
  await page.evaluate(()=>{clearInterval(window.__timer);window.stopPlayingRecording()})
  // Practice: the same clip in its own audio bar.
  await page.evaluate(()=>{window.selectRecording('Wav talk - 1 Practical');window.openPracticeMode()})
  await page.locator('#practiceMode .practice-play').waitFor()
  await page.evaluate(()=>{
   window.__times=[];clearInterval(window.__timer)
   window.__timer=setInterval(()=>{const a=document.querySelector('#practiceAudio .rec-pa-clip');if(a&&!a.paused)window.__times.push(a.currentTime)},30)
  })
  await page.locator('#practiceMode .practice-play').click()
  await page.waitForFunction(()=>window.__times.length>3)
  await page.waitForFunction(()=>document.querySelector('#practiceAudio .rec-pa-clip').paused)
  const practised=await page.evaluate(()=>({first:window.__times[0],last:Math.max(...window.__times),src:document.querySelector('#practiceAudio .rec-pa-clip').src}))
  assert.equal(practised.src,FILE_URL)
  assert(practised.first>=1.9&&practised.first<2.6,'the Practice clip starts at 2 s: '+practised.first)
  assert(practised.last>=3.7&&practised.last<=4.5,'the Practice clip stops at 4 s: '+practised.last)
  await page.evaluate(()=>{clearInterval(window.__timer);window.closePracticeMode()})
  // A file that cannot be loaded gives a clear message and is skipped, as other unavailable media are.
  await page.evaluate(()=>{
   const card=(id,url,order)=>({manual:true,id,source:id,target:'',enabled:true,mediaUrl:url,mediaKind:'file',mediaFileType:'audio',startTimestamp:1,endTimestamp:3,playlistOrder:order})
   window._recordings.Gone={items:{Manual:{Card:[card('gone-a','https://media.example/missing.wav',0),card('gone-b',"https://media.example/talk.wav",1)]}}}
   window.__toasts=[];new MutationObserver(()=>{const t=document.getElementById('recPlayNavToast');if(t&&t.textContent&&!window.__toasts.includes(t.textContent))window.__toasts.push(t.textContent)}).observe(document.body,{subtree:true,childList:true,characterData:true})
   window.selectRecording('Gone');window.playRecording({shuffle:false,gapSeconds:0})
  })
  await page.waitForFunction(()=>window._recPlayIndex===1)
  assert.deepEqual(await page.evaluate(()=>window.__toasts),["Couldn't play missing.wav. Check that its link still works."])
  await page.evaluate(()=>window.stopPlayingRecording())

  // 17. The capture panel of the media on screen has an AI button: its menu opens the dialog with the lines the panel holds.
  await page.reload({waitUntil:'networkidle'})
  await prepare()
  await forgetDrafts()
  await clickSearchTool(page,'#toggleMediaPanelBtn')
  await page.getByText('Local file',{exact:true}).click()
  await page.locator('#localFiles').setInputFiles([{name:'lesson.WAV',mimeType:'audio/wav',buffer:WAV},{name:'lesson.srt',mimeType:'text/plain',buffer:Buffer.from(FILE_SRT)}])
  await page.getByRole('button',{name:'Use subtitle & play',exact:true}).click()
  await page.locator('#localCaptionPanel .cup-sub-cue').first().waitFor()
  const aiButton=page.locator('#localCaptionPanel [data-act=ai]')
  assert.equal(await aiButton.isVisible(),true)
  assert.equal(await aiButton.getAttribute('aria-haspopup'),'menu')
  assert.match(await aiButton.innerText(),/^✨ AI$/)
  await aiButton.click()
  const item=page.locator('#captionAiPlaylist')
  assert.equal(await item.getAttribute('role'),'menuitem')
  assert((await item.boundingBox()).height>=44)
  const menuBox=await page.locator('#localCaptionPanel .cup-ai-menu').boundingBox()
  assert(menuBox.x>=0&&menuBox.x+menuBox.width<=width,JSON.stringify(menuBox))
  await shot('10-capture-menu')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#localCaptionPanel .cup-ai-menu').isHidden(),true)
  await aiButton.click()
  await item.click()
  await amp.waitFor()
  assert.equal(await amp.locator('.amp-loaded-text').innerText(),'Using the subtitles already captured (2 lines)')
  assert.equal(await amp.locator('input.amp-title').inputValue(),'lesson')
  assert.equal(await amp.locator('button.amp-next').isDisabled(),true,'a local file needs its link before the next step')
  // Typing a link keeps the captured lines.
  await amp.locator('input.amp-url').fill(FILE_URL)
  assert.equal(await amp.locator('.amp-loaded-text').isVisible(),true)
  await amp.locator('button.amp-next').click()
  const capturedPrompt=await amp.locator('textarea.amp-prompt').inputValue()
  assert(capturedPrompt.includes('[1-4] First line of the talk.')&&capturedPrompt.includes('[5-9] Second line of the talk.'),capturedPrompt)
  await shot('11-capture-step1-prompt')
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})
  // Its own draft comes back from the panel, and no other media's does.
  await aiButton.click()
  await item.click()
  await amp.waitFor()
  assert.equal(await step(),2)
  assert.equal(await amp.locator('input.amp-url').inputValue(),FILE_URL)
  assert.equal(await amp.locator('.amp-status').innerText(),'Welcome back. Continuing at step 2: Copy prompt.')
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})
  // With no lines in the panel the item still opens, at step 1, asking for an SRT.
  await forgetDrafts()
  await page.locator('#localCaptionPanel [data-act=clear]').click()
  await aiButton.click()
  assert.equal(await item.isEnabled(),true)
  await item.click()
  await amp.waitFor()
  assert.equal(await step(),1)
  assert.equal(await amp.locator('.amp-loaded').isHidden(),true)
  assert.equal(await amp.locator('.amp-picker').isVisible(),true)
  assert.equal(await amp.locator('button.amp-next').isDisabled(),true)
  assert.equal(await amp.locator('input.amp-title').inputValue(),'lesson')
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  // 18. Cards carry the subtitle lines of their clip: shown in the preview with a corrected word marked, undone with a choice, kept without lines from the subtitles, and shown in the Player and in Practice.
  await page.reload({waitUntil:'networkidle'})
  await prepare()
  await forgetDrafts()
  const startWithSrt=async(title,link=VIDEO)=>{
   await page.evaluate(()=>window.openAskAi('media-playlist'))
   await amp.waitFor()
   await amp.locator('input.amp-url').fill(link)
   await amp.locator('input.amp-file').setInputFiles({name:'Sleep talk.srt',mimeType:'text/plain',buffer:Buffer.from(SRT)})
   await page.waitForFunction(()=>/5 lines/.test(document.querySelector('#mediaPlaylistDialog .amp-cues-info').textContent))
   await amp.locator('input.amp-title').fill(title)
   await toStep(2)
  }
  await startWithSrt('Lines')
  assert.match(await amp.locator('.amp-ask-note').innerText(),/^The AI will first ask which language\(s\) you want the cards in — answer it, then paste its JSON reply here\.$/)
  assert.match(await amp.locator('.amp-prompt').inputValue(),/Before you write any cards, ask me in one message which language or languages the cards should be in\./)
  await amp.locator('button.amp-next').click()
  assert.match(await amp.locator('.amp-reply-note').innerText(),/^Answer the AI's question about the card languages in the chat first\./)
  // The AI's question is not a reply.
  await pasteReply('Which language(s) should the cards be in? 1) English 2) Swedish 3) both?')
  await amp.locator('button.amp-check').click()
  assert.equal(await amp.locator('.amp-status').innerText(),"That's the AI's question — answer it in the chat, then paste the reply with the cards.")
  assert.equal(await amp.locator('button.amp-next').isDisabled(),true)
  // A reply that leaves the languages out is refused, saying what is missing.
  await pasteReply(fenced({cupitor:'media-playlist',version:2,language:'swedish',title:'x',levels:{practical:[]}}))
  await amp.locator('button.amp-check').click()
  assert.equal(await amp.locator('.amp-status').innerText(),"The reply can't be used: The reply doesn't say which languages it used — ask the AI to follow the prompt's JSON shape. Paste it again.")
  await pasteReply(reply({
   practical:[{kind:'qa',question:'How much sleep do adults need?',answer:'Seven to nine hours.',start:13,end:20,lines:[{start:13,end:20,text:'Most adults need eight to nine hours.'}]}],
   concepts:[{kind:'point',title:'REM',point:'REM sleep builds long-term memory.',start:31,end:40}]}))
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  const qaCard=amp.locator('.amp-level[data-level="practical"] .amp-card')
  assert.equal(await qaCard.locator('.amp-lines .clip-line').innerText(),'Most adults need eight to nine hours.')
  assert.equal(await qaCard.locator('.amp-lines .clip-fix').innerText(),'eight')
  assert.equal(await qaCard.locator('.amp-lines .clip-fix').getAttribute('title'),'Subtitles said: seven')
  assert.match(await qaCard.locator('.amp-lines .clip-fix').evaluate(el=>getComputedStyle(el).textDecorationStyle),/dotted/)
  await qaCard.locator('.amp-lines .clip-fix').click()
  assert.equal(await qaCard.locator('.amp-fix-note').innerText(),'Subtitles said: seven')
  await shot('lines-step4')
  // A card without lines gets the subtitle lines of its clip, with nothing to undo.
  const remCard=amp.locator('.amp-level[data-level="concepts"] .amp-card')
  assert.equal(await remCard.locator('.amp-lines .clip-line').allInnerTexts().then(l=>l.join('|')),'REM sleep builds long-term memory.|Dreams are most vivid in REM sleep.')
  assert.equal(await remCard.locator('.amp-orig').count(),0)
  // Use the original subtitles: the correction goes, and comes back.
  await qaCard.locator('.amp-orig').check()
  assert.equal(await qaCard.locator('.amp-lines .clip-line').innerText(),'Most adults need seven to nine hours.')
  assert.equal(await qaCard.locator('.amp-lines .clip-fix').count(),0)
  await qaCard.locator('.amp-orig').uncheck()
  assert.equal(await qaCard.locator('.amp-lines .clip-fix').innerText(),'eight')
  await amp.locator('input.amp-folder').fill('Lines')
  await amp.locator('button.amp-import').click()
  await amp.locator('.amp-summary').waitFor()
  assert.deepEqual(await page.evaluate(()=>window._recordings['Lines - 1 Practical'].items.Manual.Card[0].clipLines),
   [{start:13,end:20,text:'Most adults need eight to nine hours.',original:'Most adults need seven to nine hours.'}])
  assert.equal(await page.evaluate(()=>window._recordings['Lines - 1 Practical'].items.Manual.Card[0].clipLinesLanguage),'sv-SE')
  assert.deepEqual(await page.evaluate(()=>window._recordings['Lines - 2 Concepts'].items.Manual.Card[0].clipLines),[{start:29,end:36,text:'REM sleep builds long-term memory.'},{start:37,end:44,text:'Dreams are most vivid in REM sleep.'}])
  assert.deepEqual(await page.evaluate(()=>window._recordings['Lines - 1 Practical'].aiMedia),{link:VIDEO,mediaLanguages:['swedish']})
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})
  // Player: the card's text in the reply language, the lines in the media language with the correction marked.
  await page.evaluate(()=>{window.selectRecording('Lines - 1 Practical');window.playRecording({shuffle:false,gapSeconds:0})})
  await page.locator('#recPlayingSubs .clip-lines .clip-fix').waitFor()
  assert.equal(await page.locator('#recPlayingSubs .clip-lines').getAttribute('lang'),'sv-SE')
  assert.equal(await page.locator('#recPlayingSubs .clip-line').innerText(),'Most adults need eight to nine hours.')
  assert.equal(await page.locator('#recPlayingSubs .rec-ps-main').innerText(),'How much sleep do adults need?')
  await shot('lines-player')
  await page.evaluate(()=>window.stopPlayingRecording())
  // Practice: the lines come with the answer.
  await page.evaluate(()=>{window.selectRecording('Lines - 1 Practical');window.openPracticeMode()})
  await page.locator('#practiceMode .practice-back-target .clip-line').waitFor({state:'attached'})
  assert.equal(await page.locator('#practiceMode .practice-back-target .clip-line').innerText(),'Most adults need eight to nine hours.')
  await page.locator('#practiceMode .practice-unflip').click()
  await page.locator('#practiceMode .practice-back-target .clip-line').waitFor({state:'visible'})
  await page.waitForTimeout(700)
  await shot('lines-practice')
  await page.evaluate(()=>window.closePracticeMode())

  // 19. The languages the AI confirms are compared with what the app expects, and a bilingual reply imports with each side in its language.
  await forgetDrafts()
  await startWithSrt('English media')
  await amp.locator('button.amp-next').click()
  await pasteReply(reply({practical:[{kind:'qa',question:'Q?',answer:'A.',start:13,end:20}]},{mediaLanguages:['english']}))
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  assert.equal(await amp.locator('.amp-lang-mismatch').innerText(),"The AI says this media is in English, but you're learning Swedish.")
  assert.equal(await amp.locator('button.amp-import').isDisabled(),true)
  await shot('lines-language-mismatch')
  await amp.locator('button.amp-lang-continue').click()
  assert.equal(await amp.locator('.amp-lang-continue').count(),0)
  assert.equal(await amp.locator('button.amp-import').isDisabled(),false)
  // Back keeps the earlier steps.
  await amp.locator('button.amp-back').click()
  assert.equal(await step(),3)
  assert.match(await amp.locator('textarea.amp-reply').inputValue(),/"english"/)
  await pasteReply(reply({practical:[{kind:'qa',question:'Hur mycket sömn?',answer:'How much sleep?',start:13,end:20,lines:[{start:13,end:20,text:'Most adults need seven to nine hours.',language:'swedish'}]}]},
   {cardLanguages:['swedish','english'],front:'swedish',back:'english'}))
  await amp.locator('button.amp-check').click()
  await amp.locator('button.amp-next').click()
  assert.equal(await amp.locator('.amp-lang-mismatch').count(),0)
  assert.equal(await amp.locator('.amp-lang-note').count(),0)
  assert.equal(await amp.locator('.amp-card-front').getAttribute('lang'),'sv-SE')
  assert.equal(await amp.locator('.amp-card-back').getAttribute('lang'),'en-US')
  await amp.locator('input.amp-folder').fill('Two languages')
  await amp.locator('button.amp-import').click()
  await amp.locator('.amp-summary').waitFor()
  assert.deepEqual(await page.evaluate(()=>{const c=window._recordings['Two languages - 1 Practical'].items.Manual.Card[0];return[c.source,c.target,c.sourceTtsLocale,c.targetTtsLocale,c.clipLinesLanguage]}),
   ['Hur mycket sömn?','How much sleep?','sv-SE','en-US','sv-SE'])
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  assert.deepEqual(errors,[])
  assert.deepEqual(alerts,[])
  console.log(width+'px: media playlist steps, loaded subtitles, draft resume, preview, clip, import, replace, Practise, Spotify, audio-file clips and the capture panel passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
