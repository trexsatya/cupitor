// Voice commands for the fretboard panel from words the user taught: an engine that knows those words
// reports what it hears, and this turns the reports into commands. No DOM.
import { screenLock } from './fretboard-voice.js';

export const COMMAND_WORDS = ['next', 'back', 'again', 'play', 'stop'];
// The digits of a step to jump to, said one at a time: "one", "two" is step 12.
export const DIGIT_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => `digit${d}`);
export const REQUIRED_WORDS = ['next', 'back'];
export const NOISE_LABEL = '_background_noise_';   // the room, the guitar
export const OTHER_LABEL = 'other';                // talk that is not a command
export const MIN_EXAMPLES = 4;

// The engine reports what each listening window sounds most like, about four windows a second. One spoken
// word fills two to four windows in a row, and between two words at least one window is something else. So
// a run of windows that name a command is one word: it acts once, at its first window this sure, as the
// command that window names.
const ACT_SCORE = 0.85;
const HOLD_SCORE = 0.5;   // a digit window this sure keeps a number open
// A busy page delays windows, and the window after the delay still holds the same word. Only windows
// further apart than this are not in a row.
const WINDOW_GAP_MS = 1500;
// A step number is complete when no further digit is heard for this long.
const NUMBER_END_MS = 1800;   // more than WINDOW_GAP_MS, so a delayed window does not split a number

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
// which also has `loading` while the engine gets ready. Digits call onCommand('step', n). `engine` has ready(), listen(onWindow) and stop();
// it calls onWindow(label, score) for every window.
export function createSpotterControl({ engine, onCommand, onState, wakeLock, onLog = () => {} }) {
  let on = false, loading = false, heard = '', run = 0;
  let lastAt = -Infinity;            // when the last window came
  let inWord = false, acted = false;   // the run of command windows going on, and whether it acted
  let actedAs = '', other = '';        // what it acted as, and another digit just heard in it
  const awake = screenLock(wakeLock);
  const report = (error = '') => onState({ on, heard, error, loading });
  let digits = '', numberTimer = null;   // the step number being said

  function dropNumber() {
    clearTimeout(numberTimer);
    digits = '';
  }
  function endNumber() {
    const said = digits;
    dropNumber();
    if (said) onCommand('step', +said);
  }
  // Waits for the number's next digit from now on.
  function awaitDigit() {
    clearTimeout(numberTimer);
    if (digits) numberTimer = setTimeout(endNumber, NUMBER_END_MS);
  }

  function off(why) {
    on = false;
    loading = false;
    run++;
    awake.release();
    dropNumber();
    engine.stop();
    report(why);
  }

  function onWindow(label, score) {
    const now = Date.now();
    const inARow = now - lastAt <= WINDOW_GAP_MS;
    lastAt = now;
    const digit = DIGIT_LABELS.includes(label) ? label.slice(-1) : null;
    if (digit === null && !COMMAND_WORDS.includes(label)) {
      inWord = false;
      return;
    }
    if (!inWord || !inARow) acted = false;
    inWord = true;
    const line = `${label} ${(+score || 0).toFixed(2)}`;
    if (digit !== null && score >= HOLD_SCORE) awaitDigit();
    if (acted) {
      // Digits said without a pause are one run: a second sure window of another digit starts the next.
      const next = digit !== null && DIGIT_LABELS.includes(actedAs) && label !== actedAs && score >= ACT_SCORE ? label : '';
      if (!next || next !== other) {
        other = next;
        onLog(`${line}: same word`);
        return;
      }
    }
    if (!(score >= ACT_SCORE)) {
      onLog(`${line}: not sure enough`);
      return;
    }
    acted = true;
    actedAs = label;
    other = '';
    onLog(`${line}: acts`);
    if (digit !== null) {
      digits += digit;
      heard = `step ${digits}`;
      report();
      if (digits.length < 3) awaitDigit();
      else endNumber();
      return;
    }
    endNumber();   // a number said before this word comes first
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
