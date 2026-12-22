// Ask AI in a real browser, at desktop and phone widths: the playlist, word
// map and vocabulary buttons open a prompt that links to the Cupitor guide,
// the guide downloads as a file, and what the AI makes comes back through the
// same dialog — a new playlist, a new word map, vocabulary by "# Category".
// Phones show the playlist and vocabulary buttons as magic wand icons.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {serveFixtures,chooseAi,checkAiMenu}=require('./language-dialogs.cjs')
const shots=process.env.SCREENSHOT_DIR||'test-results'
// The test page is served from 127.0.0.1, which an AI cannot reach, so the
// prompt links to the published guide.
const GUIDE='https://trexsatya.github.io/language/skills/cupitor-language-content/SKILL.md'
const fenced=value=>'Here you go!\n\n```json\n'+JSON.stringify(value,null,2)+'\n```\n\nEnjoy.'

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
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}})
 })
 const ask=page.locator('#askAiDialog')
 const promptText=()=>ask.locator('textarea.ask-ai-prompt').inputValue()
 const importStatus=()=>ask.locator('.ask-ai-import-status').innerText()
 const pasteImport=async text=>{await ask.locator('textarea.ask-ai-reply').fill(text);await ask.getByRole('button',{name:'Import pasted reply',exact:true}).click()}
 const shot=name=>{fs.mkdirSync(shots,{recursive:true});return page.screenshot({path:path.join(shots,`ask-ai-${name}-${width}.png`)})}
 // On a phone the label hides and the wand icon carries the name, except where
 // two wands sit together (Add to Vocabulary): there each keeps its words.
 const checkButton=async(button,name,label=!mobile)=>{
  assert.equal(await button.getAttribute('aria-label'),name)
  assert.equal(await button.locator('i.fa-magic').isVisible(),true)
  assert.equal(await button.locator('.ask-ai-btn-label').isVisible(),label,`${name} label at ${width}px`)
 }
 const fits=async()=>{
  const g=await ask.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}))
  assert(g.scroll<=g.width+1,JSON.stringify(g))
 }
 const closeAsk=async()=>{await ask.locator('button.ask-ai-done').click();await ask.waitFor({state:'detached'})}
 try{
  await page.goto('http://127.0.0.1:3000/language.html?lang=swedish',{waitUntil:'networkidle'})
  await page.waitForFunction(() => window._vocabularyReadyPromise && window._subtitlesReadyPromise)
  await page.evaluate(async()=>{
   await Promise.all([window._vocabularyReadyPromise,window._subtitlesReadyPromise])
   window._recordings={Directions:{items:{},folder:'Spanish/Travel'},Basics:{items:{},folder:'Basics'}}
   window.selectRecording('Directions');window.openRecordingReviewDialog()
  })

  // 1. Playlists: the button beside + New playlist opens the playlist prompt.
  if(!await page.locator('#playlistBrowserPanel').evaluate(el=>el.open))await page.locator('#playlistBrowserPanel > summary').click()
  // Browsing the Spanish/Travel folder, which an import then starts on.
  const folders=page.locator('.pl-folder-pane')
  if(!await folders.evaluate(el=>el.open))await folders.locator('summary').click()
  await page.locator('.pl-folder-list button[data-folder="Spanish/Travel"]').click()
  // Playlists has one "✨ AI" button; its menu lists what AI can do there.
  const closePlaylistMenu=await checkAiMenu(page,'#playlistAiMenu','#playlistAskAi',{title:'Create or edit a playlist',description:'Write a playlist with any AI chat'})
  await shot('playlists-menu')
  await closePlaylistMenu()
  await shot('playlists')
  await chooseAi(page,'#playlistAiMenu','#playlistAskAi')
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to create or edit a playlist')
  const prompt=await promptText()
  assert.match(prompt,/^I'm learning Swedish with the Cupitor language app\./)
  // Nothing chosen under "I know well", so the browser's language (English here) is the one to talk in.
  assert(prompt.includes("Talk to me in English. If you're not sure that's the language I prefer, ask me first."))
  for(const part of [GUIDE,'never image data','as a .json file to download if you can create files',
   'which language each side is in','Give every card a "sourceLanguage" and a "targetLanguage"','"sv-SE"'])assert(prompt.includes(part),part)

  // 2. A blocked clipboard leaves the whole prompt selected.
  await ask.getByRole('button',{name:'Copy prompt',exact:true}).click()
  assert.equal(await ask.locator('.ask-ai-copy-status').innerText(),'Your browser blocked copying. The prompt is selected: copy it.')
  assert.equal(await ask.locator('textarea.ask-ai-prompt').evaluate(el=>el.selectionEnd-el.selectionStart),prompt.length)

  // 3. Download AI guide saves the guide itself as a Markdown file.
  const [download]=await Promise.all([page.waitForEvent('download'),ask.getByRole('button',{name:'Download AI guide',exact:true}).click()])
  assert.equal(download.suggestedFilename(),'Cupitor AI guide.md')
  assert.match(fs.readFileSync(await download.path(),'utf8'),/^---\nname: cupitor-language-content\n/)
  await fits()
  await shot('playlist-prompt')

  // 4. The AI's playlist file becomes a new playlist, in the folder chosen
  // before importing: it starts on the folder being browsed.
  const playlist={cupitor:'playlist',version:1,language:'swedish',scope:{playlist:'Food'},cards:[
   {type:'card',source:'Jag äter bröd.',target:'I eat bread.',sourceLanguage:'sv-SE',targetLanguage:'en-GB'},
   {type:'card',source:'<img src="https://upload.wikimedia.org/x.png" alt="mjölk"> mjölk',target:'milk',sourceLanguage:'swedish',targetLanguage:'en-GB'}]}
  const folder=ask.locator('select.ask-ai-destination')
  assert.deepEqual(await folder.locator('option').allInnerTexts(),['Unfiled','Basics','Spanish','Spanish/Travel'])
  assert.equal(await folder.inputValue(),'Spanish/Travel')
  await ask.locator('input.ask-ai-file').setInputFiles({name:'Food.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(playlist))})
  await page.waitForFunction(()=>/Created/.test(document.querySelector('#askAiDialog .ask-ai-import-status').textContent))
  assert.equal(await importStatus(),'Created "Food" in "Spanish/Travel" with 2 cards. Press Sync to save it to GitHub.')
  assert.equal(await page.evaluate(()=>window._recordings.Food.folder),'Spanish/Travel')
  assert.deepEqual(await page.evaluate(()=>window._recordings.Food.items.Manual.Card.map(c=>c.target)),['I eat bread.','milk'])
  assert.deepEqual(await page.evaluate(()=>window._recordings.Food.items.Manual.Card.map(c=>[c.sourceTtsLocale,c.targetTtsLocale])),
   [['sv-SE','en-GB'],['sv-SE','en-GB']],'each side is read aloud in the language the AI set')

  // 5. A pasted reply works too, here into Unfiled; the name is taken, so a number is added.
  await folder.selectOption({label:'Unfiled'})
  await pasteImport(fenced(playlist))
  assert.equal(await importStatus(),'Created "Food (2)" with 2 cards. Press Sync to save it to GitHub.')
  assert.equal(await ask.locator('textarea.ask-ai-reply').inputValue(),'')
  assert.equal(await page.evaluate(()=>window._recordings['Food (2)'].folder),'')
  await fits()
  await shot('playlist-imported')
  await closeAsk()

  // 6. Word maps: the button sits in More; the AI's map opens as a new map.
  await page.evaluate(()=>window.openWordMaps())
  const maps=page.locator('#wordMapsDialog')
  await maps.getByRole('button',{name:'More map actions'}).click()
  await maps.getByRole('button',{name:'Ask AI to create a word map',exact:true}).click()
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to create a word map')
  assert((await promptText()).includes('which word or topic goes in the middle'))
  await pasteImport(fenced({version:1,name:'Mat',nodes:[{id:'a',word:'mat',x:100,y:100},{id:'b',word:'äta',x:300,y:100}],
   edges:[{id:'e1',from:'a',to:'b',relation:'related'}]}))
  assert.equal(await importStatus(),'Imported "Mat" as a new map. Close this window and press Save map to keep it.')
  await fits()
  await shot('word-map-imported')
  await closeAsk()
  assert.equal(await maps.locator('.wm-viewport [data-node]').count(),2)
  await page.evaluate(()=>document.getElementById('wordMapsDialog').close())
  await maps.waitFor({state:'detached'})

  // 7. Vocabulary: lines go to the categories the AI's "# Category" lines name,
  // staged for Save & Close.
  await page.waitForFunction(()=>!document.querySelector('#addToVocabBtn').disabled)
  await page.evaluate(()=>window.openAddToVocabDialog())
  const closeVocabMenu=await checkAiMenu(page,'#vocabAiMenu','#vocabAskAiBtn',{title:'Write vocabulary',description:'Ask AI for new words and lines'})
  await shot('vocabulary-menu')
  await closeVocabMenu()
  await chooseAi(page,'#vocabAiMenu','#vocabAskAiBtn')
  assert.equal(await ask.locator('h2').innerText(),'Ask AI to write vocabulary')
  const vocabPrompt=await promptText()
  assert(vocabPrompt.includes('"# Category" line')&&!vocabPrompt.includes('image'),vocabPrompt)
  await pasteImport('Here are your words:\n```text\n# AI food\n(eat)|äta|åt|\n(bread)|bröd|brödet|\n# AI verbs\n(run)|springa|sprang|\n```')
  assert.equal(await importStatus(),'Added 3 lines (2 to "AI food", 1 to "AI verbs"). Press Save & Close in Add to Vocabulary to save them.')
  assert.deepEqual(await page.evaluate(()=>[window.vocabulary['AI food'],window.vocabulary['AI verbs'],window._vocabHasPendingChanges]),
   [['(eat)|äta|åt|','(bread)|bröd|brödet|'],['(run)|springa|sprang|'],true])
  await shot('vocabulary-imported')
  await closeAsk()

  // 8. Inside the installed app files can't be saved, so the guide is copied.
  await page.evaluate(()=>{window.AccountBridge={postMessage(){}};window.openAskAi('vocabulary')})
  assert.equal(await ask.locator('button.ask-ai-guide').innerText(),'Copy AI guide')
  await closeAsk()

  assert.deepEqual(errors,[])
  console.log(width+'px: Ask AI prompts, guide download and imports for playlists, word maps and vocabulary passed')
 }finally{await page.close()}
}
;(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox']});try{for(const width of [1280,390])await verify(browser,width)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
