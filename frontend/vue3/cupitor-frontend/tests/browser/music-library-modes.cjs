// The music Library's read and edit modes: read is the default and shows no editing control, the mode is kept on the
// device, a title opens its piece in read mode and ticks it in edit mode, leaving edit mode closes open editors without
// saving, and the phone width.
// SCREENSHOT_DIR saves both modes at 1280 px and 390 px.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serveFixtures } = require('./language-dialogs.cjs');

const piece = (id, title, folder, extra) => ({ id, title, format: 'note-text', key: 'C', guessedKey: 'C major', ...(folder ? { folder } : {}), ...extra });
const library = [
  piece('maj7', 'Major sevenths', 'Chords'),
  piece('book', 'Etude book', 'Chords', { pieceCount: 3 }),
  piece('moon', 'Moonlight Sonata, first movement, a deliberately very long title that wraps', '', { tags: ['etude', 'slow'] }),
  piece('canon', 'Canon'),
];

async function serve(route) {
  const url = new URL(route.request().url());
  if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
  if (url.pathname.includes('/db/music/')) {
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: library });
    if (url.pathname.includes('/details/')) return route.fulfill({ json: { format: 'note-text', source: 'C4 E4 G4 B4', voices: [], meta: {} } });
    return route.fulfill({ json: [] });
  }
  return serveFixtures(route);
}

// Every control that edits the library.
const EDIT_ONLY = ['#pieceList .sel', '#addXmlBtn', '#addTextBtn', '#rebuildBtn', '#textInput', '#moveTickedBtn', '#currentFolderChip',
  '#pieceList .previewBtn', '#pieceList .pieceTagsBtn', '#pieceList .pieceMove', '#pieceList .pieceSplit', '#pieceList .pieceDel',
  '#pieceList .pieceRevert', '#pieceList .folderRename', '#pieceList .pieceTags', '#managerSection .lib-picker', '#pieceList button.tagPill'];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH, headless: true });
  const errors = [];
  const shots = process.env.SCREENSHOT_DIR;
  const showLibrary = async (page) => {
    await page.locator('#tbLibrary').click();
    await page.locator('#pieceList .lib-row').first().waitFor({ state: 'attached' });
  };
  const open = async (options) => {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', serve);
    await page.goto('http://127.0.0.1:3000/music.html');
    await showLibrary(page);
    return page;
  };
  try {
    const page = await open({ viewport: { width: 1280, height: 900 } });
    const toggle = page.locator('#libEditBtn');
    const row = id => page.locator(`#pieceList .lib-row:has(.sel[data-id="${id}"])`);
    const head = p => page.locator(`#pieceList .folderToggle[data-path="${p}"]`);
    const shownEditControls = () => page.evaluate(sels => sels.filter(s => [...document.querySelectorAll(s)].some(e => e.getClientRects().length)), EDIT_ONLY);
    const reading = async () => (await toggle.getAttribute('aria-pressed')) === 'false';
    const title = () => page.locator('#previewTitle').innerText();
    const opens = async (name, click) => {
      await page.locator('#previewTitle').evaluate(e => { e.textContent = ''; });
      await click();
      await page.waitForFunction(t => document.getElementById('previewTitle').textContent === t, name, { timeout: 3000 })
        .catch(async () => assert.fail(`${name} did not open; the preview title is "${await title()}"`));
    };
    const tagLabels = () => row('moon').locator('.lib-tags').innerText().then(t => t.split(/\s+/).filter(Boolean));
    const stored = id => page.evaluate(id => new Promise((resolve, reject) => {
      const req = indexedDB.open('cupitor-music');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const get = req.result.transaction('entries').objectStore('entries').get('western:' + id);
        get.onsuccess = () => { req.result.close(); resolve(get.result ? get.result.entry : null); };
      };
    }), id);

    // Read mode is the default: no editing control shows; titles, keys, tags and folders do.
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await shownEditControls(), []);
    assert.equal(await page.locator('#retryBtn').isVisible(), false, 'nothing to push');
    for (const sel of ['#nameFilter', '#keyFilterSel', '#tagFilterBar .tagChip']) assert.equal(await page.locator(sel).first().isVisible(), true, sel);
    assert.equal(await row('moon').locator('.lib-view .key-badge').isVisible(), true);
    assert.deepEqual(await tagLabels(), ['etude', 'slow']);
    assert.equal(await page.locator('#pieceList label button').count(), 0, 'no button inside a label');

    // The title is a button that opens the piece, by click and by keyboard.
    const openButton = name => page.locator('#pieceList').getByRole('button', { name, exact: true });
    await opens('Canon', () => openButton('Canon').click());
    await opens(library[2].title, () => openButton(library[2].title).press('Enter'));

    // A tap anywhere else on a row does nothing.
    await page.locator('#previewTitle').evaluate(e => { e.textContent = ''; });
    await row('moon').locator('.lib-view .key-badge').click();
    await row('moon').locator('.tagLabel').last().click();
    await row('canon').click({ position: { x: 300, y: 5 } });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#previewTitle').textContent(), '', 'nothing opened');
    assert.equal(await page.locator('#pieceList .sel:checked').count(), 0);

    // A folder header opens and closes the folder and does not make it current.
    await head('Chords').click();
    assert.equal(await head('Chords').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#pieceList .lib-folderhead.current').count(), 0);
    await head('Chords').click();
    assert.equal(await head('Chords').getAttribute('aria-expanded'), 'false');
    await head('Chords').click();

    // The toggle shows the editing controls.
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#currentFolderChip').isVisible(), false, 'reading set no current folder');
    for (const sel of ['#pieceList .sel', '#addXmlBtn', '#addTextBtn', '#rebuildBtn', '#pieceList .previewBtn', '#pieceList .pieceTagsBtn',
      '#pieceList .pieceMove', '#pieceList .pieceSplit', '#pieceList .pieceDel', '#pieceList .folderRename', '#pieceList button.tagPill']) {
      assert.equal(await page.locator(sel).first().isVisible(), true, sel);
    }
    assert.deepEqual(await tagLabels(), ['etude', 'slow'], 'each tag shows once');
    // In edit mode a title ticks its box, which is named after the piece; ▶ opens it.
    assert.equal(await page.getByRole('checkbox', { name: 'Canon', exact: true }).count(), 1, 'the tick box is named by the title');
    await page.locator('#previewTitle').evaluate(e => { e.textContent = ''; });
    await row('canon').locator('.lib-title').click();
    assert.equal(await row('canon').locator('.sel').isChecked(), true, 'a title click ticks');
    assert.equal(await page.locator('#previewTitle').textContent(), '', 'and opens nothing');
    await row('canon').locator('.lib-title').click();
    assert.equal(await row('canon').locator('.sel').isChecked(), false);
    await opens('Canon', () => row('canon').locator('.previewBtn').click());

    // Leaving edit mode cancels an open tag box without saving what was typed.
    await row('canon').locator('.pieceTagsBtn').click();
    await row('canon').locator('.pieceTags').fill('unsaved');
    await toggle.click();
    assert.equal(await reading(), true);
    assert.deepEqual(await shownEditControls(), []);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'libEditBtn', 'the focus is on the toggle');
    await toggle.click();
    assert.equal(await row('canon').locator('.pieceTags').isVisible(), false);
    assert.equal(await row('canon').locator('.pieceTags').inputValue(), '');
    assert.equal(await stored('canon'), null, 'the tags were not saved');

    // It also removes the folder picker and closes the note-text box.
    await row('canon').locator('.pieceMove').click();
    await page.locator('.lib-picker input').fill('Nowhere');
    await page.locator('#addTextBtn').click();
    await toggle.click();
    await toggle.click();
    assert.equal(await page.locator('.lib-picker').count(), 0);
    assert.equal(await page.locator('#textInput').isVisible(), false);
    assert.equal(await stored('canon'), null);

    // Changes waiting to be pushed: the mark and the Push button stay in read mode.
    await row('canon').locator('.pieceMove').click();
    await page.locator('.lib-picker input').fill('Favourites');
    await page.locator('.lib-picker input').press('Enter');
    await row('canon').locator('.lib-unpushed').waitFor();
    await head('Chords').click();   // makes Chords current
    await head('Chords').click();
    await row('maj7').locator('.sel').check();
    await toggle.click();
    assert.deepEqual(await shownEditControls(), []);
    assert.equal(await page.locator('#pieceList .lib-folderhead.current').evaluateAll(hs => hs.filter(h => getComputedStyle(h).backgroundColor !== 'rgba(0, 0, 0, 0)').length), 0, 'no folder is highlighted');
    assert.equal(await row('canon').locator('.lib-unpushed').innerText(), '● not pushed');
    assert.equal(await page.locator('#retryBtn').innerText(), 'Push changes (1)');
    assert.equal(await page.locator('#retryBtn').isVisible(), true);
    assert.equal(await page.locator('#status').isVisible(), true);

    // Tabbing through read mode reaches the titles and never an editing control.
    await toggle.focus();
    const stops = [];
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      stops.push(await page.evaluate(sels => {
        const e = document.activeElement;
        if (!e.closest('#managerSection')) return null;
        return { edit: e.matches(sels) ? e.outerHTML.slice(0, 80) : '', title: e.classList.contains('lib-open') ? e.textContent : '' };
      }, EDIT_ONLY.join(',')));
    }
    assert.deepEqual(stops.filter(t => t && t.edit).map(t => t.edit), [], 'no editing control takes the focus');
    assert(stops.some(t => t && t.title === 'Canon'), 'the walk reaches the rows');

    // Text left in the note-text box is not added by leaving edit mode, and is there on the way back.
    const pendingRows = page.locator('#pieceList .lib-pending');
    const box = page.locator('#textInput');
    await toggle.click();
    await page.locator('#addTextBtn').click();
    await box.fill('Half-typed idea\nC4 D4');
    await toggle.click();
    assert.equal(await pendingRows.count(), 0, 'no new pending row');
    assert.equal(await box.isVisible(), false);
    await toggle.click();
    assert.equal(await box.isVisible(), true, 'the box is back');
    assert.equal(await box.inputValue(), 'Half-typed idea\nC4 D4');
    assert.equal(await pendingRows.count(), 0);
    // Clicking into it and away adds the piece.
    await box.click();
    await page.locator('#nameFilter').click();
    assert.equal(await pendingRows.count(), 1);
    assert.equal(await box.isVisible(), false);

    // A pending row in read mode: its title shows, with no editing control, and it does not open.
    await toggle.click();
    assert.equal(await pendingRows.locator('.lib-title').isVisible(), true);
    assert.equal(await pendingRows.locator('.lib-title').innerText(), 'Half-typed idea');
    assert.deepEqual(await shownEditControls(), []);
    assert.equal(await pendingRows.locator('button').count(), 0);

    // The mode survives a reload, both ways.
    await page.reload();
    await showLibrary(page);
    assert.equal(await reading(), true);
    assert.deepEqual(await shownEditControls(), []);
    await toggle.click();
    await page.reload();
    await showLibrary(page);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#addTextBtn').isVisible(), true);

    // Both widths: no row overflows in either mode.
    for (const [name, options] of [['1280', { viewport: { width: 1280, height: 900 } }],
      ['390', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
      const view = await open(options);
      await view.locator('#pieceList .folderToggle[data-path="Chords"]').click();
      for (const mode of ['read', 'edit']) {
        if (mode === 'edit') {
          await view.locator('#libEditBtn').click();
          await view.locator('#pieceList .pieceMove').first().click();
          await view.locator('.lib-picker input').fill('Practice');
          await view.locator('.lib-picker input').press('Enter');
          await view.locator('#pieceList .lib-unpushed').waitFor({ state: 'attached' });
          await view.locator('#pieceList .folderToggle[data-path="Practice"]').waitFor();
        }
        const overflow = await view.evaluate(() => [...document.querySelectorAll('#pieceList .lib-row, #pieceList .lib-folderhead, #managerSection > .controls')]
          .filter(e => e.getClientRects().length && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1))
          .map(e => e.textContent.trim()));
        assert.deepEqual(overflow, [], `${name} ${mode}: no row overflows`);
        assert(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} ${mode}: the page does not scroll sideways`);
        if (shots) { fs.mkdirSync(shots, { recursive: true }); await view.screenshot({ path: path.join(shots, `library-${name}-${mode}.png`), fullPage: true }); }
      }
      // The same state read back: a not-pushed row and the Push button.
      await view.locator('#libEditBtn').click();
      if (shots) await view.screenshot({ path: path.join(shots, `library-${name}-read-not-pushed.png`), fullPage: true });
    }

    assert.deepEqual(errors, []);
    console.log('music-library-modes: ok');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
