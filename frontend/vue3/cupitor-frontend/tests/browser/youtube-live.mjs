import assert from 'node:assert/strict';
import {readFile, mkdir, writeFile, stat} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {youtubeClipForItem} from '../../public/language/card-playback.js';
import {classifyYoutubePlayback, youtubeDiagnosticExitCode} from './youtube-live-result.mjs';

// Live diagnostic, deliberately separate from deterministic browser tests.
// App assets and saved public playlist/captions are local fixtures. YouTube's
// SDK, iframe, video bytes, state and media clock are never replaced.
const root = process.cwd();
const assets = resolve(root, process.env.CUPITOR_TEST_ASSETS || 'public');
const output = resolve(root, 'youtube-browser-results');
const fixture = JSON.parse(await readFile('tests/browser/fixtures/youtube-real-playlists.json', 'utf8'));
await mkdir(output, {recursive: true});
const {chromium} = await import(pathToFileURL(process.env.CUPITOR_PLAYWRIGHT ||
  resolve('node_modules/playwright/index.mjs')).href);
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?
    {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {channel: 'chrome'}),
  headless: process.env.CUPITOR_HEADLESS === '1',
  ...(process.env.CUPITOR_BROWSER_PROXY ? {proxy: {server: process.env.CUPITOR_BROWSER_PROXY}} : {}),
  args: ['--disable-dev-shm-usage'],
});
const safeUrl = value => {try {const u = new URL(value); return u.origin + u.pathname;} catch {return value;}};
const redact = value => String(value).replace(/https?:\/\/[^\s'"<>]+/g, safeUrl);
const types = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2'};
const report = {browser: browser.version(), fixture: fixture.source, playlists: []};

async function frameDiagnostics(page) {
  const frames = [];
  for (const frame of page.frames().filter(f => /youtube\.com\/(embed|watch)/.test(f.url()))) {
    frames.push(await frame.evaluate(() => {
      const body = document.body.cloneNode(true);
      body.querySelectorAll('script,style,noscript').forEach(node => node.remove());
      const playability = document.getElementById('movie_player')?.getPlayerResponse?.()?.playabilityStatus;
      return {url: location.origin + location.pathname, text: body.textContent.slice(0, 1500),
        playability: playability && {status: playability.status, reason: playability.reason},
        media: [...document.querySelectorAll('video')].map(v => ({time: v.currentTime,
          readyState: v.readyState, paused: v.paused, buffered: v.buffered.length,
          error: v.error && {code: v.error.code, message: v.error.message}}))};
    }).catch(error => ({error: redact(error)})));
  }
  return frames;
}

async function providerControl(context, card) {
  const page = await context.newPage();
  const videoId = card.manual ? card.mediaVideoId : card.id;
  const start = card.manual ? new URL(card.mediaUrl).searchParams.get('t') : card.timeStart;
  try {
    await page.goto(`https://www.youtube.com/watch?v=${videoId}&t=${start}s`,
      {waitUntil: 'domcontentloaded', timeout: 45000});
    const reject = page.getByRole('button', {name: /Reject all|Avvisa alla/}).first();
    if (await reject.isVisible().catch(() => false)) await reject.click();
    const play = page.getByRole('button', {name: /^Play(?: \(k\))?$|^Spela upp/}).first();
    if (await play.isVisible().catch(() => false)) await play.click();
    const samples = [];
    for (let n = 0; n < 30; n++) {
      await page.waitForTimeout(1000);
      samples.push(await page.locator('video').first().evaluate(v => ({time: v.currentTime,
        paused: v.paused, readyState: v.readyState, buffered: v.buffered.length})).catch(() => null));
      if (samples.some((s, i) => i && s && samples[i - 1] && !s.paused &&
        s.time > samples[i - 1].time + 0.1)) break;
    }
    return {samples, frames: await frameDiagnostics(page)};
  } catch (error) {return {error: redact(error), frames: await frameDiagnostics(page)};}
  finally {await page.close();}
}

try {
  for (const [playlistNumber, playlist] of fixture.playlists.entries()) {
    const context = await browser.newContext({viewport: {width: 1280, height: 900},
      locale: 'sv-SE', serviceWorkers: 'block',
      ignoreHTTPSErrors: process.env.CUPITOR_IGNORE_CERT_ERRORS === '1'});
    const page = await context.newPage();
    const result = {name: playlist.name, status: 'failed', network: [], errors: [], pageErrors: []};
    report.playlists.push(result);
    page.on('pageerror', error => result.pageErrors.push(redact(error)));
    page.on('console', message => {
      if (message.type() === 'error') result.errors.push(redact(message.text()).slice(0, 1000));
    });
    page.on('requestfailed', r => result.network.push({url: safeUrl(r.url()), failure: r.failure()}));
    page.on('response', r => {
      if (r.status() >= 400) result.network.push({url: safeUrl(r.url()), status: r.status()});
    });
    // Use the same origin/referrer as production; no routing intercepts YouTube.
    await page.route('**/*', async route => {
      const u = new URL(route.request().url()), pathname = decodeURIComponent(u.pathname);
      if (u.hostname === 'trexsatya.github.io') {
        const file = resolve(assets, '.' + pathname);
        if (file.startsWith(assets + sep) && await stat(file).then(s => s.isFile(), () => false)) {
          return route.fulfill({body: await readFile(file), contentType: types[extname(file)] || 'application/octet-stream'});
        }
      }
      if (['trexsatya.github.io', 'raw.githubusercontent.com', 'api.github.com'].includes(u.hostname)) {
        if (pathname.endsWith('/srts/index.json')) return route.fulfill({json: fixture.index});
        for (const [videoId, languages] of Object.entries(fixture.subtitles)) {
          for (const [lang, text] of Object.entries(languages)) {
            if (pathname.endsWith(videoId + '.' + lang + '.srt')) {
              return route.fulfill({body: text, contentType: 'text/plain'});
            }
          }
        }
        if (pathname.endsWith('/vocabulary.txt')) return route.fulfill({body: '#Words\n(force)|krysta|\n'});
        if (pathname.endsWith('/recordings.json')) return route.fulfill({json: {}});
        if (pathname.includes('/db/') || u.hostname === 'api.github.com') return route.fulfill({status: 404, body: ''});
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      if (window.top !== window) return;
      window.dontConfirmOnRefresh = true;
      window.__liveSamples = []; window.__liveCommands = [];
      setInterval(() => {
        const p = window.ytPlayer;
        if (!window.ytPlayerReady || typeof p?.getCurrentTime !== 'function') return;
        if (!p.__liveHooked) {
          p.__liveHooked = true;
          for (const name of ['loadVideoById', 'cueVideoById', 'seekTo', 'playVideo', 'pauseVideo', 'mute', 'unMute']) {
            const original = p[name];
            if (typeof original !== 'function') continue;
            p[name] = function(...args) {
              window.__liveCommands.push({at: performance.now(), index: window._recPlayIndex, name, args});
              return original.apply(this, args);
            };
          }
          p.addEventListener('onError', e => window.__liveCommands.push({at: performance.now(), name: 'error', code: e.data}));
        }
        try {
          window.__liveSamples.push({at: performance.now(), index: window._recPlayIndex,
            state: p.getPlayerState(), time: p.getCurrentTime(), videoId: p.getVideoData()?.video_id,
            muted: p.isMuted(), seeking: window.seekRequestProcessing,
            range: window.youtubePlayInterval ? {...window.youtubePlayInterval} :
              window.__liveRanges?.[window._recPlayIndex],
            playing: window._playingRecording, paused: window._recPlayPaused});
        } catch (_) {}
      }, 200);
    });
    try {
      await page.goto('https://trexsatya.github.io/language.html?lang=swedish', {waitUntil: 'domcontentloaded', timeout: 60000});
      await page.waitForFunction(() => typeof window.playRecording === 'function', null, {timeout: 60000});
      await page.evaluate(ranges => {window.__liveRanges = ranges;}, playlist.cards.map((card, index) => {
        const clip = youtubeClipForItem(card, playlist.cards, index, 20);
        return clip && {start: clip.timeStart, end: clip.timeEnd, videoId: clip.id};
      }));
      await page.evaluate(cards => {
        Object.assign(window._appSettings, {recPlayShuffle: false, recPlayLoop: 'off',
          recPlayGapSeconds: 0, recPlaySrcTgtGapSeconds: 0, recMusicPaused: true, recPlayTtsFallback: false});
        const button = document.createElement('button');
        button.id = 'startLiveYouTube'; button.textContent = 'Play saved YouTube playlist';
        Object.assign(button.style, {position: 'fixed', top: '0', left: '0', zIndex: '2147483647'});
        button.onclick = () => {
          button.remove();
          window.__liveRun = {done: false};
          window.playRecording({resumeQueue: {queue: cards, pos: 0}, shuffle: false, loop: 'off', gapSeconds: 0})
            .then(() => {window.__liveRun.done = true;}, error => {window.__liveRun.error = String(error);});
        };
        document.body.append(button);
      }, playlist.cards);
      await page.locator('#startLiveYouTube').click();
      console.log('STARTED_PLAYLIST ' + playlist.name);
      const deadline = Date.now() + 150000;
      let startupClick = false;
      while (Date.now() < deadline) {
        await page.waitForTimeout(1000);
        const state = await page.evaluate(() => ({run: window.__liveRun, sample: window.__liveSamples.at(-1)}));
        if (state.run?.error) throw new Error(state.run.error);
        if (state.run?.done) break;
        // One initial real iframe gesture is allowed, as in a normal browser.
        // Every subsequent clip/seek must play without another gesture.
        if (!startupClick && state.sample?.index === 0 && state.sample.at > 8000 && state.sample.time === 0) {
          const play = page.frameLocator('#youtubePlayer').getByRole('button', {name: /^Play$/}).first();
          if (await play.isVisible().catch(() => false)) {
            await play.click({timeout: 2000}); startupClick = true;
          }
        }
      }
      Object.assign(result, await page.evaluate(() => ({samples: window.__liveSamples,
        commands: window.__liveCommands, run: window.__liveRun})));
      result.startupClick = startupClick;
      result.frames = await frameDiagnostics(page);
      for (const [index, card] of playlist.cards.entries()) {
        const id = card.manual ? card.mediaVideoId : card.id;
        const samples = result.samples.filter(s => s.index === index && s.videoId === id &&
          s.state === 1 && !s.seeking && !s.muted && s.range &&
          s.time >= s.range.start - 0.6 && s.time <= s.range.end + 1);
        assert(samples.length >= 2, `Card ${index + 1} never played audibly in its clip range`);
        assert(samples.some((s, i) => i > 0 && s.time > samples[i - 1].time + 0.05),
          `Card ${index + 1} media clock did not advance`);
        assert(samples[0].time <= samples[0].range.start + 2,
          `Card ${index + 1} started after its intended clip beginning`);
        assert(samples.at(-1).time >= samples.at(-1).range.end - 2,
          `Card ${index + 1} ended before its intended clip end`);
      }
      assert(result.run?.done, 'Playlist did not finish within 150 seconds');
      assert.equal(result.pageErrors.length, 0, 'JavaScript errors occurred during playback');
      result.status = 'passed';
    } catch (error) {
      result.failure = redact(error);
      result.failureKind = error instanceof assert.AssertionError &&
        /^Card \d+ never played audibly in its clip range$/.test(error.message) ? 'no-playback' : 'test-error';
      result.frames ||= await frameDiagnostics(page);
      Object.assign(result, await page.evaluate(() => ({samples: window.__liveSamples,
        commands: window.__liveCommands, run: window.__liveRun})).catch(() => ({})));
      // The same original clip in YouTube's own player distinguishes app
      // startup/seek failures from an unavailable provider or network path.
      result.providerControl = await providerControl(context, playlist.cards[0]);
      result.status = classifyYoutubePlayback(result);
      if (result.status === 'blocked') result.blockedReason =
        'YouTube requires bot-verification sign-in in both Cupitor and the direct YouTube control. Playback was not verified.';
    } finally {
      await page.screenshot({path: resolve(output, `playlist-${playlistNumber + 1}.png`)}).catch(() => {});
      await context.close();
      console.log(JSON.stringify({name: result.name, status: result.status, failure: result.failure,
        blockedReason: result.blockedReason,
        timeline: playlist.cards.map((_, index) => {
          const samples = result.samples?.filter(s => s.index === index) || [];
          return {index, states: [...new Set(samples.map(s => s.state))],
            first: samples[0], last: samples.at(-1),
            clockRange: [Math.min(...samples.map(s => s.time)), Math.max(...samples.map(s => s.time))]};
        }),
        frames: result.frames, providerControl: result.providerControl,
        lastCommands: result.commands?.slice(-15),
        streamErrors: result.network.filter(r => /googlevideo/.test(r.url))}));
      await writeFile(resolve(output, 'playback.json'), JSON.stringify(report, null, 2));
    }
  }
} finally {await browser.close();}
process.exitCode = youtubeDiagnosticExitCode(report.playlists);
