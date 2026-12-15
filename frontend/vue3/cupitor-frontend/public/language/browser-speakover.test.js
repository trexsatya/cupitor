import { createBrowserSpeakOverRecorder } from './browser-speakover';

function fakeEnv() {
  const track = { stop: jest.fn() };
  const getUserMedia = jest.fn(() => Promise.resolve({ getTracks: () => [track] }));
  class MediaRecorder {
    constructor() { this.mimeType = 'audio/webm'; }
    addEventListener() {}
    start() {}
    stop() {}
    static isTypeSupported() { return true; }
  }
  return { getUserMedia, env: {
    navigator: { mediaDevices: { getUserMedia } },
    MediaRecorder,
    indexedDB: {},
  } };
}

describe('browser speak-over recorder constraints', () => {
  it('keeps speech processing by default', async () => {
    const { env, getUserMedia } = fakeEnv();
    await createBrowserSpeakOverRecorder(env).start('t1');
    expect(getUserMedia).toHaveBeenCalledWith({ audio: {
      echoCancellation: true, noiseSuppression: true,
    } });
  });

  it('turns speech processing off for music', async () => {
    const { env, getUserMedia } = fakeEnv();
    await createBrowserSpeakOverRecorder(env).start('t1', { music: true });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    } });
  });
});
