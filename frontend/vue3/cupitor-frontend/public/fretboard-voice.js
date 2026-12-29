// Voice commands for the fretboard panel: the browser's speech recognition listens, spoken words become
// commands. No DOM: the page passes in the Recognition class and two callbacks.

const WORDS = {
  next: 'next', nex: 'next', text: 'next', right: 'next', write: 'next',
  back: 'back', bag: 'back', pack: 'back', mac: 'back', mack: 'back', previous: 'back', left: 'back',
  again: 'again', play: 'play', stop: 'stop',
};
const PHRASES = ['next', 'right', 'back', 'left', 'previous', 'again', 'play', 'stop', 'step'];
const PHRASE_BOOST = 10;   // the most the browser allows
const LANG = 'en-US';
const RESTART_DELAY_MS = 300;
const SETTLE_MS = 1000;   // a session with a step still to act is ended once no new words come for this long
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

const wordsIn = (transcript) => String(transcript || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const commandOf = (word) => (Object.hasOwn(WORDS, word) ? WORDS[word] : null);

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
// What a browser writes for a number said after "step".
const SOUNDS_LIKE = { won: 1, to: 2, too: 2, for: 4, ate: 8 };

// PURE: { n, end } of the number up to 999 that starts at words[at], in digits or in words, or null.
function numberAt(words, at) {
  if (/^\d{1,3}$/.test(words[at])) return { n: +words[at], end: at + 1 };
  let n = 0, end = at;
  const hundreds = words[at] === 'a' ? 1 : UNITS.indexOf(words[at]) + 1;
  if (hundreds >= 1 && hundreds <= 9 && words[at + 1] === 'hundred') {
    n = hundreds * 100;
    end = at + 2;
  }
  const rest = end > at && words[end] === 'and' ? end + 1 : end;
  const tens = TENS.indexOf(words[rest]);
  const unit = UNITS.indexOf(words[tens < 0 ? rest : rest + 1]) + 1;
  if (tens >= 0) {
    const ones = unit >= 1 && unit <= 9 ? unit : 0;
    return { n: n + (tens + 2) * 10 + ones, end: rest + (ones ? 2 : 1) };
  }
  if (unit) return { n: n + unit, end: rest + 1 };
  return end > at ? { n, end } : null;
}

// PURE: { n, end } of the step number said after "step", from words[at], or null. Digits said one at a
// time ("one two") make one number.
function stepAfter(words, at) {
  if (words[at] === 'number') at++;
  if (words[at] === 'to' && numberAt(words, at + 1)) at++;
  let found = numberAt(words, at);
  if (!found) {
    return at === words.length - 1 && Object.hasOwn(SOUNDS_LIKE, words[at]) ? { n: SOUNDS_LIKE[words[at]], end: at + 1 } : null;
  }
  for (let next = numberAt(words, found.end); next && found.n > 0 && next.n < 10 && `${found.n}`.length < 3 && at + `${found.n}`.length === found.end;
    next = numberAt(words, found.end)) found = { n: found.n * 10 + next.n, end: next.end };
  return found;
}

const STEP = 'step:';
const isStep = (token) => token.startsWith(STEP);

// PURE: the command words and steps to jump to in `transcript`, in the order said, a step as 'step:5'. A
// step is the number after "step" ("go to step five"). With `bare` it is also a number said first, with
// nothing but command words after it ("twelve", "five play"); a number among other words is talk.
function tokensIn(transcript, bare = true) {
  const words = wordsIn(transcript), tokens = [];
  let at = 0;
  const first = bare && numberAt(words, 0);
  if (first && words.slice(first.end).every(commandOf)) {
    tokens.push(STEP + first.n);
    at = first.end;
  }
  while (at < words.length) {
    const step = words[at] === 'step' && stepAfter(words, at + 1);
    if (step) { tokens.push(STEP + step.n); at = step.end; continue; }
    if (commandOf(words[at])) tokens.push(commandOf(words[at]));
    at++;
  }
  return tokens;
}

// PURE: the step `transcript` asks to jump to (the last one), or null.
export function matchStep(transcript) {
  const step = tokensIn(transcript).filter(isStep).at(-1);
  return step ? +step.slice(STEP.length) : null;
}

// PURE: the words of `list` beyond those in `had`; each word in `had` accounts for one in `list`.
function without(list, had) {
  const left = [...had];
  return list.filter((word) => {
    const at = left.indexOf(word);
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
}

// A screen wake lock from `wakeLock` (navigator.wakeLock), if there is one, held from hold() to release().
export function screenLock(wakeLock) {
  let lock = null, lockRequest = 0;
  const unlock = (held) => { held.release().catch(() => {}); };
  return {
    hold() {
      if (!wakeLock) return;
      const request = ++lockRequest;
      // A lock granted after release() is given back. A refusal leaves voice working without one.
      wakeLock.request('screen').then((held) => {
        if (request === lockRequest) lock = held;
        else unlock(held);
      }).catch(() => {});
    },
    release() {
      lockRequest++;
      if (lock) unlock(lock);
      lock = null;
    },
  };
}

// PURE: the command of the first command word in `transcript`, or null.
export function matchCommand(transcript) {
  return wordsIn(transcript).map(commandOf).find(Boolean) || null;
}

// What `Recognition` offers beyond plain recognition, as lines for a log. `Phrase` is the browser's
// SpeechRecognitionPhrase class, if it has one.
export async function describeSupport(Recognition, Phrase) {
  const has = (name) => name in Recognition.prototype;
  const lines = [
    `phrases: ${!has('phrases') ? 'no' : Phrase ? 'yes' : 'no phrase class'}`,
    `on-device: ${has('processLocally') ? 'yes' : 'no'}`,
  ];
  if (typeof Recognition.available !== 'function') return [...lines, 'available(): no such method'];
  for (const processLocally of [true, false]) {
    const name = `available() ${processLocally ? 'on-device' : 'usual'}`;
    try { lines.push(`${name}: ${await Recognition.available({ langs: [LANG], processLocally })}`); }
    catch (e) { lines.push(`${name}: failed, ${e.name}`); }
  }
  return lines;
}

// Listens while on, in short sessions: Chrome can stop delivering results in a session without ending it. A
// session ends after a final result, and one that delivers nothing for QUIET_RESTART_MS is replaced; partial
// guesses count as delivery, so it is replaced only when no one speaks or it no longer hears.
//
// A step to jump to (see tokensIn) calls onCommand('step', n), in its place among the command words. A
// partial guess of a number may still grow ("twenty", "twenty one") or turn out to be talk ("one more
// time"), so it acts on the final result, or on a guess once a command word follows it. A session whose
// guess ends in a step is ended when no new words come for SETTLE_MS, which makes that guess final and keeps
// the next words out of it.
//
// Each command word calls onCommand once ("back back" steps back twice), in the order the words first show,
// as soon as a result shows it: a partial guess acts at once. The browser may spread a phrase that is not final yet over several
// results and move words between them, so the words of all those results are taken together, and a later
// guess or the final result acts only on the words that have not acted. A word that acted stays acted when a
// later guess no longer has it. A final result whose alternatives all have confidence 0 is a partial guess
// that some phones mark final; it does not act. Some browsers deliver a phrase again as a final result,
// alone or with more words after it, so a final result of which no word acted, close after the same phrase
// acted or became final, is dropped. A person saying a word again that soon is dropped too, unless a
// partial guess shows it first.
//
// With `Phrase` (the browser's SpeechRecognitionPhrase class) each session is biased towards the command
// words, and with `local` it recognises on the device. A browser that refuses either goes on without it
// until listening is turned on again.
//
// While on it holds a screen wake lock from `wakeLock` (navigator.wakeLock), if there is one.
// onState({ on, heard, error }) reports each change: `heard` is the last command, `error` why it was turned
// off. onLog(line), if given, receives one line per recognition event and per decision, for diagnosing what
// a browser delivers.
export function createVoiceControl({ Recognition, onCommand, onState, wakeLock, Phrase, local = false, onLog = () => {} }) {
  let on = false, rec = null, timer = null, quiet = null, settle = null, failures = 0, heard = '';
  let biased = false, onDevice = false;   // each turns off once the browser refuses it
  let actedAt = {};   // by command words ('back back'): when they last acted
  const awake = screenLock(wakeLock);

  const report = (error = '') => onState({ on, heard, error });

  function release() {
    awake.release();
    clearTimeout(timer);
    clearTimeout(quiet);
    clearTimeout(settle);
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
    let results = 0, handled = 0, lastError = '', spoke = false;
    const refused = new Set();   // the errors by which the browser refused an option in this session
    let acted = [];   // the command words, of the results not final yet, that acted
    let waiting = '';   // the partial guess the SETTLE_MS wait is for
    // What is heard in a result: the alternative that has "step" and a number; else the first, if it starts
    // with a number; else the first that has a command word. `bare` says a number said first is a step: only
    // the first alternative is trusted with that.
    const read = (result) => {
      const all = Array.from(result, ({ transcript }, i) => ({ text: transcript, bare: i === 0 }));
      return all.find((a) => tokensIn(a.text, false).some(isStep))
        || all.find((a) => tokensIn(a.text, a.bare).length)
        || { text: all[0] ? all[0].text : '', bare: true };
    };
    // Of a partial guess, the tokens that can act: a step only once a command word follows it.
    const settled = (tokens) => tokens.filter((t, i) => !isStep(t) || tokens.slice(i + 1).some((later) => !isStep(later)));
    const nameOf = (token) => token.replace(':', ' ');
    // Acts on the words of `commands` that have not acted; returns those.
    const take = (commands, final) => {
      const fresh = without(commands, acted);
      const words = commands.join(' ');
      const said = nameOf(words);
      const now = Date.now();
      if (!commands.length) return fresh;
      if (!fresh.length) {
        if (final) { actedAt[words] = now; onLog(`  ${said}: acted already`); }
        return fresh;
      }
      // Only a final result of which nothing acted can be a phrase delivered again.
      const again = final && fresh.length === commands.length
        && Object.keys(actedAt).find((k) => now - actedAt[k] < REPEAT_IGNORE_MS && (words + ' ').startsWith(k + ' '));
      if (again) { onLog(`  ${said}: dropped, "${nameOf(again)}" acted ${now - actedAt[again]}ms ago`); return fresh; }
      onLog(`  ${nameOf(fresh.join(' '))}: acts` + (final ? '' : ' on a partial guess'));
      actedAt[words] = now;
      heard = nameOf(fresh.at(-1));
      spoke = true;
      report();
      for (const token of fresh) {
        if (isStep(token)) onCommand('step', +token.slice(STEP.length));
        else onCommand(token);
      }
      return fresh;
    };
    const startedAt = Date.now();
    const session = new Recognition();
    rec = session;
    session.continuous = true;
    session.interimResults = true;
    session.lang = LANG;
    session.maxAlternatives = 3;
    if (biased && 'phrases' in session) {
      try { session.phrases = PHRASES.map((word) => new Phrase(word, PHRASE_BOOST)); }
      catch (e) { biased = false; onLog(`goes on without phrases: ${e.name}`); }
    }
    if (onDevice && 'processLocally' in session) session.processLocally = true;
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
      // `handled` keeps a final result that is delivered twice from acting twice.
      const open = [];   // what is heard in each partial guess
      let final = false;
      for (let i = handled; i < e.results.length && rec === session; i++) {
        const result = e.results[i];
        if (!result.isFinal) { open.push(read(result)); continue; }
        if (i < e.resultIndex || Array.from(result).every((alt) => !alt.confidence)) continue;
        handled = i + 1;
        results++;
        final = true;
        const { text, bare } = read(result);
        const commands = tokensIn(text, bare);
        if (!commands.length) onLog('  no command word');
        // Words that acted and are not in this result belong to the guesses after it.
        acted = without([...acted, ...take(commands, true)], commands);
      }
      if (rec !== session) return;
      // The browser can spread one phrase over several partial guesses, so they are read as one.
      const guessed = open.map((o) => o.text).join(' ').trim();
      const guesses = tokensIn(guessed, open.length > 0 && open[0].bare);
      acted.push(...take(settled(guesses), false));
      if (rec !== session) return;
      // After a final result only the guesses still showing are open.
      if (final) acted = settled(guesses);
      // A step still waiting for its final result ends the session once no new words come.
      const pending = guesses.length && isStep(guesses.at(-1));
      if (!pending || guessed !== waiting) {
        clearTimeout(settle);
        waiting = pending ? guessed : '';
        if (pending) {
          settle = setTimeout(() => {
            if (rec !== session) return;
            onLog(`no new words for ${SETTLE_MS}ms, ending the session`);
            try { session.stop(); } catch (e) { /* already ending */ }
          }, SETTLE_MS);
        }
      }
      // stop(), unlike abort(), still delivers results already spoken; onend then starts the next session.
      if (handled) try { session.stop(); } catch (e) { /* already ending */ }
    };
    // Silence ('no-speech') and our own abort end the session; onend starts the next one.
    session.onerror = (e) => {
      onLog(`error ${e.error}`);
      // A browser can report one refusal more than once.
      if (rec !== session || e.error === 'aborted' || refused.has(e.error)) return;
      if (e.error === 'no-speech') lastError = e.error;
      else if (biased && e.error === 'phrases-not-supported') { biased = false; refused.add(e.error); onLog('  goes on without phrases'); }
      else if (onDevice && (e.error === 'service-not-allowed' || e.error === 'language-not-supported')) {
        onDevice = false;
        refused.add(e.error);
        onLog('  goes on without on-device recognition');
      } else fail(e.error);
    };
    session.onend = () => {
      onLog(`end after ${Date.now() - startedAt}ms, ${results} results`);
      if (rec !== session) return;
      clearTimeout(quiet);
      clearTimeout(settle);
      const short = !results && !spoke && !refused.size && lastError !== 'no-speech' && Date.now() - startedAt < SHORT_SESSION_MS;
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
      biased = !!Phrase;
      onDevice = !!local;
      report();
      awake.hold();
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
