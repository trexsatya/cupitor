// Changes made here and not pushed yet must survive a reload of the page with their meaning intact:
// an edit is still merged against the published entry it started from, a deletion is still a deletion,
// and a piece another device deleted does not stay in this device's list.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serveFixtures } = require('./language-dialogs.cjs');

const source = 'C4 E4 G4 C5';
const piece = id => ({ id, title: id, key: 'C', guessedKey: 'C major', format: 'note-text', tags: [] });
const detailOf = id => ({ format: 'note-text', source, voices: [], meta: { id, title: id, key: 'C' } });

async function verify(browser) {
  // What the published site serves. It changes only when the test says so.
  const published = { index: [piece('key-study'), piece('other')] };
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(20000);
  page.on('dialog', d => d.accept());
  const old = process.env.MUSIC_OLD_DIR;   // serve an older copy of the page's code, to show how it behaved
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
    if (url.pathname.includes('/db/music/')) {
      if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: published.index });
      const m = url.pathname.match(/\/details\/(.+)\.json$/);
      if (m) return route.fulfill({ json: detailOf(m[1]) });
      return route.fulfill({ json: [] });
    }
    const file = old && path.join(old, path.basename(url.pathname));
    if (file && fs.existsSync(file)) return route.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith('.html') ? 'text/html' : 'application/javascript' });
    return serveFixtures(route);
  });
  const listed = () => page.locator('#pieceList .lib-open').evaluateAll(els => els.map(el => el.dataset.id));
  const open = async () => {
    await page.goto('http://127.0.0.1:3000/music.html');
    await page.waitForFunction(() => document.querySelector('#pieceList .lib-open'));
    if (await page.locator('#tbLibrary').getAttribute('aria-pressed') !== 'true') await page.locator('#tbLibrary').click();
    if (await page.locator('#libEditBtn').getAttribute('aria-pressed') !== 'true') await page.locator('#libEditBtn').evaluate(el => el.click());
  };
  // A push: the commit reads the published list as it is at that moment, and may remove files.
  const push = async () => {
    await page.evaluate(now => {
      window.__pushed = null;
      window.GitHubUtils.commitMultipleFiles = async o => {
        const current = p => (/index\.json$/.test(p) ? JSON.stringify(now) : null);
        const plan = o.prepareFiles ? await o.prepareFiles({ read: async p => current(p) }) : o.files;
        const out = { files: {}, removed: [] };
        for (const f of plan) {
          const name = f.path.replace(/^.*\/western\//, '');
          if (f.delete) out.removed.push(name); else out.files[name] = JSON.parse(await f.getContent(current(f.path)));
        }
        window.__pushed = out;
      };
    }, published.index);
    await page.locator('#retryBtn').evaluate(el => el.click());
    await page.waitForFunction(() => window.__pushed || /Nothing to push|Push failed/.test(document.getElementById('status')?.textContent || ''));
    return page.evaluate(() => window.__pushed);
  };
  const shot = async name => { if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, name) }); };
  try {
    // 1. Tags are edited here. Before the push another device sets the key, and this page is reloaded.
    await open();
    const row = page.locator('#pieceList .lib-row').first();
    await row.locator('.pieceTagsBtn').evaluate(el => el.click());
    await row.locator('.pieceTags').fill('practice');
    await row.locator('.pieceTags').press('Enter');
    await page.locator('#pieceList .lib-unpushed').first().waitFor({ state: 'attached' });
    published.index = [{ ...published.index[0], keyOverride: 'Dm', guessedKey: 'D minor' }, published.index[1]];
    await open();
    const first = await push();
    const entry = first.files['index.json'].find(e => e.id === 'key-study');
    console.log('edit kept across a reload, pushed entry:', JSON.stringify({ tags: entry.tags, keyOverride: entry.keyOverride ?? null }));
    assert.deepEqual(entry.tags, ['practice'], 'the tags edited here are pushed');
    assert.equal(entry.keyOverride, 'Dm', 'the key another device set meanwhile is kept');
    published.index = first.files['index.json'];

    // 2. A piece is deleted here, and the page is reloaded before the push.
    await open(); await open();   // the first load sees that the site caught up with the push
    await page.locator('#pieceList .pieceDel[data-id="other"]').evaluate(el => el.click());
    await page.waitForFunction(() => !document.querySelector('#pieceList .lib-open[data-id="other"]'));
    await open();
    await shot('deleted-here-after-reload.png');
    console.log('deleted here, list after a reload:', (await listed()).join(', '));
    assert.deepEqual(await listed(), ['key-study'], 'the piece deleted here stays deleted after a reload');
    const second = await push();
    assert.ok(second, 'the deletion is still waiting to be pushed after a reload');
    console.log('deletion pushed: list', second.files['index.json'].map(e => e.id).join(', '), '| files removed:', second.removed.join(', '));
    assert.deepEqual(second.files['index.json'].map(e => e.id), ['key-study']);
    assert.deepEqual(second.removed, ['details/other.json'], 'the file of the deleted piece is removed with it');
    // The site still serves the list from before that push: the deleted piece stays out, with nothing to push.
    await open();
    console.log('deletion pushed, site still lags, list after a reload:', (await listed()).join(', '));
    assert.deepEqual(await listed(), ['key-study'], 'a pushed deletion stays out of the list while the site lags');
    assert.equal(await push(), null, 'nothing is left to push');
    published.index = second.files['index.json'];
    await open();
    assert.deepEqual(await listed(), ['key-study']);
    assert.equal(await push(), null, 'nothing is left to push');

    // 3. Another device deletes a piece this device holds a pushed copy of.
    published.index = [piece('another')];
    await open();
    await shot('deleted-elsewhere.png');
    console.log('deleted elsewhere, list on this device:', (await listed()).join(', '));
    assert.deepEqual(await listed(), ['another'], 'a piece deleted elsewhere leaves this device\'s list');
    assert.deepEqual(errors, []);
    console.log('Reload keeps unpushed work true: an edit merges against what it started from, a deletion stays and removes the file, and a piece deleted elsewhere goes');
  } finally { await context.close(); }
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try { await verify(browser); } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
