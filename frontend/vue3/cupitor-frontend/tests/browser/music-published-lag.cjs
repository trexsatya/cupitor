// After "Push changes" the published files can lag behind what was pushed. Until they catch up, the
// library list and the sheet both keep showing what this device pushed. Once the published files
// move on to something else (another device published), the published files win.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serveFixtures } = require('./language-dialogs.cjs');

const chord = names => names.map(([step, octave], i) => `<note>${i ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><type>whole</type></note>`).join('');
const source = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${chord([['C', 4], ['E', 4], ['G', 4]])}</measure><measure number="2">${chord([['C', 4], ['E', 4], ['G', 4]])}</measure></part></score-partwise>`;
const original = { index: [{ id: 'key-study', title: 'key-study', key: 'C', guessedKey: 'C major', tags: [] }],
  detail: { format: 'musicxml', source, voices: [], meta: { id: 'key-study', title: 'key-study', key: 'C' } } };

async function verify(browser) {
  // What the published site serves. It changes only when the test says the site caught up.
  const published = structuredClone(original);
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(20000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
    if (url.pathname.includes('/db/music/')) {
      if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: published.index });
      if (url.pathname.endsWith('/details/key-study.json')) return route.fulfill({ json: published.detail });
      return route.fulfill({ json: [] });
    }
    return serveFixtures(route);
  });
  const badge = page.locator('#pieceKeyBadge'), listBadge = page.locator('#pieceList .key-badge').first();
  const open = async () => { await page.goto('http://127.0.0.1:3000/music.html?piece=key-study'); await badge.waitFor({ state: 'visible' }); };
  const reopenFromList = async () => {
    await page.locator('#pieceList .lib-open[data-id="key-study"]').evaluate(el => el.click());
    await page.waitForFunction(() => document.getElementById('previewMsg').textContent !== 'Loading…' && document.getElementById('pieceKeyBadge').style.display !== 'none');
  };
  const shown = async () => ({ list: (await listBadge.textContent()).trim(), sheet: (await badge.textContent()).trim() });
  const shot = async name => { if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, name) }); };
  try {
    await open();
    await page.locator('#pieceKeyPanel').evaluate(el => { el.open = true; });
    await page.locator('#pieceKeyOverride').selectOption('F#m'); await page.locator('#pieceKeySaveBtn').click();
    await page.waitForFunction(() => /saved locally/.test(document.getElementById('pieceKeySaveStatus').textContent));

    // Push. The commit succeeds, but the published site still serves the files from before it.
    await page.evaluate(() => {
      window.GitHubUtils.commitMultipleFiles = async o => {
        window.__pushed = {};
        for (const f of o.files) window.__pushed[f.path.replace(/^.*\/western\//, '')] = JSON.parse(await f.getContent(null));
      };
    });
    await page.locator('#retryBtn').evaluate(el => el.click());
    await page.waitForFunction(() => window.__pushed && !document.querySelector('#pieceList .lib-unpushed'));
    const pushed = await page.evaluate(() => window.__pushed);
    assert.equal(pushed['details/key-study.json'].meta.keyOverride, 'F#m');

    await reopenFromList();
    await shot('published-lag-reopened.png');
    assert.deepEqual(await shown(), { list: 'F# minor · manual', sheet: 'F# minor · manual' }, 'reopened right after the push');
    await open();
    assert.deepEqual(await shown(), { list: 'F# minor · manual', sheet: 'F# minor · manual' }, 'page loaded again while the site still lags');

    // The site catches up with the push: nothing changes on screen.
    published.index = pushed['index.json']; published.detail = pushed['details/key-study.json'];
    await open();
    assert.deepEqual(await shown(), { list: 'F# minor · manual', sheet: 'F# minor · manual' }, 'the site caught up');

    // Another device publishes a different key: the published files win over this device's older copy.
    published.index = [{ ...published.index[0], keyOverride: 'Dm', guessedKey: 'D minor' }];
    published.detail = { ...published.detail, meta: { ...published.detail.meta, keyOverride: 'Dm' } };
    await open();
    assert.deepEqual(await shown(), { list: 'D minor · manual', sheet: 'D minor · manual' }, 'a later publish from elsewhere');
    assert.deepEqual(errors, []);
    console.log('Published lag: the pushed key shows in the list and on the sheet while the site lags, and a later publish wins');
  } finally { await context.close(); }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try { await verify(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
