// A song's score: read once per song, written when the score changes and,
// for timing changes, 5 seconds after the last one. The file work is done by
// the host (`read(link)` gives the score or null, `write(link, notation)`
// resolves true when it was saved); this keeps the cache and the timing.
export const SONG_SCORE_DELAY_MS = 5000

// The score file as JSON text, and back. A file that is not a score is null.
export function songScoreToText(notation) {
  return JSON.stringify({ source: notation.source || null, xml: notation.xml, timing: notation.timing || null }, null, 1) + '\n'
}
export function songScoreFromText(text) {
  let data
  try { data = JSON.parse(text) } catch (_) { return null }
  if (!data || typeof data !== 'object' || typeof data.xml !== 'string' || !data.xml) return null
  return { source: data.source || null, xml: data.xml, timing: data.timing || null }
}

export function createSongScoreStore({ read, write, onStatus = () => {}, delay = SONG_SCORE_DELAY_MS, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const cache = new Map() // link -> Promise<notation|null>
  let pending = null, timer = null, writing = Promise.resolve()
  const say = (kind, text) => { try { onStatus(kind, text) } catch (_) {} }
  const cancel = () => { if (timer != null) clearTimer(timer); timer = null }
  function load(link) {
    if (!cache.has(link)) cache.set(link, Promise.resolve().then(() => read(link)).catch(error => { cache.delete(link); throw error }))
    return cache.get(link)
  }
  function save(link, notation) {
    // One write at a time, in the order asked.
    writing = writing.then(async () => {
      try {
        if (await write(link, notation)) say('saved', 'Saved score')
        else say('error', "Couldn't save the score. Try again.")
      } catch (error) { say('error', "Couldn't save the score. " + ((error && error.message) || 'Try again.')) }
    })
    return writing
  }
  // A new or changed score: kept and written now.
  function replace(link, notation) {
    cancel(); pending = null
    cache.set(link, Promise.resolve(notation))
    return save(link, notation)
  }
  // A timing change: written 5 s after the last one.
  function queueTiming(link, notation) {
    if (pending && pending.link !== link) flush()
    pending = { link, notation }
    cache.set(link, Promise.resolve(notation))
    cancel()
    timer = setTimer(flush, delay)
  }
  function flush() {
    cancel()
    if (!pending) return writing
    const { link, notation } = pending
    pending = null
    return save(link, notation)
  }
  return { load, replace, queueTiming, flush, hasPending: () => !!pending, forget: link => cache.delete(link) }
}
