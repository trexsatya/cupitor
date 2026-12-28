// The native app's speech recognition, in the shape of the browser's SpeechRecognition class, so the
// fretboard voice control can listen through either. No DOM beyond the two globals the app's channel uses.
//
// The app listens to one stretch of speech per 'start' and answers on host.__cupSpeech({rid, ...}):
// `partial` is the transcript so far, `result` the whole transcript when it stops listening ('' when it
// heard nothing), `error` why it could not listen. 'stop' ends the listening with what was heard, 'cancel'
// without; both are answered on the start's rid.

const LOCALE = 'en';
const ERRORS = {
  'permission-denied': 'not-allowed',
  'speech-unavailable': 'service-not-allowed',
  'mic-busy': 'the microphone is in use',
};

// True when `host` (the window) has the app's speech channel.
export const hasAppSpeech = (host) => !!(host && host.SpeechBridge && typeof host.SpeechBridge.postMessage === 'function');

// A class to give createVoiceControl as its Recognition. One session listens at a time: the app has one.
export function createAppRecognition(host) {
  let count = 0, current = null;
  const post = (op, rid) => host.SpeechBridge.postMessage(JSON.stringify({ op, rid, locale: op === 'start' ? LOCALE : undefined }));
  const event = (transcript, isFinal) => {
    const result = [{ transcript, confidence: isFinal ? 1 : 0 }];
    result.isFinal = isFinal;
    return { resultIndex: 0, results: [result] };
  };
  const call = (session, name, value) => { if (typeof session[name] === 'function') session[name](value); };

  host.__cupSpeech = (reply) => {
    const session = current;
    if (!reply || !session || reply.rid !== session.rid) return;
    if (reply.partial != null && reply.result == null && !reply.error) {
      call(session, 'onresult', event(String(reply.partial), false));
      return;
    }
    current = null;
    if (reply.error === 'BUSY') {
      // The app is still listening for an earlier page; that is ended, and the next session can start.
      post('cancel', `${session.rid}c`);
      call(session, 'onerror', { error: 'no-speech' });
    } else if (reply.error) {
      // A cancel this page asked for never reaches here: the app gave the microphone to something else.
      call(session, 'onerror', { error: /cancel/i.test(reply.error) ? 'the app is using the microphone' : ERRORS[reply.error] || reply.error });
    } else if (String(reply.result || '').trim()) {
      call(session, 'onresult', event(String(reply.result), true));
    } else {
      call(session, 'onerror', { error: 'no-speech' });
    }
    call(session, 'onend');
  };

  return class AppRecognition {
    start() {
      // A session still listening is the app's only one; it gives way without a word to its owner.
      if (current) post('cancel', `${current.rid}c`);
      this.rid = `fb${++count}_${Date.now().toString(36)}`;
      current = this;
      post('start', this.rid);
    }
    // Ends the listening; the app then answers with what it heard.
    stop() {
      if (current === this) post('stop', `${this.rid}s`);
    }
    // Ends the listening and drops what it heard: no more events reach this session.
    abort() {
      if (current !== this) return;
      current = null;
      post('cancel', `${this.rid}c`);
    }
  };
}
