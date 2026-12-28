import { matchCommand, createVoiceControl } from './fretboard-voice.js';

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
  for (const word of ['next', 'back', 'again', 'play', 'stop', 'first']) expect(matchCommand(` ${word.toUpperCase()}.`)).toBe(word);
  expect(matchCommand('go to the next one')).toBe('next');
});

test('matchCommand accepts common mishearings and ignores other words', () => {
  expect(['text', 'nex', 'bag', 'pack'].map(matchCommand)).toEqual(['next', 'next', 'back', 'back']);
  for (const noise of ['', 'hello there', 'context', 'nextly', 'constructor', 'toString']) expect(matchCommand(noise)).toBeNull();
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

test('interim results do nothing', () => {
  const { voice, commands } = setup();
  voice.start();
  last().onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'next' }], { isFinal: false })] });
  expect(commands).toEqual([]);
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

test('partial guesses are logged and never act', () => {
  const lines = [];
  const { voice, commands } = setup({ onLog: (l) => lines.push(l) });
  voice.start();
  last().onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'next next', confidence: 0 }], { isFinal: false })] });
  expect(commands).toEqual([]);
  expect(lines).toContain('  #0 interim: "next next" 0.00');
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
