import { createSpotterControl, missingLabels, voiceErrorMessage } from './fretboard-spotter.js';

function fakeEngine(over = {}) {
  const engine = {
    ready: jest.fn(async () => {}),
    listen: jest.fn(async (onHit) => { engine.hit = onHit; }),
    stop: jest.fn(async () => {}),
    ...over,
  };
  return engine;
}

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
const settle = async () => { for (let i = 0; i < 10; i++) await null; };

function setup(options = {}) {
  const commands = [], states = [];
  const engine = options.engine || fakeEngine();
  const voice = createSpotterControl({ onCommand: (c) => commands.push(c), onState: (s) => states.push(s), ...options, engine });
  return { voice, engine, commands, states, state: () => states[states.length - 1] };
}
async function listening(options) {
  const made = setup(options);
  made.voice.start();
  await settle();
  // Windows 250 ms apart: each is a label, or [label, score].
  made.hear = (...windows) => {
    for (const w of windows) {
      const [label, score = 0.95] = Array.isArray(w) ? w : [w];
      made.engine.hit(label, score);
      jest.advanceTimersByTime(250);
    }
  };
  return made;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const ROOM = '_background_noise_';

test('a word, heard in several windows in a row, acts once', async () => {
  const { hear, commands, state } = await listening();
  hear(ROOM, 'next', 'next', 'next', ROOM);
  expect(commands).toEqual(['next']);
  expect(state()).toEqual({ on: true, heard: 'next', error: '', loading: false });
});

test.each([
  ['words with one other window between them each act', ['next', 'next', ROOM, 'next', 'next', 'other', 'back', 'back', ROOM], ['next', 'next', 'back']],
  ['a long phrase heard for six windows acts once', ['next', 'next', 'next', 'next', 'next', 'next', ROOM], ['next']],
  ['a word acts at its first window that is sure enough', [['next', 0.6], ['next', 0.84], ['next', 0.85], 'next'], ['next']],
  ['a word that is never sure enough does not act', [['next', 0.7], ['next', 0.84], ROOM], []],
  ['another command named inside a word does not act', ['next', 'back', 'next', ROOM], ['next']],
  ['a weak echo after a word does not act', ['back', 'back', ROOM, ['back', 0.78], ROOM], ['back']],
  ['windows of the room and of other talk never act', [ROOM, 'other', 'hello', ROOM], []],
])('%s', async (name, windows, expected) => {
  const { hear, commands } = await listening();
  hear(...windows);
  expect(commands).toEqual(expected);
});

test('windows that do not come in a row are different words', async () => {
  const { engine, commands } = await listening();
  engine.hit('next', 0.95);
  jest.advanceTimersByTime(1500);
  engine.hit('next', 0.95);
  expect(commands).toEqual(['next']);
  jest.advanceTimersByTime(1501);
  engine.hit('next', 0.95);
  expect(commands).toEqual(['next', 'next']);
});

test('stop while the engine gets ready: listening does not start', async () => {
  let done;
  const engine = fakeEngine({ ready: () => new Promise((resolve) => { done = resolve; }) });
  const { voice, state } = setup({ engine });
  voice.start();
  expect(state()).toEqual({ on: true, heard: '', error: '', loading: true });
  voice.stop();
  done();
  await settle();
  expect(engine.listen).not.toHaveBeenCalled();
  expect(state()).toEqual({ on: false, heard: '', error: '', loading: false });
  expect(voice.isOn()).toBe(false);
});

test('a turn-on taken back and made again listens once', async () => {
  const waiting = [];
  const engine = fakeEngine({ ready: () => new Promise((resolve) => waiting.push(resolve)) });
  const { voice } = setup({ engine });
  voice.start();
  voice.stop();
  voice.start();
  waiting.forEach((done) => done());
  await settle();
  expect(engine.listen).toHaveBeenCalledTimes(1);
});

test('hits after stop do nothing, and stop can say why', async () => {
  const { voice, engine, commands, state } = await listening();
  voice.stop('Voice stopped: the page was hidden');
  engine.hit('next', 0.9);
  expect(commands).toEqual([]);
  expect(engine.stop).toHaveBeenCalled();
  expect(state()).toEqual({ on: false, heard: '', error: 'Voice stopped: the page was hidden', loading: false });
});

test.each([
  ['ready', { name: 'NotAllowedError' }, 'Microphone access is blocked'],
  ['listen', { name: 'NotAllowedError' }, 'Microphone access is blocked'],
  ['listen', { name: 'NotFoundError' }, 'No microphone found'],
  ['ready', new Error('could not load the voice files'), 'Voice stopped: could not load the voice files'],
  ['listen', { name: 'NotReadableError' }, 'Voice stopped: NotReadableError'],
])('%s() failing turns it off with a message', async (method, error, message) => {
  const wakeLock = fakeWakeLock();
  const { voice, state } = setup({ wakeLock, engine: fakeEngine({ [method]: () => Promise.reject(error) }) });
  voice.start();
  await settle();
  expect(voice.isOn()).toBe(false);
  expect(state()).toEqual({ on: false, heard: '', error: message, loading: false });
  expect(wakeLock.locks.every((l) => l.released)).toBe(true);
});

test('holds a screen wake lock while on', async () => {
  const wakeLock = fakeWakeLock();
  const { voice } = await listening({ wakeLock });
  expect(wakeLock.request).toHaveBeenCalledWith('screen');
  expect(wakeLock.locks.map((l) => l.released)).toEqual([false]);
  voice.stop();
  expect(wakeLock.locks.map((l) => l.released)).toEqual([true]);
});

test('onLog gets a line per window that names a command, saying what it did', async () => {
  const lines = [];
  const { hear } = await listening({ onLog: (l) => lines.push(l) });
  hear(['next', 0.7], ['next', 0.9], ['next', 0.9], 'other');
  expect(lines).toEqual(['getting ready', 'listening', 'next 0.70: not sure enough', 'next 0.90: acts', 'next 0.90: same word']);
});

test('next, back and background need 4 examples each', () => {
  expect(missingLabels({})).toEqual(['next', 'back', '_background_noise_']);
  expect(missingLabels({ next: 4, back: 3, _background_noise_: 8 })).toEqual(['back']);
  expect(missingLabels({ next: 4, back: 4, _background_noise_: 4 })).toEqual([]);
});

test('an error without a name or message is still shown', () => {
  expect(voiceErrorMessage('boom')).toBe('Voice stopped: boom');
});

test('"first" is not a command, also for a device that recorded it', async () => {
  const { hear, commands } = await listening();
  hear('first', 'first', ROOM);
  expect(commands).toEqual([]);
});

test('digits said one at a time make one step number, which acts when no more follow', async () => {
  const commands = [];
  const { hear, state } = await listening({ onCommand: (...c) => commands.push(c.join(' ')) });
  hear('digit1', 'digit1', ROOM, 'digit2', 'digit2');
  expect(state().heard).toBe('step 12');
  expect(commands).toEqual([]);
  jest.advanceTimersByTime(2000);
  expect(commands).toEqual(['step 12']);
  hear('digit3');
  jest.advanceTimersByTime(2000);
  expect(commands).toEqual(['step 12', 'step 3']);
});

test('a digit still being said keeps the number open', async () => {
  const commands = [];
  const { hear } = await listening({ onCommand: (...c) => commands.push(c.join(' ')) });
  hear('digit4', 'digit4', 'digit4', 'digit4', 'digit4', 'digit4', 'digit4');
  expect(commands).toEqual([]);
  jest.advanceTimersByTime(2000);
  expect(commands).toEqual(['step 4']);
});

test('a third digit, or a command word, completes the number at once', async () => {
  const commands = [];
  const { hear } = await listening({ onCommand: (...c) => commands.push(c.join(' ')) });
  hear('digit1', ROOM, 'digit0', ROOM, 'digit5');
  expect(commands).toEqual(['step 105']);
  hear(ROOM, 'digit7', ROOM, 'next');
  expect(commands).toEqual(['step 105', 'step 7', 'next']);
});

test('turning it off drops a number still being said', async () => {
  const { voice, hear, commands } = await listening();
  hear('digit8');
  voice.stop();
  jest.advanceTimersByTime(5000);
  expect(commands).toEqual([]);
});

test('an unsure next digit keeps the number open, and digits said without a pause both count', async () => {
  const commands = [];
  const { hear } = await listening({ onCommand: (...c) => commands.push(c.join(' ')) });
  hear('digit1', ROOM, 'other', 'other', 'other', ['digit2', 0.6], ['digit2', 0.6], 'digit2');
  jest.advanceTimersByTime(2000);
  expect(commands).toEqual(['step 12']);
  hear('digit3', 'digit3', 'digit4', 'digit4', 'digit4', ROOM);
  jest.advanceTimersByTime(2000);
  expect(commands).toEqual(['step 12', 'step 34']);
  // One odd window inside a digit adds nothing.
  hear('digit5', 'digit9', 'digit5');
  jest.advanceTimersByTime(2000);
  expect(commands).toEqual(['step 12', 'step 34', 'step 5']);
});

test('faint digit windows do not keep a number open', async () => {
  const commands = [];
  const { hear } = await listening({ onCommand: (...c) => commands.push(c.join(' ')) });
  hear('digit5');
  for (let i = 0; i < 12; i++) hear(['digit8', 0.3], ROOM);
  expect(commands).toEqual(['step 5']);
});
