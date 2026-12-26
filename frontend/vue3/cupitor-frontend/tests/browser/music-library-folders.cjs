// The music Library as a folder tree: headers with counts, open state and current folder kept on the device, moving
// one or several pieces, renaming a folder, filtering, adding into the current folder, and the phone width.
// SCREENSHOT_DIR saves the Library at 1280 px and 390 px.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serveFixtures } = require('./language-dialogs.cjs');
const { enterLibraryEdit } = require('./music-page.cjs');

const piece = (id, title, folder) => ({ id, title, format: 'note-text', key: 'C', guessedKey: 'C major', ...(folder ? { folder } : {}) });
const library = [
  piece('drop2', 'Drop two voicings along the neck, all inversions', 'Chords/Seventh/Drop'),
  piece('maj7', 'Major sevenths', 'Chords/Seventh'),
  piece('min7', 'Minor sevenths', 'Chords/Seventh'),
  piece('triads', 'Open triads', 'Chords'),
  piece('arp', 'Sweep study', 'arpeggios'),
  piece('moon', 'Moonlight Sonata, first movement, a deliberately very long title that wraps'),
  piece('canon', 'Canon'),
];
const xml = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;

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

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH, headless: true });
  const errors = [];
  const shots = process.env.SCREENSHOT_DIR;
  const open = async (options) => {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', serve);
    await page.goto('http://127.0.0.1:3000/music.html');
    await showLibrary(page);
    return page;
  };
  const showLibrary = async (page) => {
    await page.locator('#tbLibrary').click();
    await page.locator('#pieceList .lib-row').first().waitFor({ state: 'attached' });
    await enterLibraryEdit(page);
  };
  try {
    const page = await open({ viewport: { width: 1280, height: 900 } });
    const head = p => page.locator(`#pieceList .folderToggle[data-path="${p}"]`);
    const row = id => page.locator(`#pieceList .lib-row:has(.sel[data-id="${id}"])`);
    const headers = () => page.locator('#pieceList .folderToggle').evaluateAll(bs => bs.filter(b => b.getClientRects().length)
      .map(b => `${b.dataset.path} (${b.querySelector('.lib-foldercount').textContent})`));
    const shownRows = () => page.locator('#pieceList .lib-row .sel').evaluateAll(cs => cs.filter(c => c.getClientRects().length).map(c => c.dataset.id));
    const folderOf = id => page.locator(`#pieceList .lib-row:has(.sel[data-id="${id}"])`).evaluate(r => {
      const body = r.closest('.lib-folderbody');
      return body ? body.previousElementSibling.querySelector('.folderToggle').dataset.path : '';
    });
    const stored = id => page.evaluate(id => new Promise((resolve, reject) => {
      const req = indexedDB.open('cupitor-music');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const get = req.result.transaction('entries').objectStore('entries').get('western:' + id);
        get.onsuccess = () => { req.result.close(); resolve(get.result ? { folder: get.result.entry.folder, synced: get.result.synced } : null); };
      };
    }), id);
    const chip = page.locator('#currentFolderChip');
    // The folder new pieces go into, as the chip shows it; null when the chip is hidden.
    const current = async () => (await chip.isVisible()) ? (await chip.innerText()).replace(/^Adding to: /, '').replace(/\s*✕$/, '') : null;
    const storedCurrent = () => page.evaluate(() => localStorage.getItem('cupitor:music:libCurrentFolder'));
    const typeFolder = async (value) => {
      const input = page.locator('.lib-picker input');
      await input.fill(value);
      await input.press('Enter');
      await page.locator('.lib-picker').waitFor({ state: 'detached' });
    };
    const move = async (id, value) => { await row(id).locator('.pieceMove').click(); await typeFolder(value); };

    // Folders first (A–Z, ignoring case), with counts over every level; closed folders hide their pieces.
    assert.deepEqual(await headers(), ['arpeggios (1)', 'Chords (4)']);
    assert.deepEqual(await shownRows(), ['moon', 'canon']);
    assert.equal(await head('Chords').getAttribute('aria-expanded'), 'false');

    // A header opens its folder and makes it current. The open state survives a reload; the current folder
    // lasts for this visit only, and a value stored by an earlier version is deleted.
    assert.equal(await current(), null);
    await head('Chords').click();
    assert.equal(await current(), 'Chords');
    assert.equal(await storedCurrent(), null);
    await page.evaluate(() => localStorage.setItem('cupitor:music:libCurrentFolder', 'Chords'));
    assert.equal(await head('Chords').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await headers(), ['arpeggios (1)', 'Chords (4)', 'Chords/Seventh (3)']);
    assert.deepEqual(await shownRows(), ['triads', 'moon', 'canon']);
    await page.reload();
    await showLibrary(page);
    assert.equal(await head('Chords').getAttribute('aria-expanded'), 'true', 'the open folder survives a reload');
    assert.deepEqual(await shownRows(), ['triads', 'moon', 'canon']);
    assert.equal(await current(), null, 'no current folder after a reload');
    assert.equal(await page.locator('#pieceList .lib-folderhead.current').count(), 0);
    assert.equal(await storedCurrent(), null, 'the stored value is deleted');

    // The chip next to the add buttons names the current folder; its ✕ sends new pieces to the top level again.
    await head('Chords').click();
    await head('Chords').click();
    await row('canon').locator('.sel').check();
    await page.getByRole('button', { name: 'Stop adding to folder Chords' }).click();
    assert.equal(await current(), null);
    assert.equal(await page.locator('#pieceList .lib-folderhead.current').count(), 0);
    assert.equal(await row('canon').locator('.sel').isChecked(), true, 'clearing keeps the ticks');
    await row('canon').locator('.sel').uncheck();
    await page.locator('#addTextBtn').click();
    await page.locator('#textInput').fill('Loose idea\nC4');
    await page.locator('#textInput').blur();
    assert.equal(await folderOf('Loose_idea'), '');
    await page.reload();   // drops the pending piece
    await showLibrary(page);

    // A header click with that folder's rename picker open still opens and closes the folder.
    await page.locator('#pieceList .folderRename[data-path="Chords"]').click();
    const agrees = () => head('Chords').evaluate(b => ({ expanded: b.getAttribute('aria-expanded') === 'true',
      shown: !b.closest('.lib-folder').querySelector(':scope > .lib-folderbody').hidden,
      saved: JSON.parse(localStorage.getItem('cupitor:music:libOpenFolders')).includes('Chords') }));
    await head('Chords').click();
    assert.deepEqual(await agrees(), { expanded: false, shown: false, saved: false });
    await head('Chords').click();
    assert.deepEqual(await agrees(), { expanded: true, shown: true, saved: true });
    await page.locator('.lib-picker input').press('Escape');

    // Ticks survive opening and closing folders.
    await row('canon').locator('.sel').check();
    await head('arpeggios').click();
    assert.equal(await row('canon').locator('.sel').isChecked(), true);
    await head('arpeggios').click();
    await row('canon').locator('.sel').uncheck();
    assert.equal(await page.locator('#moveTickedBtn').isVisible(), false);

    // The picker offers every folder; Escape cancels and nothing changes.
    await row('canon').locator('.pieceMove').click();
    assert.deepEqual(await page.locator('.lib-picker datalist option').evaluateAll(os => os.map(o => o.value)),
      ['arpeggios', 'Chords', 'Chords/Seventh', 'Chords/Seventh/Drop']);
    await page.locator('.lib-picker input').fill('Nowhere');
    await page.locator('.lib-picker input').press('Escape');
    assert.equal(await page.locator('.lib-picker').count(), 0);
    assert.equal(await stored('canon'), null);

    // Move one piece to a new typed path.
    await move('canon', ' Favourites//Baroque/ ');
    assert.equal(await folderOf('canon'), 'Favourites/Baroque');
    assert.equal(await row('canon').isVisible(), true, 'the destination is open');
    assert.equal(await row('canon').locator('.lib-unpushed').innerText(), '● not pushed');
    assert.deepEqual(await stored('canon'), { folder: 'Favourites/Baroque', synced: false });

    // Move two ticked pieces from different levels.
    await row('triads').locator('.sel').check();
    await row('moon').locator('.sel').check();
    await page.locator('#moveTickedBtn').click();
    await typeFolder('Practice');
    for (const id of ['triads', 'moon']) {
      assert.equal(await folderOf(id), 'Practice', id);
      assert.equal((await stored(id)).folder, 'Practice', id);
    }
    assert.equal(await page.locator('#moveTickedBtn').isVisible(), false);

    // Rename a folder with a subfolder: every piece in it moves, and open and current follow.
    await head('Chords/Seventh').click();
    await head('Chords').click();   // closes Chords and makes it current
    await head('Chords').click();
    await page.locator('#pieceList .folderRename[data-path="Chords"]').click();
    assert.equal(await page.locator('.lib-picker input').inputValue(), 'Chords');
    await typeFolder('Harmony');
    assert.deepEqual(await headers(), ['arpeggios (1)', 'Favourites (1)', 'Favourites/Baroque (1)', 'Harmony (3)', 'Harmony/Seventh (3)', 'Harmony/Seventh/Drop (1)', 'Practice (2)']);
    assert.equal(await current(), 'Harmony');
    assert.equal(await head('Harmony/Seventh').getAttribute('aria-expanded'), 'true');
    for (const [id, folder] of [['maj7', 'Harmony/Seventh'], ['min7', 'Harmony/Seventh'], ['drop2', 'Harmony/Seventh/Drop']]) {
      assert.deepEqual(await stored(id), { folder, synced: false }, id);
    }

    // A name filter shows a deep match with its folders open, and only the folders that hold a match.
    await head('Harmony').click();
    assert.equal(await row('drop2').isVisible(), false);
    await page.locator('#nameFilter').fill('drop two');
    assert.deepEqual(await headers(), ['Harmony (1)', 'Harmony/Seventh (1)', 'Harmony/Seventh/Drop (1)']);
    assert.deepEqual(await shownRows(), ['drop2']);
    await page.locator('#nameFilter').fill('');
    assert.equal(await row('drop2').isVisible(), false, 'the folders close again without the filter');

    // A rebuild keeps the folder of a filed piece.
    await head('Harmony').click();
    await row('maj7').locator('.sel').check();
    await page.locator('#rebuildBtn').click();
    await page.waitForFunction(() => /Encoded 1 piece/.test(document.getElementById('status').textContent));
    assert.equal(await folderOf('maj7'), 'Harmony/Seventh');
    assert.equal((await stored('maj7')).folder, 'Harmony/Seventh');

    // New pieces go into the current folder, and keep it after their first rebuild.
    await head('arpeggios').click();
    await page.locator('#addTextBtn').click();
    await page.locator('#textInput').fill('Broken chords\nC4 E4 G4');
    await page.locator('#textInput').blur();
    assert.equal(await folderOf('Broken_chords'), 'arpeggios');
    assert.equal(await row('Broken_chords').isVisible(), true);
    await page.locator('#xmlFile').setInputFiles({ name: 'Whole note.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
    await row('Whole_note').waitFor();
    assert.equal(await folderOf('Whole_note'), 'arpeggios');
    await page.locator('#rebuildBtn').click();
    await page.waitForFunction(() => !document.querySelector('#pieceList .lib-pending'));
    for (const id of ['Broken_chords', 'Whole_note']) {
      assert.equal(await folderOf(id), 'arpeggios', id);
      assert.equal((await stored(id)).folder, 'arpeggios', id);
    }

    // Pending rows are always ticked, so Move ticked takes them too.
    await page.locator('#addTextBtn').click();
    await page.locator('#textInput').fill('Pending one\nC4 D4');
    await page.locator('#textInput').blur();
    await page.locator('#moveTickedBtn').click();
    await typeFolder('Later');
    assert.equal(await folderOf('Pending_one'), 'Later');
    await page.locator('#rebuildBtn').click();
    await page.waitForFunction(() => !document.querySelector('#pieceList .lib-pending'));
    assert.equal((await stored('Pending_one')).folder, 'Later');

    // The current folder clears when its last piece leaves.
    await head('Later').click();
    assert.equal(await current(), 'Later');
    assert.equal(await storedCurrent(), null);
    if (!(await row('Pending_one').isVisible())) await head('Later').click();
    await move('Pending_one', '');
    assert.equal(await folderOf('Pending_one'), '');
    assert.equal((await stored('Pending_one')).folder, undefined);
    assert.equal(await current(), null);

    // A row with every button and the not-pushed marker still shows its whole title, beside the buttons.
    await head('Harmony').click();
    if (!(await row('maj7').isVisible())) await head('Harmony').click();
    if (!(await row('maj7').isVisible())) await head('Harmony/Seventh').click();
    const fit = await row('maj7').evaluate(r => {
      const t = r.querySelector('.lib-title'), main = r.querySelector('.lib-main').getBoundingClientRect();
      return { clipped: t.scrollWidth > t.clientWidth + 1, width: t.clientWidth, beside: [...r.querySelectorAll(':scope > button, :scope > .lib-unpushed')]
        .every(b => { const box = b.getBoundingClientRect(); return box.left >= main.right - 1 && box.top < main.bottom; }) };
    });
    assert(!fit.clipped && fit.beside && fit.width >= 80, 'a filed, not-pushed row keeps a readable title ' + JSON.stringify(fit));
    if (shots) await page.screenshot({ path: path.join(shots, 'library-1280-not-pushed.png'), fullPage: true });

    // Push publishes the folders.
    await page.evaluate(() => {
      window.GitHubUtils.commitMultipleFiles = async o => {
        window.__pushed = JSON.parse(await o.files.find(f => f.path.endsWith('/index.json')).getContent(null));
      };
    });
    await page.locator('#retryBtn').click();
    await page.waitForFunction(() => window.__pushed);
    const pushed = await page.evaluate(() => Object.fromEntries(window.__pushed.map(e => [e.id, e.folder || ''])));
    assert.deepEqual(pushed, { drop2: 'Harmony/Seventh/Drop', maj7: 'Harmony/Seventh', min7: 'Harmony/Seventh', triads: 'Practice',
      arp: 'arpeggios', moon: 'Practice', canon: 'Favourites/Baroque', Broken_chords: 'arpeggios', Whole_note: 'arpeggios', Pending_one: '' });

    // A folder name with markup characters shows as typed in the header, the picker and the chip.
    const odd = `<b>&"'`;
    await move('arp', odd);
    const oddHead = page.locator('#pieceList .folderToggle').filter({ has: page.locator('.lib-foldername', { hasText: odd }) });
    assert.equal(await oddHead.locator('.lib-foldername').textContent(), odd);
    assert.equal(await oddHead.getAttribute('data-path'), odd);
    await oddHead.click();
    assert.equal(await current(), odd);
    await row('arp').waitFor({ state: 'attached' });
    if (!(await row('arp').isVisible())) await oddHead.click();
    await row('arp').locator('.pieceMove').click();
    assert((await page.locator('.lib-picker datalist option').evaluateAll(os => os.map(o => o.value))).includes(odd));
    await page.locator('.lib-picker input').press('Escape');
    assert.equal(await page.locator('#pieceList b, #currentFolderChip b, .lib-picker b').count(), 0, 'no markup from a folder name');

    // A device that cannot save: the move still applies and can be pushed, and the status line says so.
    await page.evaluate(() => {
      window.__idb = { get: IDBObjectStore.prototype.get, put: IDBObjectStore.prototype.put };
      IDBObjectStore.prototype.get = IDBObjectStore.prototype.put = () => { throw new DOMException('disk is full', 'QuotaExceededError'); };
    });
    for (const id of ['maj7', 'min7']) await row(id).locator('.sel').evaluate(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.locator('#moveTickedBtn').click();
    await typeFolder('Offline');
    for (const id of ['maj7', 'min7']) assert.equal(await folderOf(id), 'Offline', id);
    assert.match(await page.locator('#status').textContent(), /Moved 2 .*could not be saved on this device: disk is full/);
    assert.equal(await page.locator('#retryBtn').isVisible(), true);
    await page.evaluate(() => Object.assign(IDBObjectStore.prototype, window.__idb));

    // Screenshots and the phone width, on a fresh device with the deep folders open.
    for (const [name, options] of [['library-1280', { viewport: { width: 1280, height: 900 } }],
      ['library-390', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
      const view = await open(options);
      for (const p of ['Chords', 'Chords/Seventh', 'Chords/Seventh/Drop']) await view.locator(`#pieceList .folderToggle[data-path="${p}"]`).click();
      await view.locator('#pieceList .sel[data-id="triads"]').check();
      const overflow = await view.evaluate(() => [...document.querySelectorAll('#pieceList .lib-row, #pieceList .lib-folderhead, #managerSection > .controls')]
        .filter(e => e.getClientRects().length && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1))
        .map(e => e.textContent.trim()));
      assert.deepEqual(overflow, [], name + ': no row overflows');
      assert(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ': the page does not scroll sideways');
      if (shots) { fs.mkdirSync(shots, { recursive: true }); await view.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); }
      await view.locator('#pieceList .sel[data-id="drop2"]').locator('xpath=ancestor::div[contains(@class,"lib-row")]').locator('.pieceMove').click();
      assert(await view.evaluate(() => { const f = document.querySelector('.lib-picker'); return f.getBoundingClientRect().right <= innerWidth + 1 && f.scrollWidth <= f.clientWidth + 1; }), name + ': the picker fits');
      if (shots) await view.screenshot({ path: path.join(shots, name + '-picker.png'), fullPage: true });
    }

    assert.deepEqual(errors, []);
    console.log('music-library-folders: ok');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
