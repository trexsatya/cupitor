// Adding a MusicXML file whose bars all carry one number: the bars get numbered, so the file is added
// as one piece. A real book of pieces still asks to be split.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serveFixtures } = require('./language-dialogs.cjs');

const bar = (number, first) => `<measure number="${number}">${first ? '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' : ''}<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure>`;
const score = numbers => `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">${numbers.map((n, i) => bar(n, i === 0)).join('')}</part></score-partwise>`;
const home = { format: 'musicxml', source: score([1, 2]), voices: [], meta: { id: 'home', title: 'home', key: 'C' } };

async function serve(route) {
  const url = new URL(route.request().url());
  if (url.hostname === 'code.jquery.com') return route.fulfill({ body: fs.readFileSync(require.resolve('jquery/dist/jquery.min.js')), contentType: 'application/javascript' });
  if (url.pathname.includes('/db/music/')) {
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ json: [{ id: 'home', title: 'home', key: 'C', tags: [] }] });
    if (url.pathname.includes('/details/')) return route.fulfill({ json: home });
    return route.fulfill({ json: [] });
  }
  return serveFixtures(route);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CUPITOR_CHROME_PATH || undefined });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(20000); await page.route('**/*', serve);
  try {
    await page.goto('http://127.0.0.1:3000/music.html?piece=home');
    await page.locator('#pieceKeyBadge').waitFor({ state: 'visible' });
    const add = (name, numbers) => page.locator('#xmlFile').setInputFiles({ name, mimeType: 'application/xml', buffer: Buffer.from(score(numbers)) });

    await add('EarDrill.musicxml', [0, 0, 0, 0, 0]);
    await page.locator('.lib-pending').first().waitFor({ state: 'attached' });
    assert.equal(await page.locator('.split-overlay').count(), 0, 'a file with one repeated bar number must not ask to split');
    assert.equal(await page.locator('.lib-pending').count(), 1);
    assert.match(await page.locator('#status').textContent(), /EarDrill\.musicxml.*numbered from 1/);

    await add('Book.musicxml', [1, 2, 1, 2]);
    await page.locator('.split-overlay').waitFor({ state: 'attached' });
    assert.match(await page.locator('.split-head').textContent(), /into 2 pieces/);
    assert.deepEqual(errors, []);
    console.log('music-add-unnumbered: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
