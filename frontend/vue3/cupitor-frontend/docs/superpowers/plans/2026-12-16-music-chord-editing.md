# Music chord editing and song changes saved on request Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Learners tap chords anywhere in a song, fix each chord's start, rename or delete it, and every chord and score change waits on the device until one **Save changes (N)** press writes it to GitHub in one commit.

**Architecture:** A pure chord-track editing model in `chord-track.js` works on a list of lines `{start, end, text}` and writes it back as a renumbered .srt. A new store in `song-changes.js` keeps each song's waiting chord text and score on the device with the GitHub text they were made on (the base), and saves both in one write that the host checks against GitHub at commit time. `language.js` wires the store to GitHub (one `GitHubUtils.commitMultipleFiles` call), to the song player (Save button, conflict choices, tap mode, edit row) and to the Songs list. The song score store (`createSongScoreStore`) goes away; the score panel's edits go into the new store.

**Tech Stack:** Plain ES modules in `public/language/`, jQuery in `language.js`, Jest (`npx jest --no-watchman --forceExit`), Playwright browser scripts in `tests/browser/*.cjs`.

**Spec:** `docs/superpowers/specs/2026-12-16-music-chord-editing-design.md`

## Global Constraints

- Nothing is written to GitHub except when the learner presses the one **Save changes (N)** button in the song player; it writes the chord file and the score file (and, for a new or local song, its index entry) in ONE commit via `GitHubUtils.commitMultipleFiles`.
- Conflict rule: if GitHub's chord or score file is not the base text, nothing is written, changes stay on the device, the player says "This song changed on another device." with **Reload theirs** (drops waiting changes, loads GitHub's) and **Keep mine** (after a confirm, writes the device version in one commit, checked against the text just seen).
- Pending changes are kept on the device per user, repo and language; they survive a reload; the Songs list marks songs with unsaved changes.
- Tap rules, Undo last tap, the tap-mode position setter (acts on the chord just tapped; before the first tap on the saved chord playing now), and the edit row (−0.05 s, +0.05 s, Start here, Change chord, Delete) behave exactly as the spec says. A start cannot move onto or past its neighbours' starts. `MIN_LINE` stays 0.05 s.
- The chord file stays an .srt; lines are renumbered 1..n on every save.
- Signed out or another user's song: the edit row is hidden; tapping says "Set up your repo to save changes." (the existing `_requireSelf()` prompt).
- Clip scores in playlists keep saving with their playlist, unchanged.
- Song delete (parallel branch `music-song-delete`): the new store exposes `discard(link)` so song delete can drop a deleted song's pending chord and score changes when the branches meet.
- Copy uses plain words and the exact strings in this plan. Docs describe the current behaviour only, with no history.
- Test commands:
  - Jest: `npx jest --no-watchman --forceExit <paths>`
  - Page bundle: `node scripts/build-page-scripts.cjs --check`
  - Browser tests, one at a time, sandbox off: `CUPITOR_PLAYWRIGHT="$PWD/node_modules/playwright/index.mjs" CUPITOR_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/browser/<file>.cjs` (exit code is the result).
- Browser test pages record every native dialog as an error (`openMusicPage`), so tests that use **Change chord** or **Keep mine** replace `window.prompt` / `window.confirm` in the page first.
- `fakeScoreRepo` answers `.srt` reads from `window.__repo.files`. A test that edits chords of a YouTube test song seeds `window.__repo.files[<DIR><name>.music.srt] = chordSrt` (the same text the CDN stub serves), so the base matches what the page shows.

## Review Focus

1. A line click seeks to the line's start, but the player may report 4.999 for 5. The edit row must still act on that line's chord, not the one before (tolerance in `chordIndexAt`). Test: Task 1 `chordIndexAt`, Task 5 browser click.
2. Ten +0.05 s nudges from 3 s give exactly 3.5 s, written as `00:00:03,500` (no float drift in the file). Test: Task 1 `moveChordStart` drift test.
3. An edit made while a Save is running is kept and saved next; it is not marked saved and not lost. Test: Task 2 store test.
4. A reload with waiting changes for a song another device changed meanwhile: the device version is shown, Save writes nothing and offers Reload theirs / Keep mine. Test: Task 3 browser conflict scenario.
5. Done pressed after seeking back before the last tap must not silently lose that chord. Test: Task 1 `finishTaps` refusal.

---

### Task 1: Chord-track editing model

**Files:**
- Modify: `public/language/chord-track.js`
- Test: `public/language/chord-track.test.js`

**Interfaces:**
- Consumes: `parseSrtEntries`, `srtTimeToSeconds`, `srtTimeFromValue` from `./srt-parser.js` (already imported).
- Produces (all pure; none mutates its input; every result `lines` is a new array of new objects; `end: null` marks the open chord of a tap session):
  - `chordLinesOf(rawSrt: string|null) -> Array<{start:number, end:number, text:string}>` sorted by start (stable).
  - `chordSrtText(lines, eol = '\n') -> string` blocks numbered 1..n, times via `srtTimeFromValue`, multi-line text joined with `eol`, ends with `eol`; `''` for no lines. Times rounded to the millisecond.
  - `chordIndexAt(lines, t: number) -> number` index of the last line with `start <= t + 0.01` and (`end == null` or `t < end`); `-1` when none.
  - `tapChord(lines, t, chord) -> {ok:true, lines, at:number}`.
  - `finishTaps(lines, t) -> {ok:true, lines} | {ok:false, reason}`.
  - `moveChordStart(lines, i, start) -> {ok:true, lines} | {ok:false, reason}`.
  - `renameChord(lines, i, text) -> {ok:true, lines} | {ok:false, reason}`.
  - `deleteChord(lines, i) -> {ok:true, lines}`.
  - `formatChordStart(seconds) -> string` as `m:ss.cc`.
  - `createTapEditSession(lines) -> { tap(t, chord), undo(), target(t), move(t, start), lines(), taps(), changes(), finish(t) }` (details in Step 3).
  - `createTapSession`, `appendChordBlocks`, `importChordLines`, `lastLineEnd`, `nextLineNumber` stay as they are in this task (Task 4 removes `createTapSession`).

Rules (copy is exact):
- `tapChord`: a line whose `|t − start| < MIN_LINE` gets the new text, timing kept (`at` = its index). Otherwise the new line starts at `t`; `i` = number of lines with `start < t`, `prev = lines[i−1]`, `next = lines[i]`. With a `next`: new `end = next.start`, and `prev.end = t` when `prev.end == null || prev.end > t`. With no `next`: if `prev` exists, `prev.end != null` and `t < prev.end − MIN_LINE`, the new line ends at the old `prev.end` and `prev.end = t`; otherwise the new line is open (`end: null`) and an open `prev` ends at `t`. `at = i`.
- `finishTaps`: no open line → `{ok:true, lines}` unchanged. Open line and `t < start` → `{ok:false, reason:'Play past the last tapped chord, then press Done.'}`. `t − start < MIN_LINE` → the open line is dropped. Otherwise it ends at `t`.
- `moveChordStart`: `start` is rounded to the millisecond. Lower bound `prev.start + MIN_LINE` (no prev: 0); upper bound `next.start − MIN_LINE` (no next: `line.end − MIN_LINE`; open line: none). Refusals: below with a prev `"Can't move it onto or past the chord before."`; below with no prev `"Can't move it before the start of the song."`; above with a next `"Can't move it onto or past the next chord."`; above with no next `"Can't move it past its end."`. On success `prev.end = start` (always; no gap remains before it).
- `renameChord`: blank text after trim → `'Type a chord first.'`.
- `deleteChord`: removes line `i`; `prev.end` becomes `next.start`, or the deleted line's `end` when it was last; a deleted first line extends nothing.

- [ ] **Step 1: Write the failing tests** in `chord-track.test.js`, with `L = chordLinesOf(chordSrt)` where `chordSrt` is C 1–3, G 3–5, Am 5–7, F 7–9:

```js
describe('chord track editing', () => {
  test('chordLinesOf and chordSrtText round-trip, renumbered from 1', () => {
    const out = chordSrtText(chordLinesOf('7\n00:00:03,000 --> 00:00:05,000\nG\n\n2\n00:00:01,000 --> 00:00:03,000\nC\n'))
    expect(out).toBe('1\n00:00:01,000 --> 00:00:03,000\nC\n\n2\n00:00:03,000 --> 00:00:05,000\nG\n')
    expect(chordSrtText([], '\r\n')).toBe('')
    expect(chordSrtText(chordLinesOf(out), '\r\n')).toMatch(/^1\r\n00:00:01,000 --> 00:00:03,000\r\nC\r\n\r\n2\r\n/)
  })
  test('chordIndexAt finds the chord playing now, with a hair of tolerance', () => {
    expect(chordIndexAt(L, 4.999)).toBe(2); expect(chordIndexAt(L, 3)).toBe(1)
    expect(chordIndexAt(L, 0.5)).toBe(-1); expect(chordIndexAt(L, 9.5)).toBe(-1)
  })
  test('a tap between two chords starts one there and the chord before ends there', () => {
    const r = tapChord(L, 4, 'Em')
    expect(r.lines.map(l => [l.start, l.end, l.text])).toEqual([[1, 3, 'C'], [3, 4, 'G'], [4, 5, 'Em'], [5, 7, 'Am'], [7, 9, 'F']])
    expect(r.at).toBe(2); expect(L[1].end).toBe(5)
  })
  test('a tap within 0.05 s of a start replaces that chord, timing kept', () => {
    expect(tapChord(L, 5.03, 'Dm').lines[2]).toEqual({ start: 5, end: 7, text: 'Dm' })
    expect(tapChord(L, 4.97, 'Dm').lines).toHaveLength(4)
  })
  test('before the first chord it lasts until the first chord', () =>
    expect(tapChord(L, 0.5, 'N.C.').lines[0]).toEqual({ start: 0.5, end: 1, text: 'N.C.' }))
  test('inside the last chord it keeps the old end', () =>
    expect(tapChord(L, 8, 'E').lines.slice(-2).map(l => [l.start, l.end])).toEqual([[7, 8], [8, 9]]))
  test('after the last chord it stays open until the next tap', () => {
    const a = tapChord(L, 10, 'C'), b = tapChord(a.lines, 12, 'G')
    expect(a.lines.at(-1).end).toBeNull()
    expect(b.lines.slice(-2).map(l => [l.start, l.end])).toEqual([[10, 12], [12, null]])
  })
  test('Done closes the open chord, drops a too-short one, and refuses one before it', () => {
    const open = tapChord(L, 10, 'C').lines
    expect(finishTaps(open, 11).lines.at(-1)).toEqual({ start: 10, end: 11, text: 'C' })
    expect(finishTaps(open, 10.02).lines).toHaveLength(4)
    expect(finishTaps(open, 9)).toEqual({ ok: false, reason: 'Play past the last tapped chord, then press Done.' })
  })
  test('moving a start moves the end of the chord before, within its neighbours', () => {
    expect(moveChordStart(L, 1, 2.5).lines.slice(0, 2).map(l => [l.start, l.end])).toEqual([[1, 2.5], [2.5, 5]])
    expect(moveChordStart(L, 1, 1.04).reason).toBe("Can't move it onto or past the chord before.")
    expect(moveChordStart(L, 1, 4.96).reason).toBe("Can't move it onto or past the next chord.")
    expect(moveChordStart(L, 0, -0.1).reason).toBe("Can't move it before the start of the song.")
    expect(moveChordStart(L, 3, 8.96).reason).toBe("Can't move it past its end.")
  })
  test('moving a start closes a gap before it', () => {
    const gap = chordLinesOf('1\n00:00:01,000 --> 00:00:02,000\nC\n\n2\n00:00:03,000 --> 00:00:05,000\nG\n')
    expect(moveChordStart(gap, 1, 2.8).lines[0].end).toBe(2.8)
  })
  test('ten +0.05 s nudges land exactly 0.5 s later in the file', () => {
    let lines = L
    for (let k = 0; k < 10; k++) lines = moveChordStart(lines, 1, lines[1].start + 0.05).lines
    expect(lines[1].start).toBe(3.5)
    expect(chordSrtText(lines)).toContain('00:00:03,500 --> 00:00:05,000\nG')
  })
  test('rename keeps the timing; blank is refused', () => {
    expect(renameChord(L, 2, ' Am7 ').lines[2]).toEqual({ start: 5, end: 7, text: 'Am7' })
    expect(renameChord(L, 2, '  ').reason).toBe('Type a chord first.')
  })
  test('delete: the chord before lasts until the next one', () => {
    expect(deleteChord(L, 1).lines.map(l => [l.start, l.end])).toEqual([[1, 5], [5, 7], [7, 9]])
    expect(deleteChord(L, 3).lines.at(-1)).toEqual({ start: 5, end: 9, text: 'Am' })
    expect(deleteChord(L, 0).lines[0]).toEqual({ start: 3, end: 5, text: 'G' })
  })
  test('formatChordStart', () => { expect(formatChordStart(65.3)).toBe('1:05.30'); expect(formatChordStart(5)).toBe('0:05.00') })
})

describe('createTapEditSession', () => {
  test('before the first tap the target is the chord playing now; after, the last tap', () => {
    const s = createTapEditSession(L)
    expect(s.target(4)).toBe(1)
    s.tap(6, 'Dm'); expect(s.target(1)).toBe(3)
  })
  test('move acts on the last tap and counts as a change', () => {
    const s = createTapEditSession(L); s.tap(6, 'Dm')
    expect(s.move(0, 5.8)).toEqual({ ok: true })
    expect(s.lines()[3]).toEqual({ start: 5.8, end: 7, text: 'Dm' }); expect(s.lines()[2].end).toBe(5.8)
    expect([s.taps(), s.changes()]).toEqual([1, 2])
  })
  test('undo removes the last tap with its moves; nothing to undo is refused', () => {
    const s = createTapEditSession(L)
    expect(s.undo()).toEqual({ ok: false, reason: 'No taps to undo.' })
    s.move(4, 2.9); s.tap(6, 'Dm'); s.move(0, 5.8); s.undo()
    expect(s.lines().map(l => l.text)).toEqual(['C', 'G', 'Am', 'F']); expect(s.lines()[1].start).toBe(2.9)
    expect([s.taps(), s.changes()]).toEqual([0, 1])
  })
  test('move with no chord to act on is refused', () =>
    expect(createTapEditSession(L).move(0.5, 0.4)).toEqual({ ok: false, reason: 'There is no chord here.' }))
  test('finish closes the open chord and leaves the input alone', () => {
    const s = createTapEditSession(L); s.tap(10, 'C')
    expect(s.finish(11).lines.at(-1)).toEqual({ start: 10, end: 11, text: 'C' }); expect(L).toHaveLength(4)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest --no-watchman --forceExit public/language/chord-track.test.js`
Expected: FAIL, `chordLinesOf is not a function` (and the others).

- [ ] **Step 3: Implement the functions above in `public/language/chord-track.js`**

`createTapEditSession(lines)` keeps the working lines, the index `at` of the last tap (or null), a `taps` and `changes` count, and a history stack. `tap` pushes `{lines, at, taps, changes}` before applying `tapChord`, then sets `at`, `taps += 1`, `changes += 1`; it returns `{ok:true}`. `undo` pops it (no history → the refusal). `target(t)` is `at` when there was a tap, else `chordIndexAt(working, t)`. `move(t, start)` applies `moveChordStart` to `target(t)` (−1 → `'There is no chord here.'`) and on success `changes += 1`; it returns `{ok:true}` or `{ok:false, reason}`. `lines()` returns a copy. `finish(t)` returns `finishTaps(working, t)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest --no-watchman --forceExit public/language/chord-track.test.js`
Expected: PASS (old tests too).

- [ ] **Step 5: Commit**

```bash
git add public/language/chord-track.js public/language/chord-track.test.js
git commit -m "Chord track: edit lines anywhere (tap, move start, rename, delete) as a pure model"
```

---

### Task 2: Song changes store

**Files:**
- Create: `public/language/song-changes.js`
- Test: `public/language/song-changes.test.js`

**Interfaces:**
- Consumes: `songScoreFromText(text)` from `./song-score.js`.
- Produces:
  - `export const SONG_CHANGED = 'This song changed on another device.'`
  - `export function createSongChangesStore({ read, write, storage = null })` where the host gives
    - `read(link) -> Promise<{ chords: string|null, score: string|null }>`: the files on GitHub now.
    - `write(link, change, base) -> Promise<{ status:'saved', text:{chords, score} } | { status:'conflict' }>`; `change = { chords?: string, score?: object, entry: {name, source}|null }` (a missing key means unchanged); `base = { chords: string|null, score: string|null }`. It throws on any other failure.
    - `storage { get(link), set(link, entry), remove(link), links() }`. An entry is `{ base, chords?, score?, count, entry?, at }`.
  - The store returns:
    - `open(link) -> Promise<{ chords: string|null, notation: object|null, count: number }>`: the kept device copy if there is one (its own base, GitHub not read), else GitHub's files now (read once per song per page). `chords` = waiting text or base text; `notation` = waiting score or `songScoreFromText(base.score)`.
    - `shown(link) -> same shape | null`: synchronous; null until `open` has resolved.
    - `editChords(link, text, n = 1, entry = null) -> number` and `editScore(link, notation, entry = null) -> number`: they need an opened song (otherwise they throw `Error('Open the song first.')`), keep a copy, add `n` (score: 1) to the count, keep the first non-null `entry`, write the device copy, and return the new count.
    - `count(link) -> number`, `pending() -> Array<{ link, count, entry }>` (from storage, so it works for songs not opened this page).
    - `save(link) -> Promise<{ status: 'saved'|'nothing'|'conflict' }>`: one write of the waiting changes with their base. One save per song at a time (a second call while one runs returns the running promise). Success: the written text is the new base; changes made during the write stay waiting on that base, with the count reduced by what was written. Conflict: nothing changes on the device; the store reads GitHub's files and keeps them as `seen`. A thrown write keeps the changes and rejects with the same error.
    - `keepMine(link)`: after a conflict, sets the base to `seen` and saves.
    - `reloadTheirs(link) -> Promise<{ chords, notation, count: 0 }>`: drops the waiting changes and makes `seen` (or a fresh read) the base.
    - `discard(link)`: drops the waiting changes and the record, so the next `open` reads GitHub. Song delete uses it.
  - A storage that throws or is missing never stops editing or saving (try/catch around every storage call, as `song-score.js` does today).

- [ ] **Step 1: Write the failing tests** in `song-changes.test.js` with an in-memory `files`, `read` and `write` fakes (the write checks `files` against `base` like the host) and a Map-backed storage:

```js
test('open reads GitHub once and shows its files when nothing waits')              // read called once for two opens; chords === files.chords; count 0
test('edits stay on the device and nothing is written until save')                 // write not called; storage.get(link) has base, chords, count 2
test('a kept change is shown after a reload, with the base it was made on')        // new store, same storage, files changed: open() gives kept chords, count 2; read not called
test('save writes chords and score in one write with their base')                  // write called once with (link, {chords, score, entry:null}, base)
test('after a save nothing waits and the written text is the base')                // count 0, storage empty, shown().chords === written text
test('an edit made while a save runs is kept and saved next')                      // edit during a pending write: after it, count 1, storage keeps it with the new base
test('a conflict writes nothing and keeps the changes')                            // status 'conflict'; files unchanged; count unchanged; storage entry unchanged
test('Reload theirs drops the changes and shows GitHub\'s files')                  // count 0; shown().chords === other device's text
test('Keep mine writes the device version over the text just seen')               // write's base === seen; files.chords === device text
test('Keep mine is refused again when GitHub changed again')                       // second change before keepMine → status 'conflict'
test('discard drops a song\'s waiting changes')                                    // count 0; pending() lacks it; next open reads GitHub
test('pending lists songs with waiting changes and a new song\'s entry')           // [{ link, count: 1, entry: { name: 'N', source: 'local' } }]
test('a full or missing device store never stops editing or saving')              // storage.set throws; edit and save still work
test('a failed write keeps the changes and rejects with the reason')               // write throws Error('offline'); save rejects /offline/; count unchanged
test('save with nothing waiting writes nothing')                                   // status 'nothing'; write not called
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest --no-watchman --forceExit public/language/song-changes.test.js`
Expected: FAIL, cannot find module `./song-changes.js`.

- [ ] **Step 3: Implement `createSongChangesStore` in `public/language/song-changes.js`**

One record per song `{ link, base, chords?, score?, count, entry, seen, version, saving }`. `version` goes up on every edit. `save` takes a snapshot of the change and version, awaits `write`, and on success compares versions to decide whether edits made during the write stay waiting. Keep a header comment that states what the store does now.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest --no-watchman --forceExit public/language/song-changes.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/language/song-changes.js public/language/song-changes.test.js
git commit -m "Song changes store: chord and score changes wait on the device until saved together"
```

---

### Task 3: One Save changes commit, conflict choices, and the score's edits moved onto it

**Files:**
- Modify: `public/language/language.js` (the region from `// Music: save chord lines` to `// Music: tap along to write`, the tap Done and import handlers, `_makeMusicClip`, `_notationChordDeps`, the song notation panel host, `_syncSongNotation`, the `pagehide` listener)
- Modify: `public/language/song-score.js` (remove `createSongScoreStore`, `SONG_SCORE_DELAY_MS`, `SONG_SCORE_CHANGED`; keep `songScoreToText`, `songScoreFromText`)
- Modify: `public/language/notation-panel.js` (Fill chords note copy)
- Modify: `public/language.html`, `public/language.css`
- Create: `public/language/song-changes-files.test.js`
- Delete: `public/language/chord-save.test.js`, `public/language/song-score-files.test.js`
- Modify tests: `public/language/song-score.test.js` (keep only the text round-trip test), `public/language/notation-panel.test.js`
- Modify browser tests: `tests/browser/music-song-score-conflicts.cjs`, `tests/browser/music-song-notation.cjs`, `tests/browser/music-local-saves.cjs`, `tests/browser/music-local-stale-index.cjs`, `tests/browser/music-local-player.cjs`

**Interfaces:**
- Consumes: `createSongChangesStore`, `SONG_CHANGED` (Task 2); `chordLinesOf`, `chordSrtText`, `appendChordBlocks`, `lastLineEnd` (Task 1 / existing).
- Produces (in `language.js`, in one region headed `// Music: song changes`, ending at `// Music: tap along to write`, so the jest file can slice it):
  - `_readSongFiles(link) -> Promise<{chords, score}>`: own song through `_selfGetFile` (API, never a cache; 404 → null), another library through the raw URL, no index entry → both null. Paths `${_langRepoDir()}/srts/${name}.music.srt` and `.notation.json`. A failed read throws `Error("Couldn't load this song. Try again.")`.
  - `_writeSongChanges(link, change, base)`: refuses like today (`_requireSelf()` false → `Error('Sign in and set up your repo first.')`; read-only → `Error("This song is from the other user's library and is read-only.")`). Entry = `await _indexedSongEntry(link)`, else `change.entry` (none → `Error(SONG_NEEDS_CHORD)`). One `GitHubUtils.commitMultipleFiles` call, message `music: save changes — ${name}`, files: the chord file, the score file, and `index.json` only for a new entry. Each `getContent(current)` first compares `current` (null when absent) with its base and throws an error marked `songChanged: true` when they differ (this aborts the whole commit). The chord file gets `chordSrtText(chordLinesOf(change.chords), eol)` (`eol` is `'\r\n'` when the base has it); a new song with no chord change gets `''`; otherwise null (skip). The score gets `songScoreToText(change.score)` or null. The index transform adds `{ link, name, source }` when `_indexEntryFor(arr, link)` finds nothing. A marked error → `{status:'conflict'}`. `committed: false` with reason `no-changes` is a success; any other `committed: false` throws `Error('Nothing was changed on GitHub.')`. After success: the chord text goes into memory and the cache (`_showSongChords(link, text, {cache:true})`); a new song is pushed to `window.srts` (`src: 'self'`), `_newSongs.delete(link)`, `_markPushedLink(link)`. Returns `{status:'saved', text:{chords, score}}` with the texts now on GitHub.
  - `_songChangesStorage` like `_songScoreStorage`, key `cupitor:songChanges:${owner}/${repo}:${lang}`, plus `links()`. Entries under the old `cupitor:songScorePending:` key are not read.
  - `const _songChanges = createSongChangesStore({ read: _readSongFiles, write: _writeSongChanges, storage: _songChangesStorage })`; `window._songChanges = _songChanges`.
  - `_songNewEntry(link) -> Promise<{name, source}|null>`: null when `_songEntry(link)`; else from `chordCaptureDetail(song, [], {allowEmpty:true})` → `{ name: _nfc(detail.baseName || buildCapturedSubtitleBaseName(detail)), source: inferSubtitleSource(detail) }`.
  - `_showSongChords(link, text, { cache = false } = {})`: the tail of today's `_saveChordLines` (snapshot into memory, `_chordLinesFor = null`, `_practiceChordVideo = null`, reload the shown lines and the caption panel when this song plays, re-show the notation panel); writes the cache only when `cache`.
  - `_addChordLines(link, lines) -> Promise<number>`: `_requireSelf()` and read-only checks as above; `open(link)`; `text = appendChordBlocks(shown chords || '', lines)`; `editChords(link, text, 1, await _songNewEntry(link))`; `_showSongChords(link, text)`; `_renderSongChanges()`; returns `lines.length`. It replaces `_saveChordLines` and `_appendChordLines`; `window._addChordLines` replaces `window._saveChordLines`.
  - `_renderSongChanges()`: shows `#songChanges` only for the open song when it is editable by this user or has waiting changes; button text `Save changes (N)`; hidden when N is 0 and no conflict is open.
  - `window.saveSongChanges()`, `window.reloadTheirSong()`, `window.keepMySong()`.
- HTML, in `#mediaChordRow` after `#songScoreBtn`:

```html
<div id="songChanges" class="song-changes" hidden>
  <button type="button" id="songSaveBtn" class="lang-tool-btn" onclick="saveSongChanges()">Save changes (0)</button>
  <span id="songConflict" hidden>This song changed on another device.
    <button type="button" id="songReloadTheirsBtn" class="lang-tool-btn" onclick="reloadTheirSong()">Reload theirs</button>
    <button type="button" id="songKeepMineBtn" class="lang-tool-btn" onclick="keepMySong()">Keep mine</button></span>
  <span id="songSaveMsg" role="status"></span>
</div>
```

Copy (exact):
- While saving: button disabled, text `Saving…`.
- Saved: `#songSaveMsg` = `Saved ${n} ${n === 1 ? 'change' : 'changes'}.`
- Failed: `Couldn't save the changes. ${error.message || 'Try again.'}` (changes stay).
- Conflict: `#songConflict` shown with `SONG_CHANGED`; `#songSaveMsg` empty.
- Keep mine confirm: `Replace the song on GitHub with the version on this device? The other device's changes to this song will be lost.`
- Tap Done (old session, this task): `Done. Press Save changes to save your chords.`
- Import: `Added ${n} ${chord|chords}.` + the existing skipped sentence + ` Press Save changes to save them.`
- Fill chords note (`notation-panel.js`): `Added ${n} ${chord|chords}. Press Save changes in the song player to save them.`

Wiring:
- Song panel host: `onTimingChange` and `onNotationChange` call `_songChanges.editScore(c.link, notation, await _songNewEntry(c.link))` for the card on screen only (`c === _songCard`), then `_renderSongChanges()`. `getChordFloor` → `lastLineEnd((await _songChanges.open(link)).chords)`; `saveChordLines` → `_addChordLines`. `_notationChordDeps` (clip panels) use the same two, keyed by `_cardVideoId(card)`.
- `_syncSongNotation`: no flush; `_songChanges.open(link)` replaces `_songScores.open`; the card has no `gen`. When the opened song has waiting chords, call `_showSongChords(link, chords)`. Then `_renderSongChanges()`.
- `reloadTheirSong()`: `reloadTheirs`, then `_showSongChords(link, chords || '', {cache:true})`, replace `_songCard.notation` and re-show the panel, hide `#songConflict`.
- `keepMySong()`: `confirm(...)` false → nothing; else like Save with `keepMine`.
- `_makeMusicClip`: `(await _songChanges.open(videoId)).notation`.
- `importChordFile` and the old tap session (until Task 4) take the track from `(await _songChanges.open(link)).chords`; a failed open shows `Couldn't load this song's chord track. Try again.` `_chordRawText` goes. Import then calls `_addChordLines`.
- Remove the `pagehide` flush listener and `_songScores`. The `_songNotationNotice` kinds `saved`, `restored`, `conflict` go; `error` stays for read failures.

- [ ] **Step 1: Write the failing jest tests** in `song-changes-files.test.js` (vm slice of the `// Music: song changes` region, stubs like today's `chord-save.test.js`, a fake `commitMultipleFiles` that calls every `getContent` with the file as it is and records one commit per call):

```js
test("given the user's own song, when its files are read, then the API gives both texts, not the CDN")
test("given another user's song, then the raw files are read; no index entry is no text")
test('given both files are the base, when changes are saved, then one commit writes the renumbered chord file and the score')
  // commits.length === 1; paths [chord, score]; chord text starts '1\n00:00:01,000'; status 'saved'
test('given the chord file changed since the base, then nothing is written and it is a conflict')
test('given the score file changed since the base, then nothing is written and it is a conflict')
test('given a new local song, then its chord file, score and index entry go in one commit')
  // one commit with 3 paths; chord text ''; index has { link, name, source: 'local' }; window.srts has it
test("given a new YouTube song whose entry another device made, then that entry's name is used and index.json is not written")
test("given signed out or another user's song, then nothing is written")   // messages as in Interfaces
test('given GitHub makes no commit because nothing changed, then it is a success')
test("given chord lines added, then they go after the shown track's end and lines before it are refused")
  // _addChordLines; refusal matches /already runs until/; store count 1
```

In `notation-panel.test.js`, change the Fill save assertion to `Added 2 chords. Press Save changes in the song player to save them.`

- [ ] **Step 2: Run them to verify they fail**

Run: `npx jest --no-watchman --forceExit public/language/song-changes-files.test.js public/language/notation-panel.test.js`
Expected: FAIL (`Missing code: // Music: song changes`; copy mismatch).

- [ ] **Step 3: Implement the wiring above** in `language.js`, `song-score.js`, `notation-panel.js`, `language.html`, `language.css` (`.song-changes` lays out inline in the chord row; it stays visible on phones when `#chordTools` hides with the score open). Delete `chord-save.test.js` and `song-score-files.test.js`; trim `song-score.test.js` to the text round-trip test.

- [ ] **Step 4: Run jest and the page bundle check**

Run: `npx jest --no-watchman --forceExit public/language/` then `node scripts/build-page-scripts.cjs --check`
Expected: PASS; `Page bundle matches …`.

- [ ] **Step 5: Rewrite the browser tests for saving on request**

- `music-song-notation.cjs`: Bar 1 and a nudge write nothing, even after 7 s and after closing the player; `#songSaveBtn` reads `Save changes (2)`; a click makes one commit whose score has `timing.anchor === 4.05`; the button hides. Another device then sets anchor 77, a Bar 1 click and Save write nothing and show `#songConflict` with `This song changed on another device.`; the file keeps 77. Fill chords at 10 s adds to the waiting changes (no commit) and the note reads `Added … Press Save changes in the song player to save them.`
- `music-song-score-conflicts.cjs` (replace both scenarios):
  - `reload keeps the device changes`: a Bar 1 click, page reload, open the song: the panel shows the device anchor and the button `Save changes (1)`; no commit was made.
  - `a conflict writes nothing; Reload theirs takes GitHub's`: the other device changes the score file and the learner presses Save: commits 0, `#songConflict` shown. **Reload theirs**: the panel shows anchor 77, the button hides, `localStorage` has no `cupitor:songChanges` entry for the song.
  - `Keep mine writes the device version in one commit`: with `window.confirm = () => true`, **Keep mine** makes one commit with the device anchor. A second scenario changes the file again before Keep mine and sees the conflict again with commits 0.
  - `changes of song A never land in song B`: a change on A, open B, a change on B, Save on B: only B's score path is written.
- `music-local-saves.cjs`, `music-local-stale-index.cjs`, `music-local-player.cjs`: after Done (or a score set through `window._songChanges.editScore`), assert no commit; then click `#songSaveBtn` and assert ONE batch. For a new local song with only a score, that batch holds the empty `.music.srt`, the `.notation.json` and `index.json`. Signed out: `#tapChordsBtn` click shows the prompt `Set up your repo to save changes.`, and `window._addChordLines(...)` rejects with no commit. Read-only: `window._addChordLines('local:Theirs', …)` rejects with `This song is from the other user's library and is read-only.`

- [ ] **Step 6: Run each changed browser test, one at a time**

Run (each): `CUPITOR_PLAYWRIGHT="$PWD/node_modules/playwright/index.mjs" CUPITOR_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/browser/music-song-notation.cjs` (then `music-song-score-conflicts`, `music-local-saves`, `music-local-stale-index`, `music-local-player`, `music-clip-score`, `music-chord-line-click`)
Expected: exit 0 for each.

- [ ] **Step 7: Commit**

```bash
git add -A public/language public/language.html public/language.css tests/browser
git commit -m "Song player: chord and score changes wait on the device; Save changes writes them in one commit"
```

---

### Task 4: Tap mode anywhere, Undo last tap, and the tap position setter

**Files:**
- Modify: `public/language/language.js` (tap section: `startTapAlong`, `tapChordNow`, `finishTapAlong`, `cancelTapAlong`, `_tapStillHere`, `_tapStop`, `_hasUnsavedOpenWork`, `_addChordLines`)
- Modify: `public/language/chord-track.js` (remove `createTapSession`), `public/language/chord-track.test.js` (remove its tests)
- Modify: `public/language.html`, `public/language.css`
- Create: `tests/browser/music-chord-editing.cjs`

**Interfaces:**
- Consumes: `createTapEditSession`, `chordSrtText`, `formatChordStart` (Task 1); `_songChanges.open/shown/editChords`, `_songNewEntry`, `_showSongChords`, `_renderSongChanges` (Task 3).
- Produces: `window.undoLastTap()`, `window.nudgeTapStart(delta: number)`, `window.tapStartHere()`; `_renderTapPosition()`.

Markup inside `#tapPanel`, right after `#tapChord`; Undo goes before Done:

```html
<span id="tapPosition">starts <span id="tapStart">—</span>
  <button type="button" id="tapEarlierBtn" class="lang-tool-btn" aria-label="Start 0.05 s earlier" onclick="nudgeTapStart(-0.05)">−0.05 s</button>
  <button type="button" id="tapLaterBtn" class="lang-tool-btn" aria-label="Start 0.05 s later" onclick="nudgeTapStart(0.05)">+0.05 s</button>
  <button type="button" id="tapHereBtn" class="lang-tool-btn" onclick="tapStartHere()">Start here</button></span>
<button type="button" id="tapUndoBtn" class="lang-tool-btn" onclick="undoLastTap()">Undo last tap</button>
```

Behaviour:
- `startTapAlong`: `_requireSelf()` (its prompt is "Set up your repo to save changes."), read-only → `_tapMessage("This song is from the other user's library and is read-only.")`, then `await _songChanges.open(link)` (failure → `_tapMessage("Couldn't load this song's chord track. Try again.")`), `_tap = { link, session: createTapEditSession(chordLinesOf(chords)) }`.
- `tapChordNow`: `session.tap(getCurrentTime() || 0, chord)`; the count line reads `${taps} chord(s) tapped`; recent chords as today.
- `_renderTapPosition()` runs after every tap, undo or move and from `_notationTick()` while tap mode is on: `#tapStart` = `formatChordStart(line.start)` of `session.target(now)`; with no target it shows `—` and the three buttons are disabled.
- `nudgeTapStart(d)` → `session.move(now, start + d)`; `tapStartHere()` → `session.move(now, getCurrentTime())`; a refusal goes to `_tapMessage`.
- `undoLastTap` → `session.undo()`; a refusal goes to `_tapMessage` (`No taps to undo.`).
- `finishTapAlong`: `session.changes() === 0` → stop, `No chords were tapped.`; `finish(now)` refused → `_tapMessage(reason)` and tap mode stays; else `editChords(link, chordSrtText(lines), session.changes(), await _songNewEntry(link))`, `_showSongChords`, `_renderSongChanges`, stop, `Done. Press Save changes to save your chords.`
- `cancelTapAlong` drops the session (nothing kept). The ended-tap-mode messages stay as they are today.
- `_addChordLines` refuses with `Error('Finish or cancel tap mode first.')` while tap mode is on for that song.
- `_hasUnsavedOpenWork()` returns true while tap mode has `changes() > 0`.

- [ ] **Step 1: Write the failing browser test** `tests/browser/music-chord-editing.cjs`, scenario `tapAnywhere` (signed in, `fakeScoreRepo` seeded with the testVideo01 chord file = `chordSrt`, the song opened through `addSongFromLink`, time set with `window.__yt.time`):
  - Tap `Em` at 4: the setter shows `0:04.00`; `+0.05 s` twice → `0:04.10`; **Start here** at 4.2 → `0:04.20`.
  - Tap `Dm` at 5.02 (replaces Am); **Undo last tap** → the setter shows `0:04.20` again; the count reads `1 chord tapped`.
  - Done: no commit; `#songSaveBtn` reads `Save changes (4)` (one tap, two nudges, one Start here); the line list shows `Em`.
  - Save: one commit; the chord file is `C 1–3, G 3–4.2, Em 4.2–5, Am 5–7, F 7–9`, numbered 1..5.
  - A new tap session at time 3.5, before any tap: the setter shows `0:03.00` (G, the chord playing now).
  - In that session tap `A` at 10, set the time to 9 and press Done: the message is `Play past the last tapped chord, then press Done.` and tap mode stays. Cancel.
  - Import during tap mode is still refused; `window._addChordLines` during tap mode rejects `Finish or cancel tap mode first.`
  - `assert.deepEqual(errors, [])`.

- [ ] **Step 2: Run it to verify it fails**

Run: `CUPITOR_PLAYWRIGHT=… CUPITOR_CHROME_PATH=… node tests/browser/music-chord-editing.cjs`
Expected: exit 1 (`#tapStart` not found).

- [ ] **Step 3: Implement** the behaviour above; remove `createTapSession` and its jest tests.

- [ ] **Step 4: Run the checks**

Run: `npx jest --no-watchman --forceExit public/language/chord-track.test.js`, `node scripts/build-page-scripts.cjs --check`, then each of `music-chord-editing.cjs`, `music-local-saves.cjs`, `music-local-player.cjs` (one at a time).
Expected: PASS / exit 0.

- [ ] **Step 5: Commit**

```bash
git add public/language/language.js public/language/chord-track.js public/language/chord-track.test.js public/language.html public/language.css tests/browser/music-chord-editing.cjs
git commit -m "Tap mode: tap anywhere, undo the last tap and set the tapped chord's start"
```

---

### Task 5: Edit row for the chord playing now

**Files:**
- Modify: `public/language/language.js`, `public/language.html`, `public/language.css`
- Modify: `tests/browser/music-chord-editing.cjs`

**Interfaces:**
- Consumes: `chordLinesOf`, `chordIndexAt`, `moveChordStart`, `renameChord`, `deleteChord`, `chordSrtText`, `formatChordStart` (Task 1); `_songChanges.shown/editChords`, `_songNewEntry`, `_showSongChords`, `_renderSongChanges` (Task 3).
- Produces: `_refreshChordEditRow()`; `window.nudgeChordStart(delta)`, `window.chordStartHere()`, `window.renameChordNow()`, `window.deleteChordNow()`.

Markup in `#chordTools`, before `#tapPanel`:

```html
<div id="chordEditRow" hidden>
  <span class="chord-edit-name"></span> starts <span class="chord-edit-start"></span>
  <button type="button" id="chordEarlierBtn" class="lang-tool-btn" aria-label="Start 0.05 s earlier" onclick="nudgeChordStart(-0.05)">−0.05 s</button>
  <button type="button" id="chordLaterBtn" class="lang-tool-btn" aria-label="Start 0.05 s later" onclick="nudgeChordStart(0.05)">+0.05 s</button>
  <button type="button" id="chordHereBtn" class="lang-tool-btn" onclick="chordStartHere()">Start here</button>
  <button type="button" id="chordRenameBtn" class="lang-tool-btn" onclick="renameChordNow()">Change chord</button>
  <button type="button" id="chordDeleteBtn" class="lang-tool-btn" onclick="deleteChordNow()">Delete</button>
</div>
```

Behaviour:
- `_refreshChordEditRow()` runs from `_notationTick()`, after every chord change and on song open. It shows the row only when: a music song player view is open, `_dsHasSelf()`, the song is not read-only, tap mode is off, `_songChanges.shown(link)` exists, and `chordIndexAt(lines, getCurrentTime() || 0) >= 0`. It sets the name (the line's first text line) and `formatChordStart(start)`. It touches the DOM only when the index, start or text changed.
- Each action works on the chord at `getCurrentTime()` at the moment of the click: nudges → `moveChordStart(lines, i, start ± 0.05)`; Start here → `moveChordStart(lines, i, getCurrentTime())`; Change chord → `prompt('Change chord to', text)` (null → nothing) then `renameChord`; Delete → `deleteChord` (no confirm: it is a waiting change). A refusal → `_tapMessage(reason)`. Success → `editChords(link, chordSrtText(result.lines), 1, await _songNewEntry(link))` (the save writes the file with the base's line endings), `_showSongChords`, `_renderSongChanges`, `_refreshChordEditRow`.
- Layout: the row wraps inside the chord row. It follows the Score panel's More… rule only if it crowds the row at 360 px (builder's call; note it in the commit message).

- [ ] **Step 1: Add the failing scenarios** to `music-chord-editing.cjs` (each on a fresh page, set up as in Task 4):
  - `editRow`: a click on line `Am` in `#youtubeCaptionPanel` (the click seeks to 5) shows `Am starts 0:05.00`. Set `window.__yt.time = 4.999`: it still shows `Am`. `−0.05 s` → `0:04.95`. **Change chord** (`window.prompt = () => 'Am7'`) → the row and the line list show `Am7`. Pause on G (time 3.5), **Delete** → C now lasts until 4.95. The button reads `Save changes (3)`. Save → one commit: `C 1–4.95, Am7 4.95–7, F 7–9`, numbered 1..3.
  - `editRowLimits`: on G (time 3.5), `−0.05 s` clicks move it down to `0:01.05`; one more click shows `Can't move it onto or past the chord before.` and the start stays `0:01.05`.
  - `editRowHidden`: signed out, the row is hidden on a song; on a read-only song (an srts entry with `readOnly: true`) it is hidden; in tap mode it is hidden.
  - `survivesReload`: after an edit, reload the page and open the song: the line list shows the edited chord, the button reads `Save changes (1)`, no commit.

- [ ] **Step 2: Run to verify it fails**

Run: `… node tests/browser/music-chord-editing.cjs`
Expected: exit 1 (`#chordEditRow` not found).

- [ ] **Step 3: Implement** the behaviour above.

- [ ] **Step 4: Run the checks**

Run: `node scripts/build-page-scripts.cjs --check`, then `music-chord-editing.cjs`, `music-chord-line-click.cjs`, `music-hidden-controls.cjs`, `music-phone-picker.cjs` (one at a time).
Expected: exit 0 each.

- [ ] **Step 5: Commit**

```bash
git add public/language/language.js public/language.html public/language.css tests/browser/music-chord-editing.cjs
git commit -m "Song player: edit row nudges, moves, renames or deletes the chord playing now"
```

---

### Task 6: Songs list marks songs with unsaved changes

**Files:**
- Modify: `public/language/language.js` (`_renderSongList`), `public/language.css`
- Modify: `tests/browser/music-chord-editing.cjs`

**Interfaces:**
- Consumes: `_songChanges.pending()` (Task 2).
- Produces: in each `.song-row`, a `<span class="song-tag song-unsaved">Unsaved changes</span>` for a link with `count > 0`. A song that exists only as waiting changes (`entry` set, no index entry) is listed too: `{ link, name: entry.name, source: entry.source }` is added to the list given to `filterSongs`, so the filter works on it. Rows with a tag use the same title + tag layout as the local tag.

- [ ] **Step 1: Add the failing scenario** `songsListMark`: with a waiting change on testVideo01, `openSongsDialog()` shows `Unsaved changes` on that row only. After Save, reopening the dialog shows no tag. A new local song with only waiting changes (picked file, Bar 1 set via `window._songChanges.editScore`, page reloaded) is listed with `On this device` and `Unsaved changes`.

- [ ] **Step 2: Run to verify it fails**

Run: `… node tests/browser/music-chord-editing.cjs`
Expected: exit 1 (no `.song-unsaved`).

- [ ] **Step 3: Implement** the mark and the listing in `_renderSongList`.

- [ ] **Step 4: Run the checks**

Run: `music-chord-editing.cjs`, `music-songs.cjs`, `music-local-songs-list.cjs` (one at a time).
Expected: exit 0 each.

- [ ] **Step 5: Commit**

```bash
git add public/language/language.js public/language.css tests/browser/music-chord-editing.cjs
git commit -m "Songs list: mark songs with unsaved changes"
```

---

### Task 7: Docs

**Files:**
- Modify: `docs/music-subject.md` (sections "Songs from files on your device", "Chord track", "Fill chords from score", "Song score")

**Interfaces:**
- Consumes: the copy and behaviour of Tasks 3–6.

- [ ] **Step 1: Rewrite those sections to describe the current behaviour only:**
  - Tap anywhere (the three tap rules); Undo last tap; the tap position setter and what it acts on; Done keeps the taps as waiting changes.
  - The edit row and its five actions; neighbours' starts can't be crossed; Delete gives the time to the chord before.
  - Song changes (chords, score, Fill chords, import) wait on the device per user, repo and language and survive a reload. **Save changes (N)** writes the chord file and the score file (and a new song's index entry) in one commit. The Songs list shows **Unsaved changes**.
  - The conflict message, **Reload theirs** and **Keep mine**.
  - Signed out or another user's song: no edit row; tapping asks to set up the repo.
  - Remove every sentence about 5-second timing saves, saves on leaving or closing, "Saved score", "redo your last change", "Each tap ends the last chord", "only add lines after the end" for tapping (importing still adds after the end), and the first-save-creates-an-empty-track wording that no longer holds.

- [ ] **Step 2: Check the docs against the code**

Run: `grep -n "5 seconds\|redo your last change\|Saved score\|Press \*\*Done\*\* to save" docs/music-subject.md`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add docs/music-subject.md
git commit -m "Docs: chord editing and saving song changes on request"
```
