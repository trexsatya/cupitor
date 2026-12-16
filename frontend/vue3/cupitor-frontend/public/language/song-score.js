// A song's score: read once per song, written when the score changes and,
// for timing changes, 5 seconds after the last one.
//
// A save never overwrites newer data. Each song has one record:
//   { base, notation, dirty, gen, inflight }
// `base` is the exact file text the record was built from (null: no file).
// The host's write compares the file on GitHub with the base it is given, at
// commit time: equal, it writes; different, it refuses.
// `gen` goes up by one each time the song is reloaded because GitHub had a
// newer file. Every edit names its song and the gen it was made on; an edit
// on another gen is ignored. So when a save is refused, every edit made on
// the refused state (queued, in flight or still to come from a panel showing
// it) is dropped, and only the reloaded state can be changed.
// Saves run one at a time per song. Changes not saved yet are also kept on
// the device (with their base) until a save succeeds.
//
// The host gives:
//   read(link)                  -> { text|null }            the file now on GitHub
//   write(link, notation, base) -> { status: 'saved'|'same'|'conflict', text }
//   storage { get(link), set(link, entry), remove(link) }   optional
//   onStatus({ kind, text, link, gen, notation? })          kind: saved|restored|error|conflict
// discard(link) forgets a song for good (it was deleted): its timer, queued
// and in-flight saves, record and device copy all go; it resolves after the
// save in flight has finished.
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
  const songs = new Map() // link -> record
  const copy = n => n == null ? null : JSON.parse(JSON.stringify(n))
  const say = (kind, text, rec, notation) => {
    const status = { kind, text, link: rec.link, gen: rec.gen }
    if (notation !== undefined) status.notation = notation
    try { onStatus(status) } catch (_) {}
  }
  // The device store may be full or missing; saving goes on without it.
  const keep = rec => { try { storage && storage.set(rec.link, { notation: rec.notation, base: rec.base, at: Date.now() }) } catch (_) {} }
  const unkeep = rec => { try { storage && storage.remove(rec.link) } catch (_) {} }
  const keptOf = link => { try { return storage ? storage.get(link) : null } catch (_) { return null } }
  const stopTimer = rec => { if (rec.timer != null) clearTimer(rec.timer); rec.timer = null }

  function record(link) {
    if (!songs.has(link)) songs.set(link, { link, base: null, notation: null, dirty: false, gen: 0, inflight: false, ready: false, loading: null, timer: null, chain: Promise.resolve() })
    return songs.get(link)
  }
  // Reads the song from GitHub into its record. A change kept on this device
  // that is based on that file is restored and saved; one based on an older
  // file is dropped, the gen goes up and the song gets the notice.
  function ensure(rec) {
    if (rec.ready) return Promise.resolve()
    if (!rec.loading) {
      const loading = rec.loading = (async () => {
        const { text } = await read(rec.link)
        rec.base = text == null ? null : text
        rec.notation = rec.base == null ? null : songScoreFromText(rec.base)
        rec.dirty = false
        rec.ready = true
        rec.loading = null
        if (rec.gone) return
        const kept = keptOf(rec.link)
        if (!kept || !kept.notation) return
        if ((kept.base == null ? null : kept.base) === rec.base) {
          rec.notation = copy(kept.notation)
          rec.dirty = true
          save(rec, 'restored')
        } else {
          unkeep(rec)
          rec.gen += 1
          say('conflict', SONG_SCORE_CHANGED, rec, copy(rec.notation))
        }
      })()
      loading.catch(() => { if (rec.loading === loading) rec.loading = null })
    }
    return rec.loading
  }
  // The song's score and the gen that edits to it must name.
  async function open(link) {
    const rec = record(link)
    for (;;) {
      await ensure(rec)
      if (rec.ready) return { notation: copy(rec.notation), gen: rec.gen }
    }
  }

  // One save of the record as it is when the save starts. Saves of a song run
  // one after another; a save asked for on an older gen is dropped.
  function save(rec, why) {
    const asked = rec.gen
    const run = rec.chain.then(async () => {
      if (rec.gone || asked !== rec.gen || !rec.ready || !rec.dirty) return
      const snap = { notation: rec.notation, base: rec.base, gen: rec.gen }
      rec.inflight = true
      let result
      try { result = await write(rec.link, snap.notation, snap.base) } catch (error) {
        rec.inflight = false
        if (snap.gen === rec.gen) say('error', "Couldn't save the score. " + ((error && error.message) || 'Try again.'), rec)
        return
      }
      rec.inflight = false
      if (snap.gen !== rec.gen) return
      if (result.status === 'conflict') {
        // Every edit made on the refused state goes: the timer, the queued
        // saves (older gen), the kept entry and the edits still in memory.
        rec.gen += 1
        rec.dirty = false
        stopTimer(rec)
        unkeep(rec)
        rec.ready = false
        rec.loading = null
        try {
          await ensure(rec)
          say('conflict', SONG_SCORE_CHANGED, rec, copy(rec.notation))
        } catch (_) { say('error', "Couldn't load this song's score.", rec) }
        return
      }
      rec.base = result.text == null ? null : result.text
      if (rec.notation === snap.notation) {
        rec.dirty = false
        unkeep(rec)
        say(why === 'restored' ? 'restored' : 'saved', why === 'restored' ? 'Saved your earlier score changes' : 'Saved score', rec)
      } else {
        // Edits came in during the write: they are kept on the new base and saved next.
        keep(rec)
        if (rec.timer == null) later(rec)
      }
    })
    rec.chain = run.catch(() => {})
    return run
  }
  function later(rec) {
    stopTimer(rec)
    rec.timer = setTimer(() => { rec.timer = null; save(rec) }, delay)
  }
  function edit(link, notation, gen) {
    const rec = songs.get(link)
    if (!rec || !rec.ready || gen !== rec.gen) return null
    rec.notation = copy(notation)
    rec.dirty = true
    keep(rec)
    return rec
  }
  // A new or changed score: kept and written now.
  function replace(link, notation, gen) {
    const rec = edit(link, notation, gen)
    if (!rec) return Promise.resolve()
    stopTimer(rec)
    return save(rec)
  }
  // A timing change: written 5 s after the last change to that song, and kept
  // on the device meanwhile.
  function queueTiming(link, notation, gen) {
    const rec = edit(link, notation, gen)
    if (rec) later(rec)
  }
  // Every song's waiting change is written now, each to its own file.
  function flush() {
    const runs = []
    for (const rec of songs.values()) {
      if (rec.timer != null) { stopTimer(rec); runs.push(save(rec)) }
      runs.push(rec.chain)
    }
    return Promise.all(runs).then(() => {})
  }
  // The song is gone: nothing of it is written or kept, now or later.
  async function discard(link) {
    const rec = songs.get(link)
    // The device copy goes first: opening the song while a save is in flight must not restore it.
    try { storage && storage.remove(link) } catch (_) {}
    if (rec) {
      rec.gone = true
      stopTimer(rec)
      rec.gen += 1
      rec.dirty = false
      songs.delete(link)
      await rec.chain
    }
    try { storage && storage.remove(link) } catch (_) {}
  }
  return { open, discard, load: link => open(link).then(s => s.notation), replace, queueTiming, flush }
}
