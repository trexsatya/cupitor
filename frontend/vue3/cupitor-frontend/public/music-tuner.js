// Tuner: listens to the microphone and shows the note being played and how far off it is.
//
// A ♭♯ button of the top bar (and one in the piece header, for where the top bar is out of sight) opens
// a small panel: the nearest note, a needle from 50 cents flat to 50 cents sharp, and the frequency. The
// needle turns green within IN_TUNE_CENTS of the note. The pitch of A4 can be changed (440 Hz at first)
// and is saved in the browser. The microphone is open only while the panel is.

export const TUNER_KEY = 'cupitor:music:tuner';
export const DEFAULT_A4 = 440;
export const A4_MIN = 400, A4_MAX = 480;
export const IN_TUNE_CENTS = 5;
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const SILENCE_RMS = 0.0015;    // quieter than this the microphone hears nothing at all
const LISTEN_EVERY_MS = 70;
const HOLD_MS = 600;           // a note stays on screen this long after the sound stops
const FRAME = 4096;            // samples per reading: about 90 ms, enough for a guitar's low E

// A whole number of Hz from A4_MIN to A4_MAX, or null for anything else.
export function clampA4(value) {
  if (value === '' || value == null) return null;
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= A4_MIN && n <= A4_MAX ? n : null;
}

// The pitch of a sound, in Hz, or null when it has none (silence, noise). `samples` is a stretch of the
// sound wave (-1..1). This is the YIN method: for each candidate period the wave is compared with itself
// shifted by that period; the first period at which the two nearly match is the pitch. Taking the first,
// not the best, is what keeps it from answering an octave too low.
// "Nearly" is `threshold` for a clean note. A voice with vibrato or breath never matches itself that well,
// so when no period does, the bar is raised to just above the best match found, as long as that match is
// under `loose`. Noise stays far above `loose`, which is what keeps it out: the loudness gate (`silence`)
// is only for a dead-quiet microphone. Hum from the mains (50 or 60 Hz) lies below `minHz`.
export function detectPitch(samples, sampleRate, { minHz = 62, maxHz = 1500, threshold = 0.15, loose = 0.35, silence = SILENCE_RMS } = {}) {
  const n = samples.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += samples[i] * samples[i];
  if (!n || Math.sqrt(energy / n) < silence) return null;
  const maxTau = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  if (maxTau <= minTau) return null;
  const span = n - maxTau;
  // diff[tau]: how unlike the wave is to itself shifted by tau, scaled by the average so far (so that
  // small shifts, which always look alike, do not win).
  const diff = new Float32Array(maxTau + 1);
  let running = 0, best = Infinity;
  diff[0] = 1;
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < span; i++) { const d = samples[i] - samples[i + tau]; sum += d * d; }
    running += sum;
    diff[tau] = running ? sum * tau / running : 1;
    if (tau >= minTau && diff[tau] < best) best = diff[tau];
  }
  if (best >= loose) return null;
  const bar = best < threshold ? threshold : Math.min(loose, best + 0.05);
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (diff[t] < bar) {
      while (t + 1 <= maxTau && diff[t + 1] < diff[t]) t++;   // on to the bottom of this dip
      tau = t;
      break;
    }
  }
  // A dip that is still going down at the longest period tried belongs to a lower sound than any note here.
  if (tau < 0 || tau >= maxTau) return null;
  // A voice whose second overtone is far louder than its base tone nearly matches itself at HALF its
  // period too, and that dip comes first. The real period is then the one twice as long, where the match
  // is clearly better. For a true period the match at twice its length is about the same, so it stays.
  for (let twice = 2 * tau; twice + 2 < maxTau; twice = 2 * tau) {
    let t = twice;
    for (let k = twice - 2; k <= twice + 2; k++) if (diff[k] < diff[t]) t = k;
    if (diff[t] >= 0.75 * diff[tau] || diff[tau] - diff[t] < 0.02) break;
    tau = t;
  }
  // The true bottom lies between samples: fit a curve through the three points around it.
  let exact = tau;
  if (tau > 1) {
    const a = diff[tau - 1], b = diff[tau], c = diff[tau + 1], bend = a - 2 * b + c;
    if (bend > 0) exact = tau + (a - c) / (2 * bend);
  }
  return sampleRate / exact;
}

// The nearest note to a frequency: { midi, name, octave, cents, hz } where `cents` is how far the
// frequency is from the note (-50..50, negative is flat) and `hz` the note's own frequency.
export function noteOf(freq, a4 = DEFAULT_A4) {
  if (!Number.isFinite(freq) || freq <= 0) return null;
  const exact = 69 + 12 * Math.log2(freq / a4);
  const midi = Math.round(exact);
  return { midi, name: NOTE_NAMES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1,
    cents: Math.round((exact - midi) * 100), hz: a4 * Math.pow(2, (midi - 69) / 12) };
}

// "in tune", "12 cents flat" or "7 cents sharp".
export function centsText(cents) {
  if (Math.abs(cents) <= IN_TUNE_CENTS) return 'in tune';
  const n = Math.abs(cents);
  return `${n} cent${n === 1 ? '' : 's'} ${cents < 0 ? 'flat' : 'sharp'}`;
}

// The middle one of the last few readings of one note.
export function steady(readings) {
  if (!readings.length) return null;
  const sorted = [...readings].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function readTuner(storage) {
  try {
    const saved = JSON.parse((storage && storage.getItem(TUNER_KEY)) || 'null');
    return { a4: (saved && clampA4(saved.a4)) || DEFAULT_A4 };
  } catch (_) { return { a4: DEFAULT_A4 }; }
}
export function writeTuner(storage, state) {
  try { if (storage) storage.setItem(TUNER_KEY, JSON.stringify({ a4: state.a4 })); } catch (_) {}
}

function el(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => { if (k === 'text') node.textContent = v; else node.setAttribute(k, v); });
  node.append(...children);
  return node;
}

// Wires the tuner to `buttons`: each opens the same panel under itself. `media` is
// navigator.mediaDevices and `AudioCtx` the AudioContext class (both can be stood in for in a test).
export function initTuner({ buttons: given = [], storage = null, media, AudioCtx,
  setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = (id) => clearInterval(id), now = () => Date.now() }) {
  const buttons = given.filter(Boolean);
  if (!buttons.length) return { close() {}, isOpen: () => false };
  let button = buttons[0];
  const doc = button.ownerDocument;
  const state = readTuner(storage);
  let stream = null, ctx = null, analyser = null, ticking = null, opening = 0;
  let readings = [], lastHeard = 0, other = null;

  const noteEl = el(doc, 'div', { id: 'tunerNote', class: 'tuner-note', text: '–' });
  const needle = el(doc, 'div', { class: 'tuner-needle' });
  const meter = el(doc, 'div', { id: 'tunerMeter', class: 'tuner-meter', role: 'meter', 'aria-label': 'Cents from the note',
    'aria-valuemin': '-50', 'aria-valuemax': '50' }, el(doc, 'div', { class: 'tuner-centre' }), needle);
  const scale = el(doc, 'div', { class: 'tuner-scale', 'aria-hidden': 'true' }, el(doc, 'span', { text: '♭ flat' }), el(doc, 'span', { text: 'sharp ♯' }));
  const centsEl = el(doc, 'div', { id: 'tunerCents', class: 'tuner-cents', role: 'status', 'aria-live': 'polite', text: 'Play a note' });
  const hzEl = el(doc, 'div', { id: 'tunerHz', class: 'tuner-hz' });
  const a4Input = el(doc, 'input', { id: 'tunerA4', type: 'number', min: String(A4_MIN), max: String(A4_MAX), step: '1', inputmode: 'numeric' });
  const a4Row = el(doc, 'label', { class: 'timer-row tuner-a4' }, 'A4 = ', a4Input, ' Hz');
  const note = el(doc, 'div', { id: 'tunerMsg', class: 'timer-note', role: 'status' });
  const panel = el(doc, 'div', { id: 'tunerPanel', class: 'timer-panel tuner-panel', role: 'dialog', 'aria-label': 'Tuner' },
    noteEl, meter, scale, centsEl, hzEl, a4Row, note);
  panel.hidden = true;
  doc.body.appendChild(panel);
  buttons.forEach((b) => { b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-controls', 'tunerPanel'); b.setAttribute('aria-expanded', 'false'); });

  function showNothing(text) {
    noteEl.textContent = '–';
    centsEl.textContent = text;
    hzEl.textContent = '';
    needle.hidden = true;
    panel.classList.remove('tuner-in-tune');
    meter.removeAttribute('aria-valuenow');
  }
  function showPitch(freq) {
    const n = noteOf(freq, state.a4);
    if (!n) return;
    noteEl.replaceChildren(n.name, el(doc, 'sub', { text: String(n.octave) }));
    centsEl.textContent = centsText(n.cents);
    hzEl.textContent = `${freq.toFixed(1)} Hz`;
    needle.hidden = false;
    needle.style.left = `${50 + Math.max(-50, Math.min(50, n.cents))}%`;
    meter.setAttribute('aria-valuenow', String(n.cents));
    panel.classList.toggle('tuner-in-tune', Math.abs(n.cents) <= IN_TUNE_CENTS);
  }

  function listen() {
    if (!analyser) return;
    const frame = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(frame);
    const freq = detectPitch(frame, ctx.sampleRate);
    // Readings this close are one note: a voice's vibrato swings well inside it, the next note up or an
    // octave slip lies outside or soon pulls the middle reading over.
    const near = (a, b) => Math.abs(1200 * Math.log2(a / b)) <= 150;
    if (freq) {
      lastHeard = now();
      // The same note is steadied over its last readings. A note shows once it is read twice in a row,
      // after silence too: a single stray reading (the first instant of a pluck, which can read an octave
      // low, or one odd moment of a voice) does not.
      const held = steady(readings);
      if (!held || !near(freq, held)) {
        if (other == null || !near(freq, other)) { other = freq; return; }
        readings = [other];
      }
      other = null;
      readings.push(freq);
      if (readings.length > 5) readings.shift();
      showPitch(steady(readings));
    } else if (now() - lastHeard > HOLD_MS) {
      readings = []; other = null;
      showNothing('Play a note');
    }
  }

  function stopListening() {
    opening++;   // a microphone still being asked for is closed when it arrives
    if (ticking != null) { clearTimer(ticking); ticking = null; }
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ctx && ctx.close) Promise.resolve(ctx.close()).catch(() => {});
    stream = null; ctx = null; analyser = null; readings = []; other = null;
  }
  async function startListening() {
    const mine = ++opening;
    note.textContent = '';
    showNothing('Opening the microphone…');
    if (!media || !media.getUserMedia || !AudioCtx) { showNothing(''); note.textContent = 'This browser cannot use the microphone here.'; return; }
    let got;
    try {
      // The phone-call clean-ups (echo, noise, level) bend a held note: all off.
      got = await media.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      if (mine === opening) { showNothing(''); note.textContent = 'The microphone could not be opened. Allow it for this page and try again.'; }
      return;
    }
    if (mine !== opening) { got.getTracks().forEach((t) => t.stop()); return; }   // closed meanwhile
    stream = got;
    ctx = new AudioCtx();
    if (ctx.state === 'suspended' && ctx.resume) Promise.resolve(ctx.resume()).catch(() => {});
    analyser = ctx.createAnalyser();
    analyser.fftSize = FRAME;
    ctx.createMediaStreamSource(stream).connect(analyser);
    showNothing('Play a note');
    ticking = setTimer(listen, LISTEN_EVERY_MS);
  }

  function placePanel() {
    const b = button.getBoundingClientRect(), w = panel.offsetWidth, vw = doc.documentElement.clientWidth, edge = 6;
    panel.style.top = `${b.bottom + 4}px`;
    panel.style.left = `${Math.max(edge, Math.min(b.right - w, vw - w - edge))}px`;
  }
  function openPanel() {
    a4Input.value = String(state.a4);
    // In fullscreen only the fullscreen element is drawn, so the panel goes inside it.
    const full = doc.fullscreenElement || doc.webkitFullscreenElement;
    const host = full && full.contains(button) ? full : doc.body;
    if (panel.parentElement !== host) host.appendChild(panel);
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    buttons.forEach((b) => b.classList.add('tuner-on'));
    placePanel();
    startListening();
  }
  function closePanel({ focus = false } = {}) {
    if (panel.hidden) return;
    stopListening();
    panel.hidden = true;
    buttons.forEach((b) => { b.setAttribute('aria-expanded', 'false'); b.classList.remove('tuner-on'); });
    if (focus) button.focus();
  }

  buttons.forEach((b) => b.addEventListener('click', () => {
    const wasOpen = !panel.hidden && button === b;
    closePanel();
    button = b;
    if (!wasOpen) openPanel();
  }));
  a4Input.addEventListener('change', () => {
    const a4 = clampA4(a4Input.value);
    if (a4 == null) { note.textContent = `A4 is a whole number from ${A4_MIN} to ${A4_MAX} Hz.`; a4Input.value = String(state.a4); return; }
    note.textContent = '';
    state.a4 = a4; writeTuner(storage, state);
  });
  // Keys typed in the panel are its own: the page's shortcuts (Space plays, N shows note names) do not hear them.
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closePanel({ focus: true }); return; }
    if (e.key === ' ' || e.code === 'Space' || (e.key && e.key.length === 1)) e.stopPropagation();
  });
  doc.addEventListener('pointerdown', (e) => {
    if (panel.hidden || panel.contains(e.target) || buttons.some((b) => b.contains(e.target))) return;
    closePanel();
  });
  ['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => doc.addEventListener(ev, () => closePanel()));
  const win = doc.defaultView;
  if (win) {
    win.addEventListener('resize', () => { if (!panel.hidden) placePanel(); });
    win.addEventListener('pagehide', () => closePanel());   // the microphone does not stay open behind a page that left
  }

  return { close: closePanel, isOpen: () => !panel.hidden };
}
