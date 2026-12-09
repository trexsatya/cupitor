const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {test, before, after} = require('node:test');
const {chromium} = require('playwright');

const script = readFileSync(path.join(__dirname, 'filmot-context-playback.js'), 'utf8');
const captureScript = readFileSync(path.join(__dirname, 'filmot-capture.js'), 'utf8');

// A Filmot result page as Filmot serves it: every result is its own page at
// /search/<query>/<video id>/1; Next and the skip countdown open the next
// result's page; the player frame's address has no video id; Filmot's player
// wrapper reports ready when YouTube answers, which can be before Filmot has
// opened the page's video (a seek sent then is lost); it reports a requested
// seek as the time at once and corrects it when YouTube next reports;
// "Open on youtube" carries that moment as t=<seconds>s; subtitle rows are
// <div id="sN"><a href="javascript:jtt(N,ts)">.
const ids = {A: 'aaaaaaaaaaa', H: 'hhhhhhhhhhh', B: 'bbbbbbbbbbb', C: 'ccccccccccc'};
const order = ['A', 'H', 'B', 'C'];
const defaultLines = [
  [0, 'Introduction'], [4, 'Before the match'], [10, 'hello first'], [15, 'After the match'], [21, 'Next topic'],
];
const resultUrl = key => `https://filmot.com/search/hello/${ids[key]}/1?hideDeleted=1&`;
function html(key, {lines = defaultLines, moment = 10, openAt = moment, readyDelay = 50, openDelay = readyDelay, dropSeeks = 0,
  noPlayer = false, hidden = ['H']} = {}) {
  const id = ids[key];
  const cards = order.map((k, i) => `<div id="vcard_${ids[k]}" class="vcard${i} border list-group-item${hidden.includes(k) ? ' d-none' : ''}">
    <a rel="nofollow" id="vlink${i}" class="vlink${i}" href="${resultUrl(k)}"><img id="thumb${i}"><br>${k} video</a></div>`).join('');
  const rows = lines.map(([ts, text], i) =>
    `<div id="s${i + 1}"><a href="javascript:jtt(${i + 1},${ts});">▶&nbsp;</a> ${text}</div>`).join('');
  const idx = order.indexOf(key);
  return `<!doctype html><meta charset="utf-8">
    <div id="linktoyoutube"><a class="js-current-youtube-link" href="https://www.youtube.com/watch?v=${id}&amp;t=${Math.floor(moment)}s">Open</a></div>
    <a id="nextVideoButton" onclick="return playNextVideo(${idx},1);" href="#">Next Clip</a>
    <div class="row mx-1 order-1"><div id="playerTop" class="col-lg-8">
      <iframe id="player" src="https://www.youtube.com/embed/?enablejsapi=1&amp;playsinline=1"></iframe></div>
      <div class="col-lg-4" id="subtitlesOut"><div id="subtitlesIn" class="scroll-subtitles">${rows}</div></div></div>
    <div id="videoresults">${cards}</div>
    <script>
      window.calls = []; window.currentVideoID = '';
      window.FilmotBridge = {postMessage: value => window.__bridge(value)};
      window.alert = () => {};
      window.stopDownTimer = () => {};
      window.jtt = (idx, time) => { window.calls.push(['manual-seek', time]); };
      window.playNextVideo = function playNextVideo(idx, step) {
        for (var i = idx + step; i >= 0; i += step) {
          var card = document.querySelector('.vcard' + i);
          if (!card) return false;
          if (!card.classList.contains('d-none')) { location.href = document.querySelector('.vlink' + i).href; return false; }
        }
        return false;
      };
      window.nextVideo = () => window.playNextVideo(${idx}, 1);
      // Filmot's player wrapper. \`real\` is where YouTube is (tests move it);
      // \`time\` is what the wrapper reports: a requested seek at once, then
      // YouTube's time every 300 ms. Seeks before the video opens are lost.
      window.player = ${noPlayer ? 'undefined' : `{
        apiReady: false, pendingVideoId: '', opened: false, real: 0, time: 0, state: -1, lastTimeSyncMs: 0, drop: ${dropSeeks},
        seekTo(t) {
          window.calls.push(['seek', '${id}', t]);
          this.time = t; this.lastTimeSyncMs = Date.now();
          if (this.opened && this.drop-- <= 0) this.real = t;
        },
        playVideo() { this.state = 1; window.calls.push(['play', '${id}']); },
        pauseVideo() { this.state = 2; window.calls.push(['pause', '${id}']); },
        getCurrentTime() { return this.time; },
        getPlayerState() { return this.state; },
      }`};
      if (window.player) {
        setInterval(() => { window.player.time = window.player.real; window.player.lastTimeSyncMs = Date.now(); }, 300);
        setTimeout(() => { window.player.apiReady = true; }, ${readyDelay});
        setTimeout(() => {
          // Filmot's onPlayerReady: open the clip at its own matched moment.
          Object.assign(window.player, {opened: true, real: ${openAt}, state: 1});
          window.currentVideoID = '${id}';
        }, ${openDelay});
      }
    </script>`;
}

let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CUPITOR_CHROME_PATH || process.env.CHROME_BIN || '/usr/bin/google-chrome',
    headless: true, args: ['--no-sandbox'],
  });
});
after(async () => { await browser?.close(); });

async function fixture(pages, run) {
  const page = await browser.newPage();
  const messages = [];
  try {
    await page.exposeFunction('__bridge', value => messages.push(JSON.parse(value)));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const key = Object.keys(ids).find(k => url.pathname === `/search/hello/${ids[k]}/1`);
      if (url.hostname === 'filmot.com' && key) return route.fulfill({contentType: 'text/html', body: html(key, pages[key] || {})});
      if (url.hostname === 'filmot.com' && url.pathname === '/search/hello/1') return route.fulfill({contentType: 'text/html', body: '<p>Grid</p><script>window.FilmotBridge = {postMessage: value => window.__bridge(value)};</script>'});
      return route.fulfill({contentType: 'text/html', body: ''});
    });
    await run(page, messages);
  } finally { await page.close(); }
}
function startJs(options) {
  return `(function() {
    var options = ${JSON.stringify({session: 1, before: 1, after: 1, unit: 'lines', secondsBefore: 3, secondsAfter: 6, ...options})};
    function readCapture() { return ${captureScript} }
    return ${script}
  })()`;
}
const start = (page, options = {}) => page.evaluate(startJs(options)).then(JSON.parse);
const waitFor = async (messages, predicate, timeout = 5000) => {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const found = messages.find(predicate);
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('No matching message; got ' + JSON.stringify(messages.map(m => m.state + ' ' + m.message)));
};
const calls = page => page.evaluate(() => window.calls);
const videoOf = page => new URL(page.url()).pathname.split('/')[3];

test('given a run, when each clip reaches its end, then the next visible result opens and the run finishes after the last', () => fixture({}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  let played = 0;
  const visited = [];
  for (let run = 0; run < 5; run++) {
    visited.push(videoOf(page));
    const reply = await start(page, {played});
    assert.equal(reply.started, true);
    const playing = await waitFor(messages, m => m.state === 'playing' && m.index === reply.index);
    assert.deepEqual([playing.start, playing.end], [4, 21], 'one caption line either side of the match');
    assert.deepEqual((await calls(page)).filter(c => c[0] === 'seek').at(-1), ['seek', videoOf(page), 4]);
    await page.waitForTimeout(200);
    assert.equal(messages.filter(m => m.index === reply.index && m.state !== 'loading' && m.state !== 'playing').length, 0,
      'wall time cannot finish a clip whose playhead has not reached its end');
    await page.evaluate(() => { window.player.real = 21; });
    const outcome = await waitFor(messages, m => m.index === reply.index && ['advancing', 'done', 'error'].includes(m.state));
    if (outcome.state !== 'advancing') {
      assert.equal(outcome.state, 'done');
      assert.equal(outcome.played, 3);
      break;
    }
    // The script leaves opening the next page to the host, as the app does.
    assert.equal(videoOf(page), ids[['A', 'B', 'C'][run]], 'the script itself does not navigate');
    assert.equal((await calls(page)).at(-1)[0], 'pause', 'the finished clip is paused');
    played = outcome.played;
    await page.goto(outcome.next);
  }
  assert.deepEqual(visited, [ids.A, ids.B, ids.C], 'hidden results are skipped');
}));

test('given a clip is playing, when Filmot\'s countdown or Next fires, then the page stays; Stop restores them', () => fixture({}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await waitFor(messages, m => m.state === 'playing');
  await page.evaluate(() => { window.nextVideo(); window.playNextVideo(0, 1); });
  await page.waitForTimeout(300);
  assert.equal(videoOf(page), ids.A);
  await page.evaluate(() => window.__cupitorFilmotContextPlayback.stop());
  const stopped = await waitFor(messages, m => m.state === 'stopped');
  assert.equal(stopped.message, '');
  assert.equal((await calls(page)).at(-1)[0], 'pause', 'Stop pauses the clip');
  await Promise.all([page.waitForURL(resultUrl('B')), page.evaluate(() => window.nextVideo())]);
  assert.equal(videoOf(page), ids.B, 'Filmot navigation works again after Stop');
}));

test('given a run, when you choose another result yourself, then the run ends without advancing', () => fixture({}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await waitFor(messages, m => m.state === 'playing');
  await Promise.all([page.waitForURL(resultUrl('C')), page.click('#vlink3')]);
  await waitFor(messages, m => m.state === 'stopped');
  assert.equal(messages.some(m => m.state === 'advancing'), false);
}));

test('given Filmot\'s player is still loading, when a run starts, then it seeks only once the player is ready', () => fixture({A: {readyDelay: 600}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await page.waitForTimeout(400);
  assert.deepEqual((await calls(page)).filter(c => c[0] === 'seek'), [], 'no seek before the player is ready');
  await waitFor(messages, m => m.state === 'playing');
  assert.deepEqual((await calls(page)).filter(c => c[0] === 'seek'), [['seek', ids.A, 4]]);
}));

test('given the player is ready before Filmot opens the video, then the jump waits for the video', () => fixture({A: {readyDelay: 50, openDelay: 800}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await page.waitForTimeout(500);
  assert.deepEqual((await calls(page)).filter(c => c[0] === 'seek'), [], 'no jump the opening video would lose');
  await waitFor(messages, m => m.state === 'playing');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.player.real), 4, 'YouTube is at the clip start');
}));

test('given a jump is lost, when YouTube still reports the old time, then the jump is sent again and the clip is not finished early', () => fixture({A: {dropSeeks: 1, openAt: 0}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await waitFor(messages, m => m.state === 'playing');
  await page.waitForFunction(() => window.calls.filter(c => c[0] === 'seek').length === 2, null, {timeout: 3000});
  assert.equal(await page.evaluate(() => window.player.real), 4);
  assert.equal(messages.some(m => m.state === 'advancing'), false);
  await page.evaluate(() => { window.player.real = 21; });
  assert.equal((await waitFor(messages, m => m.state === 'advancing')).played, 1);
}));

test('given Filmot shows no player for a result, then that result is skipped', () => fixture({A: {noPlayer: true}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  const advancing = await waitFor(messages, m => m.state === 'advancing', 18000);
  assert.equal(advancing.next, resultUrl('B'));
  assert.equal(advancing.played, 0);
}));

test('given seconds, when a result loads, then it plays the seconds around the matched caption line', () => fixture({A: {lines: [[0, 'Intro'], [10.5, 'hello there'], [20, 'Bye']]}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page, {unit: 'seconds', secondsBefore: 2, secondsAfter: 3});
  const playing = await waitFor(messages, m => m.state === 'playing');
  assert.deepEqual([playing.start, playing.end], [8.5, 13.5]);
  assert.match(playing.message, /2s before and 3s after/);
}));

test('given a video says the word twice, then the occurrence nearest Filmot\'s moment plays', () => fixture({A: {moment: 50, lines: [
  [0, 'Intro'], [5, 'hello early'], [9, 'Middle'], [50, 'hello late'], [55, 'After'], [60, 'End'],
]}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  const playing = await waitFor(messages, m => m.state === 'playing');
  assert.deepEqual([playing.start, playing.end], [9, 60]);
}));

test('given the match is the last caption line, then the clip gets a 3 second tail', () => fixture({A: {moment: 21, lines: [
  [0, 'Intro'], [4, 'Before'], [21, 'hello at the end'],
]}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  const playing = await waitFor(messages, m => m.state === 'playing');
  assert.deepEqual([playing.start, playing.end], [4, 24]);
}));

test('given lines but no captions, then seconds around Filmot\'s moment are used after a short wait', () => fixture({A: {lines: []}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  const playing = await waitFor(messages, m => m.state === 'playing', 9000);
  assert.deepEqual([playing.start, playing.end], [7, 16]);
}));

test('given YouTube reports the video ended, then the run moves on', () => fixture({}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await waitFor(messages, m => m.state === 'playing');
  await page.waitForTimeout(200);
  await page.evaluate(() => { window.player.state = 0; window.player.real = 0; });
  const advancing = await waitFor(messages, m => m.state === 'advancing');
  assert.equal(advancing.next, resultUrl('B'));
}));

test('given a short clip starts and ends between checks, then the run still moves on', () => fixture({}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await waitFor(messages, m => m.state === 'playing');
  await page.evaluate(() => { window.player.real = 21.5; });
  const advancing = await waitFor(messages, m => m.state === 'advancing', 1000);
  assert.equal(advancing.played, 1);
  assert.equal((await calls(page)).filter(c => c[0] === 'seek').length, 1, 'no seek back to the start');
}));

test('given a second start, then the first run is replaced and advances only once', () => fixture({}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page, {session: 1});
  await start(page, {session: 2});
  await waitFor(messages, m => m.state === 'playing' && m.session === 2);
  await page.evaluate(() => { window.player.real = 21; });
  await waitFor(messages, m => m.state === 'advancing');
  await page.waitForTimeout(300);
  assert.deepEqual(messages.filter(m => m.state === 'advancing').map(m => m.session), [2]);
  assert.deepEqual(messages.filter(m => m.session === 1).map(m => m.state), ['loading', 'stopped']);
}));

test('given every other result is hidden, then the run finishes after the current one', () => fixture({A: {hidden: ['H', 'B', 'C']}}, async (page, messages) => {
  await page.goto(resultUrl('A'));
  await start(page);
  await waitFor(messages, m => m.state === 'playing');
  await page.evaluate(() => { window.player.real = 21; });
  const done = await waitFor(messages, m => m.state === 'done');
  assert.equal(done.played, 1);
}));

test('given a page without a video, then it says to open one', () => fixture({}, async (page, messages) => {
  await page.goto('https://filmot.com/search/hello/1');
  const reply = await start(page);
  assert.equal(reply.started, false);
  assert.match((await waitFor(messages, m => m.state === 'error')).message, /Open a Filmot video/);
}));
