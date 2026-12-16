import { spotifyEpisode } from './spotify-clips.js';
import { isLocalSongLink } from './local-song.js';
import { orderedRecordingEntries } from './recordings-order.js'

// Pure recording-collection helpers: the playlist merge across devices,
// virtual-playlist resolution, item-count rollups, manual-entry id minting,
// and media-URL classification. All take their collection by argument so
// the module doesn't reach into window._recordings.
//
// Storage shape (`coll`):
//   {
//     [playlistName]: {
//       // virtual playlist
//       virtual?: true, members?: [<name>, ...],
//       // real playlist
//       items?: { [searchText]: { [word]: [item, ...] } },
//       createdAt: number, updatedAt: number,
//     }
//   }

export function isVirtual(coll, name) {
  const r = coll && coll[name]
  return !!(r && r.virtual)
}

// Manual items carry their own (Cupitor-minted) media instead of pointing
// at a YouTube clip. The .manual flag is set when the user adds one via
// the manual-entry editor.
export function isManualItem(it) { return !!(it && it.manual) }

// The stored manual card that an edit is for, in one playlist's items.
// Stored data can hold two cards with one id, so the card object the edit
// started from is the one to change. When that object is no longer stored (a
// sync replaced the playlist while the card was open), its id decides, but
// only when exactly one card carries it. Otherwise null.
export function findStoredManualCard(items, card) {
  if (!card) return null
  const sameId = []
  for (const words of Object.values(items || {})) {
    for (const arr of Object.values(words || {})) {
      if (!Array.isArray(arr)) continue
      for (const it of arr) {
        if (!isManualItem(it)) continue
        if (it === card) return it
        if (it.id === card.id) sameId.push(it)
      }
    }
  }
  return sameId.length === 1 ? sameId[0] : null
}

// Stable id for a manual entry — identity used for resume reconstitution
// (must survive playlist reorder / sync merge). Prefixed `mc-` to keep it
// distinct from YouTube videoIds (which are 11 chars, no dashes).
export function newManualId(rand = Math.random) {
  return 'mc-' + rand().toString(36).slice(2, 9) + rand().toString(36).slice(2, 5)
}

function holdsManualId(items, id) {
  return Object.values(items || {}).some(words => Object.values(words || {})
    .some(arr => Array.isArray(arr) && arr.some(it => isManualItem(it) && it.id === id)))
}

// The copy of `item` to put into a playlist whose items are `items`. Nothing
// nested is shared with the original. A card's id names one card in its
// playlist (Practice, caption capture and resume find cards by it), so a card
// whose id the playlist already holds gets a new one. A clip stays the same
// line of the same video.
export function copyForPlaylist(items, item, newId = newManualId) {
  const copy = JSON.parse(JSON.stringify(item))
  if (isManualItem(copy) && holdsManualId(items, copy.id)) copy.id = newId()
  return copy
}

// The identity of each item in one (searchText, word) list, in list order:
// (id, lineIndex), with #2, #3… on later items that repeat it. A clip
// duplicated in place is the same line twice, and the number keeps the two
// apart wherever lists are matched up. Empty slots get null.
export function bucketItemKeys(arr) {
  const counts = new Map()
  return (arr || []).map(it => {
    if (!it) return null
    const base = `${it.id}|${it.lineIndex}`
    const n = (counts.get(base) || 0) + 1
    counts.set(base, n)
    return n > 1 ? `${base}#${n}` : base
  })
}

// Parse a media URL into a discriminator + an extractable id where one
// applies. Returns null for blank input; otherwise one of:
//   { kind: 'youtube', id: '<videoId>', url }
//   { kind: 'audio',   url }    (Cupitor-saved audio recording, file://)
//   { kind: 'local',   link, url } (a local song, 'local:<stem>'; only when
//                                   the caller says local songs exist)
//   { kind: 'link',    url }    (anything else — opens in a new tab)
// `localSongs` is the subject's answer: only the music subject has local songs.
// Without it a `local:` link is a plain link.
export function parseMediaUrl(raw, { localSongs = false } = {}) {
  const url = String(raw == null ? '' : raw).trim()
  if (!url) return null
  if (url.startsWith('file://')) return { kind: 'audio', url }
  if (localSongs && isLocalSongLink(url)) return { kind: 'local', link: url, url }
  const spotify = spotifyEpisode(url)
  if (spotify) return { kind: 'spotify', id: spotify.id, url }
  const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:[^&]*&)*v=|embed\/|shorts\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/)
  if (yt && yt[1]) return { kind: 'youtube', id: yt[1], url }
  return { kind: 'link', url }
}

// Where a YouTube link asks the video to start, in whole seconds; 0 when it
// names no start. Reads `t` (95, 95s, 1m35s, 1h2m3s) and `start` (seconds), in
// the query or after the #. Anything unreadable is 0 — the start of the video
// is always a fair place to land.
export function youtubeStartSeconds(raw) {
  const url = String(raw == null ? '' : raw)
  const m = url.match(/[?&#](?:t|start)=([0-9hms]+)/i)
  if (!m) return 0
  const v = m[1].toLowerCase()
  if (/^\d+s?$/.test(v)) return parseInt(v, 10)
  const hms = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/)
  if (!hms || !(hms[1] || hms[2] || hms[3])) return 0
  return (parseInt(hms[1] || 0, 10) * 3600) + (parseInt(hms[2] || 0, 10) * 60) + parseInt(hms[3] || 0, 10)
}

// Members of a virtual playlist, filtered to existing non-virtual entries
// (so a deleted / renamed member silently drops out — and nested virtual
// playlists are forbidden by collapsing them away).
export function virtualMembers(coll, name) {
  const r = coll && coll[name]
  if (!r || !r.virtual || !Array.isArray(r.members)) return []
  return r.members.filter(m => coll[m] && !coll[m].virtual)
}

// Resolve a virtual playlist's items to a single items-map (the same
// { [searchText]: { [word]: [items] } } shape as a real playlist). Item
// objects are shallow copies with ranks local to the combined list. Order
// follows the members list, then each member's own order, unioned by
// bucketItemKeys within each (searchText, word): an item two members share
// shows once, and an item one member repeats shows as often as it repeats.
export function resolveVirtualItems(coll, name) {
  const out = {}
  const seenByBucket = new Map()
  let rank = 0
  virtualMembers(coll, name).forEach(m => {
    const items = (coll[m] && coll[m].items) || {}
    const keysByBucket = new Map()
    orderedRecordingEntries(items).forEach(({ st, w, idx, item: it }) => {
      if (!it) return
      if (!out[st]) out[st] = {}
      if (!out[st][w]) out[st][w] = []
      const bucket = JSON.stringify([st, w])
      if (!seenByBucket.has(bucket)) seenByBucket.set(bucket, new Set())
      if (!keysByBucket.has(bucket)) keysByBucket.set(bucket, bucketItemKeys(items[st][w]))
      const seen = seenByBucket.get(bucket)
      const identity = keysByBucket.get(bucket)[idx]
      if (seen.has(identity)) return
      seen.add(identity)
      out[st][w].push({ ...it, playlistOrder: rank++ })
    })
  })
  return out
}

// Items-map for any playlist by name — resolves virtual ones to a fresh
// union. Returns {} when the name is missing.
export function itemsForRecording(coll, name) {
  if (isVirtual(coll, name)) return resolveVirtualItems(coll, name)
  return (coll && coll[name] && coll[name].items) || {}
}

// Total recordable items across all (searchText, word) buckets.
// Where an item sits in a playlist as the Recorded Searches dialog numbers it:
// every row, top to bottom, respecting explicit insertion ranks or the legacy
// bucket order, disabled rows included. { pos (1-based), total }, or null when
// the item is not there.
export function rowPositionIn(items, st, w, idx) {
  const entries = orderedRecordingEntries(items)
  const at = entries.findIndex(e => e.st === st && e.w === w && e.idx === idx)
  return at < 0 ? null : { pos: at + 1, total: entries.length }
}

export function recordingItemCountIn(items) {
  return Object.values(items || {}).reduce(
    (sum, words) => sum + Object.values(words).reduce((s2, arr) => s2 + arr.length, 0),
    0
  )
}

export function recordingItemCountByName(coll, name) {
  return recordingItemCountIn(itemsForRecording(coll, name))
}

// Two-sided merge of recording collections: returns a fresh object that
// unions both sides without mutating either. `nowFn` (optional) supplies
// timestamps for entries missing createdAt/updatedAt — defaults to
// Date.now so tests can pin time.
//
// Per-playlist rules:
//   * Side that has the entry wins outright if the other side doesn't.
//   * Virtual playlists: if EITHER side is virtual, the newer side's
//     shape wins. When both are virtual, members are unioned (newer side
//     first); when only the newer side is virtual, it wins as-is and the
//     older non-virtual side is discarded.
//   * Real playlists: items are unioned by bucketItemKeys per
//     (searchText, word). The newer side's order leads; the older side
//     fills in items the newer doesn't have.
export function mergeRecordingCollections(localColl, remoteColl, nowFn = Date.now) {
  const out = {}
  const allNames = new Set([...Object.keys(localColl || {}), ...Object.keys(remoteColl || {})])
  allNames.forEach(name => {
    const a = (localColl && localColl[name]) || null
    const b = (remoteColl && remoteColl[name]) || null
    if (!a) { out[name] = b; return }
    if (!b) { out[name] = a; return }
    if (a.virtual || b.virtual) {
      const aNewerV = (a.updatedAt || 0) >= (b.updatedAt || 0)
      const newer = aNewerV ? a : b
      const older = aNewerV ? b : a
      if (newer.virtual) {
        const members = []
        const seen = new Set()
        ;[].concat(newer.members || [], older.virtual ? (older.members || []) : []).forEach(m => {
          if (m && !seen.has(m)) { seen.add(m); members.push(m) }
        })
        // Both sides' other fields (folder, shared, ...) come along, the
        // newer side winning, as for other playlists. A non-virtual older
        // side adds nothing: its items don't belong on a virtual playlist.
        out[name] = {
          ...(older.virtual ? older : {}),
          ...newer,
          virtual: true,
          members,
          createdAt: Math.min(a.createdAt || nowFn(), b.createdAt || nowFn()),
          updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0),
        }
      } else {
        out[name] = newer
      }
      return
    }
    const mergedItems = {}
    const stKeys = new Set([...Object.keys(a.items || {}), ...Object.keys(b.items || {})])
    const aNewer = (a.updatedAt || 0) >= (b.updatedAt || 0)
    const first = aNewer ? a : b
    const second = aNewer ? b : a
    stKeys.forEach(st => {
      mergedItems[st] = {}
      const fByW = (first.items && first.items[st]) || {}
      const sByW = (second.items && second.items[st]) || {}
      const wKeys = new Set([...Object.keys(fByW), ...Object.keys(sByW)])
      wKeys.forEach(w => {
        const seen = new Set()
        const dest = []
        const push = (arr) => {
          const keys = bucketItemKeys(arr)
          ;(arr || []).forEach((it, i) => {
            if (!it || seen.has(keys[i])) return
            seen.add(keys[i])
            dest.push(it)
          })
        }
        push(fByW[w])
        push(sByW[w])
        mergedItems[st][w] = dest
      })
    })
    // Everything the playlist carries besides its items — the background music
    // it plays under, the reminder it is wired to — comes along, with the newer
    // side's answer winning where both have one. Rebuilt as a bare literal, a
    // playlist lost every one of those the first time the two sides were merged,
    // which for a setting made on this device is the next page load.
    out[name] = {
      ...second,
      ...first,
      items: mergedItems,
      createdAt: Math.min(a.createdAt || nowFn(), b.createdAt || nowFn()),
      updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0),
    }
  })
  return out
}

// Like mergeRecordingCollections, but the LOCAL playlist set is authoritative:
// only playlists present locally survive (so a playlist deleted locally is
// dropped on the next sync), while playlists present on BOTH sides still union
// their items — preserving captures made on another device inside surviving
// playlists. Implemented by restricting the remote side to names that exist
// locally, then delegating to the union merge above.
export function mergeRecordingsLocalAuthoritative(localColl, remoteColl, nowFn = Date.now) {
  const local = localColl || {}
  const remote = remoteColl || {}
  const remoteSubset = {}
  Object.keys(local).forEach(name => {
    if (remote[name]) remoteSubset[name] = remote[name]
  })
  return mergeRecordingCollections(local, remoteSubset, nowFn)
}

// Two kinds of playlist live in the collection for the session only and are
// never saved or synced: `external` ones (the native app's book playlists,
// re-sent on every load) and `readOnly` ones (the other user's playlists,
// read from their repo on every load).
const _hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

// True when `name` is one of the other user's playlists.
export function isReadOnlyPlaylist(coll, name) {
  if (!coll || name == null || !_hasOwn(coll, name)) return false
  const p = coll[name]
  return !!(p && p.readOnly)
}

// The user's own playlists: what is written to localStorage and pushed to
// recordings.json.
export function persistableRecordings(all) {
  const coll = all || {}
  const out = {}
  Object.keys(coll).forEach(n => { const p = coll[n]; if (p && !p.external && !p.readOnly) out[n] = p })
  return out
}

// The collection minus the other user's playlists, everything else as it is.
export function withoutReadOnlyPlaylists(all) {
  const coll = all || {}
  const out = {}
  Object.keys(coll).forEach(n => { const p = coll[n]; if (!(p && p.readOnly)) out[n] = p })
  return out
}

// `persistable` (own playlists, e.g. a merge result) with the session-only
// playlists of `current` put back. An app playlist replaces an own one of the
// same name, as it always has; an own playlist hides the other user's one of
// the same name.
export function withSessionPlaylists(persistable, current) {
  const own = persistable || {}
  const cur = current || {}
  const readOnly = {}
  const externals = {}
  Object.keys(cur).forEach(n => {
    const p = cur[n]
    if (p && p.external) externals[n] = p
    else if (p && p.readOnly && !_hasOwn(own, n)) readOnly[n] = p
  })
  return Object.assign({}, own, readOnly, externals)
}

// The other user's playlists arrive straight from their file. In place, on
// the read-only entries of `coll` only: items rebuilt to the
// { searchText: { word: [item] } } shape (anything else dropped) so counting
// and listing cannot throw; device-only and app-only fields removed; a
// virtual playlist keeps only members that are theirs too, so it never
// resolves to the user's own playlist of the same name.
const _isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v)
export function tidyReadOnlyPlaylists(coll) {
  if (!coll) return coll
  Object.keys(coll).forEach(n => {
    const p = coll[n]
    if (!p || !p.readOnly) return
    delete p.notifKey
    delete p.extId
    delete p.external
    if (p.virtual) {
      const members = Array.isArray(p.members) ? p.members : []
      p.members = members.filter(m => typeof m === 'string' && isReadOnlyPlaylist(coll, m) && !coll[m].virtual)
      delete p.items
      return
    }
    const items = {}
    if (_isPlainObject(p.items)) {
      Object.keys(p.items).forEach(st => {
        const byWord = p.items[st]
        if (!_isPlainObject(byWord)) return
        const out = {}
        Object.keys(byWord).forEach(w => {
          if (Array.isArray(byWord[w])) out[w] = byWord[w].filter(it => _isPlainObject(it))
        })
        if (Object.keys(out).length) items[st] = out
      })
    }
    p.items = items
  })
  return coll
}

// Convert a native PlaylistBridge payload
//   { version, active_id, playlists: [{ id, name, created_at,
//       cards: [{ id, text, book_key, book_title, chapter_idx, chapter_title,
//                 position, created_at }] }] }
// into recordings entries of external manual cards. Each card's `text` becomes
// the card front (source); the book/chapter metadata rides along so the UI can
// offer an "Open in EPUB" button. Everything is tagged `external: true` so the
// app keeps it out of localStorage persistence and GitHub sync — the native
// side owns it and re-supplies it on every load. Returns
//   { recordings: { name: { external, extId, items:{Manual:{Card:[…]}}, … } }, activeName }
export function bridgePlaylistsToRecordings(payload, nowFn = Date.now) {
  const out = {}
  let activeName = null
  const playlists = (payload && Array.isArray(payload.playlists)) ? payload.playlists : []
  playlists.forEach(pl => {
    if (!pl) return
    const name = (String(pl.name || pl.id || 'Playlist').trim()) || 'Playlist'
    const cards = Array.isArray(pl.cards) ? pl.cards : []
    const arr = cards.filter(Boolean).map(c => {
      const it = {
        manual: true,
        external: true,
        id: (c.id != null) ? String(c.id) : `${pl.id}:${c.position != null ? c.position : ''}`,
        source: (c.text != null) ? String(c.text) : '',
        target: '',
        enabled: true,
        createdAt: c.created_at || nowFn(),
      }
      // Book/chapter metadata for the EPUB deep-link. Only attach when present
      // (chapter_idx may legitimately be 0, so test against null explicitly).
      if (c.book_key != null) it.book_key = c.book_key
      if (c.book_title != null) it.book_title = c.book_title
      if (c.chapter_idx != null) it.chapter_idx = c.chapter_idx
      if (c.chapter_title != null) it.chapter_title = c.chapter_title
      if (c.position != null) it.position = c.position
      return it
    })
    out[name] = {
      external: true,
      extId: pl.id,
      items: { Manual: { Card: arr } },
      createdAt: pl.created_at || nowFn(),
      updatedAt: nowFn(),
    }
    if (payload && payload.active_id != null && pl.id === payload.active_id) activeName = name
  })
  return { recordings: out, activeName }
}
