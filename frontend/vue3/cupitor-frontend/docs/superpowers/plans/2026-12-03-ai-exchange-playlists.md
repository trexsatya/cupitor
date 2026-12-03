# AI Exchange — Core, Review Dialog and Playlists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Learners can copy a playlist out for an AI, paste the AI's reply back, review what would be added, changed and removed, and apply only what they tick — which also gives bulk flashcard import.

**Architecture:** A pure core (`ai-exchange.js`) finds the exchange JSON in pasted chat text, checks the envelope and builds a review by comparing ids against current content and an optional on-device snapshot. A pure playlist adapter (`ai-exchange-playlist.js`) exports, validates and applies playlist items through injected app functions. A DOM module (`ai-exchange-dialog.js`) shows one native `<dialog>` for any adapter. `language.js` only wires app state into the adapter and adds the entry buttons.

**Tech Stack:** Plain ES modules, jQuery only where `language.js` already uses it, Jest (jsdom, babel) for unit tests, Playwright for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-03-ai-exchange-design.md` (this plan covers delivery step 1: core + review dialog + playlists; vocabulary, hints and word maps get their own plans).

## Global Constraints

- Envelope: `cupitor` ∈ `vocabulary | playlist | hints | word-map`, `version` = `1`, `language` = study language data key (`_dsLangFromLocation()`, e.g. `swedish`), `scope`, `exportId`.
- Paste limit: 2,000,000 characters (`MAX_EXCHANGE_CHARS = 2000000`), same message style as word maps.
- Nothing changes before **Apply**; **Cancel** discards the review.
- Removed items, unknown-id items and items changed in the app since copying start **unticked**; added and changed start ticked; not-usable items have no checkbox.
- A different `language` blocks Apply; a different playlist name is a warning only.
- Two items with the same `id` in a paste: error, nothing changes.
- Only own playlists are offered: not `virtual`, not `external`, not `readOnly`.
- Clips: only `translation` (stored in `target`) and `enabled` change; an AI translation is stored like a typed one (`targetAuto` and `targetLanguage` removed).
- New items are cards only; they get `manual: true`, a fresh `mc-` id, `enabled: true`, and are appended to `items['Manual']['Card']`.
- Snapshots: the last 10 exports, stored as JSON in `_userData` under `_scopedKey('cupitor:aiExchange:snapshots')`.
- Dialogs close only through their buttons, ✕ or Escape (see `docs/language-storage-and-search.md`, "Dialogs close through their X, Escape…").
- Exact copy-for-AI instruction for playlists:
  `Edit this Cupitor playlist following the Cupitor AI guide. Keep every "id" exactly as it is. Leave "id" out for new cards. For clips, change only "translation" and "enabled". Reply with the whole JSON block, including the cards you did not change: a missing card is removed.`

## Review Focus

- An AI reply that quotes a JSON example or uses `{braces}` in prose before the real block → the parser takes the first JSON object whose `cupitor` field is a known type (test in Task 1).
- Card text from an AI containing HTML such as `<img src=x onerror=alert(1)>` → the review shows it as text and never runs it (test in Task 5).
- The native app's web view blocks the clipboard → Copy for AI shows the text in a read-only box with **Select all** (test in Task 5).
- The learner switches the playlist in the dialog between copying and pasting → a warning names both playlists and Apply still works on the chosen one (test in Task 3).
- An AI turns an existing card into a clip (`type` changed) or invents a clip → the item is listed as not usable with a reason (test in Task 3).

---

### Task 1: Find and read an exchange block

**Files:**
- Create: `public/language/ai-exchange.js`
- Test: `public/language/ai-exchange.test.js`

**Interfaces:**
- Produces:
  - `EXCHANGE_TYPES = ['vocabulary', 'playlist', 'hints', 'word-map']`
  - `MAX_EXCHANGE_CHARS = 2000000`
  - `class ExchangeError extends Error`
  - `findExchange(text: string) → object` — first JSON object in `text` whose `cupitor` is in `EXCHANGE_TYPES`; ignores prose and ```` ``` ```` fences; throws `ExchangeError`.
  - `readExchange(text: string, { type: string, language: string }) → object` — `findExchange` plus checks of `cupitor`, `version`, `language`.
  - `exchangeCopyText(instruction: string, envelope: object) → string` — `instruction + '\n\n```json\n' + JSON.stringify(envelope, null, 2) + '\n```\n'`.
  - `newExportId() → string` — 12 random lowercase base-36 characters.

- [ ] **Step 1: Write the failing tests**

```js
import { findExchange, readExchange, exchangeCopyText, ExchangeError, MAX_EXCHANGE_CHARS } from './ai-exchange.js'

const block = { cupitor: 'playlist', version: 1, language: 'swedish', scope: { playlist: 'P' }, exportId: 'abc', cards: [] }

test('finds a fenced block after prose that contains braces and a quoted example', () => {
  const text = 'Sure! Format is like {"id": "..."}.\n\n```json\n' + JSON.stringify(block) + '\n```\nDone.'
  expect(findExchange(text)).toEqual(block)
})
test('finds a bare block and ignores braces inside strings', () => {
  const withBrace = { ...block, cards: [{ type: 'card', source: 'a } b {', target: '"x"' }] }
  expect(findExchange('here ' + JSON.stringify(withBrace) + ' end')).toEqual(withBrace)
})
test('reports a missing block and an oversized paste', () => {
  expect(() => findExchange('no json here')).toThrow(ExchangeError)
  expect(() => findExchange('x'.repeat(MAX_EXCHANGE_CHARS + 1))).toThrow(/2 MB|too long/i)
})
test('checks type, version and language', () => {
  const text = JSON.stringify(block)
  expect(readExchange(text, { type: 'playlist', language: 'swedish' })).toEqual(block)
  expect(() => readExchange(text, { type: 'vocabulary', language: 'swedish' })).toThrow(/playlist/)
  expect(() => readExchange(JSON.stringify({ ...block, version: 2 }), { type: 'playlist', language: 'swedish' })).toThrow(/version/)
  expect(() => readExchange(text, { type: 'playlist', language: 'spanish' })).toThrow(/swedish/)
})
test('copy text is the instruction then a fenced JSON block that reads back', () => {
  const text = exchangeCopyText('Do this.', block)
  expect(text.startsWith('Do this.\n\n```json\n')).toBe(true)
  expect(findExchange(text)).toEqual(block)
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest public/language/ai-exchange.test.js --runInBand`
Expected: FAIL, cannot find module `./ai-exchange.js`.

- [ ] **Step 3: Implement the five exports in `public/language/ai-exchange.js`**

`findExchange` scans for each `{`, walks forward tracking string state (`"`, `\` escapes) and brace depth to the matching `}`, tries `JSON.parse` on that slice, and returns the first parsed plain object whose `cupitor` is in `EXCHANGE_TYPES`; it checks the length limit first. Error messages:
- no block: `No Cupitor block found. Paste the AI's whole reply, including the JSON block.`
- too long: `The pasted text is too long (over 2 MB).`
- wrong type: `This block is for a ${found}, not a ${expected}.` (use "word map" for `word-map`)
- version: `This block uses version ${v}; this app reads version 1.`
- language: `This block is for ${found}; open ${found} in the app first.`

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest public/language/ai-exchange.test.js --runInBand`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-exchange.js public/language/ai-exchange.test.js
git commit -m "AI exchange: find and read exchange blocks in pasted chat text"
```

---

### Task 2: Review by id, with snapshots

**Files:**
- Modify: `public/language/ai-exchange.js`
- Test: `public/language/ai-exchange.test.js`

**Interfaces:**
- Consumes: `ExchangeError` (Task 1).
- Produces:
  - `reviewExchange({ current, pasted, snapshot, validate, equal, unknownIdsAreNew = false, missingMeansRemoved = true }) → Review`
    - `current: Map<id, value>` — items in scope now.
    - `pasted: Array<{ id?: string, value }>` — items from the paste, in order.
    - `snapshot: Map<id, value> | null` — exported values, when the snapshot was found.
    - `validate(entry) → string | null` — reason an item is not usable.
    - `equal(a, b) → boolean` — compares editable fields only.
  - `Review = { entries: ReviewEntry[], usedSnapshot: boolean }`
  - `ReviewEntry = { kind: 'added'|'changed'|'removed'|'invalid', id?, before?, after?, now?, ticked: boolean, unknownId?: true, conflict?: true, reason?: string }`
  - `rememberExport(store, key, { exportId, type, items: Map<id, value> })` — keeps the newest 10.
  - `findExportSnapshot(store, key, exportId) → Map<id, value> | null`
  - `store` is any `{ getItem(key) → string|null, setItem(key, string) }`.

Rules `reviewExchange` must follow (from the spec):
- Duplicate pasted ids → throw `ExchangeError('The pasted block lists the id "${id}" twice.')`.
- `validate` reason → `invalid` (no tick), whatever else applies.
- Pasted id in `current`: with a snapshot entry, skip if `equal(snapshot, pasted)`; if the app also changed it (`!equal(snapshot, current)`) → `changed`, `conflict`, `ticked: false`, `before: snapshot`, `now: current`; otherwise `changed`, ticked. Without a snapshot entry: skip if equal to current, else `changed`, ticked.
- Pasted id not in `current` → `added`, `unknownId`, `ticked: unknownIdsAreNew`.
- No id → `added`, ticked.
- `missingMeansRemoved`: ids in `current` (and, with a snapshot, also in the snapshot) missing from the paste → `removed`, unticked.

- [ ] **Step 1: Write the failing tests** (add to `ai-exchange.test.js`)

```js
import { reviewExchange, rememberExport, findExportSnapshot } from './ai-exchange.js'
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ok = () => null
const kinds = r => r.entries.map(e => [e.kind, e.id, e.ticked])

test('no snapshot: changed ticked, new ticked, unknown id unticked, missing removed unticked', () => {
  const current = new Map([['a', 'A'], ['b', 'B'], ['c', 'C']])
  const pasted = [{ id: 'a', value: 'A' }, { id: 'b', value: 'B2' }, { id: 'zz', value: 'Z' }, { value: 'N' }]
  expect(kinds(reviewExchange({ current, pasted, snapshot: null, validate: ok, equal: eq }))).toEqual([
    ['changed', 'b', true], ['added', 'zz', false], ['added', undefined, true], ['removed', 'c', false]])
})
test('snapshot: an item the AI left alone is skipped even if the app changed it; both changed is a conflict', () => {
  const snapshot = new Map([['a', 'A'], ['b', 'B']])
  const current = new Map([['a', 'A-app'], ['b', 'B-app']])
  const pasted = [{ id: 'a', value: 'A' }, { id: 'b', value: 'B-ai' }]
  const r = reviewExchange({ current, pasted, snapshot, validate: ok, equal: eq })
  expect(r.usedSnapshot).toBe(true)
  expect(r.entries).toEqual([{ kind: 'changed', id: 'b', before: 'B', after: 'B-ai', now: 'B-app', conflict: true, ticked: false }])
})
test('snapshot: items added in the app after copying are not proposed for removal', () => {
  const r = reviewExchange({ current: new Map([['a', 'A'], ['new', 'N']]), pasted: [{ id: 'a', value: 'A' }],
    snapshot: new Map([['a', 'A']]), validate: ok, equal: eq })
  expect(r.entries).toEqual([])
})
test('hints-style options: unknown ids new and ticked, missing items unchanged', () => {
  const r = reviewExchange({ current: new Map([['a', 1]]), pasted: [{ id: 'x', value: 2 }], snapshot: null,
    validate: ok, equal: eq, unknownIdsAreNew: true, missingMeansRemoved: false })
  expect(kinds(r)).toEqual([['added', 'x', true]])
})
test('invalid items carry a reason and no tick; duplicate ids throw', () => {
  const r = reviewExchange({ current: new Map(), pasted: [{ value: '' }], snapshot: null, validate: e => e.value ? null : 'Empty', equal: eq })
  expect(r.entries).toEqual([{ kind: 'invalid', after: '', reason: 'Empty', ticked: false }])
  expect(() => reviewExchange({ current: new Map(), pasted: [{ id: 'a', value: 1 }, { id: 'a', value: 2 }],
    snapshot: null, validate: ok, equal: eq })).toThrow(/"a" twice/)
})
test('snapshots keep the newest 10 exports', () => {
  const values = new Map(); const store = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }
  for (let i = 0; i < 12; i++) rememberExport(store, 'k', { exportId: 'e' + i, type: 'playlist', items: new Map([['a', i]]) })
  expect(findExportSnapshot(store, 'k', 'e0')).toBe(null)
  expect(findExportSnapshot(store, 'k', 'e11')).toEqual(new Map([['a', 11]]))
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest public/language/ai-exchange.test.js --runInBand`
Expected: FAIL, `reviewExchange is not a function`.

- [ ] **Step 3: Implement `reviewExchange`, `rememberExport`, `findExportSnapshot`**

Entry order: pasted order for changed/added/invalid, then removed in `current` order. Snapshots are stored as `[{ exportId, type, items: [[id, value], …] }]`; unreadable stored JSON counts as empty.

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest public/language/ai-exchange.test.js --runInBand`
Expected: PASS (11 tests).

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-exchange.js public/language/ai-exchange.test.js
git commit -m "AI exchange: review pasted items by id, with on-device snapshots"
```

---

### Task 3: Playlist export and review

**Files:**
- Create: `public/language/ai-exchange-playlist.js`
- Test: `public/language/ai-exchange-playlist.test.js`

**Interfaces:**
- Consumes: `readExchange`, `reviewExchange`, `exchangeCopyText`, `newExportId`, `rememberExport`, `findExportSnapshot` (Tasks 1–2); `orderedRecordingEntries` from `./recordings-order.js`.
- Produces:
  - `PLAYLIST_INSTRUCTION` — the exact instruction in Global Constraints.
  - `playlistEntries(rec) → Array<{ id, st, w, idx, item }>` — in playlist order; id = `item.id` for manual cards, `clip:${item.id}:${item.lineIndex}` for other items, with `#2`, `#3`… on later repeats of the same base id.
  - `isEditablePlaylist(rec) → boolean` — real, not `virtual`, `external` or `readOnly`.
  - `exportPlaylist(name, rec, { language, lineText }) → { envelope, items: Map<id, value> }` — `lineText(item) → string` gives the subtitle line (may return `''`).
  - `reviewPlaylistPaste(text, { name, rec, language, snapshot }) → { review: Review, envelope, warnings: string[] }`

Exported card value: `{ id, type: 'card', source, target, enabled }`. Exported clip value: `{ id, type: 'clip', phrase: item.searchText, line, translation: item.target || '', enabled, video: item.id, start: item.timeStart, end: item.timeEnd }` (omit `line`, `start`, `end` when empty/absent). `equal` compares `source`, `target`, `enabled` for cards and `translation`, `enabled` for clips (`enabled` defaults to `true`). `validate` reasons:
- `type` not `card`/`clip` → `Unknown type "${type}".`
- clip with no id, or an id not in the playlist → `New clips can't be added; add a card instead.`
- an existing id whose `type` differs from the item → `This item is a ${kind}; its type can't change.`
- card with neither `source` nor `target` text → `A card needs Source or Target text.`
- non-string `source`/`target`/`translation`, or non-boolean `enabled` → `${field} must be ${'text'|'true or false'}.`

Warning when `envelope.scope.playlist !== name`: `This block came from "${from}". It will be applied to "${name}".`

- [ ] **Step 1: Write the failing tests**

```js
import { playlistEntries, exportPlaylist, reviewPlaylistPaste, isEditablePlaylist } from './ai-exchange-playlist.js'
import { findExchange } from './ai-exchange.js'
const card = (id, source, target = '') => ({ manual: true, id, source, target, enabled: true })
const clip = { id: 'vid1', searchText: 'la estación', word: 'estación', lineIndex: 12, timeStart: 61, timeEnd: 64, source: 'YouTube', target: 'the station', targetAuto: true, enabled: true }
const rec = () => ({ items: { Manual: { Card: [card('mc-a', 'Hola'), card('mc-a', 'Hola'), card('mc-b', 'Adiós', 'Bye')] }, 'la estación': { estación: [{ ...clip }] } } })
const opts = { language: 'spanish', lineText: () => '¿Dónde está la estación?' }
const paste = (cards, extra = {}) => JSON.stringify({ cupitor: 'playlist', version: 1, language: 'spanish', scope: { playlist: 'P' }, exportId: 'x', cards, ...extra })

test('ids are unique even for duplicated cards; clips get context fields', () => {
  expect(playlistEntries(rec()).map(e => e.id)).toEqual(['mc-a', 'mc-a#2', 'mc-b', 'clip:vid1:12'])
  const { envelope } = exportPlaylist('P', rec(), opts)
  expect(envelope.cards[3]).toEqual({ id: 'clip:vid1:12', type: 'clip', phrase: 'la estación', line: '¿Dónde está la estación?',
    translation: 'the station', enabled: true, video: 'vid1', start: 61, end: 64 })
  expect(envelope).toMatchObject({ cupitor: 'playlist', version: 1, language: 'spanish', scope: { playlist: 'P' } })
})
test('an unchanged round trip proposes nothing', () => {
  const { envelope, items } = exportPlaylist('P', rec(), opts)
  const { review } = reviewPlaylistPaste(JSON.stringify(envelope), { name: 'P', rec: rec(), language: 'spanish', snapshot: items })
  expect(review.entries).toEqual([])
})
test('edits, new cards and a dropped card become changed, added and removed', () => {
  const { envelope } = exportPlaylist('P', rec(), opts)
  const cards = envelope.cards.filter(c => c.id !== 'mc-b')
  cards[0] = { ...cards[0], target: 'Hello' }
  cards[2] = { ...cards[2], translation: 'the train station' }
  cards.push({ type: 'card', source: 'Gira a la izquierda.', target: 'Turn left.' })
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.map(e => [e.kind, e.id, e.ticked])).toEqual([
    ['changed', 'mc-a', true], ['changed', 'clip:vid1:12', true], ['added', undefined, true], ['removed', 'mc-b', false]])
})
test('invented clips and changed types are not usable', () => {
  const { envelope } = exportPlaylist('P', rec(), opts)
  const cards = [...envelope.cards, { type: 'clip', translation: 'x' }]
  cards[0] = { ...cards[0], type: 'clip' }
  const { review } = reviewPlaylistPaste(paste(cards), { name: 'P', rec: rec(), language: 'spanish', snapshot: null })
  expect(review.entries.filter(e => e.kind === 'invalid').map(e => e.reason)).toEqual([
    "This item is a card; its type can't change.", "New clips can't be added; add a card instead."])
})
test('a block from another playlist warns but still reviews', () => {
  const { warnings } = reviewPlaylistPaste(paste([], { scope: { playlist: 'Other' } }), { name: 'P', rec: { items: {} }, language: 'spanish', snapshot: null })
  expect(warnings).toEqual(['This block came from "Other". It will be applied to "P".'])
})
test('only own, real playlists are editable', () => {
  expect([{ items: {} }, { virtual: true }, { external: true, items: {} }, { readOnly: true, items: {} }].map(isEditablePlaylist))
    .toEqual([true, false, false, false])
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest public/language/ai-exchange-playlist.test.js --runInBand`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Implement the exports in `public/language/ai-exchange-playlist.js`**

`reviewPlaylistPaste` calls `readExchange(text, { type: 'playlist', language })`, builds `current` from `exportPlaylist(...).items` (without `lineText`, so values compare on editable fields only), maps `envelope.cards` to `{ id, value }`, and calls `reviewExchange` with defaults (`unknownIdsAreNew: false`, `missingMeansRemoved: true`). `cards` that is not an array → `ExchangeError('The block has no "cards" list.')`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest public/language/ai-exchange-playlist.test.js --runInBand`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-exchange-playlist.js public/language/ai-exchange-playlist.test.js
git commit -m "AI exchange: export and review playlists"
```

---

### Task 4: Apply ticked playlist changes

**Files:**
- Modify: `public/language/ai-exchange-playlist.js`
- Test: `public/language/ai-exchange-playlist.test.js`

**Interfaces:**
- Consumes: `playlistEntries` (Task 3); `insertRecordingItem` from `./recordings-order.js`.
- Produces: `applyPlaylistChanges(rec, entries: ReviewEntry[], { newManualId: () => string }) → { added, changed, removed }` — applies only `ticked` entries, mutates `rec.items`, sets `rec.updatedAt = Date.now()` when anything changed.

- [ ] **Step 1: Write the failing tests**

```js
import { applyPlaylistChanges } from './ai-exchange-playlist.js'
test('applies only ticked entries and keeps everything else', () => {
  const r = rec(); let n = 0
  const entries = [
    { kind: 'changed', id: 'mc-a#2', after: { id: 'mc-a#2', type: 'card', source: 'Hola!', target: 'Hi', enabled: false }, ticked: true },
    { kind: 'changed', id: 'clip:vid1:12', after: { id: 'clip:vid1:12', type: 'clip', translation: 'the train station', enabled: true }, ticked: true },
    { kind: 'removed', id: 'mc-b', ticked: false },
    { kind: 'added', after: { type: 'card', source: 'Gira.', target: 'Turn.' }, ticked: true },
    { kind: 'added', after: { type: 'card', source: 'Not me' }, ticked: false },
  ]
  expect(applyPlaylistChanges(r, entries, { newManualId: () => 'mc-new' + ++n })).toEqual({ added: 1, changed: 2, removed: 0 })
  const cards = r.items.Manual.Card
  expect(cards.map(c => [c.id, c.source, c.target, c.enabled])).toEqual([
    ['mc-a', 'Hola', '', true], ['mc-a', 'Hola!', 'Hi', false], ['mc-b', 'Adiós', 'Bye', true], ['mc-new1', 'Gira.', 'Turn.', true]])
  expect(cards[3]).toMatchObject({ manual: true })
  const c = r.items['la estación'].estación[0]
  expect([c.target, 'targetAuto' in c, 'targetLanguage' in c, c.source]).toEqual(['the train station', false, false, 'YouTube'])
})
test('removes a ticked item and an emptied translation removes the target', () => {
  const r = rec()
  applyPlaylistChanges(r, [{ kind: 'removed', id: 'mc-a', ticked: true },
    { kind: 'changed', id: 'clip:vid1:12', after: { type: 'clip', translation: '', enabled: true }, ticked: true }], { newManualId: () => 'x' })
  expect(r.items.Manual.Card.map(c => c.id)).toEqual(['mc-a', 'mc-b'])
  expect('target' in r.items['la estación'].estación[0]).toBe(false)
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest public/language/ai-exchange-playlist.test.js --runInBand`
Expected: FAIL, `applyPlaylistChanges is not a function`.

- [ ] **Step 3: Implement `applyPlaylistChanges`**

Resolve ids against `playlistEntries(rec)` once, before any change. Apply changes in place, then removals (per bucket, highest `idx` first), then additions with `insertRecordingItem(rec.items, 'Manual', 'Card', item)` (no index appends).

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest public/language/ai-exchange-playlist.test.js --runInBand`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-exchange-playlist.js public/language/ai-exchange-playlist.test.js
git commit -m "AI exchange: apply ticked playlist changes"
```

---

### Task 5: The AI exchange dialog

**Files:**
- Create: `public/language/ai-exchange-dialog.js`
- Modify: `public/language.css` (styles under `.ai-exchange`)
- Test: `public/language/ai-exchange-dialog.test.js` (jsdom)

**Interfaces:**
- Produces: `openAiExchangeDialog({ providers, type, scope, copyText }) → HTMLDialogElement`
  - `providers: Array<Provider>`; `Provider = { type, label, scopes() → [{ value, label }], newScope?() → string|null, copy(scope) → string, review(scope, text) → { review: Review, warnings: string[] }, apply(scope, entries) → string }` — `apply` returns the status message.
  - `copyText(text) → Promise<boolean>` — `false` when the clipboard is blocked.
- Layout: title "AI exchange"; **Content** select (provider labels); **Playlist** scope select (label = provider's scope label, here "Playlist") with a last option "＋ New playlist…" when `newScope` exists; **Copy for AI** button; on a blocked clipboard, a read-only textarea with the copy text and **Select all**; **Paste the AI's reply** textarea; **Review changes**; review area with sections "Added (n)", "Changed (n)", "Removed (n)", "Not usable (n)"; **Apply N changes** (disabled at 0) and **Cancel**; a `role="status"` line; ✕ close.
- Item text is set with `textContent` only. Changed items show "Before:", "After:" and, for conflicts, "Now in the app:" plus "Changed in the app since you copied it". Unknown ids show "Unknown id: will be added as a new item".
- When `review.usedSnapshot` is `false` and there is at least one changed item, the warnings area also shows: `Compared with what is in the app now. Check changed items: edits made after copying could be undone.`

- [ ] **Step 1: Write the failing tests**

```js
import { openAiExchangeDialog } from './ai-exchange-dialog.js'
const entries = [
  { kind: 'added', after: { type: 'card', source: '<img src=x onerror="window.hacked=1">', target: 'T' }, ticked: true },
  { kind: 'changed', id: 'mc-a', before: { source: 'A' }, after: { source: 'B' }, ticked: true },
  { kind: 'removed', id: 'mc-b', before: { source: 'C' }, ticked: false },
  { kind: 'invalid', after: { type: 'clip' }, reason: "New clips can't be added; add a card instead.", ticked: false }]
const provider = (apply = jest.fn(() => 'Applied 2 changes.')) => ({ type: 'playlist', label: 'Playlist',
  scopes: () => [{ value: 'P', label: 'P' }], copy: () => 'COPY', review: () => ({ review: { entries, usedSnapshot: true }, warnings: ['w1'] }), apply })
beforeEach(() => {
  document.body.innerHTML = ''
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})

test('review shows counts, default ticks, escaped text and applies only ticked entries', async () => {
  const p = provider(); const d = openAiExchangeDialog({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('textarea.ai-exchange-paste').value = 'anything'
  d.querySelector('button.ai-exchange-review').click()
  expect([...d.querySelectorAll('.ai-exchange-section h3')].map(h => h.textContent)).toEqual(['Added (1)', 'Changed (1)', 'Removed (1)', 'Not usable (1)'])
  expect(d.querySelector('img')).toBe(null)
  expect(d.textContent).toContain('<img src=x onerror="window.hacked=1">')
  expect(d.querySelector('.ai-exchange-warnings').textContent).toContain('w1')
  const apply = d.querySelector('button.ai-exchange-apply')
  expect(apply.textContent).toBe('Apply 2 changes')
  d.querySelectorAll('.ai-exchange-section input[type=checkbox]')[2].click()
  expect(apply.textContent).toBe('Apply 3 changes')
  apply.click()
  expect(p.apply.mock.calls[0][1].filter(e => e.ticked).map(e => e.kind)).toEqual(['added', 'changed', 'removed'])
})
test('a blocked clipboard shows the copy text in a read-only box', async () => {
  const d = openAiExchangeDialog({ providers: [provider()], type: 'playlist', scope: 'P', copyText: async () => false })
  d.querySelector('button.ai-exchange-copy').click(); await Promise.resolve(); await Promise.resolve()
  const box = d.querySelector('textarea.ai-exchange-copy-text')
  expect([box.readOnly, box.value, box.hidden]).toEqual([true, 'COPY', false])
})
test('without a snapshot, changed items come with a check-them notice', () => {
  const p = { ...provider(), review: () => ({ review: { entries, usedSnapshot: false }, warnings: [] }) }
  const d = openAiExchangeDialog({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  expect(d.querySelector('.ai-exchange-warnings').textContent)
    .toContain('Compared with what is in the app now. Check changed items: edits made after copying could be undone.')
})
test('a review error is shown and nothing can be applied', () => {
  const p = { ...provider(), review: () => { throw new Error('No Cupitor block found.') } }
  const d = openAiExchangeDialog({ providers: [p], type: 'playlist', scope: 'P', copyText: async () => true })
  d.querySelector('button.ai-exchange-review').click()
  expect(d.querySelector('[role=status]').textContent).toBe('No Cupitor block found.')
  expect(d.querySelector('button.ai-exchange-apply').disabled).toBe(true)
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest public/language/ai-exchange-dialog.test.js --runInBand`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Implement `openAiExchangeDialog` and the `.ai-exchange` styles**

Reuse an open dialog if one exists (replace its contents). Changing content type or scope clears the review. After Apply, show the returned message in the status line and clear the review. Styles: full-width controls on phones (`max-width: 999px`), the review list scrolls inside the dialog, removed and not-usable sections visually muted.

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest public/language/ai-exchange-dialog.test.js --runInBand`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-exchange-dialog.js public/language/ai-exchange-dialog.test.js public/language.css
git commit -m "AI exchange: review dialog"
```

---

### Task 6: Wire playlists into the app

**Files:**
- Modify: `public/language/ai-exchange-playlist.js` (add the provider factory)
- Modify: `public/language/language.js` (imports, `openAiExchange`, Playlists toolbar button and handler)
- Modify: `public/language.html` (header button and Settings → Tools button)
- Modify: `public/language/settings-panel.js:111` (add `aiExchangeBtn` to the tools actions)
- Modify: `public/language/mobile-search.js` (move `headerAiExchangeBtn` into `mobileStudyActions`)
- Create: `tests/browser/ai-exchange.cjs`
- Modify: `../../../.github/workflows/deploy-site.yml` (run the browser test next to `playlist-folders.cjs`, both places)
- Test: `public/language/ai-exchange-playlist.test.js`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `playlistProvider(app) → Provider` in `ai-exchange-playlist.js`, where `app = { language() → string, playlists() → Record<name, rec>, createPlaylist(name) → boolean, save(name), lineText(item) → string, newManualId() → string, store, snapshotKey }`. `scopes()` lists `isEditablePlaylist` names; `newScope()` prompts "Name for the new playlist:" and calls `createPlaylist`; `copy` exports, remembers the snapshot and returns `exchangeCopyText(PLAYLIST_INSTRUCTION, envelope)`; `review` looks up the snapshot by `exportId`; `apply` calls `applyPlaylistChanges` then `save(name)` and returns `Added ${a}, changed ${c} and removed ${r} cards in "${name}". Press Sync to save them to GitHub.`
  - `window.openAiExchange({ type, scope })` in `language.js`.
- Ids and labels:
  - Header: `<button type="button" id="headerAiExchangeBtn" class="lang-tool-btn lang-tool-btn--icon" title="AI exchange" aria-label="AI exchange"><i class="fas fa-robot" aria-hidden="true"></i><span>AI exchange</span></button>`, placed after `headerAddToVocabBtn`.
  - Settings → Tools: `<button type="button" id="aiExchangeBtn" class="lang-tool-btn">AI exchange…</button>` next to `wordMapsBtn`.
  - Playlists toolbar: `#recRecAiExchange`, icon `🤖`, label `AI exchange`, title "Copy this playlist for an AI, or paste an AI's edits", disabled when `itemsLocked`.
- `language.js` app functions: `language: _dsLangFromLocation`; `playlists: () => window._recordings`; `createPlaylist: name => { createRecording(name); return !!window._recordings[name] }`; `save: name => { selectRecording(name); _saveRecording(); _updateRecordingUI() }`; `lineText: it => _getRawSubtitleLineText(it.id, 'sv', it.lineIndex)`; `newManualId: _newManualId`; `store: _userData`; `snapshotKey: _scopedKey('cupitor:aiExchange:snapshots')`. Clipboard: `navigator.clipboard.writeText` in try/catch → `true`/`false`.

- [ ] **Step 1: Write the failing provider test** (add to `ai-exchange-playlist.test.js`)

```js
import { playlistProvider } from './ai-exchange-playlist.js'
test('provider copies with a snapshot, reviews against it and saves after apply', () => {
  const values = new Map(); const saved = []
  const recs = { P: rec(), Shared: { readOnly: true, items: {} } }
  const app = { language: () => 'spanish', playlists: () => recs, createPlaylist: () => false, save: n => saved.push(n),
    lineText: () => '', newManualId: () => 'mc-n', store: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }, snapshotKey: 'k' }
  const p = playlistProvider(app)
  expect(p.scopes().map(s => s.value)).toEqual(['P'])
  const text = p.copy('P')
  const block = findExchange(text); block.cards.push({ type: 'card', source: 'Nuevo' })
  const { review } = p.review('P', JSON.stringify(block))
  expect(review.usedSnapshot).toBe(true)
  expect(p.apply('P', review.entries)).toBe('Added 1, changed 0 and removed 0 cards in "P". Press Sync to save them to GitHub.')
  expect(saved).toEqual(['P'])
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest public/language/ai-exchange-playlist.test.js --runInBand`
Expected: FAIL, `playlistProvider is not a function`.

- [ ] **Step 3: Implement `playlistProvider`, the `language.js` wiring and the buttons**

- [ ] **Step 4: Run to verify the unit test passes**

Run: `npx jest public/language/ai-exchange-playlist.test.js --runInBand`
Expected: PASS (9 tests).

- [ ] **Step 5: Write the browser test `tests/browser/ai-exchange.cjs`**

Follow `tests/browser/playlist-folders.cjs` (fixtures via `serveFixtures`, desktop width 1280 and phone width 390, collect `pageerror`). Seed `window._recordings` with `'Directions'` (two cards, one clip with `targetAuto: true`), `'Shared example'` (`readOnly`), `'App book'` (`external`); select `'Directions'` and open Playlists. Then, at both widths:
1. Click `#recRecAiExchange`; assert the dialog title "AI exchange", the Playlist select lists only `Directions`, and is set to it.
2. Click **Copy for AI** with the clipboard blocked (`page.addInitScript` making `navigator.clipboard.writeText` reject); read the read-only box's value; parse it with the same JSON-finding rule (`JSON.parse` of the fenced block).
3. Change card 1's `target`, drop card 2, change the clip's `translation`, add two new cards; paste the edited block wrapped in prose and a ```` ```json ```` fence; click **Review changes**.
4. Assert section headings `Added (2)`, `Changed (2)`, `Removed (1)`; the removed checkbox is unticked; the button reads `Apply 4 changes`.
5. Tick the removal; click **Apply 5 changes**; assert `window._recordings.Directions` now has the edited card, no removed card, the new cards with `manual: true` and `mc-` ids, the clip's new `target` without `targetAuto`, and `#recRecSync` is enabled.
6. Choose "＋ New playlist…", answer the prompt with `Bulk cards`, paste a block with 3 new cards (no ids) and apply; assert `Bulk cards` has 3 cards.
7. Save screenshots `ai-exchange-review-<width>.png` and `ai-exchange-after-<width>.png` to `process.env.SCREENSHOT_DIR || 'test-results'`.
8. Assert no page errors.

- [ ] **Step 6: Run the browser test**

Run: `node tests/browser/ai-exchange.cjs`
Expected: exits 0 and prints the passing widths.

- [ ] **Step 7: Add the test to CI**

In `.github/workflows/deploy-site.yml`, add `node tests/browser/ai-exchange.cjs` after both `node tests/browser/playlist-folders.cjs` lines.

- [ ] **Step 8: Commit**

```bash
git add public/language/ai-exchange-playlist.js public/language/ai-exchange-playlist.test.js public/language/language.js public/language.html public/language/settings-panel.js public/language/mobile-search.js tests/browser/ai-exchange.cjs ../../../.github/workflows/deploy-site.yml
git commit -m "AI exchange: copy playlists for an AI and apply reviewed edits"
```

---

### Task 7: Teach the guide the playlist exchange

**Files:**
- Modify: `public/language/skills/cupitor-language-content/SKILL.md` (section 2B and the quick reference; new section "Editing existing playlists")
- Modify: `public/language/ai-content-guide.test.js`

**Interfaces:**
- Consumes: `readExchange`, `reviewPlaylistPaste`, `PLAYLIST_INSTRUCTION` (Tasks 1–3).

Guide content (decided here):
- 2B "Playlist of flashcards" now asks the AI for **one** playlist block whose `cards` have no `id`, `type: "card"`, `source` and `target`; the learner brings it in with **AI exchange** (header, Settings → Tools, or Playlists → **AI exchange**) → choose or create the playlist → paste into **Paste the AI's reply** → **Review changes** → **Apply**. The 30-card cap and the one-card-at-a-time steps go.
- New section "Editing an existing playlist": the learner presses **Copy for AI** and pastes the result into the chat; the AI keeps every `id`, may change `source`/`target`/`enabled` on cards and `translation`/`enabled` on clips, leaves `id` out for new cards, never invents clips, and returns the whole block (a missing card is removed).
- Quick reference rows for both playlist rows point at **AI exchange**.
- The common-mistakes table gains: "Changing or dropping an `id`" → "The item is offered as new or removed, unticked" → "Copy every id exactly".

- [ ] **Step 1: Update the guide test first**

Replace the flashcards test with: every `<!-- validated: playlist-exchange -->` block reads with `readExchange(text, { type: 'playlist', language: 'spanish' })`, and `reviewPlaylistPaste` against an empty playlist gives only `added` entries, all ticked, none invalid. Add: the guide contains `PLAYLIST_INSTRUCTION`'s rules ("Keep every \"id\"", "a missing card is removed").

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest public/language/ai-content-guide.test.js --runInBand`
Expected: FAIL, no `playlist-exchange` example found.

- [ ] **Step 3: Update `SKILL.md`** with the content above and one `<!-- validated: playlist-exchange -->` example (3 new Spanish cards).

- [ ] **Step 4: Run the guide test and the whole language suite**

Run: `npx jest public/language --runInBand --silent`
Expected: all suites pass.

- [ ] **Step 5: Commit**

```bash
git add public/language/skills/cupitor-language-content/SKILL.md public/language/ai-content-guide.test.js
git commit -m "Guide: bring playlists in and out through AI exchange"
```
