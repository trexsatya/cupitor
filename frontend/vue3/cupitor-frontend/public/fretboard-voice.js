// Voice commands for the fretboard panel: the browser's speech recognition listens, spoken words become
// commands. No DOM: the page passes in the Recognition class and two callbacks.

const WORDS = {
  next: 'next', nex: 'next', text: 'next',
  back: 'back', bag: 'back', pack: 'back',
  again: 'again', play: 'play', stop: 'stop', first: 'first',
};
const RESTART_DELAY_MS = 300;
const SHORT_SESSION_MS = 1000;   // a session that ends sooner, having heard nothing, counts as a failure
const MAX_FAILURES = 3;
const REPEAT_IGNORE_MS = 800;       // the same command does not act again this soon after it acted
const ZERO_CONFIDENCE_MS = 1000;    // a result of confidence 0 this soon after a surer one of its command is a copy
const ERRORS = {
  'not-allowed': 'Microphone access is blocked',
  'service-not-allowed': 'Speech recognition is not allowed here',
  'audio-capture': 'No microphone found',
  network: 'Voice needs a network connection',
};

const commandsIn = (transcript) => String(transcript || '').toLowerCase().split(/[^a-z]+/)
  .filter((w) => Object.hasOwn(WORDS, w)).map((w) => WORDS[w]);

// PURE: the command of the first command word in `transcript`, or null.
export function matchCommand(transcript) {
  return commandsIn(transcript)[0] || null;
}

// Listens while on, in sessions that each end after a final result and are followed by a fresh one: a long
// continuous session in Chrome can stop delivering results without ending. A final result calls onCommand with the command of its last command word, at most once;
// some browsers deliver a phrase more than once, so repeats close together are dropped. While on it holds a
// screen wake lock from `wakeLock` (navigator.wakeLock), if there is one. onState({ on, heard, error })
// reports each change: `heard` is the last command, `error` why it was turned off. onLog(line), if given,
// receives one line per recognition event and per decision, for diagnosing what a browser delivers; with
// `interim` the browser also delivers its partial guesses, which are logged but never act.
export function createVoiceControl({ Recognition, onCommand, onState, wakeLock, onLog = () => {}, interim = false }) {
  let on = false, rec = null, timer = null, failures = 0, heard = '';
  let actedAt = {}, sureAt = {};   // by command: when it last acted, and was last heard with some confidence
  let lock = null, lockRequest = 0;

  const report = (error = '') => onState({ on, heard, error });

  const unlock = (held) => { held.release().catch(() => {}); };

  function keepAwake() {
    if (!wakeLock) return;
    const request = ++lockRequest;
    // A lock granted after listening ended is given back. A refusal leaves voice working without one.
    wakeLock.request('screen').then((held) => {
      if (request === lockRequest && on) lock = held;
      else unlock(held);
    }).catch(() => {});
  }

  function release() {
    lockRequest++;
    if (lock) unlock(lock);
    lock = null;
    clearTimeout(timer);
    const old = rec;
    rec = null;
    if (old) try { old.abort(); } catch (e) { /* already ended */ }
  }

  function fail(error) {
    on = false;
    release();
    report(ERRORS[error] || `Voice stopped: ${error}`);
  }

  function act(result) {
    const command = Array.from(result, (alt) => commandsIn(alt.transcript)).find((c) => c.length)?.at(-1);
    if (!command) { onLog('  no command word'); return; }
    const now = Date.now();
    const sure = !Array.from(result).every((alt) => alt.confidence === 0);
    const copy = !sure && now - sureAt[command] < ZERO_CONFIDENCE_MS;
    if (sure) sureAt[command] = now;
    if (copy) { onLog(`  ${command}: dropped, a confidence-0 copy`); return; }
    if (now - actedAt[command] < REPEAT_IGNORE_MS) { onLog(`  ${command}: dropped, acted ${now - actedAt[command]}ms ago`); return; }
    onLog(`  ${command}: acts`);
    actedAt[command] = now;
    heard = command;
    report();
    onCommand(command);
  }

  function begin() {
    let results = 0, handled = 0, lastError = '';
    const startedAt = Date.now();
    const session = new Recognition();
    rec = session;
    session.continuous = true;
    session.interimResults = interim;
    session.lang = 'en-US';
    session.maxAlternatives = 3;
    session.onresult = (e) => {
      onLog(`result index ${e.resultIndex} of ${e.results.length}, handled ${handled}` + (rec === session ? '' : ' (old session)'));
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        onLog(`  #${i}${r.isFinal ? '' : ' interim'}: ` + Array.from(r, (a) => `"${a.transcript}" ${(+a.confidence || 0).toFixed(2)}`).join(' | '));
      }
      // `handled` keeps a result that is delivered twice from acting twice.
      for (let i = Math.max(e.resultIndex, handled); i < e.results.length && rec === session; i++) {
        const result = e.results[i];
        if (!result.isFinal) continue;
        handled = i + 1;
        results++;
        act(result);
      }
      // stop(), unlike abort(), still delivers results already spoken; onend then starts the next session.
      if (handled && rec === session) try { session.stop(); } catch (e) { /* already ending */ }
    };
    // Silence ('no-speech') and our own abort end the session; onend starts the next one.
    session.onerror = (e) => {
      onLog(`error ${e.error}`);
      if (rec !== session || e.error === 'aborted') return;
      if (e.error === 'no-speech') lastError = e.error;
      else fail(e.error);
    };
    session.onend = () => {
      onLog(`end after ${Date.now() - startedAt}ms, ${results} results`);
      if (rec !== session) return;
      const short = !results && lastError !== 'no-speech' && Date.now() - startedAt < SHORT_SESSION_MS;
      failures = short ? failures + 1 : 0;
      if (failures >= MAX_FAILURES) fail('it keeps ending at once');
      else timer = setTimeout(begin, RESTART_DELAY_MS);
    };
    onLog('start');
    try { session.start(); } catch (e) { fail(e.name || 'could not start'); }
  }

  return {
    start() {
      if (on) return;
      on = true;
      failures = 0;
      heard = '';
      actedAt = {};
      sureAt = {};
      report();
      keepAwake();
      begin();
    },
    stop(why = '') {
      if (!on) return;
      on = false;
      release();
      report(why);
    },
    isOn: () => on,
  };
}
