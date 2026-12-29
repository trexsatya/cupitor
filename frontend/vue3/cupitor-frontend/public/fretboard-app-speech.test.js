import { createAppRecognition, hasAppSpeech } from './fretboard-app-speech.js';
import { createVoiceControl } from './fretboard-voice.js';

// The app's side of the channel: notes what the page posts and answers as the app would.
function app() {
  const posts = [];
  const host = { SpeechBridge: { postMessage: (text) => posts.push(JSON.parse(text)) } };
  const starts = () => posts.filter((p) => p.op === 'start');
  const answer = (reply) => host.__cupSpeech({ rid: starts().at(-1).rid, ...reply });
  return { host, posts, starts, answer, ops: () => posts.map((p) => p.op) };
}

function setup() {
  const a = app(), commands = [], states = [];
  const voice = createVoiceControl({
    Recognition: createAppRecognition(a.host), onCommand: (c) => commands.push(c), onState: (s) => states.push(s),
  });
  return { ...a, voice, commands, state: () => states.at(-1) };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('hasAppSpeech is true only with the app channel', () => {
  expect(hasAppSpeech({})).toBe(false);
  expect(hasAppSpeech({ SpeechBridge: {} })).toBe(false);
  expect(hasAppSpeech({ SpeechBridge: { postMessage() {} } })).toBe(true);
});

test('turning voice on asks the app to listen in English', () => {
  const { voice, posts } = setup();
  voice.start();
  expect(posts).toEqual([{ op: 'start', rid: expect.any(String), locale: 'en' }]);
});

test('a word in the transcript so far acts at once, and once', () => {
  const { voice, answer, commands } = setup();
  voice.start();
  answer({ partial: 'next' });
  answer({ partial: 'next' });
  expect(commands).toEqual(['next']);
  answer({ partial: 'next back' });
  expect(commands).toEqual(['next', 'back']);
  answer({ result: 'next back' });
  expect(commands).toEqual(['next', 'back']);
});

test('a word said again in the same listening acts again', () => {
  const { voice, answer, commands } = setup();
  voice.start();
  answer({ partial: 'next' });
  answer({ partial: 'next next' });
  expect(commands).toEqual(['next', 'next']);
});

test('a final transcript with no partial before it acts', () => {
  const { voice, answer, commands } = setup();
  voice.start();
  answer({ result: 'go back' });
  expect(commands).toEqual(['back']);
});

test('after the app stops listening, it is asked to listen again', () => {
  const { voice, answer, starts, ops } = setup();
  voice.start();
  answer({ result: 'next' });
  expect(starts()).toHaveLength(1);
  jest.advanceTimersByTime(300);
  expect(starts()).toHaveLength(2);
  expect(starts()[1].rid).not.toBe(starts()[0].rid);
  // The listening had ended: nothing is stopped or cancelled.
  expect(ops()).toEqual(['start', 'start']);
});

test('silence is not a failure: it listens again, however often', () => {
  const { voice, answer, starts, state } = setup();
  voice.start();
  for (let i = 0; i < 6; i++) {
    answer({ result: '' });
    jest.advanceTimersByTime(300);
  }
  expect(starts()).toHaveLength(7);
  expect(state()).toMatchObject({ on: true, error: '' });
});

test('turning voice off cancels the listening, and its late answer does nothing', () => {
  const { voice, answer, commands, ops, starts } = setup();
  voice.start();
  voice.stop();
  expect(ops()).toEqual(['start', 'cancel']);
  answer({ error: 'cancelled' });
  answer({ partial: 'next' });
  jest.advanceTimersByTime(5000);
  expect(commands).toEqual([]);
  expect(starts()).toHaveLength(1);
});

test('a refused microphone turns voice off with the reason', () => {
  const { voice, answer, state } = setup();
  voice.start();
  answer({ error: 'permission-denied' });
  expect(state()).toMatchObject({ on: false, error: 'Microphone access is blocked' });
});

test('a microphone in use turns voice off with the reason', () => {
  const { voice, answer, state } = setup();
  voice.start();
  answer({ error: 'mic-busy' });
  expect(state()).toMatchObject({ on: false, error: 'Voice stopped: the microphone is in use' });
});

test('the app taking the microphone for something else turns voice off, and it is not taken back', () => {
  const { voice, answer, state, starts } = setup();
  voice.start();
  answer({ error: 'cancelled' });
  jest.advanceTimersByTime(10000);
  expect(state()).toMatchObject({ on: false, error: 'Voice stopped: the app is using the microphone' });
  expect(starts()).toHaveLength(1);
});

test('an app still listening for an earlier page is cancelled, and listening starts', () => {
  const { voice, answer, ops, state } = setup();
  voice.start();
  answer({ error: 'BUSY' });
  expect(ops()).toEqual(['start', 'cancel']);
  jest.advanceTimersByTime(300);
  expect(ops()).toEqual(['start', 'cancel', 'start']);
  expect(state()).toMatchObject({ on: true, error: '' });
});

test('an answer for another listening is ignored', () => {
  const { voice, host, commands } = setup();
  voice.start();
  host.__cupSpeech({ rid: 'someone-else', partial: 'next' });
  host.__cupSpeech(null);
  expect(commands).toEqual([]);
});

test('a step number in the app transcript jumps once, when the app gives the whole transcript', () => {
  const { voice, answer, commands } = setup();
  voice.start();
  answer({ partial: 'step' });
  answer({ partial: 'step 1' });
  expect(commands).toEqual([]);
  answer({ result: 'step 12' });
  expect(commands).toEqual(['step']);
});
