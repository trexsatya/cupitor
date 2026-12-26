const { chromium } = require('playwright');
const { openMenu, openDrawerTab } = require('./music-page.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serveFixtures } = require('./language-dialogs.cjs');

const chord = names => names.map(([step, octave], i) => `<note>${i ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><type>whole</type></note>`).join('');
function detail(id, fifths, key, notes) {
  const source = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${chord(notes)}</measure><measure number="2">${chord(notes)}</measure></part></score-partwise>`;
  return { format: 'musicxml', source, voices: [], meta: { id, title: id, key } };
}
const pieces = [detail('key-study', 0, 'C', [['C', 4], ['E', 4], ['G', 4]]), detail('other-study', 1, 'G', [['G', 3], ['B', 3], ['D', 4]])];

async function serve(route) {
  const url = new URL(route.request().url());
  if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
  if (url.pathname.includes('/db/music/')) {
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: pieces.map(d => ({ id: d.meta.id, title: d.meta.title, key: d.meta.key, guessedKey: `${d.meta.key} major`, tags: [], note: 'Keep my note' })) });
    if (url.pathname.includes('/details/')) return route.fulfill({ json: pieces.find(d => url.pathname.endsWith(`/${d.meta.id}.json`)) });
    return route.fulfill({ json: [] });
  }
  return serveFixtures(route);
}

async function verify(browser, mobile) {
  const context = await browser.newContext({ viewport: mobile ? { width: 430, height: 1000 } : { width: 1400, height: 1000 }, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(20000); await page.route('**/*', serve);
  const open = async id => { await page.goto('http://127.0.0.1:3000/music.html?piece=' + id); await page.locator('#pieceKeyBadge').waitFor({ state: 'visible' }); };
  const badge = page.locator('#pieceKeyBadge'), selector = page.locator('#pieceKeyOverride'), status = page.locator('#pieceKeySaveStatus');
  const save = async value => {
    await page.locator('#pieceKeyPanel').evaluate(el => { el.open = true; });
    await selector.selectOption(value); await page.locator('#pieceKeySaveBtn').click();
    await page.waitForFunction(() => /saved locally|restored|Could not save/.test(document.getElementById('pieceKeySaveStatus').textContent));
  };
  const local = () => page.evaluate(async () => {
    const { createMusicStore } = await import('./music-local-store.js'); const store = createMusicStore();
    return { detail: await store.getDetail('western', 'key-study'), entry: (await store.getEntries('western')).find(r => r.entry.id === 'key-study') };
  });
  const whatIf = async expected => {
    if (await page.locator('#chordWhatIfPanel').isVisible()) await page.locator('#chordWhatIfClose').click();
    await openDrawerTab(page, 'chords');
    await page.locator('#whatIfChordsBtn').click();
    assert.equal(await page.locator('#chordWhatIfKey').inputValue(), expected);
    await page.locator('#chordWhatIfClose').click();
  };
  try {
    await open('key-study'); const automatic = await badge.textContent();
    await badge.click(); assert.equal(await page.locator('#pieceKeyPanel').evaluate(el => el.open), true);
    await save('F#m'); assert((await status.textContent()).includes('saved locally'));
    assert.equal(await badge.getAttribute('data-key-source'), 'manual');
    assert((await badge.textContent()).includes('F# minor'));
    assert.equal(await page.locator('#patKey').inputValue(), '6:minor');
    await whatIf('6:minor');
    let saved = await local();
    assert.equal(saved.detail.meta.keyOverride, 'F#m'); assert.equal(saved.entry.entry.keyOverride, 'F#m');
    assert.equal(saved.entry.synced, false); assert.equal(saved.entry.entry.note, 'Keep my note');
    assert.equal(saved.detail.source, pieces[0].source);

    await page.reload(); await badge.waitFor({ state: 'visible' });
    assert((await badge.textContent()).includes('F# minor')); assert.equal(await selector.inputValue(), 'F#m');
    await openMenu(page, 'seg');
    await page.locator('#segFrom').fill('2'); await page.locator('#segTo').fill('2'); await page.locator('#previewSegBtn').click(); await page.keyboard.press('Escape');
    await whatIf('6:minor');
    await open('other-study'); assert.notEqual(await badge.getAttribute('data-key-source'), 'manual'); assert.equal(await selector.inputValue(), '');
    await open('key-study'); assert((await badge.textContent()).includes('F# minor'));

    await openMenu(page, 'play');
    await page.locator('#transposeKey').selectOption('8:minor');
    await page.waitForFunction(() => document.getElementById('pieceKeyBadge').textContent.includes('G# minor'));
    await whatIf('8:minor');
    await save('Dm');
    assert((await badge.textContent()).includes('E minor'), 'saving a base key applies the existing transposition to the view');
    await whatIf('4:minor');
    saved = await local(); assert.equal(saved.detail.meta.keyOverride, 'Dm'); assert.equal(saved.detail.source, pieces[0].source, 'key save must not publish a transposed source');

    await open('key-study'); assert((await badge.textContent()).includes('D minor'));
    await save(''); assert.equal(await badge.textContent(), automatic); assert.notEqual(await badge.getAttribute('data-key-source'), 'manual');
    assert.equal((await local()).detail.meta.keyOverride, null);
    await whatIf('0:major');

    await page.evaluate(() => {
      window.keyTestTransaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function(...args) { if (args[1] === 'readwrite') throw new DOMException('Test quota', 'QuotaExceededError'); return window.keyTestTransaction.apply(this, args); };
    });
    await save('Am'); assert((await status.textContent()).includes('Could not save key'));
    assert.equal(await badge.textContent(), automatic); assert.equal((await local()).detail.meta.keyOverride, null);
    await page.evaluate(() => { IDBDatabase.prototype.transaction = window.keyTestTransaction; delete window.keyTestTransaction; });
    await save('Am'); assert((await badge.textContent()).includes('A minor'));
    assert.deepEqual(errors, []);
    console.log(`${mobile ? 'Mobile' : 'Desktop'}: saved key, reload, segment, piece isolation, transposed view, Automatic reset and failed-save recovery passed`);
  } finally { await context.close(); }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try { await verify(browser, false); await verify(browser, true); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
