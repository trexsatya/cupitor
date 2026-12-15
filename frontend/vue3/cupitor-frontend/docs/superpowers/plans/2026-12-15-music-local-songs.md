# Local Songs in the Music Subject Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the music subject, a local MP3, WAV or MP4 file is a song like a
YouTube song. It has a chord track, a song score and clips. Clips play in
Playlists and Practice.

**Architecture:**
- A new pure module `local-song.js` owns local song identity (link, match
  key, base name) and the session file list.
- A new pure module `song-media.js` gives the music panels one media
  interface over either the YouTube player or a native `<audio>`/`<video>`
  element.
- `language.js` replaces its YouTube-only gates (`source === 'link'`,
  `youtube-media-mode`, direct `ytPlayer` calls) with those modules.
  Saving, conflict handling and the song score store are reused unchanged.

**Tech Stack:** Plain ES modules in `public/language/`, jQuery, jest unit
tests beside modules, Playwright browser tests in `tests/browser/*.cjs`.

**Spec:** `docs/superpowers/specs/2026-12-15-music-local-songs-design.md`.
A code map with file:line for every YouTube-only spot is in
`/private/tmp/claude-502/s/932167099744/scratchpad/local-media-map.md`.
It is a guide; the code is the truth.

## Global Constraints

- Sources are `public/language/*.js`, `public/language.html` and
  `public/language.css`. `public/music-render.js` changes only through
  options. If a caption-sidebar change is needed, rebuild the page bundle
  with `node scripts/build-page-scripts.cjs`.
- Local song link: `'local:' + stem`, with the stem in NFC. The stem is the
  file name without `.mp3`, `.wav` or `.mp4`, matched case-insensitively.
  Match key: `stem.normalize('NFC').toLowerCase()`.
- Index entry: `{ link: 'local:<stem>', name: <base>, source: 'local' }`.
- Base name: `On this device || <sanitizeFilenameSegment(stem, 60)> || local-<hex8>`.
  `hex8` is the first 8 lowercase hex digits of the SHA-256 of the UTF-8
  match key.
- Exact copy:
  - tag: `On this device`
  - song prompt: `Pick <stem> (MP3, WAV or MP4) to open this song`
  - clip prompt: `Pick <stem> to play this clip`
  - wrong file: `That is <file name>; this song needs <stem>.`
- The first chord save and the first score save of a local song both create
  its index entry. "Save a chord first" never shows for a local song.
- The chord add-only rule, the song score store's base and gen rules, and
  `_requireSelf` / read-only refusals apply unchanged to local songs.
- In music, picking media never opens the companion-subtitle picker.
  Picked `.srt` / `combined.json` files are ignored there. The local caption
  panel's "Open an SRT file" option is hidden in music. Speech subjects keep
  today's local media flow, keys and speak-over identity.
- No path builds a YouTube URL from a `local:` link. `loadYoutubeVideo` is
  never called with a `local:` link.
- A local clip card whose file is missing never gets skipped silently. It
  stops on the clip prompt.
- `music-bed.js` also uses a `local:` prefix. Do not share or change its
  helpers.
- Docs (`docs/music-subject.md`) describe the current behaviour only, with
  no history.

## Review Focus

1. The same song from a differently cased or differently extended file
   (`Song.MP3` vs `song.wav`) must open the same song. Pinned in Task 1 and
   Task 4.
2. A page reload empties the session file list. Opening a local song or clip
   afterwards must prompt, never call YouTube or throw. Pinned in Task 5 and
   Task 6.
3. An audio-only file has a NaN duration until its metadata loads. Fill and
   the score panel must not clamp everything away or throw. Pinned in Task 2
   and Task 4.
4. Speech subjects' local media must not change. Pinned in Task 4: run
   `tests/browser/local-file-picker.cjs`, `local-media-subtitles.cjs` and
   `local-speakover.cjs` unchanged.
5. A signed-out guest, or a song from the other library, is read-only. Tap
   Done and score saves are refused with today's messages, with no entry
   created. Pinned in Task 3.

---

### Task 1: Local song identity and the session file list

**Files:**
- Create: `public/language/local-song.js`
- Create: `public/language/local-song.test.js`
- Modify: `public/language/music-song.js` (`chordCaptureDetail` accepts local songs)
- Modify: `public/language/music-song.test.js`

**Interfaces:**
- Produces:
  - `isLocalSongLink(link: string) -> boolean`: true for `'local:'` links.
  - `localSongStem(fileName: string) -> string`: strips `.mp3`, `.wav` or
    `.mp4` (any case) and returns NFC.
  - `localSongKey(fileNameOrStem: string) -> string`: the match key.
  - `localSongLink(fileName: string) -> string`
  - `localSongBaseName(stem: string) -> Promise<string>`: uses
    `crypto.subtle.digest('SHA-256', …)`.
  - `songFromLocalFile(fileName: string) -> { videoId: link, videoTitle: stem, channel: 'On this device', local: true }`
  - `findLocalSong(srts: object[], fileName: string) -> entry | null`:
    matches any `local:` entry by key. The own library (not `readOnly`)
    wins over the other library.
  - `createLocalFileList() -> { add(files: File[]): void, fileFor(link: string): File | null, clear(): void }`:
    only `.mp3`, `.wav` and `.mp4` files are kept, keyed by match key. A
    later pick replaces an earlier one with the same key.
  - `chordCaptureDetail(song, lines)`: for `song.local`, it returns
    `source: 'local'` with no `videoUrl`, and `baseName` from
    `localSongBaseName`. It becomes async only if needed. If so, update its
    single caller in `language.js` in this task.
  - `pushCapturedSubtitlesBatched` must use `detail.baseName` when present
    instead of `buildCapturedSubtitleBaseName(detail)`. Change it in this
    task (`language.js`, see map §2) with no other behaviour change.

- [ ] **Step 1: Write failing tests** in `local-song.test.js`:
  - `localSongKey('Moon River.MP3') === localSongKey('moon river.wav')`
  - `localSongLink('Moon River.mp3') === 'local:Moon River'`
  - NFC: `localSongKey('Höns.mp3') === localSongKey('Höns.mp4')`
  - `await localSongBaseName('Moon River')` matches
    `/^On this device \|\| Moon River \|\| local-[0-9a-f]{8}$/` and is the
    same for `'moon river'`.
  - a stem with `/:*?"<>|` gives a base with none of those characters
  - `findLocalSong([{link:'local:Moon River', name:'x', readOnly:true}, {link:'local:moon river', name:'y'}], 'MOON RIVER.wav').name === 'y'`
  - the file list keeps `a.mp3`, ignores `a.srt`, and `fileFor('local:A')`
    returns the mp3. A second `A.wav` replaces it.
  - In `music-song.test.js`: `chordCaptureDetail(songFromLocalFile('Moon River.mp3'), lines)`
    has `source: 'local'`, no `videoUrl`, and the base from
    `localSongBaseName`.
- [ ] **Step 2:** Run `npx jest --no-watchman public/language/local-song.test.js public/language/music-song.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the interfaces above.
- [ ] **Step 4:** Run the same command. Expected: PASS. Run the
  `music-song` and `subtitle-naming` tests too.
- [ ] **Step 5:** Commit: `L1: local song identity and the session file list`.

### Task 2: One media interface for the music panels

**Files:**
- Create: `public/language/song-media.js`, `public/language/song-media.test.js`
- Modify: `public/language/language.js`. Wire the song panel, the player
  panel, the Practice panel and the Fill clamp through it. These are every
  `ytPlayer` call listed in map §1 "Time sources", including
  `getVideoDuration`.

**Interfaces:**
- Produces:
  - `createSongMedia({ youtube: () => player })`
  - `createSongMedia({ element: () => HTMLMediaElement })`
  - Both return
    `{ kind: 'youtube'|'local', time(): number, seek(t: number): void, play(): void, pause(): void, holdMute(): () => void, duration(): number | null }`.
  - `duration()` returns null when it is not finite.
  - `holdMute()` mutes and returns a release function. Mute holds stack:
    the player is unmuted only when every hold is released. YouTube keeps
    today's `youtubeMuteHolds` behaviour.
  - In `language.js`: `_songMedia()` returns the interface for whichever
    player is on screen (local when `mediaBeingPlayed.source === 'local'`).
    Every notation-panel `getVideoTime` / `seekVideo` / `pauseVideo` /
    `muteVideo` / `getVideoDuration` callback uses it.

- [ ] **Step 1: Failing tests** with a fake element (`currentTime`,
  `duration`, `muted`, `play`, `pause`) and a fake YouTube player:
  - `time()` and `seek()` round-trip
  - `duration()` is null for NaN and Infinity
  - two `holdMute()` calls with one release stay muted; both releases
    unmute
  - a muted-before-hold element stays muted after release
- [ ] **Step 2:** Run the jest file. Expected: FAIL.
- [ ] **Step 3:** Implement `song-media.js` and switch the `language.js`
  callbacks to `_songMedia()`. YouTube behaviour must not change.
- [ ] **Step 4:** Run the jest file, then the browser tests
  `music-song-notation.cjs`, `music-play-along.cjs`, `music-clip-score.cjs`
  and `music-practice-split.cjs`, one at a time. Expected: all PASS.
- [ ] **Step 5:** Commit: `L2: one media interface for the music panels`.

### Task 3: Saving chords and scores for a local song

**Files:**
- Modify: `public/language/language.js`: `_saveChordLines`,
  `_writeSongScore`, `_songEntry`, `finishTapAlong`, `addSongFromLink`'s
  `_newSongs` use.
- Create: `tests/browser/music-local-saves.cjs`, plus a helper
  `makeWav(seconds)` in `tests/browser/music-page.cjs` that builds a silent
  PCM WAV buffer for `setInputFiles`.

**Interfaces:**
- Consumes: Task 1 (`songFromLocalFile`, `localSongBaseName`,
  `chordCaptureDetail`, `isLocalSongLink`).
- Produces:
  - `_saveChordLines(link, lines)` creates the entry for a `local:` link
    from `songFromLocalFile`. It never uses `songFromOembed` or
    `fetchSrtIndexEntry` with YouTube semantics for local links. The index
    lookup by link is still allowed.
  - `_writeSongScore(link, …)` for a `local:` link with no entry first
    creates the entry: an empty chord track, then the index entry, through
    the same `pushCapturedSubtitlesBatched` path. Then it writes the score.

- [ ] **Step 1: Failing browser test** `music-local-saves.cjs`, signed in,
  real clicks. A test-only hook may play the picked file:
  - Given the WAV file `Moon River - practice.wav` is picked through the
    "Open audio or video" chooser, when the learner taps `G` at 1 s and
    presses Done, then:
    - one commit writes
      `srts/On this device || Moon River - practice || local-<hex8>.music.srt`;
    - the index gains
      `{link:'local:Moon River - practice', source:'local'}`;
    - no URL in any request contains `youtube.com/oembed`.
  - Given a second local file with no chords, when a score is chosen in the
    Score panel, then its `.notation.json` is committed, its index entry
    exists, and "Save a chord first" never showed.
  - Given the page is signed out, when Done is pressed, then today's
    read-only refusal shows and no commit happens.
- [ ] **Step 2:** Run `node tests/browser/music-local-saves.cjs`. Expected:
  FAIL. The chord row is not shown yet in the local view, so for this task
  the test may call `window.tapChordNow` / `finishTapAlong` and the panel
  hooks directly. Task 4 switches the test to real clicks.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the new test and `music-add-song.cjs`. Expected: PASS.
- [ ] **Step 5:** Commit: `L3: chords and scores of a local song save to GitHub`.

### Task 4: The local player view in music

**Files:**
- Modify: `public/language.html`. Give the chord row, Score button and song
  notation panel a host visible in both `youtube-media-mode` and
  `local-media-mode`.
- Modify: `public/language.css` and `public/language/language.js`:
  `_songLink`, `_songNotationHere`, `_localMediaLayout`, `_placeChordRow`,
  `_syncSongNotation`, `_notationTick` for local, `loadLocalFiles`, and the
  local caption panel's Open SRT in music.
- Modify: `tests/browser/music-local-saves.cjs` (real clicks)
- Create: `tests/browser/music-local-player.cjs`

**Interfaces:**
- Consumes: Tasks 1–3, plus `_songMedia()` from Task 2.
- Produces:
  - `_songLink()` returns the song link for both sources. For local media
    it is `localSongLink(file name)`, not the per-file subtitle key.
  - Picking files in music adds every media file to the session list
    (`_localSongFiles`, a `createLocalFileList()` instance), then opens the
    first media file as a song, matched with `findLocalSong`.

- [ ] **Step 1: Failing browser test** `music-local-player.cjs`, real clicks,
  at 1280×720 and 390×844 mobile:
  - Given a WAV is picked in music, then:
    - the chord row and the Score button are visible;
    - the subtitle picker does not open;
    - no "Open an SRT file" option shows.
  - Given a song with chords, when it plays past 1 s, then the chord display
    shows `G`.
  - Given the Score is shown, when Bar 1 is pressed at 2 s, then Play
    notation follows the local element's time, and Note names work.
  - Given `Song.WAV` after `song.wav` was saved, then the same song opens
    with its chords.
  - Given the file's metadata has not loaded (duration NaN), when Fill is
    pressed, then lines are not clamped to 0 and nothing throws.
  - Speech subject: run `local-file-picker.cjs`, `local-media-subtitles.cjs`
    and `local-speakover.cjs` unchanged. Expected: PASS.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the new test, the three speech local tests and all
  `tests/browser/music-*.cjs`, one at a time. Expected: PASS.
- [ ] **Step 5:** Commit: `L4: the local player shows the chord row and the song score in music`.

### Task 5: Songs list, title search and Add a new song

**Files:**
- Modify: `public/language/language.js`: `_renderSongList`, `_playSong`,
  `_searchSongs`, `openSongsDialog`, `addSongFromLink`.
- Modify: `public/language.html` (the pick prompt; a file input for the
  prompt).
- Create: `tests/browser/music-local-songs-list.cjs`

**Interfaces:**
- Consumes: Task 1 file list, Task 4 song opening.
- Produces: `_playSong(link)` handles a `local:` link:
  - If the file is in the session list, it plays it as a local song.
  - Otherwise it shows the song prompt with a "Pick file" button.
  - A wrong pick shows the wrong-file message and keeps the prompt open.

- [ ] **Step 1: Failing browser test**, real clicks:
  - Given the index has `local:Moon River - practice`, when Songs opens, then
    that row reads `Moon River - practice` with the tag `On this device`.
  - Given no file was picked, when the row is clicked, then
    `Pick Moon River - practice (MP3, WAV or MP4) to open this song` shows.
    - When `other.wav` is picked, then
      `That is other.wav; this song needs Moon River - practice.` shows.
    - When the right file is picked, then the local player opens with its
      chords.
  - After that, clicking the row again opens directly, with no prompt.
  - The main search box finds the local song by title.
  - "Add a new song" offers both a YouTube link and a file on this device.
    The file path opens the chooser.
  - No request goes to YouTube for a `local:` link.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run it and `music-songs.cjs`. Expected: PASS.
- [ ] **Step 5:** Commit: `L5: local songs in the Songs list, search and Add a new song`.

### Task 6: Local clips in the Playlist player

**Files:**
- Modify: `public/language/recordings-merge.js` (`parseMediaUrl` returns
  `{kind:'local', link}` for `local:`) and its test.
- Modify: `public/language/language.js`: `_makeMusicClip`,
  `_addMusicClip`, `_cardHasVideoLink`, `_cardHasPlayableMedia`,
  `_playerCanPlay`, `_cardVideoId`, the playlist linked-media runner and
  its badge.
- Create: `tests/browser/music-local-clips.cjs`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces:
  - A local clip card is
    `{ mediaUrl: 'local:<stem>', mediaKind: 'local', mediaVideoId: 'local:<stem>', startTimestamp, endTimestamp, notation }`.
  - `_playLocalClip(card, { loop, speed, onEnd }) -> Promise<boolean>`
    plays the session file from start to end in a native element. It
    resolves false if the file is missing, after showing the clip prompt.
    Task 7 reuses it.

- [ ] **Step 1: Failing browser test**, real clicks:
  - Given a local song with a score, when Select and Send makes a clip from
    1 s to 3 s, then the card has `mediaKind:'local'` and a copy of the
    score.
  - Given the file is in the session list, when the playlist plays, then the
    element starts at 1 s and stops at 3 s, and the score panel and chords
    show.
  - Given a reload (empty list), when the playlist reaches the card, then
    `Pick Moon River - practice to play this clip` shows and the player does
    not advance.
    - When the file is picked, then that card plays.
  - `parseMediaUrl('local:x')` jest case.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run it, `music-clip-score.cjs` and `music-player-lines.cjs`.
  Expected: PASS.
- [ ] **Step 5:** Commit: `L6: local clips play in the Playlist player`.

### Task 7: Local clips in Practice

**Files:**
- Modify: `public/language/language.js`: the Practice manual-video play,
  toggle, clip-end watch, loop and the Practice notation panel deps; the
  video area for `.mp4` and the compact audio bar for audio.
- Create: `tests/browser/music-local-practice.cjs`

**Interfaces:**
- Consumes: `_playLocalClip` (Task 6) and `_songMedia()` (Task 2).

- [ ] **Step 1: Failing browser test**, real clicks, desktop and phone:
  - Given a local clip in Practice, when Play is tapped, then it plays from
    its start to its end. With Loop on it repeats. Speed 0.75× applies.
  - The score panel's Play notation and Note names work.
  - A speak-over take records and plays back. The microphone is faked as in
    `local-speakover.cjs`.
  - An `.mp4` clip shows video; a `.wav` clip shows the audio bar.
  - Given a reload, then the clip prompt shows. Picking the file resumes.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run it and `music-practice-layout.cjs`,
  `music-practice-split.cjs` and `music-clip-score.cjs`. Expected: PASS.
- [ ] **Step 5:** Commit: `L7: local clips play in Practice`.

### Task 8: Other paths and docs

**Files:**
- Modify: `public/language/language.js`: `getInfoAboutMedia`,
  `changeMediaIfNeededTo`, line links, and the YouTube branch of caption
  capture. Apply the "no YouTube URL for local" rule from the spec's
  "Other music paths".
- Modify: `docs/music-subject.md` (local songs: picking, Songs list, saves,
  clips, the prompts).
- Test: extend `tests/browser/music-local-songs-list.cjs`.

- [ ] **Step 1: Failing test:** given a local song is open, when the main
  search finds one of its chord lines and the hit is clicked, then the local
  song plays at that time if the file is there, or the song prompt shows.
  No `youtube.com` URL is opened or requested. Also add a jest or browser
  check that `getInfoAboutMedia` for a `local:` link has no youtube URL.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement and write the docs.
- [ ] **Step 4:** Run it plus all `tests/browser/music-*.cjs` and the full
  jest suite (`npx jest --no-watchman --forceExit`). Known unrelated
  failures: play-mcp, `tests/e2e/specs/test.js`,
  `tests/unit/language.spec.js`, `./test.js`, and anything under `dist/`
  or `.claude/worktrees/`.
- [ ] **Step 5:** Commit: `L8: local songs never use YouTube links; docs`.
