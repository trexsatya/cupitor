// Voice commands for the fretboard panel from words the user taught: an engine that knows those words
// reports what it hears, and this turns the reports into commands. No DOM.
import { screenLock } from './fretboard-voice.js';

export const COMMAND_WORDS = ['next', 'back', 'again', 'play', 'stop', 'first'];
export const REQUIRED_WORDS = ['next', 'back'];
export const NOISE_LABEL = '_background_noise_';   // the room, the guitar
export const OTHER_LABEL = 'other';                // talk that is not a command
export const MIN_EXAMPLES = 4;

// The engine reports what each listening window sounds most like, about four windows a second. One spoken
// word fills two to four windows in a row, and between two words at least one window is something else. So
// a run of windows that name a command is one word: it acts once, at its first window this sure, as the
// command that window names.
const ACT_SCORE = 0.85;
// A busy page delays windows, and the window after the delay still holds the same word. Only windows
// further apart than this are not in a row.
const WINDOW_GAP_MS = 1500;

// PURE: the required labels that `counts` ({ label: examples }) has too few examples of.
export const missingLabels = (counts) => [...REQUIRED_WORDS, NOISE_LABEL]
  .filter((label) => !((counts[label] || 0) >= MIN_EXAMPLES));

// PURE: what to tell the user when the microphone or the engine fails.
export function voiceErrorMessage(error) {
  const { name, message } = error || {};
  if (name === 'NotAllowedError') return 'Microphone access is blocked';
  if (name === 'NotFoundError') return 'No microphone found';
  return `Voice stopped: ${(name !== 'Error' && name) || message || error}`;
}

// The same contract as createVoiceControl: start(), stop(why), isOn(), and onState({ on, heard, error }),
// which also has `loading` while the engine gets ready. `engine` has ready(), listen(onWindow) and stop();
// it calls onWindow(label, score) for every window.
export function createSpotterControl({ engine, onCommand, onState, wakeLock, onLog = () => {} }) {
  let on = false, loading = false, heard = '', run = 0;
  let lastAt = -Infinity;            // when the last window came
  let inWord = false, acted = false;   // the run of command windows going on, and whether it acted
  const awake = screenLock(wakeLock);
  const report = (error = '') => onState({ on, heard, error, loading });

  function off(why) {
    on = false;
    loading = false;
    run++;
    awake.release();
    engine.stop();
    report(why);
  }

  function onWindow(label, score) {
    const now = Date.now();
    const inARow = now - lastAt <= WINDOW_GAP_MS;
    lastAt = now;
    if (!COMMAND_WORDS.includes(label)) {
      inWord = false;
      return;
    }
    if (!inWord || !inARow) acted = false;
    inWord = true;
    const line = `${label} ${(+score || 0).toFixed(2)}`;
    if (acted) {
      onLog(`${line}: same word`);
      return;
    }
    if (!(score >= ACT_SCORE)) {
      onLog(`${line}: not sure enough`);
      return;
    }
    acted = true;
    onLog(`${line}: acts`);
    heard = label;
    report();
    onCommand(label);
  }

  async function begin(mine) {
    try {
      onLog('getting ready');
      await engine.ready();
      if (mine !== run) return;
      await engine.listen((label, score) => { if (mine === run) onWindow(label, score); });
      if (mine !== run) return;
      loading = false;
      onLog('listening');
      report();
    } catch (e) {
      if (mine !== run) return;
      onLog(`failed: ${e && e.name} ${e && e.message}`);
      off(voiceErrorMessage(e));
    }
  }

  return {
    start() {
      if (on) return;
      on = true;
      loading = true;
      heard = '';
      lastAt = -Infinity;
      inWord = false;
      report();
      awake.hold();
      begin(++run);
    },
    stop(why = '') {
      if (on) off(why);
    },
    isOn: () => on,
  };
}
