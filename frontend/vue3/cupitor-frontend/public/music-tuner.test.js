// public/music-tuner.test.js
import { detectPitch, noteOf, centsText, steady, clampA4, readTuner, writeTuner, initTuner, TUNER_KEY } from './music-tuner.js';

const RATE = 48000;
// A held note: the fundamental and some overtones, as a string or a voice has.
function tone(hz, { overtones = [1], n = 4096, rate = RATE, level = 0.3 } = {}) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) overtones.forEach((amp, k) => { out[i] += level * amp * Math.sin(2 * Math.PI * hz * (k + 1) * i / rate); });
  return out;
}
const cents = (a, b) => 1200 * Math.log2(a / b);

describe('detectPitch', () => {
  test.each([82.41, 110, 146.83, 196, 246.94, 329.63, 440, 880, 1318.5])('a plain tone of %s Hz is read within 2 cents', (hz) => {
    expect(Math.abs(cents(detectPitch(tone(hz), RATE), hz))).toBeLessThan(2);
  });
  test('strong overtones do not pull the answer an octave up or down', () => {
    // a guitar's low E: the second and third overtones louder than the fundamental
    expect(Math.abs(cents(detectPitch(tone(82.41, { overtones: [0.5, 1, 0.8, 0.4] }), RATE), 82.41))).toBeLessThan(3);
    expect(Math.abs(cents(detectPitch(tone(220, { overtones: [1, 0.7, 0.5, 0.3, 0.2] }), RATE), 220))).toBeLessThan(3);
  });
  test('a voice whose second overtone is far louder than its base tone is not read an octave high', () => {
    for (const hz of [130, 207, 330]) {
      expect(Math.abs(cents(detectPitch(tone(hz, { overtones: [0.2, 1, 0.05, 0.3] }), RATE), hz))).toBeLessThan(3);
      expect(Math.abs(cents(detectPitch(tone(hz, { overtones: [0.12, 1, 0.04, 0.25, 0.02, 0.1] }), RATE), hz))).toBeLessThan(3);
    }
  });
  test('a held plucked string is read at its pitch, not an octave low', () => {
    // Karplus-Strong: a burst of noise going round a loop of one period, losing a little each time.
    for (const hz of [82.41, 146.83, 329.63, 659.26]) {
      let seed = 3; const len = Math.floor(RATE / hz), loop = Float32Array.from({ length: len + 1 }, () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; });
      const wave = new Float32Array(RATE); let p = 0;
      for (let i = 0; i < wave.length; i++) { const a = loop[p], b = loop[(p + 1) % (len + 1)]; wave[i] = a * 0.5; loop[p] = 0.996 * 0.5 * (a + b); p = (p + 1) % (len + 1); }
      for (const at of [0.1, 0.3, 0.6]) {
        const start = Math.round(at * RATE);
        expect(Math.abs(cents(detectPitch(wave.subarray(start, start + 4096), RATE), RATE / (len + 0.5)))).toBeLessThan(2);
      }
    }
  });
  test('a note a few cents off is read as off, not snapped', () => {
    const sharp = 440 * Math.pow(2, 12 / 1200);
    expect(cents(detectPitch(tone(sharp), RATE), 440)).toBeCloseTo(12, 0);
  });
  test('works at 44.1 kHz too', () => {
    expect(Math.abs(cents(detectPitch(tone(196, { rate: 44100 }), 44100), 196))).toBeLessThan(2);
  });
  test('a quiet note is heard: a microphone with no automatic gain gives little', () => {
    expect(Math.abs(cents(detectPitch(tone(196, { level: 0.004, overtones: [1, 0.5, 0.3] }), RATE), 196))).toBeLessThan(3);
  });
  // A sung note: overtones, vibrato of `vib` cents five and a half times a second, and breath.
  function sung(hz, { vib = 35, breath = 0.02, level = 0.1 } = {}) {
    const out = new Float32Array(4096); let phase = 0, seed = 99;
    for (let i = 0; i < out.length; i++) {
      phase += 2 * Math.PI * hz * Math.pow(2, vib * Math.sin(2 * Math.PI * 5.5 * i / RATE) / 1200) / RATE;
      seed = (seed * 16807) % 2147483647;
      for (let k = 1; k <= 12; k++) out[i] += level * Math.sin(k * phase) / k;
      out[i] += (seed / 2147483647 - 0.5) * breath;
    }
    return out;
  }
  test.each([98, 147, 262, 392, 523])('a sung note of %s Hz with vibrato and breath is heard, and near its pitch', (hz) => {
    expect(Math.abs(cents(detectPitch(sung(hz), RATE), hz))).toBeLessThan(40);             // within the vibrato
    expect(Math.abs(cents(detectPitch(sung(hz, { vib: 70, breath: 0.05 }), RATE), hz))).toBeLessThan(75);
    expect(Math.abs(cents(detectPitch(sung(hz, { vib: 0, breath: 0.05 }), RATE), hz))).toBeLessThan(3);
  });
  test('a note with its lowest overtone missing (a small microphone) is still read at its pitch', () => {
    expect(Math.abs(cents(detectPitch(tone(110, { overtones: [0, 1, 0.8, 0.6, 0.4] }), RATE), 110))).toBeLessThan(3);
  });
  test('hum from the mains and low rumble are not notes', () => {
    const hum = (hz) => Float32Array.from({ length: 4096 }, (_, i) => 0.01 * Math.sin(2 * Math.PI * hz * i / RATE) + 0.006 * Math.sin(2 * Math.PI * 2 * hz * i / RATE));
    expect(detectPitch(hum(50), RATE)).toBe(null);
    expect(detectPitch(hum(60), RATE)).toBe(null);
    let seed = 5, y = 0; const rumble = Float32Array.from({ length: 4096 }, () => { seed = (seed * 16807) % 2147483647; y = 0.999 * y + (seed / 2147483647 - 0.5); return y * 0.02; });
    expect(detectPitch(rumble, RATE)).toBe(null);
  });
  test('silence and noise have no pitch', () => {
    expect(detectPitch(new Float32Array(4096), RATE)).toBe(null);
    expect(detectPitch(tone(440, { level: 0.001 }), RATE)).toBe(null);
    let seed = 7; const noise = Float32Array.from({ length: 4096 }, () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.6; });
    expect(detectPitch(noise, RATE)).toBe(null);
    expect(detectPitch(new Float32Array(0), RATE)).toBe(null);
  });
});

describe('noteOf', () => {
  test('names the nearest note and how far off the pitch is', () => {
    expect(noteOf(440)).toMatchObject({ name: 'A', octave: 4, cents: 0, midi: 69 });
    expect(noteOf(82.41)).toMatchObject({ name: 'E', octave: 2, cents: 0 });
    expect(noteOf(261.63)).toMatchObject({ name: 'C', octave: 4, cents: 0 });
    expect(noteOf(466.16)).toMatchObject({ name: 'A♯', octave: 4 });
    expect(noteOf(440 * Math.pow(2, -20 / 1200))).toMatchObject({ name: 'A', cents: -20 });
    expect(noteOf(440 * Math.pow(2, 30 / 1200))).toMatchObject({ name: 'A', cents: 30 });
  });
  test('follows the pitch set for A4', () => {
    expect(noteOf(432, 432)).toMatchObject({ name: 'A', octave: 4, cents: 0 });
    expect(noteOf(440, 432).cents).toBe(32);
    expect(noteOf(440, 432).hz).toBeCloseTo(432, 5);
  });
  test('no note for no pitch', () => {
    expect(noteOf(0)).toBe(null); expect(noteOf(NaN)).toBe(null); expect(noteOf(null)).toBe(null);
  });
});

test('centsText', () => {
  expect(centsText(0)).toBe('in tune'); expect(centsText(-5)).toBe('in tune'); expect(centsText(5)).toBe('in tune');
  expect(centsText(-12)).toBe('12 cents flat'); expect(centsText(6)).toBe('6 cents sharp');
});
test('steady: the middle reading, so one stray one does not show', () => {
  expect(steady([])).toBe(null);
  expect(steady([440, 880, 441])).toBe(441);
  expect(steady([440])).toBe(440);
});
test('the pitch of A4 is a whole number from 400 to 480 and is saved', () => {
  expect(clampA4('442')).toBe(442); expect(clampA4('399')).toBe(null); expect(clampA4('481')).toBe(null); expect(clampA4('')).toBe(null); expect(clampA4('x')).toBe(null);
  const kept = {}; const storage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  expect(readTuner(storage)).toEqual({ a4: 440 });
  writeTuner(storage, { a4: 432 });
  expect(readTuner(storage)).toEqual({ a4: 432 });
  kept[TUNER_KEY] = '{"a4":9000}';
  expect(readTuner(storage)).toEqual({ a4: 440 });
  kept[TUNER_KEY] = 'not json';
  expect(readTuner(storage)).toEqual({ a4: 440 });
});

describe('the tuner panel', () => {
  // A microphone that "hears" whatever `sound.hz` says, and a clock the test moves by hand.
  function setup({ refuse = false } = {}) {
    document.body.innerHTML = '<button id="tbTuner"></button><button id="pieceTunerBtn"></button>';
    const sound = { hz: 440 }, stopped = [], timers = [];
    let clock = 1000;
    const track = { stop: () => stopped.push('track') };
    const media = { getUserMedia: jest.fn(async () => { if (refuse) throw new Error('denied'); return { getTracks: () => [track] }; }) };
    class AudioCtx {
      constructor() { this.sampleRate = RATE; this.state = 'running'; }
      createAnalyser() { return { fftSize: 0, getFloatTimeDomainData(frame) { frame.set(sound.hz ? tone(sound.hz, { n: frame.length }) : new Float32Array(frame.length)); } }; }
      createMediaStreamSource() { return { connect() {} }; }
      close() { stopped.push('ctx'); }
    }
    const kept = {}; const storage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
    const tuner = initTuner({ buttons: [document.getElementById('tbTuner'), document.getElementById('pieceTunerBtn')], storage, media, AudioCtx,
      setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: (id) => { timers[id - 1] = null; }, now: () => clock });
    const tick = (ms = 70) => { clock += ms; timers.forEach((fn) => fn && fn()); };
    const flush = () => new Promise((r) => setTimeout(r, 0));
    const text = (id) => document.getElementById(id).textContent;
    return { tuner, sound, stopped, media, tick, flush, text, kept, panel: document.getElementById('tunerPanel') };
  }

  test('given the button is pressed, when a note sounds, then its name, cents and frequency show', async () => {
    const t = setup();
    expect(t.panel.hidden).toBe(true);
    document.getElementById('tbTuner').click(); await t.flush();
    expect(t.panel.hidden).toBe(false);
    expect(t.media.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    expect(t.text('tunerCents')).toBe('Play a note');
    t.tick();
    expect(t.text('tunerNote')).toBe('–');   // one reading is not yet a note
    t.tick();
    expect(t.text('tunerNote')).toBe('A4');
    expect(t.text('tunerCents')).toBe('in tune');
    expect(t.text('tunerHz')).toBe('440.0 Hz');
    expect(t.panel.classList.contains('tuner-in-tune')).toBe(true);
    t.sound.hz = 82.41 * Math.pow(2, -20 / 1200); t.tick();
    expect(t.text('tunerNote')).toBe('A4');   // another note shows once it is read twice
    t.tick();
    expect(t.text('tunerNote')).toBe('E2');
    expect(t.text('tunerCents')).toBe('20 cents flat');
    expect(t.panel.querySelector('.tuner-needle').style.left).toBe('30%');
    expect(t.panel.classList.contains('tuner-in-tune')).toBe(false);
  });
  test('the note stays a moment after the sound stops, then the panel asks for a note again', async () => {
    const t = setup();
    document.getElementById('tbTuner').click(); await t.flush(); t.tick(); t.tick();
    t.sound.hz = 0; t.tick(200);
    expect(t.text('tunerNote')).toBe('A4');
    t.tick(500);
    expect(t.text('tunerNote')).toBe('–');
    expect(t.text('tunerCents')).toBe('Play a note');
  });
  test('a single stray reading never shows: not in the middle of a note, not as the first thing after silence', async () => {
    const t = setup();
    document.getElementById('tbTuner').click(); await t.flush();
    t.sound.hz = 110; t.tick();            // the first instant of a pluck, read an octave low
    t.sound.hz = 220; t.tick();
    expect(t.text('tunerNote')).toBe('–');
    t.tick();
    expect(t.text('tunerNote')).toBe('A3');
    t.sound.hz = 440; t.tick();            // one odd reading an octave high
    t.sound.hz = 220; t.tick(); t.tick();
    expect(t.text('tunerNote')).toBe('A3');
    expect(t.text('tunerCents')).toBe('in tune');
  });
  test('closing the panel (button again, Escape) closes the microphone', async () => {
    const t = setup();
    document.getElementById('tbTuner').click(); await t.flush();
    document.getElementById('tbTuner').click();
    expect(t.panel.hidden).toBe(true);
    expect(t.stopped).toEqual(['track', 'ctx']);
    document.getElementById('pieceTunerBtn').click(); await t.flush();
    expect(t.panel.hidden).toBe(false);
    t.panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(t.panel.hidden).toBe(true);
    expect(t.stopped.length).toBe(4);
    expect(document.activeElement.id).toBe('pieceTunerBtn');
  });
  test('closed before the microphone arrived: it is closed on arrival', async () => {
    const t = setup();
    document.getElementById('tbTuner').click();
    document.getElementById('tbTuner').click();
    await t.flush();
    expect(t.stopped).toEqual(['track']);
  });
  test('a refused microphone says so', async () => {
    const t = setup({ refuse: true });
    document.getElementById('tbTuner').click(); await t.flush();
    expect(t.text('tunerMsg')).toMatch(/could not be opened/);
  });
  test('the pitch of A4 changes what counts as in tune, and is kept', async () => {
    const t = setup();
    document.getElementById('tbTuner').click(); await t.flush();
    const a4 = document.getElementById('tunerA4');
    expect(a4.value).toBe('440');
    a4.value = '432'; a4.dispatchEvent(new Event('change'));
    t.tick(); t.tick();
    expect(t.text('tunerCents')).toBe('32 cents sharp');
    expect(JSON.parse(t.kept[TUNER_KEY])).toEqual({ a4: 432 });
    a4.value = '10'; a4.dispatchEvent(new Event('change'));
    expect(a4.value).toBe('432');
    expect(t.text('tunerMsg')).toMatch(/400 to 480/);
  });
});
