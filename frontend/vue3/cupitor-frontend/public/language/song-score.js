// A song's score: read once per song, written when the score changes and,
// for timing changes, 5 seconds after the last one.
//
// A save never overwrites newer data. For each song the store keeps `base`,
// the exact file text its state was built from (null: there was no file).
// The host's write compares the file on GitHub with `base` at commit time:
// equal, it writes; different, it refuses and the store reloads the song.
// Pending timing changes are also kept on the device (with their base) until
// a save succeeds, so a closed page does not lose them.
//
// The host gives:
//   read(link)                  -> { text|null }            the file now on GitHub
//   write(link, notation, base) -> { status: 'saved'|'same'|'conflict', text }
//   storage { get(link), set(link, entry), remove(link) }   optional
export const SONG_SCORE_DELAY_MS = 5000
export const SONG_SCORE_CHANGED = "This song's score was changed on another device. It has been reloaded; redo your last change."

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

export function createSongScoreStore({ read, write, storage = null, onStatus = () => {}, delay = SONG_SCORE_DELAY_MS, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const songs = new Map() // link -> Promise<{ notation, base }>
  const bases = new Map() // link -> base text (null: no file)
  let pending = null, timer = null, writing = Promise.resolve()
  const say = (kind, text, notation, link) => { try { onStatus(kind, text, notation, link) } catch (_) {} }
  const cancel = () => { if (timer != null) clearTimer(timer); timer = null }
  const keep = (link, notation) => { try { storage && storage.set(link, { notation, base: bases.has(link) ? bases.get(link) : null, at: Date.now() }) } catch (_) {} }
  const drop = link => { try { storage && storage.remove(link) } catch (_) {} }

  async function fetchState(link) {
    const { text } = await read(link)
    const base = text == null ? null : text
    bases.set(link, base)
    return { notation: base == null ? null : songScoreFromText(base), base }
  }
  // The song as it is on GitHub, plus any change kept on this device that is
  // still based on it. A kept change on an older file is dropped, with a notice.
  function load(link) {
    if (!songs.has(link)) {
      songs.set(link, (async () => {
        const state = await fetchState(link)
        const kept = storage && storage.get(link)
        if (kept && kept.notation) {
          if ((kept.base == null ? null : kept.base) === state.base) {
            // Show the kept change at once; the save runs behind it.
            const notation = kept.notation
            songs.set(link, Promise.resolve({ notation, base: state.base }))
            save(link, notation, 'restored')
            return { notation, base: state.base }
          }
          drop(link)
          say('conflict', SONG_SCORE_CHANGED, state.notation, link)
        }
        return state
      })().catch(error => { songs.delete(link); throw error }))
    }
    return songs.get(link).then(s => s.notation)
  }
  function save(link, notation, why) {
    writing = writing.then(async () => {
      try {
        const r = await write(link, notation, bases.has(link) ? bases.get(link) : null)
        if (r.status === 'conflict') {
          drop(link)
          songs.delete(link)
          const fresh = await fetchState(link)
          songs.set(link, Promise.resolve(fresh))
          say('conflict', SONG_SCORE_CHANGED, fresh.notation, link)
        } else {
          bases.set(link, r.text)
          drop(link)
          say(why === 'restored' ? 'restored' : 'saved', why === 'restored' ? 'Saved your earlier score changes' : 'Saved score', undefined, link)
        }
      } catch (error) { say('error', "Couldn't save the score. " + ((error && error.message) || 'Try again.'), undefined, link) }
    })
    return writing
  }
  // A new or changed score: kept and written now.
  function replace(link, notation) {
    cancel(); pending = null
    songs.set(link, Promise.resolve({ notation, base: bases.get(link) }))
    keep(link, notation)
    return save(link, notation)
  }
  // A timing change: written 5 s after the last one, and kept on the device meanwhile.
  function queueTiming(link, notation) {
    if (pending && pending.link !== link) flush()
    pending = { link, notation }
    songs.set(link, Promise.resolve({ notation, base: bases.get(link) }))
    keep(link, notation)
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
  return { load, replace, queueTiming, flush, hasPending: () => !!pending, forget: link => { songs.delete(link); bases.delete(link) }, baseOf: link => bases.get(link) }
}
