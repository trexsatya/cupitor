// A clip duplicated in place is the same line of the same video twice. In
// Practice, each copy is its own card: the info panel numbers the one on
// screen, and 🗑 deletes that one, also after an earlier card was deleted.
// YouTube is a stand-in that records nothing; only the playlist matters here.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {serveFixtures}=require('./language-dialogs.cjs')
const out='test-results/practice-repeated-clip'
const st='färgsprakande',w='färgsprakande'
const clip=(id,lineIndex,timeStart,target)=>({id,lineIndex,timeStart,timeEnd:timeStart+2,source:'YouTube',searchText:st,word:w,enabled:true,target})
async function verify(browser,width){
 const mobile=width<700,page=await browser.newPage({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile})
 const errors=[],alerts=[]
 page.setDefaultTimeout(10000)
 page.setDefaultNavigationTimeout(30000)
 page.on('pageerror',e=>errors.push(e.message))
 // Practice asks before deleting a card; anything else is unexpected.
 page.on('dialog',d=>{if(d.type()==='confirm')return d.accept();alerts.push(d.message());d.dismiss()})
 await page.route('**/*',serveFixtures)
 await page.addInitScript(()=>{window.dontConfirmOnRefresh=true})
 const stored=()=>page.evaluate(()=>window._recordings.Clips.items['färgsprakande']['färgsprakande'].map(c=>c.target))
 const onScreen=()=>page.evaluate(()=>window._practiceCards[window._practiceIdx].target)
 const go=async key=>{await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press(key)}
 const del=async left=>{
   await page.locator('#practiceMode .practice-delete').evaluate(el=>el.click())
   await page.waitForFunction(n=>window._recordings.Clips.items['färgsprakande']['färgsprakande'].length===n,left)
 }
 try{
  fs.mkdirSync(out,{recursive:true})
  await page.goto('http://127.0.0.1:3000/language.html',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(()=>Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise]))
  await page.evaluate(([list,st,w])=>{
    const s={id:'',time:0,state:2}
    window.ytPlayer={isMuted:()=>false,mute(){},unMute(){},pauseVideo(){s.state=2},playVideo(){s.state=1},
      loadVideoById(v){s.id=v.videoId||v;s.state=1},cueVideoById(v){s.id=v.videoId;s.time=v.startSeconds;s.state=5},
      seekTo(t){s.time=t},getPlayerState:()=>s.state,getCurrentTime:()=>s.time,getDuration:()=>1000,
      getVideoUrl:()=>'https://youtube.com/watch?v='+s.id,getVideoData:()=>({video_id:s.id}),
      getIframe:()=>document.getElementById('youtubePlayer'),getAvailablePlaybackRates:()=>[1],getPlaybackRate:()=>1,
      setPlaybackRate(){},addEventListener(){}}
    window.ytPlayerReady=false
    window._appSettings.recPlayShuffle=false
    window._recordings={Clips:{items:{[st]:{[w]:list}},createdAt:1,updatedAt:1}}
    window.selectRecording('Clips')
    window.openPracticeMode({single:true,queue:list.map((it,i)=>({...it,_recName:'Clips',_st:st,_w:w,_idx:i}))})
  },[[clip('testVideo02',2,3,'other'),clip('testVideo01',1,1,'first'),clip('testVideo01',1,1,'second')],st,w])
  await page.locator('#practiceMode').waitFor({state:'visible'})
  await page.evaluate(()=>window.onPlayerReady({target:window.ytPlayer}))

  // Given a clip and its copy, when the copy is on screen, then the info
  // panel gives the copy's row.
  await go('ArrowRight');await go('ArrowRight')
  assert.equal(await onScreen(),'second')
  await page.locator('#practiceMode .practice-info').evaluate(el=>el.click())
  await page.locator('#practiceMode .practice-info-head').waitFor({state:'visible'})
  assert.match(await page.locator('#practiceMode .practice-info-head').textContent(),/#3 of 3/,
    'the info panel numbers the copy on screen')

  await page.locator('#practiceMode .practice-info').evaluate(el=>el.click())

  // When an earlier card is deleted, and then the copy, then the original stays.
  await go('ArrowLeft');await go('ArrowLeft')
  assert.equal(await onScreen(),'other')
  await del(2)
  await go('ArrowRight')
  assert.equal(await onScreen(),'second')
  await page.screenshot({path:`${out}/practice-${width}.png`})
  await del(1)
  await page.evaluate(()=>{window.closePracticeMode();window.openRecordingReviewDialog()})
  await page.screenshot({path:`${out}/playlist-${width}.png`})
  assert.deepEqual(await stored(),['first'],'Practice 🗑 deletes the copy that was on screen')

  assert.deepEqual(errors,[]);assert.deepEqual(alerts,[])
  console.log(width+'px: a repeated clip is its own card in Practice: info row and delete')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
