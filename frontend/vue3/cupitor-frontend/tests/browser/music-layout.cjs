// The music page shell: a top bar, a collapsible left column (Library or Search) beside the piece area, and the
// Practice log as a panel. Every element id the page had before the regrouping stays, the sheet re-lays out when the
// column collapses or expands, and search -> open result still lights the matched notes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serveFixtures } = require('./language-dialogs.cjs');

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
  "combineSaveBtn", "dimAllBtn", "dimConnChk", "endNextBtn", "endPrevBtn", "fabIcon", "fabPlay", "fabTag", "fbAutoPlayChk",
  "fbCombos", "fbFingerKeep", "fbFingerMsg", "fbFingerOpts", "fbFingerRow", "fbFingerSheet", "fbFingerString", "fbFingerTab",
  "fbFingerTabLabel", "fbFullscreen", "fbLockChips", "fbLockLabel", "fbLockList", "fbLockRow", "fbMsg", "fbNext", "fbNoteName",
  "fbOctave", "fbPaths", "fbPlay", "fbPlayStep", "fbPlayable", "fbPrev", "fbReset", "fbShapeLabel", "fbShapeNext", "fbShapePrev",
  "fbSpeed", "fbSrcFingering", "fbSrcGuessed", "fbSrcMatched", "fbSrcPhrases", "fbSrcWindow", "fbStepLabel", "fbSuppress",
  "fbSvg", "findPatternBtn", "followChk", "fretboardPanel", "globalMatchChk", "guessBtn", "guessEndSec", "guessSec",
  "hearAllChk", "instrSel", "keyFilterBar", "loopChk", "loopGapSec", "managerSection", "maxGap", "maxResults", "mediaRow",
  "melodyMode", "melodyTokens", "metroChk", "metroPlayChk", "metroVol", "musicPreview", "nameFilter", "nameFilterCount",
  "noteButtons", "noteNameChk", "notesAnyKey", "notesBeat", "notesExact", "notesMode", "notesNoteButtons", "notesTokens",
  "originalViewBtn", "osmdPreview", "patIntervalBasis", "patKey", "patMode", "patProportional", "patternControls", "patternMsg",
  "pauseBtn", "phraseAlignBtn", "phraseFrom", "phraseInput", "phraseList", "phraseMsg", "phrasePanel", "phrasePanelBtn",
  "phrasePlayMode", "phrasePlayRow", "phraseTo", "phraseVisBtn", "pieceKeyAutomatic", "pieceKeyBadge", "pieceKeyOverride",
  "pieceKeyPanel", "pieceKeySaveBtn", "pieceKeySaveStatus", "pieceList", "pieceNote", "pieceNoteSummary", "pieceNotesPanel",
  "pitchTol", "plAddField", "plClear", "plEntries", "plFieldName", "plFieldNames", "plFieldRows", "plFieldStatus",
  "plFieldValue", "plFormMsg", "plGoal", "plNotes", "plOverview", "plPiece", "plSave", "plStatus", "plViewEntries",
  "plViewOverview", "plWeek", "playBtn", "playTagsBtn", "practiceList", "practiceSection", "previewCloseBtn", "previewFullBtn",
  "previewFullscreenBtn", "previewMsg", "previewSegBtn", "previewTitle", "rebuildBtn", "recalculateChordsBtn", "registerChips",
  "results", "retryBtn", "rgAddBtn", "rgGap", "rgList", "rgMsg", "rgName", "rgPlayAllBtn", "rgRanges", "rgViewBtn", "rhythmMsg",
  "rhythmPanel", "rhythmPanelBtn", "rhythmPlayMode", "rhythmProportional", "rhythmScanBtn", "rhythmSel", "rhythmUnit",
  "scriptAskBtn", "scriptBuildBtn", "scriptBuilder", "scriptDoing", "scriptErrors", "scriptGap", "scriptGutter", "scriptHelp",
  "scriptHelpBtn", "scriptLineNos", "scriptLineRun", "scriptMsg", "scriptNextBtn", "scriptPanel", "scriptPanelBtn", "scriptPos",
  "scriptPrevBtn", "scriptRunBtn", "scriptSay", "scriptStage", "scriptStopBtn", "scriptText", "searchBtn", "searchMsg",
  "searchPanel", "searchView", "segFrom", "segTo", "srcSel", "startDelaySec", "startNextBtn", "startPrevBtn", "status",
  "strictExt", "suppressHint", "suppressModeChk", "suppressPanel", "systemLabel", "tagCheckAllBtn", "tagFilterBar", "tagInput",
  "tagList", "tagModeChk", "tagOptions", "tagPanel", "tagPanelBtn", "tagVisBtn", "tempoInput", "textInput", "themeBtn",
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
async function serve(route) {
  const url = new URL(route.request().url());
  if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
  if (url.pathname.includes('/db/music/')) {
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: indexJson });
    if (url.pathname.includes('/details/')) return route.fulfill({ json: { format: 'musicxml', source: score, voices: [], meta: { id: 'etude', title: 'etude', key: 'C' } } });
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

    // The top bar holds the title, the view buttons and the theme toggle.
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
    await page.locator('input[name="searchMode"][value="notes"]').check();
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

    // Piece header, playback bar and menus.
    for (const id of ['previewTitle', 'pieceKeyBadge', 'pieceNotesPanel', 'previewFullscreenBtn', 'previewCloseBtn']) assert.equal(await page.locator('#pieceHeader #' + id).count(), 1, id + ' is in the piece header');
    assert.equal(await page.locator('#playbackBar #transport #playBtn').count(), 1, 'the transport is in the playback bar');
    assert.equal(await page.locator('#playbackBar #viewMenu #viewOptions').count(), 1, 'View options are in the View menu');
    assert.equal(await page.locator('#playbackBar #mediaMenu #mediaRow').count(), 1, 'media controls are in the Media menu');
    assert.equal(await page.locator('#playbackBar #segMenu #segFrom').count(), 1, 'the bar range is in the Bars menu');
    assert.equal(await page.locator('#segMenuLabel').textContent(), '1 – 1', 'the Bars button shows the opened result range');
    assert.equal(await page.locator('#segMenuBtn').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#viewMenu').isVisible(), false, 'menus start closed');

    // The bar stays in view under the top bar while the sheet scrolls.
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
    await page.locator('#fbSrcFingering').click();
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

    assert.deepEqual(errors, []);
    console.log('Page shell: ids kept, top bar views, Practice log panel, collapse re-lays out the sheet and is remembered, narrow default collapsed');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
