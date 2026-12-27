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

// Listens while on. Every command word of a final result calls onCommand(command). onState({ on, heard, error })
// reports each change: `heard` is the last command, `error` the message of the failure that turned it off.
export function createVoiceControl({ Recognition, onCommand, onState }) {
  let on = false, rec = null, timer = null, failures = 0, heard = '';

  const report = (error = '') => onState({ on, heard, error });

  function release() {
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

  function begin() {
    let results = 0, handled = 0, lastError = '';
    const startedAt = Date.now();
    const session = new Recognition();
    rec = session;
    session.continuous = true;
    session.interimResults = false;
    session.lang = 'en-US';
    session.maxAlternatives = 3;
    session.onresult = (e) => {
      // `handled` keeps a result that is delivered twice from acting twice.
      for (let i = Math.max(e.resultIndex, handled); i < e.results.length && rec === session; i++) {
        const result = e.results[i];
        if (!result.isFinal) continue;
        handled = i + 1;
        results++;
        const commands = Array.from(result, (alt) => commandsIn(alt.transcript)).find((c) => c.length) || [];
        for (const command of commands) {
          if (rec !== session) return;   // a command turned listening off
          heard = command;
          report();
          onCommand(command);
        }
      }
    };
    // Silence ('no-speech') and our own abort end the session; onend starts the next one.
    session.onerror = (e) => {
      if (rec !== session || e.error === 'aborted') return;
      if (e.error === 'no-speech') lastError = e.error;
      else fail(e.error);
    };
    session.onend = () => {
      if (rec !== session) return;
      const short = !results && lastError !== 'no-speech' && Date.now() - startedAt < SHORT_SESSION_MS;
      failures = short ? failures + 1 : 0;
      if (failures >= MAX_FAILURES) fail('it keeps ending at once');
      else timer = setTimeout(begin, RESTART_DELAY_MS);
    };
    try { session.start(); } catch (e) { fail(e.name || 'could not start'); }
  }

  return {
    start() {
      if (on) return;
      on = true;
      failures = 0;
      heard = '';
      report();
      begin();
    },
    stop() {
      if (!on) return;
      on = false;
      release();
      report();
    },
    isOn: () => on,
  };
}
