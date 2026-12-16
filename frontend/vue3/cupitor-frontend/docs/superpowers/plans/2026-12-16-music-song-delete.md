# Deleting a Song Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Delete button on each of the user's own songs in the Songs dialog removes the song's index entry, chord file and score file from GitHub in one commit, keeps its clips, and drops its unsaved device edits.

**Architecture:** Two pure pieces are unit-tested on their own: `discard(link)` on the song score store (`song-score.js`) and the index helpers `sameSongLink` / `songIndexWithout` (`music-song.js`). `language.js` adds `_deleteSong(link)`, which uses them, one `GitHubUtils.commitMultipleFiles` call and the existing in-memory clean-up, and gives `_renderSongList` an optional `onDelete` that only the Songs dialog passes.

**Tech Stack:** Plain ES modules + jQuery/jQuery UI in `public/language/`, Jest for modules, Playwright browser scripts in `tests/browser/`.

**Spec:** `docs/superpowers/specs/2026-12-16-music-song-delete-design.md`

## Global Constraints

- Confirm text: `Delete "<song>" from GitHub? This removes its chords and score and can't be undone here.` (`<song>` is `songTitle(entry)`, the title the row shows.)
- Signed out: `Set up your repo to save changes.` (through `_requireSelf()`, before the confirm).
- One commit (`commitMultipleFiles`) removes the `index.json` entry (merged on the file as it is then), the chord file `<name>.music.srt` (`<name>.${CHORD_LANG}.srt`) and the score file `<name>.notation.json`; a file already gone is skipped.
- Clips in playlists stay (no `removeVideoFromAllPlaylists`).
- Own songs only; songs from the other user's library get no Delete button. A click on Delete never opens the song.
- Pending device edits for the song are dropped, behind one helper `_dropPendingSongChanges(link)` (the `music-chord-editing` branch extends it with its pending-changes `discard(link)` when the branches meet).
- If the deleted song is open in the player, the player closes; the song disappears from the Songs dialog and search at once.
- Test commands: jest `npx jest --no-watchman --forceExit <paths>`; page bundle `node scripts/build-page-scripts.cjs --check`; browser tests one at a time with the sandbox off: `CUPITOR_PLAYWRIGHT="$PWD/node_modules/playwright/index.mjs" CUPITOR_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/browser/<file>.cjs` (exit code is the result).
- `docs/music-subject.md` gets a short section on deleting a song (current behaviour only, no history).
- Paths: own repo folder is `_langRepoDir()` (`db/language/music`); files live in `${_langRepoDir()}/srts/`.

## Review Focus

1. A score change waiting on its 5 s timer, or a save already in flight, when the song is deleted: the score file must not come back after the delete commit. (Task 1 `discard` tests; Task 2 browser waits past the timer.)
2. Tap mode open on the song being deleted: pressing Done afterwards must not recreate the song. Tap mode ends. (Task 2 browser.)
3. A local song whose link differs only in letter case from its index entry: the entry is still removed (match by stem key). (Task 1 jest.)
4. The song is minimized (player closed, "Return to player" showing): the Return button goes away and nothing reopens the deleted song. (Task 2 browser.)
5. The commit fails (network / GitHub error): the user sees `Couldn't delete this song. Nothing was changed on GitHub.`, the song stays in the list and in `window.srts`. (Task 2 browser.)

---

### Task 1: Store `discard` and the index helpers

**Files:**
- Modify: `public/language/song-score.js`
- Modify: `public/language/music-song.js`
- Test: `public/language/song-score.test.js`, `public/language/music-song.test.js`

**Interfaces:**
- Produces:
  - `store.discard(link: string) -> Promise<void>` on the object `createSongScoreStore` returns. Stops the song's timer, raises its `gen` (so queued saves and the in-flight save's result are ignored), clears `dirty`, removes the record from the map and always calls `storage.remove(link)` (also when the song was never opened). Resolves after the song's save chain settles, so a save in flight has finished before the caller commits.
  - `sameSongLink(a: string, b: string) -> boolean` in `music-song.js`: local links (`local:` prefix) compare by `localSongStemKey` of the stem; any other link by `===`.
  - `songIndexWithout(list: Array, link: string) -> Array` in `music-song.js`: a new array without every entry where `!entry.readOnly && sameSongLink(entry.link, link)`. Entries from the other library (`readOnly: true`) stay.

- [ ] **Step 1: Write the failing tests**

In `song-score.test.js` (use the file's `setup`, `wait`, `settle`, `github().held/release`):

```js
test('discard drops a waiting change and its device copy', async () => {
  const { store, gh, storage } = setup({ a: text(score) })
  const { gen } = await store.open('a')
  store.queueTiming('a', withAnchor(score, 5), gen)
  expect(storage.get('a')).toBeTruthy()
  await store.discard('a')
  expect(storage.get('a')).toBeUndefined()
  await wait(SONG_SCORE_DELAY_MS + 10)
  await store.flush()
  expect(gh.write).not.toHaveBeenCalled()
})
test('discard waits for a save in flight and keeps nothing after it', async () => {
  // gh.held = true; replace(...) starts a write; discard() is still pending
  // until gh.release(); after it resolves storage.get('a') is undefined and
  // gh.write was called once.
})
test('discard of a song never opened clears its device copy', async () => {
  // storage.set('a', { notation: score, base: null }); await store.discard('a');
  // expect(storage.get('a')).toBeUndefined()
})
```

In `music-song.test.js`:

```js
describe('songIndexWithout', () => {
  test('removes the YouTube song and keeps the rest', () => {
    const list = [{ link: 'a', name: 'A' }, { link: 'b', name: 'B' }]
    expect(songIndexWithout(list, 'a')).toEqual([{ link: 'b', name: 'B' }])
    expect(list).toHaveLength(2)
  })
  test("keeps the other library's entry with the same link", () => {
    const list = [{ link: 'a', readOnly: true }, { link: 'a', readOnly: false }]
    expect(songIndexWithout(list, 'a')).toEqual([{ link: 'a', readOnly: true }])
  })
  test('a local song matches its entry in any letter case', () => {
    expect(songIndexWithout([{ link: 'local:Moon River' }], 'local:moon river')).toEqual([])
  })
})
test('sameSongLink', () => {
  expect(sameSongLink('local:Moon River', 'local:MOON RIVER')).toBe(true)
  expect(sameSongLink('abc', 'ABC')).toBe(false)
  expect(sameSongLink('local:x', 'x')).toBe(false)
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx jest --no-watchman --forceExit public/language/song-score.test.js public/language/music-song.test.js`
Expected: FAIL (`store.discard is not a function`, `songIndexWithout` not exported).

- [ ] **Step 3: Implement `discard` in `song-score.js` and add it to the returned object; implement `sameSongLink` and `songIndexWithout` in `music-song.js`**

Add a line to the store's header comment describing `discard`. `music-song.js` already imports from `local-song.js`; import `isLocalSongLink` and `localSongStemKey` there.

- [ ] **Step 4: Run them to verify they pass**

Run: `npx jest --no-watchman --forceExit public/language/song-score.test.js public/language/music-song.test.js`
Expected: PASS, no other test in the files broken.

- [ ] **Step 5: Commit**

```bash
git add public/language/song-score.js public/language/song-score.test.js public/language/music-song.js public/language/music-song.test.js
git commit -m "Song score store can discard a song; index helpers for removing a song"
```

---

### Task 2: Delete button and the delete flow

**Files:**
- Modify: `public/language/language.js` (`_renderSongList`, `openSongsDialog`, new `_dropPendingSongChanges`, new `_deleteSong`; import `songIndexWithout`, `sameSongLink`)
- Modify: `public/language.css` (song list rows)
- Modify: `tests/browser/music-page.cjs` (`fakeScoreRepo` handles `delete: true`)
- Create: `tests/browser/music-song-delete.cjs`
- Modify: `docs/music-subject.md`

**Interfaces:**
- Consumes: `store.discard(link)`, `sameSongLink(a, b)`, `songIndexWithout(list, link)` from Task 1.
- Produces:
  - `_renderSongList($box, query, onPick, onDelete = null)`. Each song is a `<div class="song-item">` holding the existing `<button class="lang-tool-btn song-row">` (unchanged content, so existing tests that read `.song-row` text keep passing) and, only when `onDelete` is given and `!song.readOnly`, a sibling `<button type="button" class="song-delete">Delete</button>` with `aria-label` `Delete <title>`. Its click calls `onDelete(song.link)` and never reaches the row's open handler. `_searchSongs` passes no `onDelete`.
  - `async function _dropPendingSongChanges(link) -> Promise<void>`: `await _songScores.discard(link)`; if `_tap && sameSongLink(_tap.link, link)`, `_tapStop()`.
  - `async function _deleteSong(link) -> Promise<boolean>` (true when the song is gone).

- [ ] **Step 1: Teach `fakeScoreRepo` about deletes**

In `tests/browser/music-page.cjs`, a file with `delete: true` is removed from `window.__repo.files` when present (recorded in `commits` as `{ path, at, deleted: true }` and in that commit's batch) and skipped when absent. Add `window.__repo.failNext` (when true, the next commit throws `new Error('GitHub API error 502: Bad Gateway')` and resets it). Update the helper's comment.

- [ ] **Step 2: Write the failing browser test `tests/browser/music-song-delete.cjs`**

Pattern: `music-songs.cjs` / `music-clip-score.cjs`. `openMusicPage(browser, { width: 1280, height: 720, signedIn: true })`, wait for `testVideo01..03` in `window.srts`. Seed `fakeScoreRepo` with `db/language/music/srts/index.json` (the three own entries as JSON), and for `testVideo03` and `testVideo02` their `<name>.music.srt` (`chordSrt`); a `<name>.notation.json` only for `testVideo03`. Push a read-only song `{ link: 'otherSong01', name: 'Ch || Other Song || otherSong01', readOnly: true, src: 'other' }` into `window.srts`. Stub `window.confirm` (records messages in `window.__confirms`, answers `window.__confirmAnswer`) and `window.alert` (records in `window.__alerts`). Put a clip of `testVideo03` in `window._recordings['Songs']` (shape as in `openMusicClipPractice`). Assertions, in order:

1. Songs dialog: `.song-delete` count is 3; the `Other Song (other library)` item has no `.song-delete`; `.song-row` texts are unchanged.
2. Cancel: `__confirmAnswer = false`, click Delete on `ROBINSON CRUSOE`. `__confirms` is exactly `['Delete "ROBINSON CRUSOE" from GitHub? This removes its chords and score and can\'t be undone here.']`; `__repo.batches` is empty; dialog still open; `window.mediaBeingPlayed?.link` is not `testVideo03`.
3. Open `ROBINSON CRUSOE` from the dialog (player opens). Give it a waiting score change: `const { gen } = await _songScores.open('testVideo03'); _songScores.queueTiming('testVideo03', <notation from the seeded score>, gen)`. Click `#tapChordsBtn` so tap mode is on (`#tapPanel` visible).
4. Delete with `__confirmAnswer = true` from a freshly opened Songs dialog. Then: exactly one new batch, holding the index path, the chord path and the score path; `index.json` has no `testVideo03` and still has `testVideo01` and `testVideo02`; chord and score files are gone; the dialog list has no `ROBINSON CRUSOE` row; `window.srts` has no own `testVideo03`; `body` has neither `youtube-media-mode` nor `local-media-mode`, `window.mediaBeingPlayed` is null and `#returnToMediaPlayer` is hidden; `#tapPanel` is hidden; the pending entry for `testVideo03` is gone from `localStorage['cupitor:songScorePending:trexsatya/trexsatya.github.io:music']`; the `Songs` playlist clip is still there.
5. Wait 6 s, call `await _songScores.flush()`: still one batch, no score file.
6. Search: close the dialog, type `robin` in `#searchText`: `#result .song-list-empty` reads `No songs match`.
7. Already-gone file and minimized player: open `Höns i trädgård` (`testVideo02`), close it with `#youtubeClosePlayer` (Return button shows), delete it: one new batch with the index and chord paths only, no alert; `#returnToMediaPlayer` hidden, `window.mediaBeingPlayed` null.
8. Commit fails: `__repo.failNext = true`, delete `HARRY POTTER…` (`testVideo01`): `__alerts` ends with `Couldn't delete this song. Nothing was changed on GitHub.`; its row and its `window.srts` entry are still there.
9. Signed out: a second `openMusicPage(browser, { width: 1280, height: 720 })` with `window.cupitorShowSetupPrompt` stubbed to record messages and `confirm` stubbed. Click a `.song-delete`: the prompt got `Set up your repo to save changes.`; `confirm` was not called.
10. `errors` is `[]` on both pages. Print one line on success; `process.exitCode = 1` on failure.

- [ ] **Step 3: Run it to verify it fails**

Run (sandbox off): `CUPITOR_PLAYWRIGHT="$PWD/node_modules/playwright/index.mjs" CUPITOR_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/browser/music-song-delete.cjs; echo exit=$?`
Expected: `exit=1`, failing at assertion 1 (no `.song-delete`).

- [ ] **Step 4: Implement in `language.js`**

`_renderSongList` and `openSongsDialog` as in Interfaces. The dialog's `onDelete` is `async link => { if (await _deleteSong(link)) draw() }`.

`_deleteSong(link)`, in this order:
1. `if (!_requireSelf()) return false` — before the confirm.
2. `entry = _songEntry(link)`; no entry or `entry.readOnly` → return false.
3. `confirm(...)` with the Global Constraints text; cancelled → return false.
4. `await _dropPendingSongChanges(link)`.
5. `const context = _dsCaptureSourceContext()`; one `window.GitHubUtils.commitMultipleFiles({ ..._dsWriteTarget(), commitMessage: \`music: delete song — ${name}\`, files })` where `name = _nfc(entry.name)` and `files` are: `index.json` with `getContent(current)` that calls `context.assertCurrent()`, parses with `parseRemoteList(current, 'index.json')`, returns `null` when `songIndexWithout` removed nothing, else `JSON.stringify(next, null, 2) + '\n'`; `{ path: <chord path>, delete: true }`; `{ path: <score path>, delete: true }`. `context.assertCurrent()` after. A throw → `alert("Couldn't delete this song. Nothing was changed on GitHub.")`, return false. `committed: false` (nothing left to remove) still counts as gone.
6. On this device: `window.srts = songIndexWithout(window.srts, link)`; delete `window.allSubtitles[link]`; `_cacheDeleteOne(link)` (log on failure, as `_deleteVideoByLink` does); `_newSongs.delete(link)`; remove the matching `#mp3Choice` option; `_chordLinesFor = null; _practiceChordVideo = null`.
7. Player: if `sameSongLink(window.mediaBeingPlayed?.link, link)`: `_minimizeMainMedia()` when a player view is open, then `window.mediaBeingPlayed = null` and `_updateMediaReturnButton()`.
8. Search: when `#result` shows song rows, set `_songSearchShown = null` and call `_searchSongs($('#searchText').val())`.
9. Return true.

Do not call `removeVideoFromAllPlaylists`. `language.css`: `.song-item` lays the row and the Delete button side by side (row grows, button does not); the button reads as a quiet danger action and fits a 390 px phone.

- [ ] **Step 5: Run the new test, then the neighbours, to verify they pass**

Run each, one at a time (sandbox off), with the command from Step 3 for: `music-song-delete.cjs`, `music-songs.cjs`, `music-local-songs-list.cjs`, `music-song-notation.cjs`.
Expected: `exit=0` for each.

Run: `npx jest --no-watchman --forceExit public/language` and `node scripts/build-page-scripts.cjs --check`
Expected: all pass; bundle check clean.

- [ ] **Step 6: Document it**

In `docs/music-subject.md`, under `## Songs`, add `### Deleting a song`: each of your own songs in the Songs dialog has a **Delete** button (songs from the other user's library have none); it asks the confirm text; one commit removes the song from the list and deletes its chord track and score; unsaved score changes and tap mode for it on this device are dropped; an open player closes; clips made from it stay in their playlists with their own score and an empty chord row, and a local song's clip still asks for its file; signed out it says `Set up your repo to save changes.`

- [ ] **Step 7: Commit**

```bash
git add public/language/language.js public/language.css tests/browser/music-page.cjs tests/browser/music-song-delete.cjs docs/music-subject.md
git commit -m "Songs dialog: delete one of your own songs with its chords and score"
```
