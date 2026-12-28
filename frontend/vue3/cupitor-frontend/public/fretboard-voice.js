// Voice commands for the fretboard panel: the browser's speech recognition listens, spoken words become
// commands. No DOM: the page passes in the Recognition class and two callbacks.

const WORDS = {
  next: 'next', nex: 'next', text: 'next',
  back: 'back', bag: 'back', pack: 'back', mac: 'back', mack: 'back',
  again: 'again', play: 'play', stop: 'stop', first: 'first',
};
const RESTART_DELAY_MS = 300;
const QUIET_RESTART_MS = 8000;  // a session that delivers nothing, not even a partial guess, this long is replaced
const SHORT_SESSION_MS = 1000;   // a session that ends sooner, having heard nothing, counts as a failure
const MAX_FAILURES = 3;
const REPEAT_IGNORE_MS = 800;   // the same command words, or more starting with them, do not act this soon after they acted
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

// Listens while on, in short sessions: Chrome can stop delivering results in a session without ending it. A
// session ends after a final result, and one that delivers nothing for QUIET_RESTART_MS is replaced; partial
// guesses count as delivery, so it is replaced only when no one speaks or it no longer hears. A final result
// calls onCommand once for each command word in it, in order ("back back" steps back twice). A result whose
// alternatives all have confidence 0 is a partial guess, which some phones mark final. Some browsers deliver a
// phrase again, alone or with more words after it, so such a result close after the phrase acted is dropped. While on it holds a
// screen wake lock from `wakeLock` (navigator.wakeLock), if there is one. onState({ on, heard, error })
// reports each change: `heard` is the last command, `error` why it was turned off. onLog(line), if given,
// receives one line per recognition event and per decision, for diagnosing what a browser delivers.
export function createVoiceControl({ Recognition, onCommand, onState, wakeLock, onLog = () => {} }) {
  let on = false, rec = null, timer = null, quiet = null, failures = 0, heard = '';
  let actedAt = {};   // by command words ('back back'): when they last acted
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
    clearTimeout(quiet);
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
    const commands = Array.from(result, (alt) => commandsIn(alt.transcript)).find((c) => c.length);
    if (!commands) { onLog('  no command word'); return; }
    const words = commands.join(' ');
    const now = Date.now();
    const again = Object.keys(actedAt).find((k) => now - actedAt[k] < REPEAT_IGNORE_MS && (words + ' ').startsWith(k + ' '));
    if (again) { onLog(`  ${words}: dropped, "${again}" acted ${now - actedAt[again]}ms ago`); return; }
    onLog(`  ${words}: acts`);
    actedAt[words] = now;
    heard = commands.at(-1);
    report();
    for (const command of commands) onCommand(command);
  }

  function begin() {
    let results = 0, handled = 0, lastError = '';
    const startedAt = Date.now();
    const session = new Recognition();
    rec = session;
    session.continuous = true;
    session.interimResults = true;   // partial guesses never act; they show the session still hears
    session.lang = 'en-US';
    session.maxAlternatives = 3;
    const listenQuietly = () => {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        if (rec !== session) return;
        onLog(`nothing for ${QUIET_RESTART_MS}ms, a fresh session`);
        rec = null;
        try { session.abort(); } catch (e) { /* already ended */ }
        timer = setTimeout(begin, RESTART_DELAY_MS);
      }, QUIET_RESTART_MS);
    };
    session.onresult = (e) => {
      if (rec === session) listenQuietly();
      onLog(`result index ${e.resultIndex} of ${e.results.length}, handled ${handled}` + (rec === session ? '' : ' (old session)'));
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        onLog(`  #${i}${r.isFinal ? '' : ' interim'}: ` + Array.from(r, (a) => `"${a.transcript}" ${(+a.confidence || 0).toFixed(2)}`).join(' | '));
      }
      // `handled` keeps a result that is delivered twice from acting twice.
      for (let i = Math.max(e.resultIndex, handled); i < e.results.length && rec === session; i++) {
        const result = e.results[i];
        if (!result.isFinal || Array.from(result).every((alt) => !alt.confidence)) continue;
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
      clearTimeout(quiet);
      const short = !results && lastError !== 'no-speech' && Date.now() - startedAt < SHORT_SESSION_MS;
      failures = short ? failures + 1 : 0;
      if (failures >= MAX_FAILURES) fail('it keeps ending at once');
      else timer = setTimeout(begin, RESTART_DELAY_MS);
    };
    onLog('start');
    listenQuietly();
    try { session.start(); } catch (e) { fail(e.name || 'could not start'); }
  }

  return {
    start() {
      if (on) return;
      on = true;
      failures = 0;
      heard = '';
      actedAt = {};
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
