/** @jest-environment jsdom */
import { clampMinutes, formatLeft, readTimer, writeTimer, initPracticeTimer, TIMER_KEY, TIMER_MAX_MINUTES } from './music-timer.js';
import { openModal } from './music-modal.js';

const memory = (init) => { const m = { ...(init || {}) }; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; };
const $ = (id) => document.getElementById(id);

// A page with the top-bar button, a clock the test moves, and the timer's tick run by hand.
function setup({ saved, at = 1000000, onFinish } = {}) {
  document.body.innerHTML = '<button id="tbTimer"><span>⏱</span><span class="tb-timer-left" hidden></span></button>';
  const s = { t: at, ticks: [], storage: memory(saved ? { [TIMER_KEY]: JSON.stringify(saved) } : null) };
  s.pass = (ms) => { s.t += ms; s.ticks.slice().forEach((fn) => fn()); };
  s.timer = initPracticeTimer({ button: $('tbTimer'), storage: s.storage, openModal, now: () => s.t, onFinish,
    setTimer: (fn) => { s.ticks.push(fn); return fn; }, clearTimer: (fn) => { s.ticks = s.ticks.filter((f) => f !== fn); } });
  s.saved = () => JSON.parse(s.storage.m[TIMER_KEY]);
  s.shown = () => document.querySelector('.tb-timer-left').textContent;
  return s;
}
const start = (minutes) => { $('tbTimer').click(); $('timerMinutes').value = String(minutes); $('timerStart').click(); };

describe('practice timer helpers', () => {
  test('minutes are whole numbers from 1 to the limit', () => {
    expect(clampMinutes('20')).toBe(20);
    expect(clampMinutes(2.4)).toBe(2);
    expect(clampMinutes(99999)).toBe(TIMER_MAX_MINUTES);
    for (const bad of ['', null, undefined, 'abc', 0, -5, 0.2]) expect(clampMinutes(bad)).toBeNull();
  });
  test('the time left is shown as m:ss or h:mm:ss, rounded up to a second', () => {
    expect(formatLeft(245000)).toBe('4:05');
    expect(formatLeft(244001)).toBe('4:05');
    expect(formatLeft(3845000)).toBe('1:04:05');
    expect(formatLeft(0)).toBe('0:00');
    expect(formatLeft(-50)).toBe('0:00');
  });
  test('a saved timer is read back; a missing or broken one reads as no timer', () => {
    const st = memory();
    expect(readTimer(st)).toEqual({ minutes: 30, endAt: null, hidden: false, auto: false });
    writeTimer(st, { minutes: 5, endAt: 123, hidden: true });
    expect(readTimer(st)).toEqual({ minutes: 5, endAt: 123, hidden: true, auto: false });
    st.setItem(TIMER_KEY, '{oops');
    expect(readTimer(st)).toEqual({ minutes: 30, endAt: null, hidden: false, auto: false });
    expect(readTimer(null)).toEqual({ minutes: 30, endAt: null, hidden: false, auto: false });
    expect(() => writeTimer({ setItem() { throw new Error('full'); } }, { minutes: 5, endAt: null })).not.toThrow();
  });
});

describe('practice timer', () => {
  test('the button opens a panel to set the minutes; Start counts down on the button and is saved', () => {
    const s = setup();
    expect($('timerPanel').hidden).toBe(true);
    $('tbTimer').click();
    expect($('timerPanel').hidden).toBe(false);
    expect($('timerMinutes').value).toBe('30');
    expect($('timerStop').closest('.timer-row').hidden).toBe(true);
    $('timerMinutes').value = '5'; $('timerStart').click();
    expect($('timerPanel').hidden).toBe(true);
    expect(s.shown()).toBe('5:00');
    expect(s.saved()).toEqual({ minutes: 5, endAt: s.t + 300000, hidden: false, auto: false });
    s.pass(61000);
    expect(s.shown()).toBe('3:59');
    expect($('tbTimer').getAttribute('aria-label')).toBe('Practice timer, 3:59 left');
  });

  test('minutes that are not a number from 1 up are refused with a note', () => {
    const s = setup();
    $('tbTimer').click(); $('timerMinutes').value = '0'; $('timerStart').click();
    expect(s.timer.isRunning()).toBe(false);
    expect($('timerPanel').hidden).toBe(false);
    expect($('timerNote').textContent).toMatch(/1 to 600/);
  });

  test('Enter in the minutes box starts the timer', () => {
    const s = setup();
    $('tbTimer').click(); $('timerMinutes').value = '3';
    $('timerMinutes').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(s.shown()).toBe('3:00');
  });

  test('Hide time takes the time off the button and keeps the timer running; Show time brings it back', () => {
    const s = setup(); start(5);
    $('tbTimer').click();
    expect($('timerPanelLeft').textContent).toBe('5:00 left');
    $('timerHide').click();
    expect(s.shown()).toBe('');
    expect(document.querySelector('.tb-timer-left').hidden).toBe(true);
    expect($('timerHide').textContent).toBe('Show time');
    expect($('tbTimer').getAttribute('aria-label')).toBe('Practice timer, running, time hidden');
    expect(s.saved().hidden).toBe(true);
    s.pass(30000);
    expect(s.timer.isRunning()).toBe(true);
    expect($('timerPanelLeft').textContent).toBe('4:30 left');   // the panel still tells
    $('timerHide').click();
    expect(s.shown()).toBe('4:30');
  });

  test('at 0 a popup says the time is up, also when the time is hidden; OK closes it', () => {
    const s = setup(); start(1);
    $('tbTimer').click(); $('timerHide').click();
    s.pass(59000);
    expect($('timerDone')).toBeNull();
    s.pass(1000);
    expect($('timerDone')).not.toBeNull();
    expect($('timerDone').getAttribute('role')).toBe('alertdialog');
    expect($('timerDoneText').textContent).toBe('Your 1 minute of practice is done.');
    expect($('timerPanel').hidden).toBe(true);
    expect(s.timer.isRunning()).toBe(false);
    expect(s.saved().endAt).toBeNull();
    expect(s.ticks).toHaveLength(0);
    expect(document.activeElement).toBe($('timerDoneOk'));
    $('timerDoneOk').click();
    expect($('timerDone')).toBeNull();
  });

  test('onFinish runs once when the time runs out, and not on Stop', () => {
    const onFinish = jest.fn();
    const s = setup({ onFinish });
    start(1); $('tbTimer').click(); $('timerStop').click();
    start(1); s.pass(59000);
    expect(onFinish).not.toHaveBeenCalled();
    s.pass(1000); s.pass(1000);
    s.timer.askIfRunning();
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  test('a saved timer that ran out meanwhile runs onFinish', () => {
    const onFinish = jest.fn();
    setup({ saved: { minutes: 10, endAt: 1000000 - 1, hidden: false }, onFinish });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  test('Escape closes the time-is-up popup', () => {
    const s = setup(); start(2); s.pass(120000);
    expect($('timerDoneText').textContent).toBe('Your 2 minutes of practice are done.');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect($('timerDone')).toBeNull();
  });

  test('Stop ends the timer with no popup, and the last minutes are offered again', () => {
    const s = setup(); start(7); s.pass(5000);
    $('tbTimer').click(); $('timerStop').click();
    expect(s.timer.isRunning()).toBe(false);
    expect(s.shown()).toBe('');
    s.pass(600000);
    expect($('timerDone')).toBeNull();
    $('tbTimer').click();
    expect($('timerMinutes').value).toBe('7');
  });

  test('Escape and a press outside close the panel', () => {
    setup();
    $('tbTimer').click();
    $('timerPanel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect($('timerPanel').hidden).toBe(true);
    $('tbTimer').click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect($('timerPanel').hidden).toBe(true);
    expect($('tbTimer').getAttribute('aria-expanded')).toBe('false');
  });

  test('after a reload a running timer asks whether to continue; Continue keeps the saved end time', () => {
    const s = setup({ saved: { minutes: 10, endAt: 1000000 + 90000, hidden: false } });
    expect($('timerResumeText').textContent).toBe('A practice timer is still running: 1:30 left of 10 minutes. Continue it or stop it?');
    $('timerResumeContinue').click();
    expect($('timerResume')).toBeNull();
    expect(s.shown()).toBe('1:30');
    s.pass(90000);
    expect($('timerDone')).not.toBeNull();
  });

  test('after a reload, Stop ends the saved timer', () => {
    const s = setup({ saved: { minutes: 10, endAt: 1000000 + 90000, hidden: false } });
    $('timerResumeStop').click();
    expect(s.timer.isRunning()).toBe(false);
    expect(s.saved().endAt).toBeNull();
    s.pass(200000);
    expect($('timerDone')).toBeNull();
  });

  test('a timer that runs out while the question is open shows the time-is-up popup in its place', () => {
    const s = setup({ saved: { minutes: 10, endAt: 1000000 + 90000, hidden: false } });
    s.pass(90000);
    expect($('timerResume')).toBeNull();
    expect($('timerDone')).not.toBeNull();
  });

  test('askIfRunning asks for a running timer and says nothing when none runs', () => {
    const s = setup();
    expect(s.timer.askIfRunning()).toBe(false);
    expect($('timerResume')).toBeNull();
    start(5); s.pass(1000);
    expect(s.timer.askIfRunning()).toBe(true);
    expect($('timerResumeText').textContent).toMatch(/4:59 left of 5 minutes/);
    $('timerResumeStop').click();
    expect(s.timer.isRunning()).toBe(false);
  });

  test('Space and letters typed in a popup or the panel do not reach the page; Escape does', () => {
    const s = setup(); const heard = [];
    document.addEventListener('keydown', (e) => heard.push(e.key));
    start(5); s.timer.askIfRunning();
    const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : '', bubbles: true, cancelable: true }));
    key($('timerResumeContinue'), ' '); key($('timerResumeContinue'), 'n');
    expect(heard).toEqual([]);
    key($('timerResumeContinue'), 'Escape');
    expect(heard).toEqual(['Escape']);
    expect($('timerResume')).toBeNull();   // Escape continues
    expect(s.timer.isRunning()).toBe(true);
    $('tbTimer').click(); key($('timerHide'), ' ');
    expect(heard).toEqual(['Escape']);
  });

  test('in fullscreen the popup is put inside the fullscreen element', () => {
    const s = setup();
    const full = document.createElement('div'); document.body.appendChild(full);
    full.getClientRects = () => [{}];   // it is on screen
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
    try { start(1); s.pass(60000); expect($('timerDone').parentElement).toBe(full); }
    finally { delete document.fullscreenElement; }
  });

  test('a fullscreen element that is not shown cannot hold the popup: fullscreen is left and the page holds it', () => {
    const s = setup();
    const full = document.createElement('div'); document.body.appendChild(full);
    full.getClientRects = () => [];
    document.exitFullscreen = jest.fn(() => Promise.resolve());
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
    try {
      start(5); s.timer.askIfRunning();
      expect($('timerResume').parentElement).toBe(document.body);
      expect(document.exitFullscreen).toHaveBeenCalled();
    } finally { delete document.fullscreenElement; delete document.exitFullscreen; }
  });

  test('a popup that is open when fullscreen ends moves back to the page', () => {
    const s = setup();
    const full = document.createElement('div'); document.body.appendChild(full);
    full.getClientRects = () => [{}];
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
    start(1); s.pass(60000);
    delete document.fullscreenElement;
    document.dispatchEvent(new Event('fullscreenchange'));
    expect($('timerDone').parentElement).toBe(document.body);
    expect(document.activeElement).toBe($('timerDoneOk'));
  });

  test('another tab reaching 0 first does not take the popup away from this tab', () => {
    const s = setup(); start(1);
    s.t += 59800;   // this tab has not ticked yet
    s.storage.setItem(TIMER_KEY, JSON.stringify({ minutes: 1, endAt: null, hidden: false }));
    window.dispatchEvent(new StorageEvent('storage', { key: TIMER_KEY }));
    expect($('timerDone')).not.toBeNull();
  });

  test('a timer stopped or started in another tab is taken up here', () => {
    const s = setup(); start(5);
    s.storage.setItem(TIMER_KEY, JSON.stringify({ minutes: 5, endAt: null, hidden: false }));
    window.dispatchEvent(new StorageEvent('storage', { key: TIMER_KEY }));
    expect(s.timer.isRunning()).toBe(false);
    expect(s.shown()).toBe('');
    s.storage.setItem(TIMER_KEY, JSON.stringify({ minutes: 3, endAt: s.t + 180000, hidden: false }));
    window.dispatchEvent(new StorageEvent('storage', { key: TIMER_KEY }));
    expect(s.shown()).toBe('3:00');
  });

  test('when the time runs out with the panel open, focus is on OK and goes back to the button after it', () => {
    const s = setup(); start(1);
    $('tbTimer').click();
    s.pass(60000);
    expect(document.activeElement).toBe($('timerDoneOk'));
    $('timerDoneOk').click();
    expect(document.activeElement).toBe($('tbTimer'));
  });

  test('a second button opens the same panel, shows the same time, and gets focus back', () => {
    document.body.innerHTML = '<button id="tbTimer"><span class="tb-timer-left" hidden></span></button><button id="pieceTimerBtn"><span class="tb-timer-left" hidden></span></button>';
    let t = 5000; const ticks = [];
    initPracticeTimer({ button: $('tbTimer'), moreButtons: [$('pieceTimerBtn')], storage: memory(), openModal, now: () => t, setTimer: (fn) => { ticks.push(fn); return fn; }, clearTimer: () => {} });
    $('pieceTimerBtn').click();
    expect($('timerPanel').hidden).toBe(false);
    expect($('pieceTimerBtn').getAttribute('aria-expanded')).toBe('true');
    expect($('tbTimer').getAttribute('aria-expanded')).toBe('false');
    $('timerMinutes').value = '2'; $('timerStart').click();
    expect(document.activeElement).toBe($('pieceTimerBtn'));
    for (const id of ['tbTimer', 'pieceTimerBtn']) {
      expect($(id).querySelector('.tb-timer-left').textContent).toBe('2:00');
      expect($(id).getAttribute('aria-label')).toBe('Practice timer, 2:00 left');
      expect($(id).classList.contains('timer-running')).toBe(true);
    }
    // The other button moves the open panel to itself; the same button closes it.
    $('pieceTimerBtn').click(); $('tbTimer').click();
    expect($('timerPanel').hidden).toBe(false);
    expect($('tbTimer').getAttribute('aria-expanded')).toBe('true');
    expect($('pieceTimerBtn').getAttribute('aria-expanded')).toBe('false');
    $('tbTimer').click();
    expect($('timerPanel').hidden).toBe(true);
    // A press on either button is not a press outside the panel.
    $('tbTimer').click();
    $('pieceTimerBtn').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect($('timerPanel').hidden).toBe(false);
  });

  test('in fullscreen the panel opens inside the fullscreen element that holds its button', () => {
    document.body.innerHTML = '<button id="tbTimer"><span class="tb-timer-left" hidden></span></button><div id="full"><button id="pieceTimerBtn"><span class="tb-timer-left" hidden></span></button></div>';
    initPracticeTimer({ button: $('tbTimer'), moreButtons: [$('pieceTimerBtn')], storage: memory(), openModal });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => $('full') });
    try {
      $('pieceTimerBtn').click();
      expect($('timerPanel').parentElement).toBe($('full'));
      document.dispatchEvent(new Event('fullscreenchange'));
      expect($('timerPanel').hidden).toBe(true);
    } finally { delete document.fullscreenElement; }
    $('tbTimer').click();
    expect($('timerPanel').parentElement).toBe(document.body);
  });

  test('a timer that ran out while the page was closed shows the time-is-up popup', () => {
    const s = setup({ saved: { minutes: 10, endAt: 1000000 - 5000, hidden: true } });
    expect($('timerDone')).not.toBeNull();
    expect($('timerResume')).toBeNull();
    expect(s.saved().endAt).toBeNull();
  });
});

describe('practice timer: start when a piece opens, and continue when the time is up', () => {
  test('the switch is off at first: opening a piece starts nothing', () => {
    const s = setup();
    expect(s.timer.pieceOpened()).toBe(false);
    expect(s.timer.isRunning()).toBe(false);
  });
  test('with the switch on, opening a piece starts 30 minutes; the switch is saved', () => {
    const s = setup();
    $('tbTimer').click(); $('timerAuto').click();
    expect(s.saved().auto).toBe(true);
    expect(s.timer.pieceOpened()).toBe(true);
    expect(s.shown()).toBe('30:00');
    expect(s.saved()).toMatchObject({ minutes: 30, endAt: s.t + 30 * 60000, auto: true });
  });
  test('the minutes used last are the ones started', () => {
    const s = setup({ saved: { minutes: 45, endAt: null, hidden: false, auto: true } });
    s.timer.pieceOpened();
    expect(s.shown()).toBe('45:00');
    $('tbTimer').click();
    expect($('timerAuto').checked).toBe(true);
  });
  test('a timer that already runs goes on when another piece opens', () => {
    const s = setup({ saved: { minutes: 30, endAt: null, hidden: false, auto: true } });
    s.timer.pieceOpened(); s.pass(60000);
    expect(s.timer.pieceOpened()).toBe(false);
    expect(s.shown()).toBe('29:00');
  });
  test('when the time is up, Continue starts again with the minutes shown, which can be changed', () => {
    const s = setup(); start(1); s.pass(60000);
    expect($('timerDoneMinutes').value).toBe('1');
    expect(document.activeElement).toBe($('timerDoneOk'));
    $('timerDoneMinutes').value = '10'; $('timerDoneContinue').click();
    expect($('timerDone')).toBeNull();
    expect(s.shown()).toBe('10:00');
    expect(s.saved()).toMatchObject({ minutes: 10, endAt: s.t + 10 * 60000 });
  });
  test('Continue with no usable number keeps the popup open and says why', () => {
    const s = setup(); start(1); s.pass(60000);
    $('timerDoneMinutes').value = '0'; $('timerDoneContinue').click();
    expect($('timerDone')).not.toBeNull();
    expect($('timerDoneNote').textContent).toMatch(/from 1 to/);
    expect(s.timer.isRunning()).toBe(false);
  });
  test('Enter in the minutes box of the popup continues', () => {
    const s = setup(); start(2); s.pass(120000);
    $('timerDoneMinutes').value = '3';
    $('timerDoneMinutes').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(s.shown()).toBe('3:00');
  });
  test('a piece opened while the time-is-up popup asks does not start a timer under it', () => {
    const s = setup({ saved: { minutes: 1, endAt: null, hidden: false, auto: true } });
    s.timer.pieceOpened(); s.pass(60000);
    expect($('timerDone')).not.toBeNull();
    expect(s.timer.pieceOpened()).toBe(false);
    $('timerDoneOk').click();
    expect(s.timer.isRunning()).toBe(false);
  });
});
