// The word-spotting engine: TensorFlow.js speech-commands, taught the user's own words. The recordings are
// kept in IndexedDB on this device, and their counts in localStorage, which reads without loading anything.
import { NOISE_LABEL, missingLabels } from './fretboard-spotter.js';

const VENDOR = '/vendor/speech-commands/';
const COUNTS_KEY = 'cupitor:music:voiceCounts';
const DB_NAME = 'cupitor-voice', STORE = 'examples', KEY = 'fretboard';
const RECORD_TIMEOUT_MS = 10000;

const scripts = {};
// Adds the script once; a failed one is removed, so a later call tries again.
function addScript(src) {
  return scripts[src] || (scripts[src] = new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = src;
    tag.onload = () => resolve();
    tag.onerror = () => { tag.remove(); delete scripts[src]; reject(new Error(`could not load ${src}`)); };
    document.head.appendChild(tag);
  }));
}

// Runs `use(store)` in one transaction and resolves with its request's result once the transaction is done.
async function inStore(mode, use) {
  try {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = use(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  } catch (e) {
    throw new Error('this browser could not keep the recordings');
  }
}

export function createSpotterEngine() {
  let loading = null, base = null, transfer = null, made = 0;
  let changes = 0, trainedAt = -1, training = null;
  let counts = null;   // as last saved; read from localStorage until then
  let session = 0, listening = null;
  let tail = Promise.resolve();
  // One use of the microphone at a time, in the order asked.
  const queue = (job) => { const run = tail.then(job); tail = run.catch(() => {}); return run; };

  function savedCounts() {
    if (counts) return counts;
    try { return JSON.parse(localStorage.getItem(COUNTS_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveCounts(value) {
    counts = value;
    // Without localStorage the counts last as long as the page.
    try { localStorage.setItem(COUNTS_KEY, JSON.stringify(value)); } catch (e) { /* kept in memory */ }
  }
  // countExamples() and serializeExamples() throw when there are no examples.
  const ownCounts = () => { try { return transfer.countExamples(); } catch (e) { return {}; } };
  const examples = () => (Object.keys(ownCounts()).length ? transfer.serializeExamples() : null);
  // A transfer recognizer keeps the words it was first trained on, so changed examples need a new one,
  // which is not trained.
  function renew(stored) {
    transfer = base.createTransfer(`fretboard-${++made}`);
    if (stored) transfer.loadExamples(stored);
    trainedAt = -1;
  }

  function load() {
    return loading || (loading = (async () => {
      try {
        await addScript(VENDOR + 'tf.min.js');
        await addScript(VENDOR + 'speech-commands.min.js');
        base = window.speechCommands.create('BROWSER_FFT', undefined,
          location.origin + VENDOR + 'model/model.json', location.origin + VENDOR + 'model/metadata.json');
        await base.ensureModelLoaded();
      } catch (e) {
        throw new Error('could not load the voice files');
      }
      // Recordings that cannot be read are gone: the device counts as not taught.
      renew(await inStore('readonly', (store) => store.get(KEY)).catch(() => null));
      saveCounts(ownCounts());
    })().catch((e) => { loading = null; throw e; }));
  }

  // Loads, and asks for the microphone. The library's collectExample() never settles when the microphone is
  // refused, so the refusal has to come from here.
  async function prepare() {
    await load();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
  }

  // The library opens the microphone itself and has no way to give up a recording, which never ends on a
  // silent microphone. So the stream it opens is noted here, and closed if the recording runs out of time.
  function record(label) {
    const options = label === NOISE_LABEL ? undefined : { durationMultiplier: 2 };
    const devices = navigator.mediaDevices, open = devices.getUserMedia;
    let timer, stream = null;
    devices.getUserMedia = async (...args) => (stream = await open.apply(devices, args));
    const late = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('the recording did not finish')), RECORD_TIMEOUT_MS);
    });
    return Promise.race([transfer.collectExample(label, options), late])
      .catch((e) => {
        if (stream) stream.getTracks().forEach((track) => track.stop());
        renew(examples());
        throw e;
      })
      .finally(() => { clearTimeout(timer); devices.getUserMedia = open; });
  }

  async function collect(label) {
    await load();
    return queue(async () => {
      await record(label);
      changes++;
      const stored = examples();
      await inStore('readwrite', (store) => store.put(stored, KEY));
      saveCounts(ownCounts());
    });
  }

  function forget() {
    return queue(async () => {
      await inStore('readwrite', (store) => store.delete(KEY));
      saveCounts({});
      changes++;
      if (base) renew(null);
    });
  }

  async function train() {
    const at = changes;
    renew(examples());
    await transfer.train({ epochs: 40, windowHopRatio: 0.25 });
    trainedAt = at;
  }

  async function ready() {
    await load();
    if (missingLabels(ownCounts()).length) throw new Error('teach your words again');
    if (training) await training;
    if (trainedAt !== changes) {
      // In the queue, so a recording still running is in the examples it trains on.
      training = queue(train).finally(() => { training = null; });
      await training;
    }
  }

  async function halt() {
    const active = listening;
    listening = null;
    if (active) await active.stopListening().catch(() => {});
  }

  // Calls onWindow(label, score) for every listening window: what it sounds most like, and how sure.
  function listen(onWindow) {
    const mine = ++session;
    return queue(async () => {
      if (mine !== session) return;
      // A recording that ended after ready() is trained on first: a model does not know labels added since.
      if (trainedAt !== changes) await train();
      const active = transfer, labels = active.wordLabels();
      await active.listen(async ({ scores }) => {
        let best = 0;
        for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
        if (mine === session) onWindow(labels[best], scores[best]);
      }, { probabilityThreshold: 0, overlapFactor: 0.75, invokeCallbackOnNoiseAndUnknown: true });
      listening = active;
    });
  }

  function stop() {
    session++;
    return queue(halt);
  }

  // The recordings as one file's bytes, or null when there are none.
  async function saved() {
    await load();
    return queue(() => examples());
  }

  return {
    load, prepare, collect, forget, ready, listen, stop, saved,
    counts: () => (transfer ? ownCounts() : savedCounts()),
    taught: () => !!transfer && !missingLabels(ownCounts()).length,
    wasTaught: () => !missingLabels(savedCounts()).length,
  };
}
