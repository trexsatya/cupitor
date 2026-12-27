import { matchCommand, createVoiceControl } from './fretboard-voice.js';

class Fake {
  static all = [];
  constructor() { this.started = false; this.aborted = false; Fake.all.push(this); }
  start() { this.started = true; }
  abort() { this.aborted = true; }
  // One result per entry; an entry is a list of alternative transcripts.
  emit(entries, resultIndex = 0) {
    const results = entries.map((alts) => Object.assign(alts.map((transcript) => ({ transcript })), { isFinal: true }));
    this.onresult({ resultIndex, results });
  }
}
const last = () => Fake.all[Fake.all.length - 1];

function setup() {
  const commands = [], states = [];
  const voice = createVoiceControl({ Recognition: Fake, onCommand: (c) => commands.push(c), onState: (s) => states.push(s) });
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

test('listens continuously in English, one action per command word', () => {
  const { voice, commands, state } = setup();
  voice.start();
  expect(last()).toMatchObject({ started: true, continuous: true, interimResults: false, lang: 'en-US' });
  last().emit([['um next next']]);
  expect(commands).toEqual(['next', 'next']);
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
