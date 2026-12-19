import {createMediaCaptionPanel} from './media-caption-panel';

const srt = '1\n00:00:00,000 --> 00:00:02,000\nEn mening\n\n2\n00:00:03,250 --> 00:00:06,750\nSista meningen\n';

test('the shared panel keeps the webapp translation callback and sends exact selected cue bounds', async () => {
  document.body.innerHTML = '<audio></audio><div id="localSpeakOverBar"></div>';
  const native = document.querySelector('audio');
  const bridgeReply = jest.fn();
  window.__cupTranslated = bridgeReply;
  const onCapture = jest.fn(), onWord = jest.fn(), onOpenSubtitles = jest.fn();
  const translateText = jest.fn(() => Promise.resolve('A sentence'));
  const panel = createMediaCaptionPanel({onCapture,onWord,onOpenSubtitles,translateText});
  panel.open(native);
  panel.load(srt, '', 'sv');
  const root = document.getElementById('localCaptionPanel');
  expect(root.querySelectorAll('.cup-sub-cue')).toHaveLength(2);
  root.querySelector('[data-act=open-srt]').click();
  expect(onOpenSubtitles).toHaveBeenCalledTimes(1);
  root.querySelector('.cup-w').click();
  expect(onWord).toHaveBeenCalledWith('En');
  root.querySelector('[data-act=pick]').click();
  root.querySelector('[data-act=all]').click();
  root.querySelector('[data-act=send]').click();
  expect(onCapture.mock.calls[0][0].lines[1]).toMatchObject({start:3.25,end:6.75,text:'Sista meningen'});
  root.querySelector('[data-act=translate]').click();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(translateText).toHaveBeenCalledWith('En mening','sv','en');
  expect(window.__cupTranslated).toBe(bridgeReply);
  panel.close();
  expect(document.body.classList.contains('cup-local-sub-split')).toBe(false);
});

test('with stay paused on, going to a line seeks there and leaves the media paused; the choice is remembered', () => {
  localStorage.removeItem('cupSubPrefs');
  const setup = () => {
    document.body.innerHTML = '<audio></audio>';
    const native = document.querySelector('audio');
    native.play = jest.fn(() => Promise.resolve()); native.pause = jest.fn();
    const panel = createMediaCaptionPanel({});
    panel.open(native); panel.load(srt, '', 'sv');
    const root = document.getElementById('localCaptionPanel');
    return { native, panel, line: i => root.querySelectorAll('.cup-sub-cue .cup-sub-time')[i].click(), act: a => root.querySelector(`[data-act=${a}]`) };
  };
  const a = setup();
  expect(a.act('stay-paused').style.display).toBe('');
  expect(a.act('stay-paused').getAttribute('aria-pressed')).toBe('false');
  a.line(1);
  expect(a.native.currentTime).toBe(3.25); expect(a.native.play).toHaveBeenCalledTimes(1);
  a.act('stay-paused').click();
  a.line(0);
  expect(a.native.currentTime).toBe(0); expect(a.native.pause).toHaveBeenCalled();
  a.act('next').click();
  expect(a.native.currentTime).toBe(3.25);
  expect(a.native.play).toHaveBeenCalledTimes(1);
  a.panel.close();
  const b = setup();
  expect(b.act('stay-paused').getAttribute('aria-pressed')).toBe('true');
  b.line(1);
  expect(b.native.play).not.toHaveBeenCalled();
  b.panel.close(); localStorage.removeItem('cupSubPrefs');
});

test('the media panel shows Hindi first and labels the English fallback for each cue', () => {
  document.body.innerHTML = '<audio></audio>';
  const panel = createMediaCaptionPanel({});
  panel.open(document.querySelector('audio'));
  const english = srt.replace('En mening', 'One sentence').replace('Sista meningen', 'The last sentence');
  const preferred = { language: 'hi', cues: [
    { index: 99, start: {ordinal: 0.1}, end: {ordinal: 2}, text: 'एक वाक्य' },
    { index: 2, start: {ordinal: 3.25}, end: {ordinal: 6.75}, text: ' ' },
  ] };
  const translations = () => Array.from(document.querySelectorAll('#localCaptionPanel .cup-sub-tr'))
    .map(line => [line.textContent, line.lang, line.dataset.subtitleLanguage]);
  panel.load(srt, english, 'sv', preferred);
  expect(translations()).toEqual([['एक वाक्य', 'hi', 'HI'], ['The last sentence', 'en', 'EN']]);
  panel.load(srt, english, 'sv', { language: 'hi', cues: [] });
  expect(translations()).toEqual([['One sentence', 'en', 'EN'], ['The last sentence', 'en', 'EN']]);
  panel.load(srt, '', 'sv', preferred);
  expect(translations()).toEqual([['एक वाक्य', 'hi', 'HI']]);
  panel.close();
});

test('the subtitle Translate action defaults to the familiar language', async () => {
  document.body.innerHTML = '<audio></audio>';
  localStorage.removeItem('cupSubPrefs');
  const translateText = jest.fn(async () => 'एक वाक्य');
  const panel = createMediaCaptionPanel({translateText, familiarLanguage: () => 'hi'});
  panel.open(document.querySelector('audio'));
  panel.load(srt, '', 'sv');
  document.querySelector('#localCaptionPanel [data-act=translate]').click();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(translateText).toHaveBeenCalledWith('En mening', 'sv', 'hi');
  panel.close();
});

test('a music song in the local panel has no Open SRT option and keeps room for its score', () => {
  document.body.innerHTML = '<audio></audio>';
  localStorage.removeItem('cupSubVidH');
  const panel = createMediaCaptionPanel({});
  const audio = document.querySelector('audio');
  panel.open(audio, false, { music: true });
  const root = document.getElementById('localCaptionPanel');
  expect(root.querySelector('[data-act=open-srt]').style.display).toBe('none');
  expect(document.body.style.getPropertyValue('--cup-vid-h')).toBe('50vh');
  panel.load('', '', 'music');
  expect(root.textContent).not.toContain('Open an SRT file');
  expect(root.textContent).toContain('This song has no chord lines yet.');
  panel.close();
  // A speech subject keeps the Open SRT option and the compact audio player.
  panel.open(audio);
  expect(root.querySelector('[data-act=open-srt]').style.display).toBe('');
  expect(document.body.style.getPropertyValue('--cup-vid-h')).toBe('180px');
  panel.load('', '', 'sv');
  expect(root.textContent).toContain('Open an SRT file');
  panel.close();
});

test('showLines lists the lines given and greys the pending ones', () => {
  document.body.innerHTML = '<audio></audio>';
  const panel = createMediaCaptionPanel({});
  panel.open(document.querySelector('audio'), false, { music: true });
  panel.showLines([{ start: 0, end: 2, text: 'C' }, { start: 2, end: 4, text: 'G', pending: true }], 'sv');
  const rows = [...document.querySelectorAll('#localCaptionPanel .cup-sub-cue')];
  expect(rows.map(r => [r.dataset.start, r.querySelector('.cup-sub-text').textContent.trim(), r.classList.contains('cup-sub-pending')]))
    .toEqual([['0', 'C', false], ['2', 'G', true]]);
  expect(rows[1].title).toBe('Tapped, not kept yet: press Done');
  panel.showLines([], 'sv');
  expect(document.querySelectorAll('#localCaptionPanel .cup-sub-cue')).toHaveLength(0);
  expect(document.body.textContent).toContain('This song has no chord lines yet.');
});

test('a music song shows line times with milliseconds; other media keep m:ss', () => {
  const times = music => {
    document.body.innerHTML = '<audio></audio>';
    const panel = createMediaCaptionPanel({});
    panel.open(document.querySelector('audio'), false, { music });
    panel.load('1\n00:00:24,833 --> 00:00:27,050\nG\n\n2\n00:01:03,005 --> 00:01:05,000\nAm\n', '', 'sv');
    const first = [...document.querySelectorAll('#localCaptionPanel .cup-sub-time')].map(e => e.textContent);
    panel.showLines([{ start: 1.5, end: 2, text: 'C' }], 'sv');
    return [...first, document.querySelector('#localCaptionPanel .cup-sub-time').textContent];
  };
  expect(times(true)).toEqual(['00:24.833', '01:03.005', '00:01.500']);
  expect(times(false)).toEqual(['0:24', '1:03', '0:01']);
});

test('showing the same lines again keeps the line under the player highlighted, also while paused; a new load leaves it to playback', () => {
  document.body.innerHTML = '<audio></audio>';
  const audio = document.querySelector('audio');
  Object.defineProperty(audio, 'currentTime', { value: 4, writable: true });
  const panel = createMediaCaptionPanel({});
  panel.open(audio, false, { music: true });
  const active = () => [...document.querySelectorAll('#localCaptionPanel .cup-sub-cue')]
    .filter(r => r.classList.contains('cup-active')).map(r => r.querySelector('.cup-sub-text').textContent.trim());
  panel.load(srt, '', 'sv');
  expect(active()).toEqual([]);
  panel.load(srt, '', 'sv', undefined, { keepView: true });
  expect(active()).toEqual(['Sista meningen']);
  panel.showLines([{ start: 0, end: 3.5, text: 'C' }, { start: 3.5, end: 6, text: 'G', pending: true }], 'sv');
  expect(active()).toEqual(['G']);
  audio.currentTime = 9;
  panel.showLines([{ start: 0, end: 3.5, text: 'C' }], 'sv');
  expect(active()).toEqual([]);
});

test('in select mode, Shift picks every line from the line picked last to this one, and unpicks the same way', () => {
  document.body.innerHTML = '<audio></audio>';
  const panel = createMediaCaptionPanel({ onCapture: () => {} });
  panel.open(document.querySelector('audio'), false, { music: true });
  panel.showLines([0, 1, 2, 3, 4, 5].map(i => ({ start: i * 2, end: i * 2 + 2, text: 'L' + i })), 'sv');
  const root = document.getElementById('localCaptionPanel');
  root.querySelector('[data-act=pick]').click();
  const rows = () => [...root.querySelectorAll('.cup-sub-cue')];
  const picked = () => rows().map(r => r.querySelector('.cup-sub-pick').checked ? 1 : 0).join('');
  const click = (i, shiftKey = false, on = 'row') => {
    const target = on === 'box' ? rows()[i].querySelector('.cup-sub-pick') : rows()[i].querySelector('.cup-sub-time');
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey }));
  };
  click(1);
  click(4, true);
  expect(picked()).toBe('011110');
  click(2, false, 'box');               // unpick one with its checkbox
  expect(picked()).toBe('010110');
  click(5, true, 'box');                // Shift on line 5's checkbox picks lines 2..5, as line 5 is now picked
  expect(picked()).toBe('011111');
  click(0, true);                       // line 0 was not picked, so Shift picks lines 0..5
  expect(picked()).toBe('111111');
  click(3);                             // unpick line 3, then Shift to line 5 unpicks 3..5
  click(5, true);
  expect(picked()).toBe('111000');
  expect(root.querySelector('[data-r="status"]').textContent).toBe('3 selected');
});
