// A song's waiting changes: chord text and score, kept on the device until one
// save writes them to GitHub together.
//
// Each song has one record: { link, base, chords?, score?, count, entry, seen,
// version, saving }.
//   base     the chord and score file text the waiting changes were made on
//            ({ chords, score }, null: no file)
//   chords   the waiting chord file text (missing: unchanged)
//   score    the waiting score notation object (missing: unchanged, null: removed)
//   count    how many changes wait (shown as Save changes (N))
//   entry    { name, source } for a song that has no index entry yet
//   seen     GitHub's files as read after a refused save
//   version  goes up on every edit, so a save can tell edits made during it
// A song is read from GitHub once per page. Waiting changes are also kept on
// the device (with their base) until a save succeeds, so they survive a reload.
//
// A save never overwrites newer data: the host's write compares GitHub's files
// with the base it is given at commit time; different, it refuses and nothing
// is written. Saves run one at a time per song.
//
// The host gives:
//   read(link)                -> { chords, score }       the files on GitHub now
//   write(link, change, base) -> { status: 'saved', text: { chords, score } } | { status: 'conflict' }
//                                change: { chords?, score?, entry }; throws on any other failure
//   storage { get(link), set(link, entry), remove(link), links() }   optional
//   scope()                   -> text naming the user, repo and language; records opened
//                                in another scope are dropped from memory
//   onStorageError(error, link) called when the device copy could not be written
//                             (the changes still wait in memory, but a reload would lose them)
// Scores are copied when stored and when shown, so a panel changing its own
// copy never changes a waiting or sent score.
import { songScoreFromText } from './song-score.js'

export const SONG_CHANGED = 'This song changed on another device.'

const copy = value => (value == null ? value : JSON.parse(JSON.stringify(value)))

export function createSongChangesStore({ read, write, storage = null, onStorageError = () => {}, scope = () => '' }) {
  const records = new Map()
  // A record belongs to the scope (user, repo, language) it was opened in. After
  // a switch it is dropped from memory; the other scope's device copy stays.
  const scopeNow = () => { try { return String(scope()) } catch (_) { return '' } }
  const live = link => {
    const rec = records.get(link)
    if (rec && rec.scope !== scopeNow()) { records.delete(link); return undefined }
    return rec
  }
  const opening = new Map()

  const kept = link => { try { return storage ? storage.get(link) || null : null } catch (_) { return null } }
  const keep = rec => {
    const entry = { base: rec.base, count: rec.count, at: Date.now() }
    if (rec.chords !== undefined) entry.chords = rec.chords
    if (rec.score !== undefined) entry.score = rec.score
    if (rec.entry) entry.entry = rec.entry
    try { storage && storage.set(rec.link, entry) } catch (error) { try { onStorageError(error, rec.link) } catch (_) {} }
  }
  const unkeep = link => { try { storage && storage.remove(link) } catch (_) {} }

  const viewOf = rec => ({
    chords: rec.chords !== undefined ? rec.chords : rec.base.chords,
    notation: rec.score !== undefined ? copy(rec.score) : (rec.base.score ? songScoreFromText(rec.base.score) : null),
    count: rec.count,
  })
  const baseOf = files => ({ chords: files && files.chords != null ? files.chords : null, score: files && files.score != null ? files.score : null })
  const need = link => {
    const rec = live(link)
    if (!rec) throw new Error('Open the song first.')
    return rec
  }
  const clear = rec => {
    delete rec.chords
    delete rec.score
    rec.count = 0
    rec.entry = null
    rec.seen = null
  }

  function open(link) {
    const rec = live(link)
    if (rec) return Promise.resolve(viewOf(rec))
    if (opening.has(link)) return opening.get(link)
    const p = (async () => {
      const k = kept(link)
      const at = scopeNow()
      let r
      if (k && k.base && k.count > 0) {
        r = { link, scope: at, base: baseOf(k.base), count: k.count || 0, entry: k.entry || null, seen: null, version: 0, saving: null }
        if (k.chords !== undefined) r.chords = k.chords
        if (k.score !== undefined) r.score = copy(k.score)
      } else {
        r = { link, scope: at, base: baseOf(await read(link)), count: 0, entry: null, seen: null, version: 0, saving: null }
        if (opening.get(link) !== p) return viewOf(r)
      }
      records.set(link, r)
      return viewOf(r)
    })().finally(() => { if (opening.get(link) === p) opening.delete(link) })
    opening.set(link, p)
    return p
  }

  const shown = link => { const rec = live(link); return rec ? viewOf(rec) : null }

  function edited(rec, n, entry) {
    rec.count += n
    rec.version++
    if (!rec.entry && entry) rec.entry = entry
    keep(rec)
    return rec.count
  }
  const editChords = (link, text, n = 1, entry = null) => {
    const rec = need(link)
    rec.chords = text
    return edited(rec, n, entry)
  }
  const editScore = (link, notation, entry = null) => {
    const rec = need(link)
    rec.score = copy(notation)
    return edited(rec, 1, entry)
  }

  const count = link => {
    const rec = live(link)
    if (rec) return rec.count
    const k = kept(link)
    return k && k.base && k.count > 0 ? k.count : 0
  }

  function pending() {
    const out = new Map()
    let links = []
    try { links = storage ? storage.links() || [] : [] } catch (_) {}
    for (const link of links) {
      if (live(link)) continue
      const k = kept(link)
      if (k && k.base && k.count > 0) out.set(link, { link, count: k.count, entry: k.entry || null })
    }
    for (const rec of [...records.values()]) {
      if (rec.scope === scopeNow() && rec.count > 0) out.set(rec.link, { link: rec.link, count: rec.count, entry: rec.entry || null })
    }
    return [...out.values()]
  }

  function save(link) {
    const rec = need(link)
    if (rec.saving) return rec.saving
    if (!rec.count) return Promise.resolve({ status: 'nothing' })
    const change = { entry: rec.entry || null }
    if (rec.chords !== undefined) change.chords = rec.chords
    if (rec.score !== undefined) change.score = copy(rec.score)
    const sent = { chords: rec.chords, score: rec.score, count: rec.count, version: rec.version }
    const p = (async () => {
      const result = await write(link, change, rec.base)
      if (records.get(link) !== rec) return { status: result.status === 'conflict' ? 'conflict' : 'saved' }
      if (result.status === 'conflict') {
        rec.seen = baseOf(await read(link))
        return { status: 'conflict' }
      }
      if (!result.text) throw new Error('The save gave no file text.')
      rec.base = baseOf(result.text)
      rec.seen = null
      if (rec.version === sent.version) {
        clear(rec)
        unkeep(link)
      } else {
        if (rec.chords === sent.chords) delete rec.chords
        if (rec.score === sent.score) delete rec.score
        rec.count = Math.max(rec.count - sent.count, 0)
        if (rec.chords === undefined && rec.score === undefined) {
          rec.count = 0
          rec.entry = null
          unkeep(link)
        } else {
          if (!rec.count) rec.count = 1
          keep(rec)
        }
      }
      return { status: 'saved' }
    })().finally(() => { rec.saving = null })
    rec.saving = p
    return p
  }

  async function keepMine(link) {
    const rec = need(link)
    if (rec.saving) await rec.saving.catch(() => {})
    rec.base = rec.seen || baseOf(await read(link))
    rec.seen = null
    keep(rec)
    return save(link)
  }

  async function reloadTheirs(link) {
    const rec = need(link)
    if (rec.saving) await rec.saving.catch(() => {})
    rec.base = baseOf(await read(link)) // read again: what a refused save saw may be old by now
    clear(rec)
    rec.version++
    unkeep(link)
    return viewOf(rec)
  }

  function discard(link) {
    records.delete(link)
    opening.delete(link)
    unkeep(link)
  }

  return { open, shown, editChords, editScore, count, pending, save, keepMine, reloadTheirs, discard }
}
