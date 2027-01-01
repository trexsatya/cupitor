// Practice timer: a countdown set in minutes, behind a button of the top bar. The piece header has a
// second button for where the top bar is out of sight (a phone with a piece open, fullscreen).
//
// The button opens a small panel: minutes and Start, or, while the timer runs, the time left with
// Hide time and Stop. The button itself shows the time left unless it is hidden. The panel also has
// the switch "Start when a piece opens": with it on, opening a piece starts the timer with the
// minutes used last (30 at first), unless one already runs. At 0 a popup says the time is up and
// offers to continue for a number of minutes that can be changed. The timer is saved in the browser:
// after a reload a popup asks whether to continue it or stop it (closing a piece asks the same), and
// a timer that ran out meanwhile shows the time-is-up popup.

export const TIMER_KEY = 'cupitor:music:practiceTimer';
export const TIMER_MAX_MINUTES = 600;
const DEFAULT_MINUTES = 30;

// Whole minutes from 1 to TIMER_MAX_MINUTES, or null for anything else.
export function clampMinutes(value) {
  if (value === '' || value == null) return null;
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, TIMER_MAX_MINUTES) : null;
}

// "4:05" or "1:04:05" for the time left, rounded up to a whole second.
export function formatLeft(ms) {
  const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const minutesText = (n) => `${n} minute${n === 1 ? '' : 's'}`;

// The saved timer: { minutes, endAt, hidden, auto }. endAt is the clock time it ends, or null when none
// runs. auto: start the timer when a piece opens.
export function readTimer(storage) {
  const out = { minutes: DEFAULT_MINUTES, endAt: null, hidden: false, auto: false };
  try {
    const raw = storage && storage.getItem(TIMER_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (saved && typeof saved === 'object') {
      out.minutes = clampMinutes(saved.minutes) || DEFAULT_MINUTES;
      out.endAt = Number.isFinite(saved.endAt) && saved.endAt > 0 ? saved.endAt : null;
      out.hidden = saved.hidden === true;
      out.auto = saved.auto === true;
    }
  } catch (_) {}
  return out;
}
export function writeTimer(storage, state) {
  try { if (storage) storage.setItem(TIMER_KEY, JSON.stringify({ minutes: state.minutes, endAt: state.endAt, hidden: !!state.hidden, auto: !!state.auto })); } catch (_) {}
}

function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => { if (k === 'text') node.textContent = v; else node.setAttribute(k, v); });
  node.append(...children);
  return node;
}

// Wires the timer to `button` and to any `moreButtons`: each opens the same panel and shows the same
// time (in its .tb-timer-left element). `openModal` is music-modal's: it keeps Tab inside a popup and
// closes it on Escape. `onFinish` is called when a timer's time runs out.
export function initPracticeTimer({ button: firstButton, moreButtons = [], storage = null, openModal, now = () => Date.now(),
  setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = (id) => clearInterval(id), onFinish = () => {} }) {
  const buttons = [firstButton, ...moreButtons].filter(Boolean);
  let button = firstButton;   // the one pressed last: the panel opens under it and focus goes back to it
  const doc = button.ownerDocument, win = doc.defaultView;
  const state = readTimer(storage);
  let ticking = null;

  // The panel under the button.
  const minutes = el(doc, 'input', { id: 'timerMinutes', type: 'number', min: '1', max: String(TIMER_MAX_MINUTES), step: '1', inputmode: 'numeric' });
  const startBtn = el(doc, 'button', { id: 'timerStart', type: 'button', class: 'btn', text: 'Start' });
  const setRow = el(doc, 'div', { class: 'timer-row' }, el(doc, 'label', {}, 'Minutes ', minutes), startBtn);
  const panelLeft = el(doc, 'span', { id: 'timerPanelLeft', class: 'timer-left', 'aria-live': 'off' });
  const hideBtn = el(doc, 'button', { id: 'timerHide', type: 'button', class: 'btn' });
  const stopBtn = el(doc, 'button', { id: 'timerStop', type: 'button', class: 'btn', text: 'Stop' });
  const runRow = el(doc, 'div', { class: 'timer-row' }, panelLeft, hideBtn, stopBtn);
  const note = el(doc, 'div', { id: 'timerNote', class: 'timer-note', role: 'status' });
  const autoChk = el(doc, 'input', { id: 'timerAuto', type: 'checkbox' });
  const autoRow = el(doc, 'label', { class: 'timer-row timer-auto' }, autoChk, 'Start when a piece opens');
  const panel = el(doc, 'div', { id: 'timerPanel', class: 'timer-panel', role: 'dialog', 'aria-label': 'Practice timer' }, setRow, runRow, autoRow, note);
  panel.hidden = true;
  doc.body.appendChild(panel);
  buttons.forEach((b) => { b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-controls', 'timerPanel'); b.setAttribute('aria-expanded', 'false'); });

  const running = () => state.endAt != null;
  const left = () => (running() ? Math.max(0, state.endAt - now()) : 0);
  const save = () => writeTimer(storage, state);

  function show() {
    const on = running(), text = on ? formatLeft(left()) : '';
    setRow.hidden = on;
    runRow.hidden = !on;
    panelLeft.textContent = on ? `${text} left` : '';
    hideBtn.textContent = state.hidden ? 'Show time' : 'Hide time';
    autoChk.checked = !!state.auto;
    const label = !on ? 'Practice timer' : state.hidden ? 'Practice timer, running, time hidden' : `Practice timer, ${text} left`;
    buttons.forEach((b) => {
      const leftLabel = b.querySelector('.tb-timer-left');
      if (leftLabel) { leftLabel.textContent = on && !state.hidden ? text : ''; leftLabel.hidden = !(on && !state.hidden); }
      b.classList.toggle('timer-running', on);
      b.setAttribute('aria-label', label);
      b.title = label;
    });
  }

  function placePanel() {
    const b = button.getBoundingClientRect(), w = panel.offsetWidth, vw = doc.documentElement.clientWidth, edge = 6;
    panel.style.top = `${b.bottom + 4}px`;
    panel.style.left = `${Math.max(edge, Math.min(b.right - w, vw - w - edge))}px`;
  }
  function openPanel() {
    if (!running()) minutes.value = String(state.minutes);
    note.textContent = '';
    // In fullscreen only the fullscreen element is drawn, so the panel goes inside it.
    const full = doc.fullscreenElement || doc.webkitFullscreenElement;
    const host = full && full.contains(button) ? full : doc.body;
    if (panel.parentElement !== host) host.appendChild(panel);
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    show();
    placePanel();
    (running() ? hideBtn : minutes).focus();
    if (!running() && minutes.select) minutes.select();
  }
  function closePanel({ focus = false } = {}) {
    if (panel.hidden) return;
    panel.hidden = true;
    buttons.forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (focus) button.focus();
  }

  // Keys typed in the panel or a popup are theirs: the page's own shortcuts (Space plays, N shows note
  // names) do not hear them. Escape and Tab go on to the popup's own handling.
  const keepKeys = (e) => { if (e.key === ' ' || e.code === 'Space' || (e.key && e.key.length === 1)) e.stopPropagation(); };
  panel.addEventListener('keydown', keepKeys);

  // Where a popup is put. In fullscreen only the fullscreen element is drawn, so the popup goes inside
  // it. A fullscreen element that is itself not shown (its piece was closed) cannot hold it: fullscreen
  // is left and the popup goes on the page.
  function popupHost() {
    const full = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (!full) return doc.body;
    if (full.getClientRects().length) return full;
    try { const leave = doc.exitFullscreen || doc.webkitExitFullscreen; if (leave) Promise.resolve(leave.call(doc)).catch(() => {}); } catch (_) {}
    return doc.body;
  }
  // A popup that is open when fullscreen starts or ends moves to where it can be seen; the panel closes.
  ['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => doc.addEventListener(ev, () => {
    closePanel();
    if (!popup || !popup.overlay.isConnected) return;
    const host = popupHost();
    if (popup.overlay.parentElement !== host) { const had = doc.activeElement; host.appendChild(popup.overlay); if (had && popup.overlay.contains(had)) had.focus(); }
  }));

  // A popup over the page: a message, any `extra` rows and its buttons. Escape presses the button marked
  // `escape`. A button's `check`, when it has one, must pass before the popup closes and the action runs.
  let popup = null;
  function showPopup({ id, title, text, buttons, extra = [] }) {
    closePopup();
    const row = el(doc, 'div', { class: 'timer-popup-buttons' });
    const box = el(doc, 'div', { class: 'timer-popup-box' }, el(doc, 'h2', { id: `${id}Title`, text: title }), el(doc, 'p', { id: `${id}Text`, text }), ...extra, row);
    const overlay = el(doc, 'div', { id, class: 'timer-popup', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': `${id}Title`, 'aria-describedby': `${id}Text` }, box);
    let first = null, onEscape = () => {};
    buttons.forEach((b) => {
      const btn = el(doc, 'button', { id: b.id, type: 'button', class: b.primary ? 'btn timer-primary' : 'btn', text: b.label });
      btn.addEventListener('click', () => { if (b.check && !b.check()) return; closePopup(); b.action(); });
      if (b.primary) first = btn;
      if (b.escape) onEscape = () => btn.click();
      row.append(btn);
    });
    popupHost().appendChild(overlay);
    overlay.addEventListener('keydown', keepKeys);
    const release = openModal ? openModal(overlay, { close: () => onEscape() }) : () => {};
    popup = { overlay, release, back: doc.activeElement };
    if (first) first.focus();
  }
  function closePopup() {
    if (!popup) return;
    const { overlay, release, back } = popup;
    popup = null;
    release();
    overlay.remove();
    if (back && back.isConnected && typeof back.focus === 'function' && back !== doc.body) back.focus();
  }

  function stopTicking() { if (ticking != null) { clearTimer(ticking); ticking = null; } }
  function tick() {
    if (!running()) { stopTicking(); return; }
    if (left() <= 0) { finish(); return; }
    show();
  }
  function run() {
    stopTicking();
    ticking = setTimer(tick, 250);
    show();
  }
  function finish() {
    const done = state.minutes;
    stopTicking();
    state.endAt = null;
    save();
    closePanel({ focus: panel.contains(doc.activeElement) });
    show();
    onFinish();
    // Continue: the same minutes are offered again and can be changed before pressing it.
    const more = el(doc, 'input', { id: 'timerDoneMinutes', type: 'number', min: '1', max: String(TIMER_MAX_MINUTES), step: '1', inputmode: 'numeric' });
    more.value = String(done);
    const moreNote = el(doc, 'div', { id: 'timerDoneNote', class: 'timer-note', role: 'status' });
    const again = () => begin(clampMinutes(more.value));
    more.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doc.getElementById('timerDoneContinue').click(); } });
    showPopup({ id: 'timerDone', title: 'Practice time is up',
      text: `Your ${minutesText(done)} of practice ${done === 1 ? 'is' : 'are'} done.`,
      extra: [el(doc, 'div', { class: 'timer-row timer-more' }, el(doc, 'label', {}, 'Continue for ', more, ' minutes')), moreNote],
      buttons: [
        { id: 'timerDoneContinue', label: 'Continue', action: again,
          check: () => { if (clampMinutes(more.value) != null) return true; moreNote.textContent = LIMITS; more.focus(); return false; } },
        { id: 'timerDoneOk', label: 'OK', primary: true, escape: true, action: () => {} },
      ] });
  }
  const LIMITS = `Type a number of minutes from 1 to ${TIMER_MAX_MINUTES}.`;
  function begin(n) {
    state.minutes = n;
    state.endAt = now() + n * 60000;
    save();
    run();
  }
  function start(value) {
    const n = clampMinutes(value);
    if (n == null) { note.textContent = LIMITS; minutes.focus(); return false; }
    begin(n);
    closePanel({ focus: true });
    return true;
  }
  // A piece was opened: with the switch on, the timer starts with the minutes used last. A timer that
  // already runs goes on, and nothing starts under an open popup (the time-is-up one asks what is next).
  function pieceOpened() {
    if (!state.auto || running() || popup) return false;
    begin(state.minutes);
    return true;
  }
  function setAuto(auto) {
    state.auto = !!auto;
    save();
    show();
  }
  function stop() {
    stopTicking();
    state.endAt = null;
    save();
    show();
  }
  function setHidden(hidden) {
    state.hidden = !!hidden;
    save();
    show();
  }

  buttons.forEach((b) => b.addEventListener('click', () => {
    const same = b === button;
    if (!panel.hidden) { closePanel(); if (same) return; }
    button = b;
    openPanel();
  }));
  startBtn.addEventListener('click', () => start(minutes.value));
  minutes.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); start(minutes.value); } });
  stopBtn.addEventListener('click', () => { stop(); closePanel({ focus: true }); });
  hideBtn.addEventListener('click', () => setHidden(!state.hidden));
  autoChk.addEventListener('change', () => setAuto(autoChk.checked));
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePanel({ focus: true }); } });
  doc.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !buttons.some((b) => b.contains(e.target))) closePanel(); });
  if (win && win.addEventListener) {
    win.addEventListener('resize', () => { if (!panel.hidden) placePanel(); });
    // A tab in the background runs its timers slowly: catch up as soon as it is looked at again.
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden) tick(); });
  }

  // Asks whether a running timer should continue or stop; nothing is asked when none runs.
  function askIfRunning() {
    if (!running()) return false;
    if (left() <= 0) { finish(); return false; }
    showPopup({ id: 'timerResume', title: 'Practice timer',
      text: `A practice timer is still running: ${formatLeft(left())} left of ${minutesText(state.minutes)}. Continue it or stop it?`,
      buttons: [
        { id: 'timerResumeStop', label: 'Stop', action: stop },
        { id: 'timerResumeContinue', label: 'Continue', primary: true, escape: true, action: () => {} },
      ] });
    return true;
  }

  // The timer is one for the browser: a change made in another tab is taken up here.
  if (win && win.addEventListener) {
    win.addEventListener('storage', (e) => {
      if (e.key !== TIMER_KEY) return;
      const next = readTimer(storage);
      // The other tab reached 0 a moment before this one: the time is up here too, it was not stopped.
      if (running() && next.endAt == null && state.endAt - now() <= 1000) { finish(); return; }
      Object.assign(state, next);
      if (running()) run(); else { stopTicking(); if (popup && popup.overlay.id === 'timerResume') closePopup(); show(); }
    });
  }

  // A timer saved by an earlier visit: one that ran out says so; one still running asks first.
  if (running()) {
    if (left() <= 0) finish();
    else { run(); askIfRunning(); }
  } else show();

  return { start, stop, setHidden, setAuto, pieceOpened, askIfRunning, isRunning: running, left, state: () => ({ ...state }) };
}
