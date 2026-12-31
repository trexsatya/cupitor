// The music page shell: a top bar, a collapsible left column (Library or Search) beside the piece area, and the
// Practice log as a panel. Every element id the page had before the regrouping stays, the sheet re-lays out when the
// column collapses or expands, and search -> open result still lights the matched notes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serveFixtures } = require('./language-dialogs.cjs');
const { enterLibraryEdit, openFbMenu } = require('./music-page.cjs');

// Every id the page has once it has loaded.
const IDS = [
  "addChipBtn", "addPhraseBtn", "addTextBtn", "addVocabBtn", "addXmlBtn", "appLayout", "autoPhraseBars", "autoPhraseBtn",
  "autoPhraseGap", "autoPhraseMsg", "autoPhraseName", "autoPhraseOccs", "autoPhrasePlayBtn", "autoPhraseRow",
  "autoPhraseSaveBtn", "autoPhraseSel", "beatCountChk", "beatCountEditBtn", "beatCountEditor", "beatCountFields",
  "beatCountHidden", "beatCountLabel", "beatCountLegend", "beatCountReset", "beatCountResetAll", "beatCountSaveStatus",
  "beatCountSelection", "beatCountX", "beatCountY", "breathBeats", "byInterval", "captureWindowBtn", "chips", "chordChk",
  "chordMode", "chordOriginalReadings", "chordWhatIfChanges", "chordWhatIfClose", "chordWhatIfKey", "chordWhatIfMinor",
  "chordWhatIfPanel", "chordWhatIfResults", "chordWhatIfScore", "chordWhatIfScoreClear", "chordWhatIfScoreLegend",
  "chordWhatIfScoreNotes", "chordWhatIfScoreText", "chordWhatIfSummary", "chordWhatIfUnidentified", "chordWindowChk", "cmpA",
  "cmpB", "cmpClose", "cmpGo", "cmpMotifs", "cmpMsg", "cmpNamesChk", "cmpOpenBtn", "cmpOverlay", "cmpPanes", "cmpPick",
  "cmpPlayBoth", "cmpTempo", "colorLegend", "combineApplyBtn", "combineBtn", "combineCloseBtn", "combineFitGuitar",
  "combineList", "combineMsg", "combineOctDown", "combineOctUp", "combineOctaveRow", "combinePanel", "combineResetBtn",
  "combineSaveBtn", "dimAllBtn", "dimConnChk", "endNextBtn", "endPrevBtn", "fbAutoPlayChk",
  "fbCombos", "fbFingerKeep", "fbFingerMsg", "fbFingerOpts", "fbFingerRow", "fbFingerSheet", "fbFingerString", "fbFingerTab",
  "fbFingerTabLabel", "fbFullscreen", "fbLockChips", "fbLockLabel", "fbLockList", "fbLockRow", "fbMsg", "fbNext", "fbNoteName",
  "fbOctave", "fbPaths", "fbPlay", "fbPlayStep", "fbPlayable", "fbPrev", "fbReset", "fbShapeLabel", "fbShapeNext", "fbShapePrev",
  "fbSource", "fbSpeed", "fbStepLabel", "fbSuppress",
  "fbSvg", "findPatternBtn", "followChk", "fretboardPanel", "globalMatchChk", "guessBtn", "guessEndSec", "guessSec",
  "hearAllChk", "instrSel", "keyFilterBar", "loopChk", "loopGapSec", "managerSection", "maxGap", "maxResults", "mediaRow",
  "melodyMode", "melodyTokens", "metroChk", "metroPlayChk", "metroVol", "musicPreview", "nameFilter", "nameFilterCount",
  "noteButtons", "noteNameChk", "notesAnyKey", "notesBeat", "notesExact", "notesMode", "notesNoteButtons", "notesOrdered", "notesTokens",
  "originalViewBtn", "osmdPreview", "patIntervalBasis", "patKey", "patMode", "patProportional", "patternControls", "patternMsg",
  "pauseBtn", "phraseAlignBtn", "phraseFrom", "phraseInput", "phraseList", "phraseMsg", "phrasePanel", "phrasePanelBtn",
  "phrasePlayMode", "phrasePlayRow", "phraseTo", "phraseVisBtn", "pieceKeyAutomatic", "pieceKeyBadge", "pieceKeyOverride",
  "pieceKeyPanel", "pieceKeySaveBtn", "pieceKeySaveStatus", "pieceList", "pieceNote", "pieceNoteSummary", "pieceNotesPanel", "pieceTimerBtn",
  "pitchTol", "plAddField", "plClear", "plEntries", "plFieldName", "plFieldNames", "plFieldRows", "plFieldStatus",
  "plFieldValue", "plFormMsg", "plGoal", "plNotes", "plOverview", "plPiece", "plSave", "plStatus", "plViewEntries",
  "plViewOverview", "plWeek", "playBtn", "playTagsBtn", "practiceList", "practiceSection", "previewCloseBtn", "previewFullBtn",
  "previewFullscreenBtn", "previewMsg", "previewSegBtn", "previewTitle", "rebuildBtn", "recalculateChordsBtn", "registerChips",
  "results", "retryBtn", "rgAddBtn", "rgGap", "rgList", "rgMsg", "rgName", "rgPlayAllBtn", "rgRanges", "rgViewBtn", "rhythmMsg",
  "rhythmPanel", "rhythmPanelBtn", "rhythmPlayMode", "rhythmProportional", "rhythmScanBtn", "rhythmSel", "rhythmUnit",
  "scriptAskBtn", "scriptBuildBtn", "scriptBuilder", "scriptDoing", "scriptErrors", "scriptGap", "scriptGutter", "scriptHelp",
  "scriptHelpBtn", "scriptLineNos", "scriptLineRun", "scriptMsg", "scriptNextBtn", "scriptPanel", "scriptPanelBtn", "scriptPos",
  "scriptPrevBtn", "scriptRunBtn", "scriptSay", "scriptStage", "scriptStopBtn", "scriptText", "searchBtn", "searchMode", "searchMsg",
  "searchPanel", "searchView", "segFrom", "segTo", "sheetZoom", "sheetZoomInBtn", "sheetZoomOutBtn", "sheetZoomResetBtn", "srcSel", "startDelaySec", "startNextBtn", "startPrevBtn", "status",
  "strictExt", "suppressHint", "suppressModeChk", "suppressPanel", "systemLabel", "tagCheckAllBtn", "tagFilterBar", "tagInput",
  "tagList", "tagModeChk", "tagOptions", "tagPanel", "tagPanelBtn", "tagVisBtn", "tbTimer", "tempoInput", "textInput", "themeBtn",
  "transport", "transposeInv", "transposeKey", "varAddNotes", "varEmpty", "varFret", "varGenerate", "varHearAll", "varPicker",
  "varPlay", "varRegister", "varRegisterWrap", "varSaveVocab", "varSelect", "varSheet", "varShuffle", "varShuffleWrap",
  "varSilence", "varSilenceHint", "varStyle", "varTechs", "varVoice", "varWarn", "variationsSection", "viewOptions", "vocabCat",
  "vocabList", "vocabNote", "vocabSection", "voiceChips", "voiceColorChk", "whatIfChordsBtn", "winExpand", "winMoveD",
  "winMoveL", "winMoveR", "winMoveU", "winShrink", "windowChords", "windowNudge", "windowPanel", "windowRange", "xmlFile",
  "ytLinkWrap", "ytPlayer", "ytSaveBtn", "ytToggleBtn", "ytUrl",
];

const note = (name, dur, tie = '', chord = '') => `<note>${chord}<pitch><step>${name[0]}</step><octave>4</octave></pitch><duration>${dur}</duration>${tie ? `<tie type="${tie}"/>` : ''}<voice>1</voice><type>eighth</type></note>`;
const score = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note('C', 4) + note('E', 4, '', '<chord/>') + note('G', 4, '', '<chord/>') + note('D', 2) + note('F', 2)}</measure>${Array.from({ length: 11 }, (_, i) => `<measure number="${i + 2}">${note('G', 2) + note('A', 2) + note('B', 2) + note('C', 2)}</measure>`).join('')}</part></score-partwise>`;

let indexJson = [];
let detailVoices = [];
async function serve(route) {
  const url = new URL(route.request().url());
  if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
  if (url.pathname.includes('/db/music/')) {
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: indexJson });
    if (url.pathname.includes('/details/')) return route.fulfill({ json: { format: 'musicxml', source: score, voices: detailVoices, meta: { id: 'etude', title: 'etude', key: 'C' } } });
    return route.fulfill({ json: [] });
  }
  return serveFixtures(route);
}

// True when the element at the centre of `sel` is `sel` or inside it.
const hits = (pg, sel) => pg.evaluate((q) => { const el = document.querySelector(q); const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && el.contains(top); }, sel);

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CUPITOR_CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 500 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.route('**/*', serve);
    await page.goto('http://127.0.0.1:3000/music.html');
    indexJson = await page.evaluate(async (source) => {
      const { computeChanges } = await import('./music-index.js');
      return computeChanges({ system: 'western', pieces: [{ id: 'etude', title: 'etude', format: 'musicxml', source, key: 'C' }], currentIndex: [] }).index;
    }, score);
    await page.evaluate(() => localStorage.removeItem('cupitor:music:layout:leftCollapsed'));
    await page.reload();
    await page.locator('#topBar').waitFor();

    // Every id the page had is still there.
    const missing = await page.evaluate(ids => ids.filter(id => !document.getElementById(id)), IDS);
    assert.deepEqual(missing, [], 'ids that went missing');

    // The top bar holds the title (the page's heading), the view buttons and the theme toggle.
    assert.equal(await page.locator('#topBar h1.tb-title #systemLabel').count(), 1, 'the title is the page heading');
    assert.equal(await page.locator('h1').count(), 1, 'one page heading');
    for (const id of ['systemLabel', 'tbLibrary', 'tbSearch', 'tbPractice', 'themeBtn']) assert.equal(await page.locator('#topBar #' + id).count(), 1, id + ' is in the top bar');
    for (const id of ['searchView', 'managerSection', 'pieceList']) assert.equal(await page.locator('#leftCol #' + id).count(), 1, id + ' is in the left column');
    assert.equal(await page.locator('#pieceArea #musicPreview').count(), 1, 'the piece area holds the preview');

    // The buttons switch the column view; the active one says so.
    const pressed = id => page.locator('#' + id).getAttribute('aria-pressed');
    const view = () => page.evaluate(() => document.body.dataset.leftView);
    assert.equal(await view(), 'search');
    assert.equal(await pressed('tbSearch'), 'true');
    assert.equal(await pressed('tbLibrary'), 'false');
    assert.equal(await page.locator('#searchView').isVisible(), true);
    assert.equal(await page.locator('#managerSection').isVisible(), false);
    await page.locator('#tbLibrary').click();
    assert.equal(await view(), 'library');
    assert.equal(await pressed('tbLibrary'), 'true');
    assert.equal(await pressed('tbSearch'), 'false');
    assert.equal(await page.locator('#managerSection').isVisible(), true);
    assert.equal(await page.locator('#pieceList').isVisible(), true);
    assert.equal(await page.locator('#searchView').isVisible(), false);
    await page.locator('#tbSearch').click();
    assert.equal(await view(), 'search');
    assert.equal(await page.locator('#searchView').isVisible(), true);

    // Practice log: a third view of the left column, in the page flow.
    assert.equal(await page.locator('#practiceSection').isVisible(), false);
    await page.locator('#tbPractice').click();
    assert.equal(await page.locator('#practiceSection').isVisible(), true);
    assert.equal(await view(), 'practice');
    assert.equal(await pressed('tbPractice'), 'true');
    assert.equal(await pressed('tbSearch'), 'false');
    assert.equal(await page.locator('#searchView').isVisible(), false, 'the log replaces the Search view');
    assert.equal(await page.locator('#plSave').isVisible(), true, 'same contents as before');
    assert.equal(await page.evaluate(() => document.getElementById('leftCol').contains(document.getElementById('practiceSection')) && getComputedStyle(document.getElementById('practiceSection')).position), 'static', 'it lives in the column, in normal flow');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#practiceSection').isVisible(), true, 'Escape with focus outside the log leaves it');
    await page.locator('#plGoal').focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#practiceSection').isVisible(), false);
    assert.equal(await view(), 'search', 'the column returns to the view it showed');
    assert.equal(await pressed('tbPractice'), 'false');
    assert.equal(await pressed('tbSearch'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tbPractice', 'focus returns to the button');
    await page.locator('#tbLibrary').click();
    await page.locator('#tbPractice').click();
    await page.locator('#tbPractice').click();
    assert.equal(await view(), 'library', 'the button toggles back to the earlier view');
    await page.locator('#tbPractice').click();
    await page.locator('#tbSearch').click();
    assert.equal(await view(), 'search', 'a view button switches away from the log');
    assert.equal(await page.locator('#practiceSection').isVisible(), false);
    assert.equal(await page.locator('#searchView').isVisible(), true);
    await page.locator('#tbPractice').click();
    await page.locator('#practiceSection > summary').click();
    await page.waitForFunction(() => document.body.dataset.leftView === 'search');
    assert.equal(await page.locator('#practiceSection').isVisible(), false, 'the log summary closes it too');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tbPractice', 'closing with the summary returns focus to the button');

    // Search, open the result: the matched notes light up in the piece area.
    await page.locator('#searchMode').selectOption('notes');
    await page.locator('#notesTokens').fill('C E G');
    if (await page.locator('#notesBeat').isChecked()) await page.locator('.btn.toggle[data-for="notesBeat"]').click();
    await page.locator('#searchBtn').click();
    const row = page.locator('#results .resultRow').first();
    await row.waitFor();
    const lit = () => page.evaluate(() => new Set([...document.querySelectorAll('#osmdPreview path[data-chord-orig]')].map(p => p.closest('.vf-notehead') || p.parentElement)).size);
    await row.click();
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview path[data-chord-orig]').length > 0);
    assert.equal(await lit(), 3, 'the matched notes are highlighted');
    assert.equal(await page.locator('#pieceArea #osmdPreview svg').count() > 0, true, 'the result opens in the piece area');
    // Entering or leaving fullscreen re-fits the sheet to its new width and keeps the lit notes (the event is sent
    // by hand: a headless browser does not grant real fullscreen).
    for (const step of ['entering', 'leaving']) {
      await page.evaluate(() => document.dispatchEvent(new Event('fullscreenchange')));
      await page.waitForTimeout(600);
      assert.equal(await lit(), 3, 'the lit notes survive ' + step + ' fullscreen');
    }

    // Piece header, playback bar and menus.
    for (const id of ['previewTitle', 'pieceKeyBadge', 'pieceNotesPanel', 'previewCloseBtn']) assert.equal(await page.locator('#pieceHeader #' + id).count(), 1, id + ' is in the piece header');
    assert.equal(await page.locator('#playbackBar #transport #playBtn').count(), 1, 'the transport is in the playback bar');
    for (const id of ['sheetZoom', 'previewFullscreenBtn']) assert.equal(await page.locator('#playbackBar .pb-right #' + id).count(), 1, id + ' is in the playback bar');
    assert.equal(await page.locator('#playbackBar #playMenu #transposeKey').count(), 1, 'the playback settings are in the Playback menu');
    assert.equal(await page.locator('#playbackBar #viewMenu #viewOptions').count(), 1, 'View options are in the View menu');
    assert.equal(await page.locator('#playbackBar #mediaMenu #mediaRow').count(), 1, 'media controls are in the Media menu');
    assert.equal(await page.locator('#playbackBar #segMenu #segFrom').count(), 1, 'the bar range is in the Bars menu');
    assert.equal(await page.locator('#segMenuLabel').textContent(), '1 – 1', 'the Bars button shows the opened result range');
    assert.equal(await page.locator('#segMenuBtn').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#viewMenu').isVisible(), false, 'menus start closed');

    // The bar stays in view under the top bar while the sheet scrolls (a short window, so the page has room to scroll).
    await page.setViewportSize({ width: 1400, height: 260 });
    await page.evaluate(() => window.scrollTo(0, 300));
    const barBox = () => page.evaluate(() => ({ bar: document.getElementById('playbackBar').getBoundingClientRect().top, top: document.getElementById('topBar').getBoundingClientRect().bottom }));
    const stuck = await barBox();
    assert(Math.abs(stuck.bar - stuck.top) <= 1, 'the playback bar sticks right under the top bar ' + JSON.stringify(stuck));
    assert.equal(await page.locator('#playBtn').isVisible(), true);
    assert.equal(await page.evaluate(() => { const r = document.getElementById('playBtn').getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && e.closest('#playbackBar') !== null; }), true, 'nothing covers the Play button');
    await page.evaluate(() => window.scrollTo(0, 0));

    // The legends sit directly above the sheet: nothing but the other legend lies between them and it.
    assert.equal(await page.evaluate(() => { const ids = []; for (let e = document.getElementById('beatCountLegend'); e && e.id !== 'osmdPreview'; e = e.nextElementSibling) ids.push(e.id); return ids.join(','); }), 'beatCountLegend,colorLegend', 'the legends are directly above the sheet');
    assert.equal(await page.evaluate(() => document.getElementById('colorLegend').nextElementSibling.id), 'osmdPreview');

    // The Combine panel draws over the sticky bar.
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.evaluate(() => { const p = document.getElementById('combinePanel'), b = document.getElementById('playbackBar').getBoundingClientRect(); p.style.left = (b.left + 8) + 'px'; p.style.top = (window.scrollY + b.top + 4) + 'px'; p.style.display = 'block'; });
    assert.equal(await hits(page, '#combineCloseBtn'), true, 'the Combine close button is not under the playback bar');
    await page.evaluate(() => { document.getElementById('combinePanel').style.display = 'none'; window.scrollTo(0, 0); });

    // Collapse: the sheet gets wider, keeps its highlights and its scroll position.
    const svgWidth = () => page.evaluate(() => document.querySelector('#osmdPreview svg').getBoundingClientRect().width);
    const colWidth = () => page.evaluate(() => document.getElementById('leftCol').getBoundingClientRect().width);
    const litColors = () => page.evaluate(() => [...document.querySelectorAll('#osmdPreview path[data-chord-orig]')].map(p => p.getAttribute('fill')).sort());
    const colors = await litColors();
    const before = await svgWidth();
    assert((await colWidth()) > 200, 'the column is open at 1400 px');
    assert.equal(await page.locator('#tbCollapse').getAttribute('aria-expanded'), 'true');
    await page.evaluate(() => window.scrollTo(0, 120));
    assert.equal(await page.evaluate(() => window.scrollY), 120, 'the page can scroll');
    await page.locator('#tbCollapse').click();
    assert.equal(await page.locator('#tbCollapse').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), true);
    await page.waitForFunction(w => document.querySelector('#osmdPreview svg').getBoundingClientRect().width > w + 20, before);
    assert.equal(await colWidth(), 0);
    assert.equal(await lit(), 3, 'the highlights survive collapsing');
    assert.equal(await page.evaluate(() => window.scrollY), 120, 'the page scroll survives collapsing');
    const wide = await svgWidth();
    await page.locator('#tbCollapse').click();
    await page.waitForFunction(w => document.querySelector('#osmdPreview svg').getBoundingClientRect().width < w - 20, wide);
    assert.equal(await lit(), 3, 'the highlights survive expanding');
    assert.deepEqual(await litColors(), colors, 'the same colours after collapse and expand');
    assert.equal(await page.locator('#tbCollapse').getAttribute('aria-expanded'), 'true');

    // The bar band of the match stays when the whole piece is shown.
    await page.locator('#segMenuBtn').click();
    await page.locator('#previewFullBtn').click();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .measure-hl-layer').length > 0);
    const bands = () => page.locator('#osmdPreview .measure-hl-layer').count();
    const bandsBefore = await bands();
    await page.locator('#tbCollapse').click();
    await page.waitForTimeout(500);
    assert.equal(await bands(), bandsBefore, 'the bar band survives collapsing');
    await page.locator('#tbCollapse').click();
    await page.waitForTimeout(500);
    assert.equal(await bands(), bandsBefore, 'the bar band survives expanding');

    // A piece opened from the Library after a result carries no stale match through a collapse.
    await page.locator('#tbLibrary').click();
    await enterLibraryEdit(page);
    await page.locator('#pieceList .previewBtn').first().click();
    await page.waitForFunction(() => document.querySelector('#osmdPreview svg') && !document.querySelector('#osmdPreview.loading'));
    assert.equal(await lit(), 0, 'a freshly opened piece has nothing lit');
    await page.locator('#tbCollapse').click();
    await page.waitForTimeout(500);
    assert.equal(await lit(), 0, 'no stale match is painted after collapsing');
    await page.locator('#tbCollapse').click();

    // A view button opens a collapsed column.
    await page.locator('#tbCollapse').click();
    assert.equal(await colWidth(), 0);
    await page.locator('#tbLibrary').click();
    assert((await colWidth()) > 200, 'a view button opens the column');
    assert.equal(await view(), 'library');
    await page.locator('#tbCollapse').click();

    // View menu: open it, use a control, close it with Escape (focus returns, the Practice log stays shut).
    await page.locator('#viewMenuBtn').click();
    assert.equal(await page.locator('#viewMenuBtn').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#viewMenu').isVisible(), true);
    await page.locator('[data-for="noteNameChk"]').click();
    assert.equal(await page.locator('#noteNameChk').isChecked(), true, 'a View control works from the menu');
    await page.locator('[data-for="noteNameChk"]').click();
    assert.equal(await page.locator('#noteNameChk').isChecked(), false);
    await page.locator('#tbPractice').click();
    assert.equal(await page.locator('#practiceSection').isVisible(), true);
    await page.locator('#viewMenuBtn').click();
    assert.equal(await page.locator('#viewMenu').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#viewMenu').isVisible(), false, 'Escape closes the open menu');
    assert.equal(await page.locator('#practiceSection').isVisible(), true, 'that Escape leaves the Practice log alone');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'viewMenuBtn', 'focus returns to the menu button');
    await page.locator('#tbPractice').click();
    assert.equal(await page.locator('#practiceSection').isVisible(), false);

    // The Practice log lives in the column: it never covers the piece area, whatever the column does.
    const practiceOverColumn = async (pg, label, size) => {
      const inColumn = () => pg.evaluate(() => { const p = document.getElementById('practiceSection').getBoundingClientRect(), c = document.getElementById('leftCol').getBoundingClientRect(); return p.left >= c.left - 1 && p.right <= c.right + 1; });
      const covered = async (what) => { for (const sel of ['#playBtn', '#viewMenuBtn', '#segMenuBtn']) assert.equal(await hits(pg, sel), true, label + ': ' + sel + ' is not covered ' + what); };
      const isCollapsed = () => pg.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed'));
      const startedCollapsed = await isCollapsed();
      await pg.locator('#tbPractice').click();
      assert.equal(await pg.locator('#practiceSection').isVisible(), true);
      assert.equal(await isCollapsed(), false, label + ': opening the log expands the column');
      assert.equal(await inColumn(), true, label + ': the log is inside the column');
      await covered('with the log showing');
      await pg.locator('#tbCollapse').click();
      assert.equal(await pg.locator('#practiceSection').isVisible(), false, label + ': collapsing hides the log with the column');
      await covered('with the column collapsed');
      await pg.locator('#tbCollapse').click();
      assert.equal(await pg.locator('#practiceSection').isVisible(), true, label + ': expanding shows the log again');
      await pg.setViewportSize(size);
      assert.equal(await inColumn(), true, label + ': the log stays inside the column after a resize');
      await covered('after a resize');
      await pg.setViewportSize(size.back);
      await pg.locator('#tbPractice').click();
      assert.equal(await pg.locator('#practiceSection').isVisible(), false);
      return startedCollapsed;
    };
    if (!(await page.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')))) await page.locator('#tbCollapse').click();
    await practiceOverColumn(page, '1400 collapsed', Object.assign({ width: 1300, height: 500 }, { back: { width: 1400, height: 500 } }));
    await practiceOverColumn(page, '1400 expanded', Object.assign({ width: 1300, height: 500 }, { back: { width: 1400, height: 500 } }));
    assert.equal(await page.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), false, 'the column stays as the user left it');
    await page.locator('#tbCollapse').click();

    // Media menu: its controls are reachable and keep their behaviour; typing in its fields is not captured.
    await page.locator('#mediaMenuBtn').click();
    assert.equal(await page.locator('#mediaMenu').isVisible(), true);
    assert.equal(await page.locator('#viewMenu').isVisible(), false, 'opening one menu leaves the others closed');
    await page.locator('#ytToggleBtn').click();
    assert.equal(await page.locator('#ytLinkWrap').isVisible(), true, 'YouTube link field opens from the Media menu');
    await page.locator('#vocabCat').fill('arpeggio');
    assert.equal(await page.locator('#vocabCat').inputValue(), 'arpeggio');
    await page.locator('#vocabCat').press('ArrowLeft');
    assert.equal(await page.locator('#mediaMenu').isVisible(), true);
    for (const id of ['guessBtn', 'guessSec', 'guessEndSec', 'vocabNote', 'addVocabBtn']) assert.equal(await page.locator('#' + id).isVisible(), true, id + ' is reachable in the Media menu');
    // The Add-to-vocab chooser opened from the menu keeps its own Escape.
    await page.locator('#addVocabBtn').click();
    await page.waitForFunction(() => /Added/.test(document.getElementById('status').textContent + document.body.innerText));
    if (!(await page.locator('#mediaMenu').isVisible())) await page.locator('#mediaMenuBtn').click();
    await page.locator('#addVocabBtn').click();
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await cancel.waitFor();
    assert.equal(await page.locator('#mediaMenu').isVisible(), false, 'the menu closes when the chooser takes focus');
    await page.keyboard.press('Escape');
    await cancel.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#practiceSection').isVisible(), false);
    await page.locator('#mediaMenuBtn').click();
    await page.locator('#ytToggleBtn').click();
    await page.mouse.click(5, 450);
    assert.equal(await page.locator('#mediaMenu').isVisible(), false, 'a click outside closes the menu');

    // Bars menu: the steppers and Full live in it, and the label follows them.
    await page.locator('#segMenuBtn').click();
    await page.locator('#segFrom').fill('2');
    assert.equal(await page.locator('#segMenuLabel').textContent(), '2 – 3', 'typing a start moves the label');
    await page.locator('#endNextBtn').click();
    assert.equal(await page.locator('#segMenuLabel').textContent(), '2 – 4', 'the stepper moves the label');
    await page.locator('#previewFullBtn').click();
    assert.equal(await page.locator('#segMenuLabel').textContent(), 'all', 'Full clears the label');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'segMenuBtn');

    // The collapsed state survives a reload.
    assert.equal(await page.evaluate(() => localStorage.getItem('cupitor:music:layout:leftCollapsed')), 'true');
    await page.reload();
    await page.locator('#topBar').waitFor();
    assert.equal(await page.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), true);
    assert.equal(await page.locator('#tbCollapse').getAttribute('aria-expanded'), 'false');
    await page.locator('#tbCollapse').click();
    await page.reload();
    assert.equal(await page.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), false, 'expanding is remembered too');

    // The cursor and the fingering marks stay on their notes through a collapse and expand.
    await page.goto('http://127.0.0.1:3000/music.html?piece=etude');
    await page.locator('#osmdPreview svg').first().waitFor();
    await page.locator('#fretboardPanel > summary').click();
    await page.locator('#fbSource').selectOption('fingering');
    await page.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length > 0);
    const marks = () => page.evaluate(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent).join(','));
    const markCount = () => page.locator('#osmdPreview .cf-fingering').count();
    const marksBefore = await marks();
    await page.locator('#playBtn').click();
    await page.waitForFunction(() => { const c = document.querySelector('#osmdPreview [id^="cursorImg"]'); return c && c.style.display !== 'none' });
    await page.locator('#pauseBtn').click();
    // How far the cursor is from the nearest notehead's left edge.
    const cursorGap = () => page.evaluate(() => {
      const c = document.querySelector('#osmdPreview [id^="cursorImg"]');
      if (!c || c.style.display === 'none') return null;
      const x = c.getBoundingClientRect().left;
      return Math.min(...[...document.querySelectorAll('#osmdPreview .vf-notehead')].map(n => Math.abs(n.getBoundingClientRect().left - x)));
    });
    assert((await cursorGap()) < 30, 'the cursor sits on a note');
    for (const step of ['collapsing', 'expanding']) {
      await page.locator('#tbCollapse').click();
      await page.waitForTimeout(600);
      assert.equal(await marks(), marksBefore, 'the fingering marks survive ' + step);
      const gap = await cursorGap();
      assert(gap !== null && gap < 30, 'the cursor stays on a note after ' + step + ': ' + gap);
    }
    assert((await markCount()) > 0);

    // Between 700 and 1099 px the column starts collapsed; the top-bar buttons open it.
    // Even when the column was left open at a wide width, 700-1099 px starts collapsed; wide keeps its choice.
    const narrow = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await narrow.addInitScript(() => localStorage.setItem('cupitor:music:layout:leftCollapsed', 'false'));
    narrow.setDefaultTimeout(20000);
    narrow.on('pageerror', e => errors.push(e.message));
    await narrow.route('**/*', serve);
    await narrow.goto('http://127.0.0.1:3000/music.html');
    await narrow.locator('#topBar').waitFor();
    assert.equal(await narrow.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), true, 'collapsed by default at 900 px');
    await narrow.locator('#tbSearch').click();
    assert.equal(await narrow.locator('#searchView').isVisible(), true);
    assert.equal(await narrow.locator('#tbCollapse').getAttribute('aria-expanded'), 'true');
    await narrow.locator('#tbCollapse').click();
    assert.equal(await narrow.evaluate(() => localStorage.getItem('cupitor:music:layout:leftCollapsed')), 'false', 'toggling at 900 px leaves the wide choice alone');
    await narrow.goto('http://127.0.0.1:3000/music.html?piece=etude');
    await narrow.locator('#osmdPreview svg').first().waitFor();
    await narrow.locator('#tbCollapse').click();   // open at 900 px, then collapse: the log expands it
    await narrow.locator('#tbCollapse').click();
    assert.equal(await narrow.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), true);
    await practiceOverColumn(narrow, '900 collapsed', Object.assign({ width: 800, height: 900 }, { back: { width: 900, height: 900 } }));
    await narrow.setViewportSize({ width: 1400, height: 900 });
    await narrow.reload();
    assert.equal(await narrow.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), false, 'the saved wide choice applies at 1400 px');


    // Tool drawer: one set of tabs over the sheet's right side. It overlays the sheet, so the sheet never re-draws.
    const dp = await browser.newPage({ viewport: { width: 1400, height: 700 } });
    dp.setDefaultTimeout(20000);
    dp.on('pageerror', e => { if (!/not granted/.test(e.message)) errors.push(e.message); });
    await dp.route('**/*', serve);
    await dp.goto('http://127.0.0.1:3000/music.html');
    await dp.evaluate(() => { localStorage.removeItem('cupitor:music:layout:drawerTab'); localStorage.removeItem('cupitor:music:layout:drawerWidth'); });
    await dp.goto('http://127.0.0.1:3000/music.html?piece=etude');
    await dp.locator('#osmdPreview svg').first().waitFor();
    const drawerSvgWidth = () => dp.evaluate(() => document.querySelector('#osmdPreview svg').getBoundingClientRect().width);
    const drawerSheetBox = () => dp.evaluate(() => { const r = document.getElementById('osmdPreview').getBoundingClientRect(); return [r.left, r.right, r.width]; });
    const drawerOpen = () => dp.locator('#toolDrawer').isVisible();
    const dsvg0 = await drawerSvgWidth(), dsheet0 = await drawerSheetBox();
    assert.equal(await drawerOpen(), false, 'the drawer starts closed');
    assert.equal(await dp.locator('#playbackBar #toolsBtn').count(), 1, 'the playback bar has the Tools button');
    assert.equal(await dp.locator('#toolsBtn').getAttribute('aria-expanded'), 'false');
    for (const id of ['tagPanel', 'phrasePanel', 'rhythmPanel', 'scriptPanel', 'variationsSection', 'chordsTab']) assert.equal(await dp.locator('#toolDrawer #' + id).count(), 1, id + ' lives in the drawer');
    assert.equal(await dp.locator('#toolDrawer .np-tabs').count() + await dp.locator('#toolDrawer [role=tablist]').count() >= 1, true);

    await dp.locator('#toolsBtn').click();
    assert.equal(await drawerOpen(), true, 'Tools opens the drawer');
    assert.equal(await dp.locator('#toolsBtn').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await dp.locator('#toolDrawer [role=tab]:visible').allTextContents().then(t => t.map(x => x.replace(/^\P{L}+/u, '').trim())), ['Chords', 'Motifs', 'Phrases', 'Rhythm', 'Script', 'Variations']);
    assert.equal(await dp.locator('#toolDrawer [role=tablist]').count(), 1);
    assert.equal(await dp.locator('#toolDrawer [role=tab][aria-selected=true]').count(), 1, 'one tab is selected');
    assert.equal(await drawerSvgWidth(), dsvg0, 'opening the drawer leaves the sheet width alone');
    assert.deepEqual(await drawerSheetBox(), dsheet0, 'the sheet box does not move');
    const geo = await dp.evaluate(() => { const d = document.getElementById('toolDrawer').getBoundingClientRect(), b = document.getElementById('playbackBar').getBoundingClientRect(), p = document.getElementById('musicPreview').getBoundingClientRect(); return { dl: d.left, dr: d.right, dt: d.top, db: d.bottom, bb: b.bottom, pr: p.right, vh: innerHeight }; });
    assert(Math.abs(geo.dr - geo.pr) < 2, 'the drawer sits on the right edge of the piece area: ' + JSON.stringify(geo));
    assert(geo.dt >= geo.bb - 1, 'the drawer starts below the playback bar: ' + JSON.stringify(geo));
    assert(geo.db <= geo.vh + 1, 'the drawer stays inside the window: ' + JSON.stringify(geo));
    assert(geo.dl > dsheet0[0] + 100, 'the drawer covers only the right side');

    // Phrases: the toggle effects run as they did when the panel's own summary opened it.
    const phrasesChip = () => dp.evaluate(() => document.getElementById('fbSource').value === 'phrases');
    assert.equal(await phrasesChip(), false);
    await dp.locator('#phrasePanelBtn').click();
    assert.equal(await dp.locator('#phrasePanel').evaluate(e => e.open), true);
    assert.equal(await dp.locator('#phrasePanelBtn').getAttribute('aria-selected'), 'true');
    assert.equal(await dp.locator('#phraseInput').isVisible(), true, 'the Phrases controls show in the drawer');
    await dp.waitForFunction(() => document.getElementById('fbSource').value === 'phrases');
    assert.equal(await dp.locator('#patternControls').isVisible(), true, 'phrase pattern controls show');
    // Motifs: opening one closes the others and shows the motif controls.
    await dp.locator('#tagPanelBtn').click();
    assert.deepEqual(await dp.evaluate(() => ['tagPanel', 'phrasePanel', 'rhythmPanel', 'scriptPanel', 'variationsSection'].map(id => document.getElementById(id).open)), [true, false, false, false, false]);
    assert.equal(await dp.locator('#tagInput').isVisible(), true);
    assert.equal(await dp.locator('#phraseInput').isVisible(), false, 'the Phrases panel is gone');
    // Rhythm: its toggle rescans the piece.
    await dp.evaluate(() => { document.getElementById('rhythmSel').innerHTML = ''; });
    await dp.locator('#rhythmPanelBtn').click();
    await dp.waitForFunction(() => document.getElementById('rhythmSel').options.length > 0);
    assert.equal(await dp.locator('#tagPanel').evaluate(e => e.open), false);
    // Variations: its toggle re-checks the segment guardrail (a disabled Generate button is re-enabled).
    await dp.evaluate(() => { document.getElementById('varGenerate').disabled = true; });
    await dp.locator('#variationsTabBtn').click();
    await dp.waitForFunction(() => !document.getElementById('varGenerate').disabled);
    assert.equal(await dp.locator('#varGenerate').isVisible(), true);
    assert.equal(await dp.locator('#rhythmPanel').evaluate(e => e.open), false);
    assert.equal(await dp.evaluate(() => document.getElementById('variationsSection').open), true);
    // Script is a tab too.
    await dp.locator('#scriptPanelBtn').click();
    assert.equal(await dp.locator('#scriptText').isVisible(), true);
    assert.equal(await dp.evaluate(() => document.getElementById('variationsSection').open), false);
    // Chords: the chord window, suppression and what-if controls live in this tab.
    await dp.locator('#chordsTabBtn').click();
    for (const sel of ['.btn.toggle[data-for="chordWindowChk"]', '.btn.toggle[data-for="globalMatchChk"]', '#chordWindowChk', '#suppressPanel', '#windowPanel', '#chordWhatIfPanel', '.btn.toggle[data-for="suppressModeChk"]', '.btn.toggle[data-for="hearAllChk"]', '#recalculateChordsBtn']) assert.equal(await dp.locator('#chordsTab ' + sel).count(), 1, sel + ' is in the Chords tab');
    assert.equal(await dp.locator('#chordsTab .btn.toggle[data-for="suppressModeChk"]').isVisible(), true, 'Suppress notes is reachable');
    await dp.locator('#chordsTab .btn.toggle[data-for="chordWindowChk"]').click();
    assert.equal(await dp.locator('#windowPanel').isVisible(), true, 'the chord window opens from the drawer');
    await dp.locator('#chordsTab .btn.toggle[data-for="chordWindowChk"]').click();
    assert.equal(await dp.locator('#windowPanel').isVisible(), false);
    assert.equal(await dp.evaluate(() => ['tagPanel', 'phrasePanel', 'rhythmPanel', 'scriptPanel', 'variationsSection'].every(id => !document.getElementById(id).open)), true);
    assert.equal(await drawerSvgWidth(), dsvg0, 'switching tabs never changes the sheet width');

    // Keyboard: arrow keys move between tabs; Escape closes the drawer only from inside it.
    await dp.locator('#chordsTabBtn').focus();
    await dp.keyboard.press('ArrowRight');
    assert.equal(await dp.evaluate(() => document.activeElement.id), 'tagPanelBtn');
    assert.equal(await dp.locator('#tagPanel').evaluate(e => e.open), true, 'the arrow key opens the tab');
    await dp.keyboard.press('End');
    assert.equal(await dp.evaluate(() => document.activeElement.id), 'variationsTabBtn');
    await dp.keyboard.press('ArrowRight');
    assert.equal(await dp.evaluate(() => document.activeElement.id), 'chordsTabBtn', 'the arrows wrap');
    await dp.locator('#toolsBtn').focus();
    await dp.keyboard.press('Escape');
    assert.equal(await drawerOpen(), true, 'Escape with focus outside the drawer leaves it');
    await dp.locator('#tagPanelBtn').click();
    await dp.locator('#tagInput').focus();
    await dp.keyboard.press('Escape');
    assert.equal(await drawerOpen(), false, 'Escape inside closes the drawer');
    assert.equal(await dp.evaluate(() => document.activeElement.id), 'toolsBtn', 'focus returns to the opener');
    assert.equal(await dp.locator('#tagPanel').evaluate(e => e.open), false, 'closing the drawer closes the open panel');
    assert.equal(await dp.evaluate(() => localStorage.getItem('cupitor:music:layout:drawerTab')), '');
    assert.equal(await drawerSvgWidth(), dsvg0, 'closing leaves the sheet width alone');
    await dp.locator('#toolsBtn').click();
    assert.equal(await dp.locator('#tagPanelBtn').getAttribute('aria-selected'), 'true', 'Tools reopens the last tab');
    await dp.locator('#toolDrawer .drawer-close').click();
    assert.equal(await drawerOpen(), false, 'the close button closes the drawer');
    assert.equal(await dp.evaluate(() => document.activeElement.id), 'toolsBtn');

    // Width: drag the left edge; it is clamped and remembered.
    await dp.locator('#toolsBtn').click();
    await dp.locator('#rhythmPanelBtn').click();
    assert.equal(await dp.evaluate(() => localStorage.getItem('cupitor:music:layout:drawerTab')), 'rhythmPanel');
    const dw = () => dp.evaluate(() => document.getElementById('toolDrawer').getBoundingClientRect().width);
    const w0 = await dw();
    const hb = await dp.locator('#toolDrawer .drawer-resize').boundingBox();
    await dp.mouse.move(hb.x + hb.width / 2, hb.y + 200);
    await dp.mouse.down();
    await dp.mouse.move(hb.x - 80, hb.y + 200, { steps: 5 });
    await dp.mouse.up();
    const w1 = await dw();
    assert(Math.abs(w1 - (w0 + 80 + hb.width / 2)) < 12, `dragging left widens the drawer: ${w0} -> ${w1}`);
    assert.equal(await drawerSvgWidth(), dsvg0, 'resizing the drawer leaves the sheet width alone');
    const hb2 = await dp.locator('#toolDrawer .drawer-resize').boundingBox();
    await dp.mouse.move(hb2.x + 2, hb2.y + 200);
    await dp.mouse.down();
    await dp.mouse.move(2, hb2.y + 200, { steps: 5 });
    await dp.mouse.up();
    assert(await dw() <= 720, 'the width has a maximum');
    await dp.mouse.move((await dp.locator('#toolDrawer .drawer-resize').boundingBox()).x + 2, hb2.y + 200);
    await dp.mouse.down();
    await dp.mouse.move(1390, hb2.y + 200, { steps: 5 });
    await dp.mouse.up();
    assert(await dw() >= 280, 'the width has a minimum');
    const savedWidth = await dp.evaluate(() => Number(localStorage.getItem('cupitor:music:layout:drawerWidth')));
    assert(Math.abs(savedWidth - await dw()) <= 1, 'the width is savedWidth on release: ' + savedWidth);

    // A reload restores the tab and the width once the piece has rendered; the panel's toggle effects run.
    await dp.evaluate(() => { document.getElementById('rhythmSel').innerHTML = ''; });
    await dp.reload();
    await dp.locator('#osmdPreview svg').first().waitFor();
    await dp.locator('#toolDrawer').waitFor({ state: 'visible' });
    assert.equal(await dp.locator('#rhythmPanelBtn').getAttribute('aria-selected'), 'true', 'the savedWidth tab comes back');
    assert.equal(await dp.locator('#rhythmPanel').evaluate(e => e.open), true);
    await dp.waitForFunction(() => document.getElementById('rhythmSel').options.length > 0);
    assert(Math.abs(await dw() - savedWidth) <= 1, 'the savedWidth width comes back');
    assert.equal(await drawerSvgWidth(), dsvg0, 'a restored drawer leaves the sheet width alone');

    // Fullscreen keeps the drawer and the playback bar usable.
    // Real fullscreen needs a browser that grants it; a headless one answers "not granted", and these checks are skipped.
    await dp.locator('#previewFullscreenBtn').click();
    const realFullscreen = await dp.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 2000 }).then(() => true, () => false);
    await dp.waitForTimeout(600);
    if (!realFullscreen) console.log('SKIPPED: fullscreen not granted (drawer fullscreen checks)');
    if (realFullscreen) {
      assert.equal(await dp.evaluate(() => document.fullscreenElement.id), 'musicPreview');
      assert.equal(await dp.locator('#toolDrawer').isVisible(), true, 'the drawer is in fullscreen');
      assert.equal(await hits(dp, '#toolDrawer'), true, 'the drawer is on top in fullscreen');
      assert.equal(await hits(dp, '#playBtn'), true, 'the playback bar is usable in fullscreen');
      const fsGeo = await dp.evaluate(() => { const d = document.getElementById('toolDrawer').getBoundingClientRect(), b = document.getElementById('playbackBar').getBoundingClientRect(); return { dt: d.top, bb: b.bottom, dr: d.right, vw: innerWidth, db: d.bottom, vh: innerHeight }; });
      assert(fsGeo.dt >= fsGeo.bb - 1 && fsGeo.dr <= fsGeo.vw + 1 && fsGeo.db <= fsGeo.vh + 1, 'the drawer fits under the bar in fullscreen: ' + JSON.stringify(fsGeo));
      await dp.locator('#tagPanelBtn').click();
      assert.equal(await dp.locator('#tagInput').isVisible(), true, 'tabs work in fullscreen');
      await dp.locator('#previewFullscreenBtn').click();
      await dp.waitForFunction(() => !document.fullscreenElement);
    }
    await dp.close();

    // Fretboard strip: docked under the sheet, open beside any drawer tab; its controls, and the drawer stopping above it.
    const sp = await browser.newPage({ viewport: { width: 1400, height: 800 } });
    sp.setDefaultTimeout(20000);
    sp.on('pageerror', e => { if (!/not granted/.test(e.message)) errors.push(e.message); });
    await sp.route('**/*', serve);
    await sp.goto('http://127.0.0.1:3000/music.html');
    await sp.evaluate(() => { localStorage.removeItem('cupitor:music:layout:drawerTab'); });
    detailVoices = await sp.evaluate(async (source) => (m => m.inferChords(m.encodeMusicXml(source, { key: 'C' })).voices)(await import('./music-encoding.js')), score);
    await sp.goto('http://127.0.0.1:3000/music.html?piece=etude');
    await sp.locator('#osmdPreview svg').first().waitFor();
    const svgW = () => sp.evaluate(() => document.querySelector('#osmdPreview svg').getBoundingClientRect().width);
    const stripBox = () => sp.evaluate(() => { const r = document.getElementById('fretboardPanel').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height, vh: innerHeight }; });
    const stripVar = async h => { await sp.waitForFunction(h => Math.abs(document.getElementById('fretboardPanel').getBoundingClientRect().height - h) <= 1, h); assert.equal(await sp.evaluate(() => document.getElementById('musicPreview').style.getPropertyValue('--fb-strip-h')), '', 'the page keeps no strip-height variable'); };
    const fbOpen = () => sp.locator('#fretboardPanel').evaluate(e => e.open);

    // The strip: the last box of the piece area, under the sheet, one line when collapsed.
    assert.equal(await sp.locator('#musicPreview > #osmdPreview + #fretboardPanel').count(), 1, 'the strip follows the sheet in the piece area');
    const stripW0 = await svgW();
    const closedBox = await stripBox();
    assert(closedBox.h < 60, 'collapsed, the strip is a summary line: ' + closedBox.h);
    await stripVar(closedBox.h);   // the strip follows its content
    await sp.locator('#fretboardPanel > summary').click();
    await sp.locator('#fbSvg circle').first().waitFor();
    const openBox = await stripBox();
    assert(openBox.h > 150, 'open, the strip shows its controls: ' + openBox.h);
    await stripVar(openBox.h);
    assert.equal(await svgW(), stripW0, 'opening the strip leaves the sheet width alone');
    // It stays docked at the bottom of the window while the sheet scrolls.
    const docked = async () => { const b = await stripBox(); return b.bottom <= b.vh + 1 && b.top >= 0 && Math.abs(b.bottom - b.vh) < 2; };
    // 1e6 is past the end: the page's last scroll position, where nothing below the strip may show.
    for (const y of [0, 100, 1e6]) { await sp.evaluate(v => window.scrollTo(0, v), y); assert(await docked(), 'the strip stays docked at scroll ' + y + ': ' + JSON.stringify(await stripBox())); }
    await sp.evaluate(() => window.scrollTo(0, 0));
    await sp.locator('#fretboardPanel > summary').click();
    assert.equal(await fbOpen(), false);
    assert.equal(await svgW(), stripW0, 'collapsing the strip leaves the sheet width alone');
    await stripVar(closedBox.h);   // and shrinks with it
    await sp.locator('#fretboardPanel > summary').click();

    // Source: one labelled list, beside the Fullscreen button on the same row.
    assert.equal(await sp.locator('#fretboardPanel [role=radio]').count(), 0);
    assert.equal(await sp.locator('#fbSource').getAttribute('aria-label'), 'Fretboard source');
    assert.deepEqual(await sp.locator('#fbSource option').evaluateAll(es => es.map(e => e.value + ':' + e.textContent.trim())),
      ['fingering:Fingering', 'guessed:Chords', 'window:Window', 'matched:Motifs', 'phrases:Phrases']);
    assert.equal(await sp.locator('#fbSource').inputValue(), 'fingering', 'Fingering is the one selected at first');
    const topRow = await sp.evaluate(() => ['fbSource', 'fbFullscreen'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top + document.getElementById(id).getBoundingClientRect().height / 2)));
    assert(Math.abs(topRow[0] - topRow[1]) <= 4, 'the source list and Fullscreen share a row: ' + topRow);
    await sp.locator('#fbSource').selectOption('guessed');
    assert.equal(await sp.evaluate(() => document.getElementById('fretboardPanel').dataset.source), 'guessed');

    // The shape controls show for every source but Fingering.
    const shapes = () => sp.locator('#fbShapePrev').isVisible();
    assert.equal(await shapes(), true, 'shapes show for Chords');
    for (const name of ['window', 'matched', 'phrases']) { await sp.locator('#fbSource').selectOption(name); assert.equal(await shapes(), true, 'shapes show for ' + name); }
    await sp.locator('#fbSource').selectOption('fingering'); assert.equal(await shapes(), false, 'shapes are hidden for Fingering');
    assert.equal(await sp.locator('#fbFingerOpts').isVisible(), true);
    for (const id of ['fbFingerSheet', 'fbFingerAll', 'fbFingerString']) assert.equal(await sp.locator('#' + id).isVisible(), false, id + ' is behind the menu');
    // "Keep this fingering" changes the library: it shows only while the Library is in edit mode.
    assert.equal(await sp.locator('#fbFingerKeep').isVisible(), false, 'no Keep in read mode');
    await sp.evaluate(() => document.getElementById('libEditBtn').click());
    assert.equal(await sp.locator('#fbFingerKeep').isVisible(), true, 'Keep shows in edit mode');
    await sp.evaluate(() => document.getElementById('libEditBtn').click());
    assert.equal(await sp.locator('#fbFingerKeep').isVisible(), false);
    await openFbMenu(sp, 'More');
    for (const id of ['fbFingerAll', 'fbFingerSheet', 'fbFingerString']) assert.equal(await sp.locator('#' + id).isVisible(), true, id + ' is in the menu with Fingering');
    await sp.keyboard.press('Escape');
    await sp.locator('#fbSource').selectOption('guessed');
    assert.equal(await sp.locator('#fbFingerOpts').isVisible(), false);

    // Transport: one row.
    const tops = await sp.evaluate(() => ['#fbPrev', '#fbStepLabel', '#fbNext', '#fbPlayStep', '#fbPlay', '.fb-transport [data-for="fbAutoPlayChk"]'].map(q => Math.round(document.querySelector(q).getBoundingClientRect().top)));
    assert(Math.max(...tops) - Math.min(...tops) <= 8, 'one transport row: ' + tops);

    // Auto-play is a toggle in the transport row and drives its checkbox.
    await sp.locator('.fb-transport [data-for="fbAutoPlayChk"]').click();
    assert.equal(await sp.locator('#fbAutoPlayChk').isChecked(), true, 'the Auto-play toggle turns auto-play on');
    await sp.locator('.fb-transport [data-for="fbAutoPlayChk"]').click();
    assert.equal(await sp.locator('#fbAutoPlayChk').isChecked(), false, 'and off again');

    // One menu, behind the dots: the five settings, the chip options, the speed, Teach voice and Reset. There is no gear.
    assert.equal(await sp.locator('#fbSettingsMenuBtn').count(), 0);
    await openFbMenu(sp, 'More');
    const mbox = await sp.evaluate(() => { const r = document.getElementById('fbMoreMenu').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
    assert(mbox[0] >= 0 && mbox[1] <= mbox[2], 'the menu opens upward from the docked strip and fits the window: ' + mbox);
    assert.deepEqual((await sp.locator('#fbMoreMenu > label:visible, #fbMoreMenu > button:visible').allTextContents()).map(t => t.trim()),
      ['Suppressed', 'Match octave', 'Playable', 'Note names', 'Other frets', '3-note shapes', 'Root fret on chips', 'Speed', 'Teach voice…', 'Reset'], 'every item is a line of text');
    // Opening it focuses its first visible item (the Fingering-only rows are hidden); ArrowDown walks the rest.
    const focused = () => sp.evaluate(() => document.activeElement.id || document.activeElement.dataset.for);
    const walked = [await focused()];
    for (let i = 0; i < 9; i++) { await sp.keyboard.press('ArrowDown'); walked.push(await focused()); }
    assert.deepEqual(walked, ['fbSuppress', 'fbOctave', 'fbPlayable', 'fbNoteName', 'fbOtherFretsChk', 'fbThreeNotesChk', 'fbRootFretChk', 'fbSpeed', 'fbSpeed', 'fbSpeed'], 'the slider keeps its own arrow keys');
    for (const id of ['fbThreeNotesChk', 'fbRootFretChk']) assert.equal(await sp.locator('#' + id).isChecked(), true, id + ' is on at first');
    for (const id of ['fbTeachVoice', 'fbReset']) assert.equal(await sp.locator('#' + id).isVisible(), true, id + ' is in the menu');
    // A tick box in the menu can be ticked; Escape closes the menu and returns focus to its button.
    await sp.locator('#fbNoteName').check();
    assert.equal(await sp.locator('#fbNoteName').isChecked(), true);
    await openFbMenu(sp, 'More');
    await sp.keyboard.press('Escape');
    assert.equal(await sp.locator('#fbMoreMenu').isVisible(), false);
    assert.equal(await sp.evaluate(() => document.activeElement.id), 'fbMoreMenuBtn');

    // The drawer stops above the strip, and the strip follows the variation sheet (Variations tab open).
    await sp.locator('#toolsBtn').click();
    await sp.locator('#variationsTabBtn').click();
    await sp.locator('#segMenuBtn').click();
    await sp.fill('#segFrom', '1'); await sp.fill('#segTo', '2');
    await sp.keyboard.press('Escape');
    await sp.locator('#varGenerate').click();
    await sp.waitForFunction(() => !document.getElementById('varFret').disabled);
    await sp.locator('#varFret').click();
    await sp.waitForFunction(() => /^1 \/ \d+/.test(document.getElementById('fbStepLabel').textContent));
    assert.equal(await sp.locator('#toolDrawer').isVisible(), true, 'the Variations drawer is still open');
    assert.equal(await sp.locator('#variationsTabBtn').getAttribute('aria-selected'), 'true');
    assert.equal(await sp.locator('#fretboardPanel').isVisible(), true, 'the strip is visible beside it');
    const both = await sp.evaluate(() => ({ d: document.getElementById('toolDrawer').getBoundingClientRect().bottom, s: document.getElementById('fretboardPanel').getBoundingClientRect().top }));
    assert(both.d <= both.s + 1, 'the drawer stops above the strip: ' + JSON.stringify(both));
    assert.equal(await hits(sp, '#fbPlay'), true, 'the strip is not covered by the drawer');
    const varCursor = () => sp.evaluate(() => { const c = document.querySelector('#varSheet [id^="cursorImg"]'); return c ? c.style.left + '|' + c.style.display : null; });
    await sp.waitForFunction(() => { const c = document.querySelector('#varSheet [id^="cursorImg"]'); return c && c.style.display !== 'none'; });
    const cursor0 = await varCursor();
    await sp.locator('#fbNext').click();
    await sp.waitForFunction(b => { const c = document.querySelector('#varSheet [id^="cursorImg"]'); return c && (c.style.left + '|' + c.style.display) !== b; }, cursor0);
    // Fullscreen keeps the strip docked.
    await sp.locator('#previewFullscreenBtn').click();
    const realFs = await sp.waitForFunction(() => !!document.fullscreenElement, null, { timeout: 2000 }).then(() => true, () => false);
    await sp.waitForTimeout(500);
    if (!realFs) console.log('SKIPPED: fullscreen not granted (strip fullscreen checks)');
    if (realFs) {
      const fsBox = await stripBox();
      assert(Math.abs(fsBox.bottom - fsBox.vh) < 2, 'the strip is docked in fullscreen: ' + JSON.stringify(fsBox));
      await stripVar(fsBox.h);
      await sp.locator('#previewFullscreenBtn').click();
      await sp.waitForFunction(() => !document.fullscreenElement);
    }
    await sp.close();

    // The drawer never crosses the strip, even with the strip open and a lock row in it, at laptop sizes and after scrolling.
    for (const [w, h] of [[1280, 800], [1366, 768], [1366, 650]]) {
      const gp = await browser.newPage({ viewport: { width: w, height: h } });
      gp.setDefaultTimeout(20000);
      gp.on('pageerror', e => { if (!/not granted/.test(e.message)) errors.push(e.message); });
      await gp.route('**/*', serve);
      await gp.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await gp.locator('#osmdPreview svg').first().waitFor();
      await gp.locator('#fretboardPanel > summary').click();
      await gp.locator('#fbSource').selectOption('fingering');
      await gp.locator('#fbFingerOpts option').first().waitFor({ state: 'attached' });
      await gp.evaluate(() => { const row = document.getElementById('fbLockRow'); row.hidden = false; document.getElementById('fbLockList').innerHTML = Array.from({ length: 5 }, (_, i) => `<button type="button" class="fb-lock-opt fb-chip alt" aria-pressed="false">String ${i + 1} · around fret 8 · effort 9 · all notes fit</button>`).join(''); });   // a lock row as a real selection makes it
      await gp.locator('#toolsBtn').click();
      await gp.locator('#chordsTabBtn').click();
      for (const y of [0, 100000]) {
        const scrolledOnly = h < 700 && y === 0;   // a short window at scroll 0 cannot give drawer and strip both a usable height
        await gp.evaluate(v => window.scrollTo(0, v), y);
        await gp.waitForTimeout(300);
        const g = await gp.evaluate(() => { const d = document.getElementById('toolDrawer').getBoundingClientRect(), s = document.getElementById('fretboardPanel').getBoundingClientRect(), b = document.querySelector('#toolDrawer .drawer-body').getBoundingClientRect(); return { db: d.bottom, st: s.top, body: Math.min(b.bottom, s.top) - b.top, vh: innerHeight, sh: s.height }; });
        assert(g.db <= g.st + 1, `${w}x${h} scroll ${y}: the drawer stops above the strip ${JSON.stringify(g)}`);
        if (!scrolledOnly) assert(g.body >= 150, `${w}x${h} scroll ${y}: the drawer body is tall enough ${JSON.stringify(g)}`);
        const dia = await gp.evaluate(() => { const v = document.getElementById('fbSvg').getBoundingClientRect(), s = document.getElementById('fretboardPanel').getBoundingClientRect(), c = document.querySelector('#fretboardPanel .fb-scroll').getBoundingClientRect(); return { top: v.top, bottom: v.bottom, h: v.height, stripTop: s.top, stripBottom: s.bottom, rowsBottom: c.bottom }; });
        assert(dia.h >= 80 - 1 && dia.top >= dia.rowsBottom - 1 && dia.bottom <= dia.stripBottom + 1, `${w}x${h} scroll ${y}: the whole diagram is visible in the strip ${JSON.stringify(dia)}`);
        assert(g.sh <= g.vh * 0.4 + 2, `${w}x${h}: the strip is bounded ${JSON.stringify(g)}`);
        assert.equal(await hits(gp, '#fbPlay'), true, `${w}x${h} scroll ${y}: Play is reachable`);
        assert.equal(await hits(gp, '#fbMoreMenuBtn'), true, `${w}x${h} scroll ${y}: the menu button is reachable`);
      }
      if (h < 700) {
        // Lock rows taller than their box: scrolling the box keeps its place, so the last option can be reached.
        await gp.evaluate(() => { const rows = document.createElement('div'); rows.id = 'fbTestRows'; document.querySelector('#fretboardPanel .fb-scroll').appendChild(rows); rows.innerHTML = Array.from({ length: 30 }, (_, i) => `<button type="button" class="fb-lock-opt fb-chip alt" aria-pressed="false">Position ${i + 1} · effort 9 · all notes fit</button>`).join(''); });
        await gp.evaluate(v => window.scrollTo(0, v), 100000);
        await gp.evaluate(() => window.dispatchEvent(new Event('resize')));
        await gp.waitForTimeout(300);
        assert.equal(await gp.evaluate(() => { const b = document.querySelector('#fretboardPanel .fb-scroll'); return b.scrollHeight > b.clientHeight + 5; }), true, 'the lock rows overflow their box');
        await gp.evaluate(() => { document.querySelector('#fretboardPanel .fb-scroll').scrollTop = 100000; });
        await gp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100)))));
        const kept = await gp.evaluate(() => { const b = document.querySelector('#fretboardPanel .fb-scroll'), last = [...b.querySelectorAll('#fbTestRows .fb-lock-opt')].pop().getBoundingClientRect(), r = b.getBoundingClientRect(); return { top: b.scrollTop, inside: last.top >= r.top - 1 && last.bottom <= r.bottom + 1 }; });
        assert(kept.top > 0 && kept.inside, `${w}x${h}: scrolling the rows keeps its place and shows the last option ${JSON.stringify(kept)}`);
      }
      await gp.close();
    }
    // A sheet shorter than the window (one bar shown): the drawer runs from the playback bar down to the strip, never across it.
    {
      const sh = await browser.newPage({ viewport: { width: 1400, height: 900 } });
      sh.setDefaultTimeout(20000);
      sh.on('pageerror', e => { if (!/not granted/.test(e.message)) errors.push(e.message); });
      await sh.route('**/*', serve);
      await sh.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await sh.locator('#osmdPreview svg').first().waitFor();
      await sh.locator('#segMenuBtn').click();
      await sh.fill('#segFrom', '2'); await sh.fill('#segTo', '2');
      await sh.locator('#previewSegBtn').click();
      await sh.keyboard.press('Escape');
      await sh.waitForFunction(() => document.querySelectorAll('#osmdPreview .measure').length > 0 || document.querySelector('#osmdPreview svg'));
      await sh.locator('#toolsBtn').click();
      await sh.locator('#chordsTabBtn').click();
      const geometry = () => sh.evaluate(() => {
        const d = document.getElementById('toolDrawer').getBoundingClientRect(), s = document.getElementById('fretboardPanel').getBoundingClientRect(), b = document.getElementById('playbackBar').getBoundingClientRect();
        const x = d.left + d.width / 2, y = d.bottom - 3;
        const at = document.elementFromPoint(x, y);
        return { dt: d.top, db: d.bottom, bb: b.bottom, st: s.top, sb: s.bottom, vh: innerHeight, stripHit: !!at && document.getElementById('fretboardPanel').contains(at), drawerHit: !!at && document.getElementById('toolDrawer').contains(at) };
      });
      const settled = async () => { await sh.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))))); return geometry(); };
      for (const open of [false, true]) {
        if (open !== await sh.locator('#fretboardPanel').evaluate(e => e.open)) await sh.locator('#fretboardPanel > summary').click();
        const g = await settled();
        assert(g.st < g.vh - 40, `one-bar sheet, strip ${open ? 'open' : 'collapsed'}: the strip is not at the window bottom ${JSON.stringify(g)}`);
        assert(g.db <= g.st, `one-bar sheet, strip ${open ? 'open' : 'collapsed'}: the drawer ends above the strip ${JSON.stringify(g)}`);
        assert(Math.abs(g.dt - g.bb) <= 1, `one-bar sheet, strip ${open ? 'open' : 'collapsed'}: the drawer starts at the bar ${JSON.stringify(g)}`);
        assert.equal(g.drawerHit && !g.stripHit, true, `one-bar sheet, strip ${open ? 'open' : 'collapsed'}: the drawer's last rows hit-test as the drawer, not the strip`);
      }
      // The header grows (Piece key, Notes) or the bar wraps: the drawer top follows the bar without any scroll.
      for (const sel of ['#pieceKeyPanel', '#pieceNotesPanel']) {
        await sh.locator(sel + ' > summary').click();
        const g = await settled();
        assert(Math.abs(g.dt - g.bb) <= 1 && g.db <= g.st + 1, `${sel} open: the drawer top equals the bar bottom and it ends above the strip ${JSON.stringify(g)}`);
        await sh.locator(sel + ' > summary').click();
      }
      await sh.setViewportSize({ width: 900, height: 900 });
      const narrowG = await settled();
      assert(Math.abs(narrowG.dt - narrowG.bb) <= 1 && narrowG.db <= narrowG.st + 1, 'a wrapped bar: the drawer top equals the bar bottom ' + JSON.stringify(narrowG));
      await sh.close();
    }
    // Compare opened from the Phrases tab owns its Escape: one Escape closes it only, the next closes the drawer.
    {
      const cp = await browser.newPage({ viewport: { width: 1400, height: 900 } });
      cp.setDefaultTimeout(20000);
      cp.on('pageerror', e => { if (!/not granted/.test(e.message)) errors.push(e.message); });
      await cp.route('**/*', serve);
      await cp.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await cp.locator('#osmdPreview svg').first().waitFor();
      await cp.locator('#toolsBtn').click();
      await cp.locator('#phrasePanelBtn').click();
      await cp.locator('#cmpOpenBtn').click();
      assert.equal(await cp.locator('#cmpOverlay').isVisible(), true, 'Compare opens');
      assert.equal(await cp.evaluate(() => document.getElementById('cmpOverlay').contains(document.activeElement)), true, 'focus moves into the Compare overlay');
      // The Motifs panel's controls move into the overlay when the panel opens; wait for them before taking the overlay's last control.
      await cp.locator('#cmpMotifs #patternControls').waitFor();
      // Focus stays inside the overlay: Shift+Tab from its first control wraps to the last, Tab from the last wraps to the first.
      const inCmp = () => cp.evaluate(() => document.getElementById('cmpOverlay').contains(document.activeElement));
      await cp.keyboard.press('Shift+Tab');
      assert.equal(await inCmp(), true, 'Shift+Tab stays inside Compare');
      await cp.evaluate(() => { const o = document.getElementById('cmpOverlay'); const f = [...o.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter(e => !e.disabled && !e.closest('[hidden]') && e.getClientRects().length > 0); f[f.length - 1].focus(); window.__cmpFirst = f[0]; });
      await cp.keyboard.press('Tab');
      assert.equal(await cp.evaluate(() => document.activeElement === window.__cmpFirst), true, 'Tab from the last control wraps to the first');
      // The Motifs panel hosted in the overlay does not switch the drawer, and goes back when Compare closes.
      assert.equal(await cp.locator('#phrasePanelBtn').getAttribute('aria-selected'), 'true', 'hosting Motifs in Compare leaves the drawer on Phrases');
      // Focus that escapes by other means: Escape still closes Compare.
      await cp.evaluate(() => document.getElementById('phrasePanelBtn').focus());
      assert.equal(await inCmp(), false);
      await cp.keyboard.press('Escape');
      assert.equal(await cp.locator('#cmpOverlay').isVisible(), false, 'Escape closes Compare');
      assert.equal(await cp.locator('#toolDrawer').isVisible(), true, 'that Escape leaves the drawer open');
      assert.equal(await cp.evaluate(() => document.activeElement.id), 'cmpOpenBtn', 'focus returns to the Compare button');
      assert.equal(await cp.evaluate(() => !!document.getElementById('tagPanel').closest('#toolDrawer')), true, 'Motifs is back in the drawer after Compare closes');
      assert.equal(await cp.locator('#phrasePanelBtn').getAttribute('aria-selected'), 'true', 'the drawer still shows Phrases after Compare closes');
      await cp.keyboard.press('Escape');
      assert.equal(await cp.locator('#toolDrawer').isVisible(), false, 'the next Escape closes the drawer');
      // Focus left behind in the drawer while a modal overlay is open: the drawer ignores Escape, the overlay's owner handles it.
      await cp.locator('#toolsBtn').click();
      await cp.locator('#phrasePanelBtn').focus();
      await cp.evaluate(() => { const m = document.createElement('div'); m.id = 'testModal'; m.setAttribute('aria-modal', 'true'); document.body.appendChild(m); });
      await cp.keyboard.press('Escape');
      assert.equal(await cp.locator('#toolDrawer').isVisible(), true, 'the drawer ignores Escape while a modal overlay is open');
      await cp.close();
    }
    // A tall window shows the Chord window row of the Chords tab in full.
    const tp = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
    tp.setDefaultTimeout(20000);
    await tp.route('**/*', serve);
    await tp.goto('http://127.0.0.1:3000/music.html?piece=etude');
    await tp.locator('#osmdPreview svg').first().waitFor();
    await tp.locator('#fretboardPanel > summary').click();
    await tp.locator('#toolsBtn').click();
    await tp.locator('#chordsTabBtn').click();
    await tp.waitForTimeout(300);
    const rowFits = await tp.evaluate(() => { const r = document.querySelector('#chordsTab .btn.toggle[data-for="chordWindowChk"]').getBoundingClientRect(), b = document.querySelector('#toolDrawer .drawer-body').getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; });
    assert.equal(rowFits, true, 'the Chord window row is fully visible at 1400x1100');
    await tp.close();

    {
    // Phone (390x844): the preview is full-screen, the top bar is icons, and the tool drawer is a bottom sheet with a
    // Fretboard tab.
    const ph = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    ph.on('pageerror', e => errors.push(e.message));
    ph.setDefaultTimeout(20000);
    await ph.route('**/*', serve);
    await ph.goto('http://127.0.0.1:3000/music.html');
    await ph.locator('#topBar').waitFor();
    for (const id of ['tbCollapse', 'tbLibrary', 'tbSearch', 'tbPractice', 'themeBtn']) {
      const info = await ph.evaluate(q => { const b = document.getElementById(q); const r = b.getBoundingClientRect(); const txt = b.querySelector('.txt'); return { name: b.getAttribute('aria-label') || b.getAttribute('title') || '', w: r.width, textShown: !!txt && getComputedStyle(txt).display !== 'none', visible: r.width > 0 && r.height > 0 }; }, id);
      assert(info.name.length > 2, id + ' keeps an accessible name on a phone');
      assert(info.visible && info.w < 70 && !info.textShown, id + ' is an icon button on a phone ' + JSON.stringify(info));
    }
    assert(await ph.evaluate(() => document.getElementById('topBar').getBoundingClientRect().height) < 70, 'the top bar is one row of icons');
    await ph.goto('http://127.0.0.1:3000/music.html?piece=etude');
    await ph.locator('#osmdPreview svg').first().waitFor();
    const full = await ph.evaluate(() => { const r = document.getElementById('musicPreview').getBoundingClientRect(); return { position: getComputedStyle(document.getElementById('musicPreview')).position, left: r.left, width: r.width, height: r.height }; });
    assert(full.position === 'fixed' && full.left === 0 && full.width === 390 && full.height >= 0.9 * 844, 'the preview is full-screen on a phone ' + JSON.stringify(full));
    {
      // A small phone (360 px): nothing, the Search panel's chord chip included, makes the page wider than the screen.
      const sm = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
      await sm.route('**/*', serve);
      await sm.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await sm.locator('#osmdPreview svg').first().waitFor();
      await sm.locator('#chips .chordChip').first().waitFor({ state: 'attached' });
      const wide = await sm.evaluate(() => ({ page: document.documentElement.scrollWidth, inner: innerWidth }));
      assert.deepEqual(wide, { page: 360, inner: 360 }, 'the page is as wide as a 360 px phone');
      await sm.close();
    }
    const sheet = () => ph.evaluate(() => { const d = document.getElementById('toolDrawer'); if (d.hidden) return null; const r = d.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, height: r.height }; });
    assert.equal(await sheet(), null, 'the sheet starts closed');
    await ph.locator('#toolsBtn').click();
    const open = await sheet();
    assert(open && open.left === 0 && open.right === 390 && Math.abs(open.bottom - 844) <= 1 && open.height <= 0.7 * 844 + 1, 'the drawer is a bottom sheet of at most 70% height ' + JSON.stringify(open));
    const handle = await ph.evaluate(() => { const h = document.querySelector('#toolDrawer .drawer-resize'); const r = h.getBoundingClientRect(); return { orient: h.getAttribute('aria-orientation'), wide: r.width >= 100, flat: r.height <= 40, visible: r.width > 0 && r.height > 0 }; });
    assert.deepEqual(handle, { orient: 'horizontal', wide: true, flat: true, visible: true }, 'a drag handle sits on the sheet\'s top edge');
    // Dragging the handle up grows the sheet (to at most 70%); dragging it down past the bottom dismisses it.
    const hbox = await ph.locator('#toolDrawer .drawer-resize').boundingBox();
    const hx = hbox.x + hbox.width / 2, hy = hbox.y + hbox.height / 2;
    await ph.locator('#toolDrawer .drawer-resize').dispatchEvent('pointerdown', { clientX: hx, clientY: hy, pointerId: 1, isPrimary: true, bubbles: true });
    await ph.locator('#toolDrawer .drawer-resize').dispatchEvent('pointermove', { clientX: hx, clientY: hy - 800, pointerId: 1, isPrimary: true, bubbles: true });
    await ph.locator('#toolDrawer .drawer-resize').dispatchEvent('pointerup', { clientX: hx, clientY: hy - 800, pointerId: 1, isPrimary: true, bubbles: true });
    const grown = await sheet();
    assert(grown && grown.height > open.height && grown.height <= 0.7 * 844 + 1, 'dragging up grows the sheet within 70% ' + JSON.stringify(grown));
    await ph.locator('#toolDrawer .drawer-resize').dispatchEvent('pointerdown', { clientX: hx, clientY: 300, pointerId: 1, isPrimary: true, bubbles: true });
    await ph.locator('#toolDrawer .drawer-resize').dispatchEvent('pointermove', { clientX: hx, clientY: 900, pointerId: 1, isPrimary: true, bubbles: true });
    await ph.locator('#toolDrawer .drawer-resize').dispatchEvent('pointerup', { clientX: hx, clientY: 900, pointerId: 1, isPrimary: true, bubbles: true });
    assert.equal(await sheet(), null, 'dragging down past the bottom dismisses the sheet');
    // The close button and Escape (focus inside) close it.
    await ph.locator('#toolsBtn').click();
    assert(await sheet(), 'Tools opens the sheet again');
    await ph.locator('#toolDrawer .drawer-close').click();
    assert.equal(await sheet(), null, 'the close button closes the sheet');
    await ph.locator('#toolsBtn').click();
    await ph.locator('#tagPanelBtn').focus();
    await ph.keyboard.press('Escape');
    assert.equal(await sheet(), null, 'Escape closes the sheet');
    // The pinned Play and Pause stay usable while the sheet is open.
    await ph.locator('#toolsBtn').click();
    await ph.locator('#chordsTabBtn').click();
    await ph.locator('#phonePinBar #playBtn').click();
    await ph.waitForFunction(() => Tone.Transport.state === 'started');
    await ph.locator('#phonePinBar #pauseBtn').click();
    await ph.waitForFunction(() => Tone.Transport.state === 'paused');

    // The Fretboard tab shows the one #fretboardPanel in the sheet; the tabs keep their names and the panel keeps its toggle behaviour.
    await ph.locator('#toolDrawer .drawer-close').click();
    assert.equal(await ph.locator('#fbTabBtn').isVisible(), false, 'no Fretboard tab while the sheet is closed');
    await ph.locator('#toolsBtn').click();
    assert.equal(await ph.locator('#toolDrawer .drawer-tabs').getByRole('tab', { name: /Chords/ }).isVisible(), true, 'tabs show their names on a phone');
    await ph.evaluate(() => { window.__fb = document.getElementById('fretboardPanel'); });
    await ph.locator('#fbTabBtn').click();
    await ph.waitForFunction(() => document.querySelectorAll('#fbSvg *').length > 0);
    const inSheet = await ph.evaluate(() => { const p = document.getElementById('fretboardPanel'), d = document.getElementById('toolDrawer').getBoundingClientRect(), r = p.getBoundingClientRect(); return { same: p === window.__fb, parent: !!p.closest('#toolDrawer'), open: p.open, shown: r.width > 0 && r.height > 0, within: r.left >= d.left - 1 && r.right <= d.right + 1, svg: document.querySelectorAll('#fbSvg *').length > 0 }; });
    assert.deepEqual(inSheet, { same: true, parent: true, open: true, shown: true, within: true, svg: true }, 'the Fretboard tab shows the same panel, open, inside the sheet');
    assert((await sheet()).height <= 0.7 * 844 + 1, 'the Fretboard tab keeps the sheet within 70%');
    await ph.locator('#fbSource').selectOption('fingering');
    await ph.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length > 0);
    const phMarks = () => ph.evaluate(() => [...document.querySelectorAll('#osmdPreview .cf-fingering')].map(e => e.textContent).join(','));
    const phMarksBefore = await phMarks();
    await ph.locator('#chordsTabBtn').click();
    const back = await ph.evaluate(() => { const p = document.getElementById('fretboardPanel'); return { same: p === window.__fb, parent: p.parentElement.id, shown: p.getBoundingClientRect().height > 0 }; });
    assert.deepEqual(back, { same: true, parent: 'musicPreview', shown: false }, 'another tab puts the panel back in its place, out of the way on a phone');
    assert.equal(await phMarks(), phMarksBefore, 'the fingering marks stay on the sheet');
    await ph.locator('#fbTabBtn').click();
    assert.equal(await ph.evaluate(() => !!document.getElementById('fretboardPanel').closest('#toolDrawer')), true, 'the Fretboard tab brings it back');
    await ph.locator('#fbSource').selectOption('guessed');
    assert.equal(await ph.evaluate(() => document.getElementById('fretboardPanel').dataset.source), 'guessed', 'the source chips work in the sheet');
    assert.equal(await phMarks(), '', 'leaving Fingering clears the marks, as in the strip');
    await ph.locator('#fbSource').selectOption('fingering');
    await ph.waitForFunction(() => document.querySelectorAll('#osmdPreview .cf-fingering').length > 0);
    // Back to a wide window: the panel is the docked strip again and the Fretboard tab is gone.
    await ph.setViewportSize({ width: 1400, height: 900 });
    await ph.waitForFunction(() => document.getElementById('fretboardPanel').parentElement.id === 'musicPreview');
    const wide = await ph.evaluate(() => ({ same: document.getElementById('fretboardPanel') === window.__fb, strip: getComputedStyle(document.getElementById('fretboardPanel')).position, shown: document.getElementById('fretboardPanel').getBoundingClientRect().height > 0, tab: !document.getElementById('fbTabBtn').hidden && getComputedStyle(document.getElementById('fbTabBtn')).display !== 'none', current: document.querySelector('#toolDrawer .drawer-tabs [aria-selected="true"]') ? document.querySelector('#toolDrawer .drawer-tabs [aria-selected="true"]').id : null }));
    assert.deepEqual(wide, { same: true, strip: 'sticky', shown: true, tab: false, current: 'chordsTabBtn' }, 'at a wide window the panel is the docked strip, the Fretboard tab is gone and the drawer shows another tab');
    assert(await phMarks(), 'the fingering marks survive the width change');
    await ph.setViewportSize({ width: 390, height: 844 });

    // Every main control is reachable at 390x844: visible, enabled, on screen, and at most 2 clicks from the piece view.
    await ph.reload();
    await ph.locator('#osmdPreview svg').first().waitFor();
    const reach = [
      // [id, clicks to open it]
      ['previewCloseBtn'], ['previewFullscreenBtn'], ['playBtn'], ['pauseBtn'], ['tempoInput'], ['instrSel', 'playMenuBtn'], ['transposeKey', 'playMenuBtn'], ['toolsBtn'],
      ['segFrom', 'segMenuBtn'], ['segTo', 'segMenuBtn'], ['previewFullBtn', 'segMenuBtn'],
      ['viewMenu button.btn.toggle[data-for="chordChk"]', 'viewMenuBtn'], ['originalViewBtn', 'viewMenuBtn'],
      ['ytToggleBtn', 'mediaMenuBtn'], ['guessBtn', 'mediaMenuBtn'], ['addVocabBtn', 'mediaMenuBtn'],
      ['chordsTab .btn.toggle[data-for="chordWindowChk"]', 'toolsBtn', 'chordsTabBtn'],
      ['findPatternBtn', 'toolsBtn', 'tagPanelBtn'], ['addPhraseBtn', 'toolsBtn', 'phrasePanelBtn'], ['rhythmScanBtn', 'toolsBtn', 'rhythmPanelBtn'],
      ['scriptRunBtn', 'toolsBtn', 'scriptPanelBtn'], ['varGenerate', 'toolsBtn', 'variationsTabBtn'],
      ['fbSource', 'toolsBtn', 'fbTabBtn'], ['fbMoreMenuBtn', 'toolsBtn', 'fbTabBtn'], ['fbPlay', 'toolsBtn', 'fbTabBtn'], ['fbNext', 'toolsBtn', 'fbTabBtn'],
    ];
    for (const [target, ...clicks] of reach) {
      assert(clicks.length <= 2, target + ' needs at most 2 clicks');
      for (const c of clicks) { if (c === 'toolsBtn' && await sheet()) continue; await ph.locator('#' + c).click(); }
      const sel = '#' + target;
      const loc = ph.locator(sel).first();
      await loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(e => { throw new Error(target + ' cannot be scrolled to: ' + e.message.split('\n')[0]); });
      assert.equal(await loc.isVisible(), true, target + ' is visible');
      assert.equal(await loc.isEnabled(), true, target + ' is enabled');
      const box = await loc.boundingBox();
      assert(box && box.x >= -1 && box.x + box.width <= 391 && box.y >= -1 && box.y + box.height <= 845, target + ' is on screen ' + JSON.stringify(box));
      assert.equal(await ph.evaluate(q => { const el = document.querySelector(q); const r = el.getBoundingClientRect(); const top = document.elementFromPoint(Math.min(389, Math.max(1, r.left + r.width / 2)), Math.min(843, Math.max(1, r.top + r.height / 2))); return !!top && (el.contains(top) || (!!el.closest('label') && el.closest('label').contains(top))); }, sel), true, target + ' is not covered');
      await ph.keyboard.press('Escape');
      if (await sheet()) await ph.locator('#toolDrawer .drawer-close').click();
    }
    // The Fretboard menus open fully visible inside the sheet: every item is visible, enabled and hit at its centre.
    await ph.locator('#toolsBtn').click();
    await ph.locator('#fbTabBtn').click();
    await ph.locator('#fbSource').selectOption('fingering');
    const itemsReachable = async (menuBtn, menu, items) => {
      if (menuBtn) await ph.locator('#' + menuBtn).click();
      for (const q of items) {
        const loc = ph.locator(q).first();
        await loc.scrollIntoViewIfNeeded({ timeout: 3000 });
        assert.equal(await loc.isVisible(), true, q + ' is visible in ' + menu);
        assert.equal(await loc.isEnabled(), true, q + ' is enabled in ' + menu);
        const hit = await ph.evaluate(([qq]) => { const el = document.querySelector(qq); const r = el.getBoundingClientRect(); const d = document.getElementById('toolDrawer').getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { hit: !!top && el.contains(top), inSheet: r.top >= d.top - 1 && r.bottom <= d.bottom + 1 && r.left >= 0 && r.right <= 391 }; }, [q]);
        assert.deepEqual(hit, { hit: true, inSheet: true }, q + ' is hit and inside the sheet in ' + menu);
      }
      if (menuBtn) await ph.locator('#' + menuBtn).click();
    };
    assert.equal(await ph.locator('#fbSuppress').isVisible(), false, 'in the sheet the settings are behind the menu button too');
    const phTop = await ph.evaluate(() => ['fbSource', 'fbFullscreen'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    assert(Math.abs(phTop[0] - phTop[1]) <= 4, 'on a phone the source list and Fullscreen share a row: ' + phTop);
    await itemsReachable(null, 'the step row', ['.fb-transport [data-for="fbAutoPlayChk"]']);
    await itemsReachable('fbMoreMenuBtn', 'the menu', ['#fbSuppress', '#fbOctave', '#fbPlayable', '#fbNoteName', '#fbFingerStringLabel', '#fbReset', '#fbSpeed']);
    await ph.close();

    }

    // The phone Variations "Fretboard" button shows the Fretboard in the sheet.
    {
      const vp = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      vp.on('pageerror', e => errors.push(e.message));
      vp.setDefaultTimeout(20000);
      await vp.route('**/*', serve);
      await vp.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await vp.locator('#osmdPreview svg').first().waitFor();
      await vp.locator('#segMenuBtn').click();
      await vp.fill('#segFrom', '1'); await vp.fill('#segTo', '2');
      await vp.keyboard.press('Escape');
      await vp.locator('#toolsBtn').click();
      await vp.locator('#variationsTabBtn').click();
      await vp.locator('#varGenerate').click();
      await vp.waitForFunction(() => !document.getElementById('varFret').disabled);
      await vp.locator('#varFret').click();
      await vp.waitForFunction(() => document.getElementById('fbTabBtn').getAttribute('aria-selected') === 'true');
      const shown = await vp.evaluate(() => { const p = document.getElementById('fretboardPanel'), r = p.getBoundingClientRect(); return { inSheet: !!p.closest('#toolDrawer'), open: p.open, visible: r.width > 0 && r.height > 0, steps: /^1 \/ \d+/.test(document.getElementById('fbStepLabel').textContent) }; });
      assert.deepEqual(shown, { inSheet: true, open: true, visible: true, steps: true }, 'on a phone the Variations Fretboard button shows the captured steps in the sheet');
      await vp.close();
    }

    // A phone always starts with the column shown, whatever a wide window saved.
    {
      const hp = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      hp.on('pageerror', e => errors.push(e.message));
      hp.setDefaultTimeout(20000);
      await hp.route('**/*', serve);
      await hp.goto('http://127.0.0.1:3000/music.html');
      await hp.evaluate(() => localStorage.setItem('cupitor:music:layout:leftCollapsed', 'true'));
      await hp.reload();
      await hp.locator('#topBar').waitFor();
      assert.equal(await hp.evaluate(() => document.getElementById('leftCol').classList.contains('collapsed')), false, 'the phone home page shows the column');
      assert.equal(await hp.locator('#leftCol').isVisible(), true);
      assert.equal(await hp.evaluate(() => localStorage.getItem('cupitor:music:layout:leftCollapsed')), 'true', 'the saved wide-window choice is left alone');
      await hp.close();
    }

    // The phone breakpoint: CSS and script agree that 699 px is a phone and 700 px is not; a phone never saves the column's state.
    {
      const bp = await browser.newPage({ viewport: { width: 700, height: 844 } });
      bp.on('pageerror', e => errors.push(e.message));
      bp.setDefaultTimeout(20000);
      await bp.route('**/*', serve);
      await bp.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await bp.evaluate(() => localStorage.removeItem('cupitor:music:layout:leftCollapsed'));
      await bp.reload();
      await bp.locator('#osmdPreview svg').first().waitFor();
      await bp.locator('#toolsBtn').click();
      const probe = () => bp.evaluate(() => ({ drawer: getComputedStyle(document.getElementById('toolDrawer')).position, preview: getComputedStyle(document.getElementById('musicPreview')).position, fbTab: !document.getElementById('fbTabBtn').hidden, labelShown: getComputedStyle(document.querySelector('#tbLibrary .txt')).display !== 'none' }));
      assert.deepEqual(await probe(), { drawer: 'absolute', preview: 'static', fbTab: false, labelShown: true }, '700 px is the middle layout');
      await bp.setViewportSize({ width: 699, height: 844 });
      await bp.waitForFunction(() => !document.getElementById('fbTabBtn').hidden);
      assert.deepEqual(await probe(), { drawer: 'fixed', preview: 'fixed', fbTab: true, labelShown: false }, '699 px is the phone layout');
      await bp.goto('http://127.0.0.1:3000/music.html');   // no piece open: on a phone an open piece covers the top bar
      await bp.evaluate(() => localStorage.removeItem('cupitor:music:layout:leftCollapsed'));
      await bp.locator('#tbCollapse').click();
      await bp.locator('#tbCollapse').click();
      assert.equal(await bp.evaluate(() => localStorage.getItem('cupitor:music:layout:leftCollapsed')), null, 'a phone does not save the column state');
      await bp.setViewportSize({ width: 700, height: 844 });
      await bp.waitForFunction(() => document.getElementById('fbTabBtn').hidden);
      await bp.locator('#tbCollapse').click();
      assert.equal(await bp.evaluate(() => localStorage.getItem('cupitor:music:layout:leftCollapsed')), null, '700-1099 px does not save the column state either');
      await bp.setViewportSize({ width: 1100, height: 844 });
      await bp.locator('#tbCollapse').click();
      assert.notEqual(await bp.evaluate(() => localStorage.getItem('cupitor:music:layout:leftCollapsed')), null, '1100 px saves it');
      await bp.close();
    }

    // Phone, Chord window on: its pinned controls stay at the bottom of the screen, above the sheet and never over it.
    {
      const wp = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      wp.on('pageerror', e => errors.push(e.message));
      wp.setDefaultTimeout(20000);
      await wp.route('**/*', serve);
      await wp.goto('http://127.0.0.1:3000/music.html?piece=etude');
      await wp.locator('#osmdPreview svg').first().waitFor();
      await wp.locator('#toolsBtn').click();
      await wp.locator('#chordsTabBtn').click();
      await wp.locator('#chordsTab .btn.toggle[data-for="chordWindowChk"]').click();
      const win = () => wp.evaluate(() => {
        const p = document.getElementById('windowPanel'), r = p.getBoundingClientRect(), d = document.getElementById('toolDrawer'), dr = d.getBoundingClientRect();
        const hit = (q) => { const el = document.querySelector(q), b = el.getBoundingClientRect(), t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return b.width > 0 && !!t && el.contains(t); };
        return { parent: p.parentElement.id, h: r.height, top: r.top, bottom: r.bottom, sheetOpen: !d.hidden, sheetTop: d.hidden ? null : dr.top, nudge: hit('#winMoveL') && hit('#winMoveR') && hit('#winExpand') && hit('#captureWindowBtn'), toggles: d.hidden ? null : hit('#chordsTab [data-for="chordWindowChk"]') && hit('#chordsTab [data-for="globalMatchChk"]') };
      });
      const settle = () => wp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150)))));
      await settle();
      let w = await win();
      assert(w.sheetOpen && w.h > 20 && w.bottom <= w.sheetTop + 1, 'sheet open on Chords: the pinned panel sits above the sheet, not over it ' + JSON.stringify(w));
      assert.equal(w.toggles, true, 'sheet open: the Chord window and Global toggles are hit');
      assert.equal(w.nudge, true, 'sheet open: the nudge buttons and Capture are hit');
      await wp.locator('#toolDrawer .drawer-close').click();
      await settle();
      w = await win();
      assert(!w.sheetOpen && w.h > 20 && w.bottom > 800, 'sheet closed: the panel stays pinned at the bottom ' + JSON.stringify(w));
      assert.equal(w.nudge, true, 'sheet closed: the nudge buttons and Capture are hit');
      await wp.setViewportSize({ width: 1400, height: 900 });
      await wp.waitForFunction(() => document.getElementById('windowPanel').parentElement.id === 'chordsTab');
      await wp.close();
    }

    // Library rows: one line per piece, tags only when set and edited on demand, compact controls above the list.
    for (const [w, h] of [[1400, 900], [390, 844]]) {
      const saved = indexJson;
      const lp = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700 });
      lp.on('pageerror', e => errors.push(e.message));
      lp.setDefaultTimeout(20000);
      await lp.route('**/*', serve);
      await lp.goto('http://127.0.0.1:3000/music.html');
      const titles = ['Moonlight Sonata, first movement, a deliberately very long title that cannot fit', 'Eighths', 'Canon'];
      indexJson = await lp.evaluate(async ({ source, titles }) => {
        const { computeChanges } = await import('./music-index.js');
        const idx = computeChanges({ system: 'western', pieces: titles.map((t, i) => ({ id: 'p' + i, title: t, format: 'musicxml', source, key: 'C' })), currentIndex: [] }).index;
        return idx;
      }, { source: score, titles });
      const untagged = indexJson;
      await lp.goto('http://127.0.0.1:3000/music.html');
      await lp.locator('#tbLibrary').click();
      await lp.evaluate(() => { document.getElementById('managerSection').open = true; });
      await lp.locator('#pieceList .lib-row').first().waitFor();
      await enterLibraryEdit(lp);
      const tag0 = `${w}px: `;
      const topRows = () => lp.evaluate(() => new Set([...document.querySelectorAll('#managerSection > .controls, #managerSection > .lib-filters, #managerSection > #tagFilterBar')].filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().top))).size);
      assert.equal(await topRows(), 2, tag0 + 'with no tags the controls take exactly 2 rows');
      assert.equal(await lp.locator('#tagFilterBar').evaluate(e => getComputedStyle(e).display), 'none', tag0 + 'the tag filter is not displayed without tags');
      // A pending (new) piece stays on one line.
      await lp.locator('#addTextBtn').click();
      await lp.locator('#textInput').fill('A new pending piece with a deliberately very long title that cannot fit on one line\nC D E F');
      await lp.locator('#textInput').blur();
      await lp.locator('#pieceList .lib-pending').waitFor();
      const pend = await lp.evaluate(() => { const r = document.querySelector('#pieceList .lib-pending'), t = r.querySelector('.lib-title'); return { clipped: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1, overflow: r.scrollWidth > r.clientWidth + 1 }; });
      assert(!pend.clipped && !pend.overflow, tag0 + 'a pending row shows its whole title ' + JSON.stringify(pend));
      indexJson = untagged.map((e, i) => i === 1 ? { ...e, tags: ['etude'] } : e);
      await lp.goto('http://127.0.0.1:3000/music.html');
      await lp.locator('#tbLibrary').click();
      await lp.evaluate(() => { document.getElementById('managerSection').open = true; });
      await lp.locator('#pieceList .lib-row').first().waitFor();
      const mainLine = () => lp.evaluate(() => [...document.querySelectorAll('#pieceList .lib-row')].map(row => {
        const t = row.querySelector('.lib-title'), main = row.querySelector('.lib-main').getBoundingClientRect();
        const btns = [...row.querySelectorAll(':scope > button, :scope > .lib-unpushed')].filter(e => e.getClientRects().length).map(e => e.getBoundingClientRect());
        return { id: row.querySelector('.sel').dataset.id, clipped: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1,
          beside: btns.every(b => b.left >= main.right - 1 && b.top < main.bottom), overflow: row.scrollWidth > row.clientWidth + 1 };
      }));
      const tag = `${w}px: `;
      for (const r of await mainLine()) {
        assert(!r.clipped, tag + 'the whole title of ' + r.id + ' shows ' + JSON.stringify(r));
        assert(r.beside, tag + 'the buttons of ' + r.id + ' sit beside the title ' + JSON.stringify(r));
        assert(!r.overflow, tag + r.id + ' does not overflow');
      }
      assert.equal(await lp.locator('#pieceList .lib-row').nth(0).locator('.lib-tags').count(), 0, tag + 'an untagged row has no tag line');
      assert.equal(await lp.locator('#pieceList .lib-row').nth(1).locator('.lib-tags .tagPill').innerText(), 'etude', tag + 'a tagged row shows its tag');
      assert(await lp.locator('#pieceList .lib-row').nth(0).locator('.lib-title').getAttribute('title'), tag + 'the title keeps its full text in title');
      const rows = await lp.evaluate(() => { const top = document.getElementById('managerSection'); const tops = new Set([...top.querySelectorAll(':scope > .controls, :scope > .lib-filters, :scope > #tagFilterBar')].filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().top))); return tops.size; });
      assert(rows <= 3, tag + 'the controls above the list take at most 3 rows ' + rows);
      if (w >= 700) {
        const ctl = await lp.evaluate(() => [...document.querySelectorAll('#managerSection > .controls, #managerSection > .lib-filters')].map(e => e.getBoundingClientRect().height));
        assert(ctl.every(x => x < 60), tag + 'each control row is one line ' + JSON.stringify(ctl));
      }
      const row = lp.locator('#pieceList .lib-row').nth(1), box = row.locator('.pieceTags'), sel = row.locator('.sel');
      assert.equal(await box.isVisible(), false, tag + 'the tag box starts hidden');
      const btns = await lp.locator('#pieceList button').evaluateAll(bs => bs.filter(b => !b.classList.contains('tagPill')).map(b => [b.getAttribute('aria-label'), b.title]));
      assert(btns.length && btns.every(([a, t]) => a && t), tag + 'every icon button has a label and a title ' + JSON.stringify(btns));
      await row.locator('.pieceTagsBtn').click();
      assert.equal(await box.isVisible(), true, tag + 'the tag button shows the box');
      assert.equal(await lp.evaluate(() => document.activeElement.classList.contains('pieceTags')), true, tag + 'and focuses it');
      await box.fill('etude, scales'); await box.press('Enter');
      const row2 = lp.locator('#pieceList .lib-row').nth(1);
      await row2.locator('.tagPill', { hasText: 'scales' }).waitFor();
      await lp.waitForFunction(() => document.activeElement.classList.contains('pieceTagsBtn'));
      assert.equal(await lp.evaluate(() => document.activeElement.closest('.lib-row').querySelector('.sel').dataset.id), 'p1', tag + 'after a save focus is on that row\'s tag button');
      const st = await lp.evaluate(() => { const s = document.getElementById('status').getBoundingClientRect(); const others = [...document.querySelectorAll('#managerSection .controls > button')].filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect().bottom); return { top: s.top, h: s.height, buttonsBottom: Math.max(...others) }; });
      assert(st.h > 0 && st.top >= st.buttonsBottom - 1, tag + 'the status sits on its own line under the buttons ' + JSON.stringify(st));
      assert.equal(await row2.locator('.sel').isChecked(), false, tag + 'saving tags does not toggle the row');
      assert.equal(await row2.locator('.pieceTags').isVisible(), false, tag + 'the box hides after a save');
      for (const r of await mainLine()) assert(!r.clipped && r.beside && !r.overflow, tag + 'after a save (not pushed) ' + r.id + ' shows its whole title with the buttons beside it ' + JSON.stringify(r));
      await row2.locator('.pieceTagsBtn').click();
      await row2.locator('.pieceTags').fill('junk'); await row2.locator('.pieceTags').press('Escape');
      assert.equal(await row2.locator('.pieceTags').inputValue(), 'etude, scales', tag + 'Escape restores the tags');
      assert.equal(await row2.locator('.pieceTags').isVisible(), false, tag + 'Escape hides the box');
      assert.equal(await lp.evaluate(() => document.activeElement.classList.contains('pieceTagsBtn')), true, tag + 'Escape focuses the tag button');
      await row2.locator('.tagPill').first().click();
      assert.equal(await row2.locator('.pieceTags').isVisible(), true, tag + 'a chip opens the editor');
      assert.equal(await row2.locator('.sel').isChecked(), false, tag + 'a chip click does not toggle the row');
      await row2.locator('.pieceTags').press('Escape');
      assert.equal(await lp.locator('#tagFilterBar .tagChip').count() > 0, true, tag + 'the tag filter shows when tags exist');
      await lp.close();
      indexJson = saved;
    }

    assert.deepEqual(errors, []);
    console.log('Page shell: ids kept, top bar views, Practice log panel, collapse re-lays out the sheet and is remembered, narrow default collapsed; tool drawer overlays the sheet, becomes a bottom sheet with a Fretboard tab on a phone, tabs run the panels\' toggle effects, Escape/close/width/restore, fullscreen; Fretboard strip docked with its radios, menus and shape controls, the drawer stops above it');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
