// The AI menu in the subtitle panel of a YouTube video from the library opens
// "Make a playlist from media with AI" with the video's link and title and the
// panel's lines; with the panel emptied it uses the subtitles the app already
// holds for the video; it is reachable at phone and desktop widths.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,clickSearchTool}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'

async function verify(browser,width){
 const page=await browser.newPage({viewport:{width,height:820},isMobile:width<1000,hasTouch:width<1000})
 page.setDefaultTimeout(8000)
 page.setDefaultNavigationTimeout(30000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('dialog',d=>{if(d.type()==='beforeunload'){d.accept();return}errors.push(d.message());d.dismiss()})
 await page.route('**/*',serveFixtures)
 await page.route('https://www.youtube.com/iframe_api',route=>route.fulfill({contentType:'application/javascript',body:'window.installMockYoutubeApi()'}))
 await page.addInitScript(()=>{
  window.dontConfirmOnRefresh=true
  localStorage.setItem('cupitor:account',JSON.stringify({login:'trexsatya',repo:'trexsatya.github.io',branch:'gh-pages',other:null}))
  window.installMockYoutubeApi=()=>{
   window.YT={Player:function(hostId,{events}){
    const iframe=document.createElement('iframe');iframe.id=hostId;iframe.title='YouTube player'
    document.getElementById(hostId).replaceWith(iframe)
    const s=window.__yt={id:'',time:0,state:2,rate:1,loads:0}
    const player={getIframe:()=>iframe,getCurrentTime:()=>s.time,getPlayerState:()=>s.state,getVideoData:()=>({video_id:s.id}),
     getPlaybackRate:()=>s.rate,setPlaybackRate:r=>s.rate=r,getAvailablePlaybackRates:()=>[0.5,0.7,0.8,1],
     playVideo:()=>s.state=1,pauseVideo:()=>s.state=2,seekTo:t=>s.time=t,loadVideoById:id=>{s.id=id;s.time=0;s.state=1;s.loads++}}
    queueMicrotask(()=>events.onReady({target:player}))
    return player}}
   window.onYouTubeIframeAPIReady()
  }
 })
 const amp=page.locator('#mediaPlaylistDialog')
 const panel=page.locator('#youtubeCaptionPanel')
 try{
  await page.goto('http://127.0.0.1:3000/language.html',{waitUntil:'networkidle'})
  await page.waitForFunction(()=>window._vocabularyReadyPromise&&window._subtitlesReadyPromise)
  await page.evaluate(()=>Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise]))
  await clickSearchTool(page,'#toggleMediaPanelBtn')
  await page.locator('#select2-mp3Choice-container').click()
  await page.locator('#select2-mp3Choice-results .select2-results__group').click()
  await page.getByRole('option',{name:/testVideo01/}).click()
  await page.getByRole('button',{name:'▶ Play',exact:true}).click()
  await panel.locator('.cup-sub-cue').first().waitFor()
  assert.equal(await page.locator('#youtubeMakePlaylistAi').count(),0,'the media header has no AI button of its own')

  // The panel's AI menu is on screen, with one choice that is easy to press.
  const ai=panel.locator('[data-act=ai]')
  assert.equal(await ai.isVisible(),true)
  assert.match(await ai.innerText(),/^✨ AI$/)
  await ai.click()
  const item=page.locator('#captionAiPlaylist')
  assert((await item.boundingBox()).height>=44)
  const box=await panel.locator('.cup-ai-menu').boundingBox()
  assert(box.x>=0&&box.x+box.width<=width,JSON.stringify(box))
  fs.mkdirSync(shots,{recursive:true})
  await page.screenshot({path:path.join(shots,`ai-media-playlist-youtube-panel-menu-${width}.png`)})

  // The dialog has the video's link and title, and the panel's lines.
  await item.click()
  await amp.waitFor()
  assert.equal(await amp.locator('input.amp-url').inputValue(),'https://www.youtube.com/watch?v=testVideo01')
  assert.equal(await amp.locator('input.amp-title').inputValue(),'HARRY POTTER och FÅNGEN FRÅN AZKABAN')
  assert.equal(await amp.locator('.amp-loaded-text').innerText(),'Using the subtitles already captured (5 lines)')
  await amp.locator('button.amp-next').click()
  assert.match(await amp.locator('textarea.amp-prompt').inputValue(),/\[1-3\] En färgsprakande kväll\./)
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})

  // With the panel emptied, the subtitles the app already holds for the video are used.
  await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('aiMediaPlaylist')).forEach(k=>localStorage.removeItem(k)))
  await panel.locator('[data-act=clear]').click()
  assert.equal(await panel.locator('.cup-sub-cue').count(),0)
  await ai.click()
  await item.click()
  await amp.waitFor()
  assert.equal(await amp.locator('.amp-loaded-text').innerText(),'Using the subtitles already loaded (5 lines)')
  await amp.locator('button.amp-close').click()
  await amp.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
  console.log(width+'px: the YouTube subtitle panel opens the media playlist dialog with the link, title and lines passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
