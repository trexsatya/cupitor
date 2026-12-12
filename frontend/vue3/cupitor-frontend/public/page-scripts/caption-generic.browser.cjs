// Caption capture on a player with no site rule, in a real browser.
//
// Given a page whose player the site table does not know, when it shows
// captions on screen or downloads a subtitle file, then the panel fills with
// those lines. jsdom has no layout, so the on-screen guess is tested here.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test, before, after} = require('node:test');
const {chromium} = require('playwright');

const snippet = fs.readFileSync(path.join(__dirname, 'snippet.js'), 'utf8');
let browser;
before(async () => { browser = await chromium.launch({
  executablePath: process.env.CUPITOR_CHROME_PATH,
  headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
}); });
after(async () => { await browser?.close(); });

const ORIGIN = 'https://www.example-tv.test';
const TTML = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml"><body><div>
<p begin="00:00:01.000" end="00:00:02.000">Bonjour à tous.</p>
<p begin="00:00:03.000" end="00:00:04.000">À bientôt.</p>
</div></body></tt>`;
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nErste Zeile.\n\n00:00:03.000 --> 00:00:04.000\nZweite Zeile.\n';
// A storyboard track: timed like subtitles, but every cue is an image.
const THUMBS = 'WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nsprite.jpg#xywh=0,0,160,90\n\n' +
  '00:00:05.000 --> 00:00:10.000\nsprite.jpg#xywh=160,0,160,90\n';
// One segment of an HLS subtitle stream, with segment-local times.
const HLS_SEGMENT = 'WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000\n\n' +
  '00:00:01.000 --> 00:00:02.000\nSegmentzeile.\n';

// A video that really plays: a canvas stream, so currentTime moves.
const PLAYER_JS = `
  function startVideo(video) {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 36;
    const ctx = canvas.getContext('2d');
    let n = 0;
    setInterval(() => { ctx.fillStyle = n++ % 2 ? '#123' : '#321'; ctx.fillRect(0, 0, 64, 36); }, 50);
    video.srcObject = canvas.captureStream(20);
    video.muted = true;
    video.play();
  }
  function playerHtml(extra) {
    return '<div class="player" style="position:relative;width:640px;height:360px">' +
      '<video style="width:640px;height:360px;background:#000"></video>' + extra + '</div>';
  }`;

async function open(body, {waitUntil = 'load'} = {}) {
  const context = await browser.newContext({viewport: {width: 1280, height: 800}});
  const page = await context.newPage();
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (url.endsWith('/chapters.vtt')) return route.fulfill({contentType: 'text/vtt', body: VTT});
    if (url.endsWith('/chapter-3/de.vtt')) return route.fulfill({contentType: 'text/vtt', body: VTT});
    // Holds the load event back, as a heavy page does.
    if (url.endsWith('/slow.png')) {
      await new Promise(r => setTimeout(r, 5000));
      return route.fulfill({contentType: 'image/png', body: Buffer.alloc(0)});
    }
    if (url.endsWith('/subs.ttml')) return route.fulfill({contentType: 'application/ttml+xml', body: TTML});
    if (url.endsWith('/subs.vtt')) return route.fulfill({contentType: 'text/vtt', body: VTT});
    if (url.endsWith('/thumbs.vtt')) return route.fulfill({contentType: 'text/vtt', body: THUMBS});
    if (url.endsWith('/segment.vtt')) return route.fulfill({contentType: 'text/vtt', body: HLS_SEGMENT});
    return route.fulfill({contentType: 'text/html; charset=utf-8', body:
      `<!DOCTYPE html><html><head><title>Ein Film</title><script>${PLAYER_JS}</script></head><body>${body}</body></html>`});
  });
  await page.goto(ORIGIN + '/video/123', {waitUntil});
  return {page, context};
}
const install = page => page.evaluate(snippet);
const rows = page => page.$$eval('.cup-sub-cue .cup-sub-text', els => els.map(e => e.textContent.trim()));
async function waitForRows(page, count, ms = 15000) {
  const end = Date.now() + ms;
  let got = [];
  while (Date.now() < end) {
    got = await rows(page);
    if (got.length >= count) return got;
    await page.waitForTimeout(250);
  }
  return got;
}

test('on-screen captions are found without a site rule, first lines included', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml(
      '<div class="ov-subtitle-text" style="position:absolute;bottom:20px;left:0;right:0;color:#fff"></div>' +
      '<div class="controls" style="position:absolute;top:0;left:0"><button class="subtitles-toggle">Subtitles: Off</button></div>' +
      '<ul role="menu" class="subtitle-menu" style="position:absolute;top:40px;left:0;color:#fff"><li>Deutsch</li><li>Aus</li></ul>');
    startVideo(document.querySelector('video'));
    const lines = ['Hallo zusammen.', 'Wie geht es euch?', 'Mir geht es gut.', 'Bis morgen.'];
    let i = 0;
    const box = document.querySelector('.ov-subtitle-text');
    const timer = setInterval(() => {
      if (i >= lines.length) { box.textContent = ''; clearInterval(timer); return; }
      box.innerHTML = '<span>' + lines[i++] + '</span>';
    }, 900);</script>`);
  try {
    await install(page);
    const got = await waitForRows(page, 4);
    assert.deepEqual(got, ['Hallo zusammen.', 'Wie geht es euch?', 'Mir geht es gut.', 'Bis morgen.']);
  } finally { await context.close(); }
});

test('a player that paints every cue into a new element is followed', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml(
      '<div class="overlay" style="position:absolute;bottom:20px;left:0;right:0;color:#fff"></div>');
    startVideo(document.querySelector('video'));
    const lines = ['Hola a todos.', '¿Qué tal estáis?', 'Muy bien, gracias.', 'Hasta luego.'];
    let i = 0;
    const overlay = document.querySelector('.overlay');
    const timer = setInterval(() => {
      overlay.replaceChildren();
      if (i >= lines.length) { clearInterval(timer); return; }
      const line = document.createElement('div');
      line.className = 'caption-line';
      line.textContent = lines[i++];
      overlay.appendChild(line);
    }, 900);</script>`);
  try {
    await install(page);
    const got = await waitForRows(page, 4);
    assert.deepEqual(got, ['Hola a todos.', '¿Qué tal estáis?', 'Muy bien, gracias.', 'Hasta luego.']);
  } finally { await context.close(); }
});

test('a player added after load is picked up, and TTML read from binary and XML responses', async () => {
  const {page, context} = await open('<p>Lade…</p>');
  try {
    await install(page);
    // No video yet: the capture waits instead of giving up.
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', playerHtml(''));
      startVideo(document.querySelector('video'));
    });
    await page.waitForFunction(() => !!window.__cupCapsInstalled, null, {timeout: 5000});
    await page.evaluate(() => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', '/subs.ttml');
      xhr.responseType = 'arraybuffer';
      xhr.send();
    });
    assert.deepEqual(await waitForRows(page, 2), ['Bonjour à tous.', 'À bientôt.']);
  } finally { await context.close(); }

  const second = await open(`<script>document.body.innerHTML = playerHtml('');
    startVideo(document.querySelector('video'));</script>`);
  try {
    await install(second.page);
    await second.page.evaluate(() => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', '/subs.ttml');
      xhr.responseType = 'document';
      xhr.send();
    });
    assert.deepEqual(await waitForRows(second.page, 2), ['Bonjour à tous.', 'À bientôt.']);
  } finally { await second.context.close(); }
});

test('lines from a subtitle file are not doubled by the on-screen guess', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml(
      '<div class="subtitle-text" style="position:absolute;bottom:20px;left:0;right:0;color:#fff"></div>');
    startVideo(document.querySelector('video'));
    let i = 0;
    const box = document.querySelector('.subtitle-text');
    setInterval(() => { box.textContent = 'Auf dem Bildschirm ' + (++i); }, 700);</script>`);
  try {
    await install(page);
    await page.evaluate(() => fetch('/subs.vtt'));
    await page.waitForTimeout(4000);
    assert.deepEqual(await rows(page), ['Erste Zeile.', 'Zweite Zeile.']);
  } finally { await context.close(); }
});

test('a thumbnail track does not stop the on-screen guess', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml(
      '<div class="subtitle-text" style="position:absolute;bottom:20px;left:0;right:0;color:#fff"></div>');
    startVideo(document.querySelector('video'));
    const lines = ['Eins.', 'Zwei.', 'Drei.'];
    let i = 0;
    const box = document.querySelector('.subtitle-text');
    setTimeout(() => {
      const timer = setInterval(() => {
        if (i >= lines.length) { clearInterval(timer); return; }
        box.textContent = lines[i++];
      }, 900);
    }, 500);</script>`);
  try {
    await install(page);
    await page.evaluate(() => fetch('/thumbs.vtt'));
    assert.deepEqual(await waitForRows(page, 3), ['Eins.', 'Zwei.', 'Drei.']);
  } finally { await context.close(); }
});

test('a video that appears later opens no panel until it has lines', async () => {
  const {page, context} = await open('<p>Nachrichten</p>');
  try {
    await install(page);
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', playerHtml(''));
      startVideo(document.querySelector('video'));
    });
    await page.waitForFunction(() => !!window.__cupCapsInstalled, null, {timeout: 5000});
    await page.waitForTimeout(3000);
    assert.equal(await page.evaluate(() => document.body.classList.contains('cup-sub-split')), false);
    await page.evaluate(() => fetch('/subs.vtt'));
    assert.deepEqual(await waitForRows(page, 2), ['Erste Zeile.', 'Zweite Zeile.']);
    assert.equal(await page.evaluate(() => document.body.classList.contains('cup-sub-split')), true);
  } finally { await context.close(); }
});

test('a caption box whose classes change as it plays is still followed', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml(
      '<div class="cc-wrap"><div class="vjs-subtitle" style="position:absolute;bottom:20px;left:0;right:0;color:#fff"></div></div>');
    startVideo(document.querySelector('video'));
    const lines = ['Un.', 'Deux.', 'Trois.', 'Quatre.', 'Cinq.'];
    let i = 0;
    const box = document.querySelector('.vjs-subtitle');
    const wrap = document.querySelector('.cc-wrap');
    const timer = setInterval(() => {
      if (i >= lines.length) { clearInterval(timer); return; }
      box.className = 'vjs-subtitle' + (i % 2 ? ' is-visible' : ' is-visible--top');
      wrap.className = 'cc-wrap ' + (i % 2 ? 'user-active' : 'user-inactive');
      box.textContent = lines[i++];
    }, 900);</script>`);
  try {
    await install(page);
    assert.deepEqual(await waitForRows(page, 5), ['Un.', 'Deux.', 'Trois.', 'Quatre.', 'Cinq.']);
  } finally { await context.close(); }
});

test('HLS subtitle segments are left to the text track', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml('');
    startVideo(document.querySelector('video'));</script>`);
  try {
    await install(page);
    await page.evaluate(() => fetch('/segment.vtt'));
    await page.waitForTimeout(2000);
    assert.deepEqual(await rows(page), []);
  } finally { await context.close(); }
});

test('a player built while the page is still loading opens the panel at once', async () => {
  const {page, context} = await open(`<img src="/slow.png"><script>
    setTimeout(() => {
      document.body.insertAdjacentHTML('beforeend', playerHtml(''));
      startVideo(document.querySelector('video'));
    }, 300);</script>`, {waitUntil: 'domcontentloaded'});
  try {
    // Injected before the player exists, as the app's page-start injection is.
    await install(page);
    await page.waitForFunction(() => document.body.classList.contains('cup-sub-split'), null, {timeout: 4000});
    assert.equal(await page.evaluate(() => document.readyState === 'complete'), false);
  } finally { await context.close(); }
});

test('a chapters file is not read as subtitles', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml('');
    startVideo(document.querySelector('video'));</script>`);
  try {
    await install(page);
    await page.evaluate(() => fetch('/chapters.vtt'));
    await page.waitForTimeout(2000);
    assert.deepEqual(await rows(page), []);
  } finally { await context.close(); }
});

test('the same label shown twice is not taken for captions', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml(
      '<div class="caption-toast" style="position:absolute;top:20px;left:0;padding:6px;color:#fff"></div>');
    startVideo(document.querySelector('video'));
    const toast = document.querySelector('.caption-toast');
    let on = false;
    setInterval(() => { on = !on; toast.textContent = on ? 'Captions on' : ''; }, 600);</script>`);
  try {
    await install(page);
    await page.waitForTimeout(4000);
    assert.deepEqual(await rows(page), []);
  } finally { await context.close(); }
});

test('real subtitles in a folder named like chapters are read', async () => {
  const {page, context} = await open(`<script>document.body.innerHTML = playerHtml('');
    startVideo(document.querySelector('video'));</script>`);
  try {
    await install(page);
    await page.evaluate(() => fetch('/course/chapter-3/de.vtt'));
    assert.deepEqual(await waitForRows(page, 2), ['Erste Zeile.', 'Zweite Zeile.']);
  } finally { await context.close(); }
});

test('a player that keeps its own copy of fetch is still heard', async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 800}});
  const page = await context.newPage();
  // Injected at page start, as the app does.
  await page.addInitScript({content: snippet});
  await page.route('**/*', route => {
    if (route.request().url().endsWith('/subs.vtt')) return route.fulfill({contentType: 'text/vtt', body: VTT});
    return route.fulfill({contentType: 'text/html; charset=utf-8', body: `<!DOCTYPE html><html><head>
      <script>${PLAYER_JS}
        // The player library takes fetch while the page loads.
        const playerFetch = window.fetch;</script></head><body><script>
        setTimeout(() => {
          document.body.insertAdjacentHTML('beforeend', playerHtml(''));
          startVideo(document.querySelector('video'));
          setTimeout(() => playerFetch('/subs.vtt'), 200);
        }, 300);</script></body></html>`});
  });
  try {
    await page.goto(ORIGIN + '/video/123');
    assert.deepEqual(await waitForRows(page, 2), ['Erste Zeile.', 'Zweite Zeile.']);
  } finally { await context.close(); }
});

test('a subtitle file from an earlier page is not filed under a later video', async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 800}});
  const page = await context.newPage();
  await page.addInitScript({content: snippet});
  await page.route('**/*', route => {
    if (route.request().url().endsWith('/subs.vtt')) return route.fulfill({contentType: 'text/vtt', body: VTT});
    return route.fulfill({contentType: 'text/html; charset=utf-8', body:
      `<!DOCTYPE html><html><head><script>${PLAYER_JS}</script></head><body><p>Vorschau</p></body></html>`});
  });
  try {
    await page.goto(ORIGIN + '/feed');
    // A preview's subtitles arrive while there is no video to file them under.
    await page.evaluate(() => fetch('/subs.vtt'));
    await page.waitForTimeout(500);
    // The single-page app moves on and builds a player for another video.
    await page.evaluate(() => {
      history.pushState({}, '', '/video/456');
      document.body.insertAdjacentHTML('beforeend', playerHtml(''));
      startVideo(document.querySelector('video'));
    });
    await page.waitForFunction(() => !!window.__cupCapsInstalled, null, {timeout: 5000});
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.cup-sub-cue').length), 0);
    assert.equal(await page.evaluate(() => document.body.classList.contains('cup-sub-split')), false);
  } finally { await context.close(); }
});
