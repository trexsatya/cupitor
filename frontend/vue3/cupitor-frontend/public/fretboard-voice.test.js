import { matchCommand, matchStep, createVoiceControl, describeSupport } from './fretboard-voice.js';

class Fake {
  static all = [];
  constructor() { this.started = false; this.aborted = false; Fake.all.push(this); }
  start() { this.started = true; }
  abort() { this.aborted = true; }
  stop() { this.stopped = true; }
  // One result per entry; an entry is a list of alternative transcripts.
  emit(entries, resultIndex = 0, confidence = 0.9) {
    const results = entries.map((alts) => Object.assign(alts.map((transcript) => ({ transcript, confidence })), { isFinal: true }));
    this.onresult({ resultIndex, results });
  }
  // The whole result list: a string is a partial guess, a list of alternatives a final result.
  deliver(entries, resultIndex = 0) {
    const results = entries.map((entry) => (typeof entry === 'string'
      ? Object.assign([{ transcript: entry, confidence: 0.01 }], { isFinal: false })
      : Object.assign(entry.map((transcript) => ({ transcript, confidence: 0.9 })), { isFinal: true })));
    this.onresult({ resultIndex, results });
  }
  guess(transcript) { this.deliver([transcript]); }
}
const last = () => Fake.all[Fake.all.length - 1];

function setup(options) {
  const commands = [], states = [];
  const voice = createVoiceControl({ Recognition: Fake, onCommand: (c) => commands.push(c), onState: (s) => states.push(s), ...options });
  return { voice, commands, states, state: () => states[states.length - 1] };
}

beforeEach(() => { Fake.all = []; jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

test('matchCommand reads the command words, in any case and with punctuation', () => {
  for (const word of ['next', 'back', 'again', 'play', 'stop']) expect(matchCommand(` ${word.toUpperCase()}.`)).toBe(word);
  expect(matchCommand('go to the next one')).toBe('next');
});

test('matchCommand accepts common mishearings and ignores other words', () => {
  expect(['text', 'nex', 'right', 'write', 'bag', 'pack', 'Previous', 'left'].map(matchCommand)).toEqual(['next', 'next', 'next', 'next', 'back', 'back', 'back', 'back']);
  for (const noise of ['', 'first', 'reset', 'hello there', 'context', 'nextly', 'constructor', 'toString']) expect(matchCommand(noise)).toBeNull();
});

test('listens continuously in English with partial guesses, a result acting on each command word in order', () => {
  const { voice, commands, state } = setup();
  voice.start();
  expect(last()).toMatchObject({ started: true, continuous: true, interimResults: true, lang: 'en-US' });
  last().emit([['um back next']]);
  expect(commands).toEqual(['back', 'next']);
  expect(state()).toEqual({ on: true, heard: 'next', error: '' });
});

test('takes the first alternative that has a command, and skips results already handled', () => {
  const { voice, commands } = setup();
  voice.start();
  last().emit([['neck', 'next']]);
  last().emit([['neck', 'next'], ['back']]);
  expect(commands).toEqual(['next', 'back']);
});

test('a partial guess acts at once, and its final result does not act again', () => {
  const { voice, commands, state } = setup();
  voice.start();
  last().guess('next');
  expect(commands).toEqual(['next']);
  expect(state()).toEqual({ on: true, heard: 'next', error: '' });
  expect(last().stopped).toBeUndefined();
  last().emit([['next']]);
  expect(commands).toEqual(['next']);
  expect(last().stopped).toBe(true);
});

test.each([
  ['words added to a guess act as they come', ['back', 'back back', 'back back next'], 'back back next', ['back', 'back', 'next']],
  ['a guess that loses its word and finds it again acts once', ['next', 'neck', 'next'], 'next', ['next']],
  ['a final result acts on the words its guesses missed', ['back'], 'back next', ['back', 'next']],
  ['a final result with fewer words than its guesses does nothing more', ['back back'], 'back', ['back', 'back']],
  ['a guess with no command word waits for the final result', ['ne', 'neck'], 'next', ['next']],
])('%s', (name, guesses, final, expected) => {
  const { voice, commands } = setup();
  voice.start();
  for (const g of guesses) last().guess(g);
  last().emit([[final]]);
  expect(commands).toEqual(expected);
});

test('a word said again acts on its guess, however soon, and not again on its final result', () => {
  const { voice, commands } = setup();
  voice.start();
  for (let i = 0; i < 5; i++) {
    last().guess('next');
    jest.advanceTimersByTime(600);
    last().emit([['next']]);
    last().onend();
    jest.advanceTimersByTime(300);
  }
  expect(commands).toEqual(['next', 'next', 'next', 'next', 'next']);
  // In one session too: a final result, then a guess 400 ms later and its final result.
  last().deliver([['next'], 'next'], 1);
  jest.advanceTimersByTime(600);
  last().deliver([['next'], ['next']], 1);
  expect(commands).toHaveLength(6);
});

// Each step is the whole result list; then the commands so far.
test.each([
  ['two guesses merge into one final result', [['next', ' back'], [['next back']]], ['next', 'back']],
  ['a second word comes as its own guess, then both merge', [['back'], ['back', ' back'], [['back back']]], ['back', 'back']],
  ['one guess splits in two', [['next back'], ['next', ' back'], [['next'], ' back'], [['next'], ['back']]], ['next', 'back']],
  ['the first part becomes final while the rest is a guess', [['next', ' back'], [['next'], ' back next'], [['next'], ['back next']]], ['next', 'back', 'next']],
  ['a final result without the word its guess had does not hide the next phrase', [['next'], [['neck']], [['neck'], 'next']], ['next', 'next']],
  ['a final result that revises a guess to another command acts on that one too', [['back'], [['next']]], ['back', 'next']],
  ['a guess that finds an earlier word late acts on that word', [['neck back'], ['next back'], [['next back']]], ['back', 'next']],
  ['a zero-confidence final result before a new phrase does not hide it', [['next'], [[]], [[], 'back'], [[], ['back']]], ['next', 'back']],
  ['a final result after a result that is still a guess acts', [['next'], ['next', ['back']]], ['next', 'back']],
  ['a final result with fewer words leaves nothing over for the next phrase', [['back back'], [['back']], [['back'], 'back']], ['back', 'back', 'back']],
])('%s', (name, steps, expected) => {
  const { voice, commands } = setup();
  voice.start();
  for (const step of steps) last().deliver(step);
  expect(commands).toEqual(expected);
});

test('a phrase delivered again after a late final result is dropped', () => {
  const { voice, commands } = setup();
  voice.start();
  last().guess('next');
  jest.advanceTimersByTime(3000);
  last().emit([['next']]);
  jest.advanceTimersByTime(200);
  last().emit([['next'], ['next']], 1);
  expect(commands).toEqual(['next']);
});

test('a command that turns listening off ends the result there', () => {
  const commands = [];
  const voice = createVoiceControl({ Recognition: Fake, onState: () => {}, onCommand: (c) => { commands.push(c); voice.stop(); } });
  voice.start();
  last().deliver([['next'], ['back'], 'play']);
  expect(commands).toEqual(['next']);
});

test('a session that acted on a guess and ended at once is not a failure', () => {
  const { voice, state } = setup();
  voice.start();
  for (let i = 0; i < 4; i++) { jest.advanceTimersByTime(100); last().guess('next'); last().onend(); jest.advanceTimersByTime(300); }
  expect(state()).toMatchObject({ on: true, error: '' });
});

class Phrase { constructor(phrase, boost) { this.phrase = phrase; this.boost = boost; } }
class Modern extends Fake { constructor() { super(); this.phrases = []; this.processLocally = false; } }
const endWith = (error) => { last().onerror({ error }); last().onend(); jest.advanceTimersByTime(300); };

test('with a phrase class, each session is biased towards the command words', () => {
  const { voice } = setup({ Recognition: Modern, Phrase });
  voice.start();
  expect(last().phrases.map((p) => p.phrase)).toEqual(['next', 'right', 'back', 'left', 'previous', 'again', 'play', 'stop', 'step']);
  expect(last().phrases.every((p) => p.boost > 0 && p.boost <= 10)).toBe(true);
  expect(last().processLocally).toBe(false);
});

test('a browser that refuses the phrases goes on without them', () => {
  const { voice, commands, state } = setup({ Recognition: Modern, Phrase });
  voice.start();
  // Chrome reports the refusal twice.
  last().onerror({ error: 'phrases-not-supported' });
  endWith('phrases-not-supported');
  expect(Fake.all).toHaveLength(2);
  expect(last().phrases).toEqual([]);
  expect(state()).toEqual({ on: true, heard: '', error: '' });
  last().emit([['next']]);
  expect(commands).toEqual(['next']);
});

test('refusals are not failures, and turning it on again tries both again', () => {
  const { voice, state } = setup({ Recognition: Modern, Phrase, local: true });
  voice.start();
  endWith('phrases-not-supported');
  endWith('service-not-allowed');
  for (let i = 0; i < 2; i++) { last().onend(); jest.advanceTimersByTime(300); }
  expect(state()).toMatchObject({ on: true, error: '' });
  expect(last()).toMatchObject({ phrases: [], processLocally: false });
  voice.stop();
  voice.start();
  expect(last().phrases).toHaveLength(9);
  expect(last().processLocally).toBe(true);
});

test('a phrase class that throws goes on without phrases', () => {
  class Bad { constructor() { throw new TypeError('boost'); } }
  const { voice, commands } = setup({ Recognition: Modern, Phrase: Bad });
  voice.start();
  expect(last().started).toBe(true);
  last().emit([['next']]);
  expect(commands).toEqual(['next']);
});

test('no phrases without a phrase class or on a browser without them', () => {
  const plain = setup({ Phrase });
  plain.voice.start();
  expect(last().phrases).toBeUndefined();
  const none = setup({ Recognition: Modern });
  none.voice.start();
  expect(last().phrases).toEqual([]);
});

test('local: sessions recognise on the device, and go back to the usual way if that fails', () => {
  const { voice, state } = setup({ Recognition: Modern, local: true });
  voice.start();
  expect(last().processLocally).toBe(true);
  endWith('service-not-allowed');
  expect(Fake.all).toHaveLength(2);
  expect(last().processLocally).toBe(false);
  expect(state()).toEqual({ on: true, heard: '', error: '' });
  // Refused the usual way too: off, with the message.
  last().onerror({ error: 'service-not-allowed' });
  expect(state()).toEqual({ on: false, heard: '', error: 'Speech recognition is not allowed here' });
});

test('describeSupport says what the browser offers', async () => {
  expect(await describeSupport(Fake)).toEqual(['phrases: no', 'on-device: no', 'available(): no such method']);
  class Full extends Modern {
    static available = jest.fn(async ({ processLocally }) => (processLocally ? 'downloadable' : 'available'));
  }
  Full.prototype.phrases = null;
  Full.prototype.processLocally = false;
  expect(await describeSupport(Full, Phrase)).toEqual([
    'phrases: yes', 'on-device: yes', 'available() on-device: downloadable', 'available() usual: available',
  ]);
  expect(Full.available).toHaveBeenCalledWith({ langs: ['en-US'], processLocally: true });
  expect(await describeSupport(Full)).toContain('phrases: no phrase class');
  class Throws extends Fake { static available() { return Promise.reject(Object.assign(new Error('x'), { name: 'InvalidStateError' })); } }
  expect(await describeSupport(Throws)).toContain('available() on-device: failed, InvalidStateError');
});

test('starts again when a session ends while on, also after silence', () => {
  const { voice, state } = setup();
  voice.start();
  for (let i = 0; i < 5; i++) {
    jest.advanceTimersByTime(8000);
    last().onerror({ error: 'no-speech' });
    last().onend();
    jest.advanceTimersByTime(300);
  }
  expect(Fake.all).toHaveLength(6);
  expect(voice.isOn()).toBe(true);
  expect(state().error).toBe('');
});

test('no restart and no commands after stop', () => {
  const { voice, commands, state } = setup();
  voice.start();
  const rec = last();
  rec.onend();
  voice.stop();
  jest.advanceTimersByTime(1000);
  rec.emit([['next']]);
  rec.onend();
  jest.advanceTimersByTime(1000);
  expect(Fake.all).toHaveLength(1);
  expect(rec.aborted).toBe(true);
  expect(commands).toEqual([]);
  expect(state()).toEqual({ on: false, heard: '', error: '' });
});

test.each([
  ['not-allowed', 'Microphone access is blocked'],
  ['network', 'Voice needs a network connection'],
  ['language-not-supported', 'Voice stopped: language-not-supported'],
])('the %s error turns it off with a message', (error, message) => {
  const { voice, state } = setup();
  voice.start();
  last().onerror({ error });
  last().onend();
  jest.advanceTimersByTime(1000);
  expect(Fake.all).toHaveLength(1);
  expect(state()).toEqual({ on: false, heard: '', error: message });
});

test('gives up after sessions keep ending at once', () => {
  const { voice, state } = setup();
  voice.start();
  for (let i = 0; i < 3; i++) { last().onend(); jest.advanceTimersByTime(300); }
  expect(Fake.all).toHaveLength(3);
  expect(voice.isOn()).toBe(false);
  expect(state().error).toBe('Voice stopped: it keeps ending at once');
});

test('a start() that throws turns it off', () => {
  const states = [];
  class Broken extends Fake { start() { throw Object.assign(new Error('x'), { name: 'InvalidStateError' }); } }
  const voice = createVoiceControl({ Recognition: Broken, onCommand: () => {}, onState: (s) => states.push(s) });
  voice.start();
  expect(voice.isOn()).toBe(false);
  expect(states[states.length - 1].error).toBe('Voice stopped: InvalidStateError');
});

// Says each [transcript, ms since the one before, confidence] as the next result of one session.
function hear(said) {
  const { voice, commands } = setup();
  voice.start();
  const heardSoFar = [];
  for (const [text, after = 0, confidence = 0.9] of said) {
    jest.advanceTimersByTime(after);
    heardSoFar.push([text]);
    last().emit(heardSoFar, heardSoFar.length - 1, confidence);
  }
  return commands;
}

test.each([
  ['a cumulative re-delivery', [['next'], ['next next', 200]], ['next']],
  ['a zero-confidence duplicate', [['next'], ['next', 900, 0]], ['next']],
  ['a re-delivery with one more word', [['back'], ['back back', 300]], ['back']],
  ['two words in one result', [['back back']], ['back', 'back']],
  ['the same two words after 800 ms', [['back back'], ['back back', 800]], ['back', 'back', 'back', 'back']],
  ['a zero-confidence result and then the real one', [['next', 0, 0], ['next', 100]], ['next']],
  ['the same word twice within 800 ms', [['next'], ['next', 799]], ['next']],
  ['the same word after 800 ms', [['next'], ['next', 800]], ['next', 'next']],
  ['the same word again, a different one between', [['next'], ['back', 100], ['next', 100]], ['next', 'back']],
  ['two different words quickly', [['next'], ['back', 10]], ['next', 'back']],
  ['zero-confidence results are partial guesses', [['next', 0, 0], ['back', 100, 0], ['next', 1000, 0]], []],
])('%s', (name, said, expected) => {
  expect(hear(said)).toEqual(expected);
});

test('turning it on again forgets what acted before', () => {
  const { voice, commands } = setup();
  voice.start();
  last().emit([['next']]);
  voice.stop();
  voice.start();
  last().emit([['next']]);
  expect(commands).toEqual(['next', 'next']);
});

test('an aborted error is ignored and listening starts again', () => {
  const { voice, state } = setup();
  voice.start();
  jest.advanceTimersByTime(5000);
  last().onerror({ error: 'aborted' });
  last().onend();
  jest.advanceTimersByTime(300);
  expect(Fake.all).toHaveLength(2);
  expect(state()).toEqual({ on: true, heard: '', error: '' });
});

test.each([
  ['audio-capture', 'No microphone found'],
  ['service-not-allowed', 'Speech recognition is not allowed here'],
])('the %s error turns it off with its message', (error, message) => {
  const { voice, state } = setup();
  voice.start();
  last().onerror({ error });
  expect(voice.isOn()).toBe(false);
  expect(state().error).toBe(message);
});

test('stop can say why', () => {
  const { voice, state } = setup();
  voice.stop('not on yet');
  voice.start();
  voice.stop('Voice stopped: the page was hidden');
  expect(state()).toEqual({ on: false, heard: '', error: 'Voice stopped: the page was hidden' });
});

function fakeWakeLock() {
  const locks = [];
  return {
    locks,
    request: jest.fn(async () => {
      const lock = { released: false, release: async () => { lock.released = true; } };
      locks.push(lock);
      return lock;
    }),
  };
}
const settle = async () => { for (let i = 0; i < 5; i++) await null; };

test.each([
  ['stop', (voice) => voice.stop()],
  ['an error', () => last().onerror({ error: 'network' })],
])('holds a screen wake lock while on, released by %s', async (name, off) => {
  const wakeLock = fakeWakeLock();
  const { voice } = setup({ wakeLock });
  voice.start();
  await settle();
  expect(wakeLock.request).toHaveBeenCalledWith('screen');
  expect(wakeLock.locks.map((l) => l.released)).toEqual([false]);
  off(voice);
  expect(wakeLock.locks.map((l) => l.released)).toEqual([true]);
});

test('a wake lock granted after stop is released at once', async () => {
  const wakeLock = fakeWakeLock();
  const { voice } = setup({ wakeLock });
  voice.start();
  voice.stop();
  voice.start();
  await settle();
  expect(wakeLock.locks.map((l) => l.released)).toEqual([true, false]);
});

test('a refused wake lock changes nothing', async () => {
  const { voice, state } = setup({ wakeLock: { request: () => Promise.reject(new Error('NotAllowedError')) } });
  voice.start();
  await settle();
  voice.stop();
  expect(state()).toEqual({ on: false, heard: '', error: '' });
});

test('onLog gets a line per event and says why a command acts or is dropped', () => {
  const lines = [];
  const { voice } = setup({ onLog: (l) => lines.push(l) });
  voice.start();
  last().emit([['next']]);
  last().emit([['next'], ['next']], 1);
  last().emit([['next'], ['next'], ['hello']], 2);
  expect(lines).toEqual([
    'start',
    'result index 0 of 1, handled 0', '  #0: "next" 0.90', '  next: acts',
    'result index 1 of 2, handled 1', '  #1: "next" 0.90', expect.stringMatching(/^  next: dropped, "next" acted \d+ms ago$/),
    'result index 2 of 3, handled 2', '  #2: "hello" 0.90', '  no command word',
  ]);
});

test('the log says when a command acts on a partial guess', () => {
  const lines = [];
  const { voice } = setup({ onLog: (l) => lines.push(l) });
  voice.start();
  last().guess('next');
  last().guess('next next');
  last().emit([['next next']]);
  expect(lines).toEqual([
    'start',
    'result index 0 of 1, handled 0', '  #0 interim: "next" 0.01', '  next: acts on a partial guess',
    'result index 0 of 1, handled 0', '  #0 interim: "next next" 0.01', '  next: acts on a partial guess',
    'result index 0 of 1, handled 0', '  #0: "next next" 0.90', '  next next: acted already',
  ]);
  lines.length = 0;
  last().deliver([['next next'], 'back']);
  last().deliver([['next next'], ['play']], 1);
  expect(lines.filter((l) => l.includes('act'))).toEqual(['  back: acts on a partial guess', '  play: acts']);
});

test('a session ends after each final result and a fresh one starts, since a long session can go deaf', () => {
  const { voice, commands } = setup();
  voice.start();
  const first = last();
  first.emit([['hello']]);
  expect(first.stopped).toBe(true);
  // A result still delivered while the session ends acts.
  first.emit([['hello'], ['next']], 1);
  first.onend();
  jest.runOnlyPendingTimers();
  expect(Fake.all.length).toBe(2);
  expect(last().started).toBe(true);
  expect(commands).toEqual(['next']);
});

test('a session that delivers nothing for 8 s is replaced; anything delivered, partial guesses too, restarts the wait', () => {
  const { voice, commands, state } = setup();
  voice.start();
  const first = last();
  jest.advanceTimersByTime(7000);
  first.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'ne', confidence: 0.01 }], { isFinal: false })] });
  jest.advanceTimersByTime(7999);
  expect(first.aborted).toBe(false);
  jest.advanceTimersByTime(1);
  expect(first.aborted).toBe(true);
  // Its late end does not start a second session.
  first.onend();
  jest.advanceTimersByTime(300);
  expect(Fake.all.length).toBe(2);
  expect(state()).toMatchObject({ on: true, error: '' });
  last().emit([['next']]);
  expect(commands).toEqual(['next']);
  // Stopping clears the wait.
  voice.stop();
  jest.advanceTimersByTime(20000);
  expect(Fake.all.length).toBe(2);
});

test.each([
  ['step five', 5], ['Step 5.', 5], ['go to step 12', 12], ['step number seven', 7], ['step to five', 5],
  ['step to', 2], ['step for', 4], ['five', 5], ['12', 12], ['Twenty-one', 21], ['ninety', 90],
  ['one hundred and five', 105], ['a hundred', 100], ['two hundred forty two', 242],
])('matchStep reads "%s" as step %i', (said, n) => {
  expect(matchStep(said)).toBe(n);
});

test.each(['', 'step', 'next step', 'one more time', 'the next one', 'to', 'for', 'step to the left', '1:30', 'five five', 'first', 'reset'])(
  'matchStep finds no step in "%s"', (said) => {
    expect(matchStep(said)).toBeNull();
  });

function jumping(options) {
  const commands = [], states = [];
  const voice = createVoiceControl({
    Recognition: Fake, onCommand: (...c) => commands.push(c.join(' ')), onState: (s) => states.push(s), ...options,
  });
  voice.start();
  return { voice, commands, state: () => states[states.length - 1] };
}

test('a step number jumps on its final result only', () => {
  const { commands, state } = jumping();
  last().guess('twenty');
  last().guess('twenty one');
  expect(commands).toEqual([]);
  last().emit([['twenty one']]);
  expect(commands).toEqual(['step 21']);
  expect(state()).toEqual({ on: true, heard: 'step 21', error: '' });
  expect(last().stopped).toBe(true);
});

test.each([
  ['step five play', ['step 5', 'play']],
  ['step five next', ['step 5', 'next']],
  ['five next', ['step 5', 'next']],
  ['back step 5', ['back', 'step 5']],
])('"%s" acts in the order said, on its guess and once', (said, expected) => {
  const { commands } = jumping();
  last().guess(said);
  last().emit([[said]]);
  expect(commands).toEqual(expected);
});

test('a session with a step still to act is ended when no new words come for 1 s', () => {
  const { commands } = jumping();
  last().guess('step');
  jest.advanceTimersByTime(2000);
  expect(last().stopped).toBeUndefined();
  last().guess('step five');
  jest.advanceTimersByTime(600);
  last().guess('step five');
  jest.advanceTimersByTime(399);
  expect(last().stopped).toBeUndefined();
  jest.advanceTimersByTime(1);
  expect(last().stopped).toBe(true);
  last().emit([['step five']]);
  expect(commands).toEqual(['step 5']);
});

test('a step guess beside a final result still acts when it is final', () => {
  const { commands } = jumping();
  last().deliver([['next'], 'step five']);
  last().deliver([['next'], ['step five']], 1);
  expect(commands).toEqual(['next', 'step 5']);
});

test.each([
  [['step twenty', ' one'], 'step twenty one', ['step 21']],
  [['step twenty', ' five next'], 'step twenty five next', ['step 25', 'next']],
  [['step one', ' two'], 'step one two play', ['step 12', 'play']],
])('a number spread over the guesses %j is read whole', (guesses, final, expected) => {
  const { commands } = jumping();
  last().deliver(guesses);
  last().emit([[final]]);
  expect(commands).toEqual(expected);
});

test('plain commands, and a guess that turns into talk, do not end the session early', () => {
  jumping();
  last().guess('next');
  jest.advanceTimersByTime(2000);
  expect(last().stopped).toBeUndefined();
  last().guess('next one');
  last().guess('next step five');
  last().guess('next step five minutes ago I said');
  jest.advanceTimersByTime(500);
  last().guess('one');
  jest.advanceTimersByTime(500);
  last().guess('one more time');
  jest.advanceTimersByTime(2000);
  expect(last().stopped).toBeUndefined();
});

test('digits after "step" make one number', () => {
  expect(matchStep('step one two')).toBe(12);
  expect(matchStep('step 1 0 5')).toBe(105);
  expect(matchStep('step twenty one')).toBe(21);
});

test('a number in a lower alternative does not jump, and "step" with a number wins over a command', () => {
  const { commands } = jumping();
  last().emit([['fine', 'five']]);
  expect(commands).toEqual([]);
  last().emit([['fine', 'five'], ['stop 5', 'step 5']], 1);
  expect(commands).toEqual(['step 5']);
});

test('a number that grows into talk does not jump', () => {
  const { commands } = jumping();
  last().guess('one');
  last().emit([['one more time']]);
  expect(commands).toEqual([]);
});

test('the step comes from the first alternative that has one, after the words said with it', () => {
  const { commands } = jumping();
  last().emit([['stair', 'step 3']]);
  last().emit([['stair', 'step 3'], ['back to step five']], 1);
  expect(commands).toEqual(['step 3', 'back', 'step 5']);
});

test('a step delivered again soon is dropped, like a command', () => {
  const { commands } = jumping();
  last().emit([['step two']]);
  last().emit([['step two'], ['step two next']], 1);
  expect(commands).toEqual(['step 2']);
});

test('sessions that only jumped and ended at once are not failures', () => {
  const { state } = jumping();
  for (let i = 0; i < 4; i++) { jest.advanceTimersByTime(100); last().emit([['5']]); last().onend(); jest.advanceTimersByTime(300); }
  expect(state()).toMatchObject({ on: true, error: '' });
});
