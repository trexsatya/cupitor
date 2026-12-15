# Music subject: chord tracks, clip notation and takes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add "music" as a study subject in the language app: any YouTube song gets a timed chord track, clips carry MusicXML notation with a playhead that follows the video, and learners record takes with music-friendly microphone settings.

**Architecture:** Pure logic goes in new small modules under `public/language/` (subject features, chord track, clip notation, song metadata), each with jest tests. `language.js` only wires them to the DOM. Notation reuses the music app's ES modules (`music-render.js`, `music-player.js`, `music-repeats.js`, `music-embellish-xml.js`, `music-encoding.js`, `music-index.js`) and lazily loads `/vendor/opensheetmusicdisplay.min.js` and `/vendor/tone.js` only in the music subject.

**Tech Stack:** Plain ES modules, jQuery, OpenSheetMusicDisplay, Tone.js, jest 27 (jsdom). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-15-music-chord-track-design.md` (read it; this plan argues from it).

## Global Constraints

- All paths are relative to `frontend/vue3/cupitor-frontend/`. Source lives in `public/language/`, `public/language.html`, `public/language.css` (see `AGENTS.md`). Never edit generated site output.
- Existing language subjects must behave exactly as before: every new gate defaults to "allowed" when a subject does not say otherwise.
- Language-only features in the music subject are **hidden, not shown-and-failing**: dictionary, translation, speech (TTS and dictation), word maps, rare words, stemming, Study calls, language AI features.
- No native app change. Browser only.
- Music app modules are reused, not copied. If one must change, the music app's own tests must still pass.
- MusicXML import limit: **200 KiB** (`200 * 1024` bytes, UTF-8). Sync already refuses cards over 256 KiB.
- Default tempo when a score has none: **90** bpm (matches `music-player.js`).
- Chord-track lines are only ever **added after the last existing line**. Existing lines are never renumbered or overwritten by tap-along or fill-from-score.
- Tests: `*.test.js` run with jest from `frontend/vue3/cupitor-frontend`: `npx jest <files> --runInBand`. Everything under `public/language` is already in CI (`deploy-site.yml`: `npx jest public/language public/github-utils.test.js`). Do not add `.mjs` tests (they need a workflow edit).
- Commits: on branch `music-chord-track`. In this environment `git commit` needs the sandbox disabled (writes under `.git`). End messages with the session's attribution lines.
- Copy rules: short, plain words. No jargon in UI text.

## Review Focus

1. **A language subject after the change** (e.g. `?lang=swedish`): every menu, button and background load exactly as before. Pinned by the `subject-features` default test and the `language-feature-tags` test (Task 2).
2. **Real chord sheet symbols** (`A/C#`, `N.C.`, `Cadd9`, `Dsus2`, `Bbm7b5`) are kept and only marked unknown, never rejected or altered. Pinned in Task 3.
3. **A tap before the end of the last chord line** is refused with a message, and nothing is renumbered. Pinned in Task 3.
4. **Scores with a pickup bar, repeats, or a time-signature change** map video time to the right written bar. Pinned in Task 7.
5. **Notation libraries fail to load (offline) or the score fails to render**: the panel shows a message; video, chords and takes keep working. Pinned in Task 8.

---

### Task 1: Music subject and feature flags

**Files:**
- Create: `public/language/subject-features.js`, `public/language/subject-features.test.js`
- Modify: `public/language/language-config.js:6-21`, `public/language/language-config.test.js`

**Interfaces:**
- Produces:
  - `SUBJECT_FEATURES = ['dictionary','translation','speech','wordMaps','rareWords','stemming','studyCalls','ai']`
  - `subjectCan(definition, feature) -> boolean`: `false` only when `definition?.capabilities?.[feature] === false`; unknown feature names throw.
  - `isMusicSubject(definition) -> boolean`: `definition?.name === 'music'`.
  - `disabledFeatures(definition) -> string[]` (subset of `SUBJECT_FEATURES`, in that order).
  - `LANGUAGES.music = { name:'music', code:'music', locale:'zxx', subtitleSuffix:'.music.srt', dictionary:null, capabilities:{ study:true, calls:false, morphology:null, dictionary:false, translation:false, speech:false, wordMaps:false, rareWords:false, stemming:false, studyCalls:false, ai:false } }`. Existing languages' objects are unchanged (no new keys).

- [ ] **Step 1: Write failing tests.** In `subject-features.test.js`: `subjectCan(LANGUAGES.swedish, f)` is `true` for every `f` in `SUBJECT_FEATURES`; `subjectCan(LANGUAGES.music, f)` is `false` for every `f`; `subjectCan(LANGUAGES.music, 'nope')` throws; `disabledFeatures(LANGUAGES.swedish)` is `[]`; `isMusicSubject(languageDefinition('music'))` is `true`. In `language-config.test.js`: `languageFromLocation({href:'https://x/?lang=music'}).supported === true`; `defaultDataRoot('music') === 'db/language/music'`; `languageDefinition('music').subtitleSuffix === '.music.srt'`; `JSON.stringify(LANGUAGES.swedish)` equals the value captured before the change (paste the literal).
- [ ] **Step 2: Run** `npx jest public/language/subject-features.test.js public/language/language-config.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the music definition in `language-config.js` without changing the shape of existing rows (e.g. build `music` separately and merge into `LANGUAGES`). `unsupportedStudyLanguageMessage` will now list "Music"; that is intended.
- [ ] **Step 4: Run** the same command. Expected: PASS. Also run `npx jest public/language --runInBand --silent` and confirm no other test changed outcome.
- [ ] **Step 5: Commit** `Add a music subject with feature flags`.

### Task 2: Hide language-only features in the music subject

**Files:**
- Modify: `public/language/language.js`, `public/language.html`, `public/language.css`, `public/language/study-calls.js:976-980`, `public/language/keyboard-shortcuts.js:30-39`, `public/language/word-maps-entry.js`, `public/language/about-app.js:75-90`, `public/language/caption-sidebar.js:326`
- Create: `public/language/language-feature-tags.test.js`

**Interfaces:**
- Consumes: `subjectCan`, `disabledFeatures` (Task 1).
- Produces: in `language.js`, `function _can(feature)` = `subjectCan(getLangFromUrl().definition, feature)`; `<body>` gets class `no-<feature>` for each `disabledFeatures(...)`, set in `_publishLanguageMeta` (`language.js:7436`). Static UI is tagged `data-feature="<feature>"` and hidden by one CSS rule per feature: `body.no-<feature> [data-feature~="<feature>"] { display: none !important; }`.

The full inventory of entry points (with `file:line`) is in the research notes below this plan's tasks ("Entry-point inventory"). Every row there must end up either tagged (static UI) or guarded with `_can` (code paths, dynamic UI, background work).

- [ ] **Step 1: Write the failing test** `language-feature-tags.test.js`: read `public/language.html` as text with `fs`, parse with jsdom, and assert each of these ids has the listed `data-feature`: `headerWordMapsBtn`→wordMaps, `wordMapsBtn`→wordMaps, `wordMapSearchIncludeCb`'s chip label→wordMaps, `studyCallsBtn`→studyCalls, `toggleEnSubBtn`→translation, `en-sub`→translation, `translationSlot`→translation, `searchLanguageSelect`→translation, `toggleLangCb`→translation, `vocabularyLanguages`→translation, `vocabAskAiBtn`→ai, `hintsAskAiBtn`→ai, `rareWordsDialog`→rareWords, `ttsReplacements`/`ttsNewlinePauseMs`/`recPlayTtsFallback` rows→speech; the Manage-menu "Rare words…" item carries `data-feature="rareWords"`; the mobile nav word-maps button carries `data-feature="wordMaps"`. Also assert `language.css` contains the rule for each of the 8 features.
- [ ] **Step 2: Run** `npx jest public/language/language-feature-tags.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Tag static UI and add the CSS rules.** Tag on the element that `settings-panel.js` moves (it re-parents by id, so the attribute travels).
- [ ] **Step 4: Guard code paths with `_can`.** At minimum: dictionary popover and wiki links (`_showSubtitleWordPopover`, `getWikiLink*`, `getWikiShortcut`, `_renderTranslationPanel` callers) → render plain text instead of links when `!_can('dictionary')`; translation (`.translate-lines-btn` render at `language.js:8658`, `#recRecTranslate`, manual-editor `showTranslate` at `:17657`, caption-sidebar translate button, companion `.en.srt` fetch at `:6968` and pack loading `:6283-6294`, `_loadSharedHintTranslations`/hint catalog loads, practice direction toggle `.practice-dir` and the `direction` shortcut); speech (`_canSpeakSilentCard`, `_speakWord`, `showStt` at `:17651`, `.mee-tts-languages`); word maps (`_ensureWordMapSearchBar`, `openWordMaps`, Sync Center `wordMaps` kind, account word-map count, keyboard-shortcut help scope); rare words (`openRareWordsDialog`); stemming (`guessStems` fallback at `:11219-11235`, `expandWords`); Study calls (`#studyCallsBtn` toggle in `study-calls.js:977` becomes `client.available() && allowed`, where `installStudyCalls` receives `allowed`; also skip the deep-link open); AI (`openAskAi`, `openAiHints`, `openAiSubtitleRefine`, `.practice-ctx-refine`, playlist browser `#playlistAskAi`/`#playlistRefineAi`, about-app Ask AI, word-map AI buttons). A guarded function called from a hidden entry returns early without side effects.
- [ ] **Step 5: Run** the tag test (PASS) and `npx jest public/language --runInBand --silent` (all PASS), plus `node --check public/language/language.js`.
- [ ] **Step 6: Commit** `Hide language-only features in the music subject`.

### Task 3: Chord track logic

**Files:**
- Create: `public/language/chord-track.js`, `public/language/chord-track.test.js`

**Interfaces:**
- Consumes: `chordByAnyName` (`public/music-reference-data.js:271`), `parseSrtEntries`, `srtTimeToSeconds`, `srtTimeFromValue` (`srt-parser.js`).
- Produces:
  - `parseChordSymbol(text) -> { text, symbol, bass, known, noChord }`. `symbol` = first non-empty line, trimmed. `N.C.`/`NC` (any case) → `noChord:true, known:true`. A `/X` suffix is split into `bass`; `known` = `!!chordByAnyName(main)`. Never throws; `text` is returned unchanged.
  - `chordWindow(lines, t, n = 2) -> { current, next }`: `lines` are `{ts, te, text}` sorted (the shape of `window.subtitles`); `current` is the line with `ts <= t < te` or `null`; `next` are the following `n` lines.
  - `lastLineEnd(rawSrt) -> number` (seconds; `0` when empty).
  - `nextLineNumber(rawSrt) -> number` (max block number + 1; `1` when empty).
  - `createTapSession(rawSrt) -> { tap(t, chord) -> {ok:true}|{ok:false, reason}, finish(t) -> Array<{index, start, end, text}> }`. First tap must satisfy `t >= lastLineEnd(rawSrt)`; each later tap must be `> previous tap + 0.05`. A tap closes the pending line at `t` and opens a new one with `chord`. `finish(t)` closes the pending line at `t` (dropping it if shorter than 0.05 s) and returns new lines numbered from `nextLineNumber(rawSrt)`; `start`/`end` are seconds.
  - `linesFromBarChords(barTimes, chords) -> Array<{start, end, text}>`: `barTimes` has one more entry than `chords` (the end); consecutive equal chords merge into one line; `null` chords are skipped.

- [ ] **Step 1: Write failing tests.** `parseChordSymbol('Am7')` → `known:true`; `'A/C#'` → `symbol:'A/C#', bass:'C#', known:true`; `'N.C.'` → `noChord:true`; `'Cadd9'`, `'Dsus2'`, `'Bbm7b5'` → `known:false` and `text` unchanged; `''` → `known:false`. `chordWindow` with three lines at 0–2, 2–4, 4–6 and `t=2.5` → current is the second, next is `[third]`. Tap session on an SRT whose last line ends at 10 s: `tap(9, 'G')` → `{ok:false}` with a reason mentioning `0:10`; `tap(10,'G'); tap(12,'C'); finish(15)` → `[{index:N, start:10, end:12, text:'G'}, {index:N+1, start:12, end:15, text:'C'}]` where `N = nextLineNumber`; the input SRT string is not modified. `linesFromBarChords([0,2,4,6], ['C','C','G'])` → `[{start:0,end:4,text:'C'},{start:4,end:6,text:'G'}]`.
- [ ] **Step 2: Run** `npx jest public/language/chord-track.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement** the module as specified.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Chord track logic: symbols, window, tap-along`.

### Task 4: Show chords while playing

**Files:**
- Modify: `public/language/language.js` (`renderSubtitles` at `:5632`, Practice per-card render `_renderPracticeCard` at `:25676` and its clip-watch interval at `:24607`), `public/language.html` (inside `#subtitle-container`, `:888-897`), `public/language.css`

**Interfaces:**
- Consumes: `chordWindow`, `parseChordSymbol` (Task 3), `isMusicSubject` (Task 1).
- Produces: element `#chordNow` (current chord, large) and `#chordNext` (next two) in the player; `.practice-chords` in Practice with the same two parts. Unknown symbols get class `chord-unknown` (dotted underline, title "Not a chord name the app knows"). Shown only in the music subject; `#sv-sub` stays hidden there.

- [ ] **Step 1: Implement** the player hook in `renderSubtitles` (redraw only when the current line changes, as today) and a Practice updater driven by the existing clip-watch interval, reading the card's video subtitles via `_loadSubtitlesForItem`.
- [ ] **Step 2: Verify in the app** (use the `run` skill): open `?lang=music` with a video that has a `.music.srt`, play, and see the current chord and the next two change on time; slow to 0.5× and confirm timing still matches. Capture a screenshot.
- [ ] **Step 3: Run** `node --check public/language/language.js` and `npx jest public/language --runInBand --silent`. Expected: PASS.
- [ ] **Step 4: Commit** `Show current and next chords while playing`.

### Task 5: Add a song and save its first chord lines

**Files:**
- Create: `public/language/music-song.js`, `public/language/music-song.test.js`
- Modify: `public/language/language.js` (new "Add song" action; reuse `_fetchYouTubeTitle` at `:21464` or extend it), `public/language.html`

**Interfaces:**
- Consumes: `parseMediaUrl` (`recordings-merge.js:94`), `buildCapturedSubtitleBaseName` (`subtitle-naming.js`), `pushCapturedSubtitlesBatched` (`language.js:12831`).
- Produces:
  - `songFromOembed(videoId, oembedJson) -> { videoId, videoTitle, channel }` (`title`, `author_name`; falls back to `videoId` for both).
  - `chordCaptureDetail(song, lines) -> detail` for `pushCapturedSubtitlesBatched`: `{ videoId, videoTitle, channel, videoUrl:'https://www.youtube.com/watch?v='+videoId, source:'youtube', sourceLang:'music', lines }`, no `targetLang`. Throws if `lines` is empty.
  - In `language.js`: `async function _saveChordLines(link, lines)`: if `link` is not yet in `window.srts`, push with `pushCapturedSubtitlesBatched([{id, detail: chordCaptureDetail(song, lines)}])`; otherwise append each line with `_saveSubtitleEdit(link, 'music', line.index, line.text, {start, end})` then `flushPendingSrtEdits()`.
  - UI: an "Add song" button (`data-feature` not set; shown only when `isMusicSubject`) opens a prompt for a YouTube link, fetches oEmbed (`https://www.youtube.com/oembed?url=…&format=json`, 6 s timeout), and plays the video. An already-indexed id just opens it.

- [ ] **Step 1: Write failing tests** for `songFromOembed` (normal, missing fields) and `chordCaptureDetail` (shape above; throws on `[]`).
- [ ] **Step 2: Run** `npx jest public/language/music-song.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement** the module, then the `language.js` wiring.
- [ ] **Step 4: Verify in the app** that a pasted link opens and plays with no chord track, and that nothing is committed until chord lines are saved (check the network/commit log).
- [ ] **Step 5: Run** the unit test (PASS), `node --check public/language/language.js`, and the language suite.
- [ ] **Step 6: Commit** `Add a song from a YouTube link`.

### Task 6: Tap-along and chord-track import

**Files:**
- Modify: `public/language/language.js`, `public/language.html`, `public/language.css`

**Interfaces:**
- Consumes: `createTapSession`, `parseChordSymbol` (Task 3), `_saveChordLines` (Task 5), `parseSrtEntries`, `local-file-picker.js` patterns.
- Produces: a "Tap chords" mode in the player (music subject only): a chord input with the last 8 used chords as quick buttons; **Space** taps the change at the current video time; **Done** calls `finish(currentTime)` and `_saveChordLines`. A refused tap shows `reason` and changes nothing. "Import chords (.srt)" reads a file, keeps only entries starting at or after `lastLineEnd`, renumbers them from `nextLineNumber`, warns how many were skipped, and saves with `_saveChordLines`. Existing line editing works unchanged.

- [ ] **Step 1: Implement** the mode and import.
- [ ] **Step 2: Verify in the app**: tap four chords at 0.75× on a new song, press Done, reload, and confirm the lines are there and display on time; try a tap before the last line and see the message.
- [ ] **Step 3: Run** `node --check` and the language suite. Expected: PASS.
- [ ] **Step 4: Commit** `Tap along to write a chord track, or import one`.

### Task 7: Clip notation logic

**Files:**
- Create: `public/language/clip-notation.js`, `public/language/clip-notation.test.js`, test fixtures in `public/language/fixtures/notation/` (`simple-4-4.musicxml`, `pickup.musicxml`, `repeat.musicxml`, `meter-change.musicxml`; small hand-written scores)

**Interfaces:**
- Consumes: `parseRepeatStructure`, `expandRepeats` (`public/music-repeats.js`).
- Produces:
  - `MAX_NOTATION_BYTES = 200 * 1024`, `DEFAULT_BPM = 90`.
  - `checkMusicXml(xml) -> {ok:true} | {ok:false, error}`: errors for non-string/empty, over limit ("This score is larger than 200 KB."), XML parse error, root not `score-partwise`, no `<part>` with a `<measure>`.
  - `readTempo(xml) -> number|null`: first `sound[tempo]`, then first `metronome > per-minute` (quarter beat unit only).
  - `playedBars(xml) -> Array<{ written, beats, startBeat }>`: `written` is the 0-based written measure index in play order (repeats unfolded); `beats` is the measure length in quarter beats (max cursor reach over `note`/`backup`/`forward` in divisions ÷ divisions, so a pickup is its real length); `startBeat` is the written measure's absolute quarter-beat start in document order (what `showCursorAtBeat` expects).
  - Card timing shape: `{ anchor:number, bpm:number, marks:Array<{bar:number, t:number}> }` (`bar` = played-bar index ≥ 1, sorted, unique).
  - `barStartTimes(timing, bars) -> number[]` (length `bars.length + 1`, last = end): known points are `{bar:0,t:anchor}` plus `marks`; between two known points, time per quarter beat is even; after the last known point, `60 / bpm` per quarter beat.
  - `positionAt(timing, bars, t) -> { played, beatInBar, cursorBeat } | null` (`null` before `anchor` or at/after the end); `cursorBeat = bars[played].startBeat + beatInBar`.
  - `addMark(timing, bars, t) -> timing`: sets the mark for the played bar whose predicted start is nearest `t` (bar 0 moves `anchor`); replaces an existing mark for that bar.

- [ ] **Step 1: Write failing tests.** `checkMusicXml` for each error and a valid fixture. `readTempo(simple)` returns the fixture's tempo; a score without one returns `null`. `playedBars(pickup)[0].beats` is the pickup length (e.g. 1); `playedBars(repeat).map(b => b.written)` equals the unfolded order (e.g. `[0,1,0,1,2]`); `meter-change` bar lengths follow the time signatures. `barStartTimes({anchor:72.4,bpm:90,marks:[]}, four 4/4 bars)` → `[72.4, 75.067, 77.733, 80.4, 83.067]` (±0.001). With marks `[{bar:1,t:75.1},{bar:2,t:77.9},{bar:3,t:80.5}]`, `positionAt(..., 76.5)` → `played:1, beatInBar:2` (±0.01). `positionAt(..., 72.0)` is `null`. `addMark` at 75.2 on the unmarked timing sets `{bar:1,t:75.2}`.
- [ ] **Step 2: Run** `npx jest public/language/clip-notation.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement** with `DOMParser` (no jQuery).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Clip notation logic: validation, played bars, timing`.

### Task 8: Notation panel with a playhead that follows the video

**Files:**
- Create: `public/language/notation-panel.js`, `public/language/notation-panel.test.js`
- Modify: `public/language/language.js` (Practice template at `:23762`, between `.practice-rec-bar` and `.practice-card`; player view below `#subtitle-container`; reserve space like `_setPracRecBarHeight`), `public/language.css`

**Interfaces:**
- Consumes: `checkMusicXml`, `playedBars`, `positionAt`, `addMark`, `readTempo`, `DEFAULT_BPM` (Task 7); `createMusicRenderer` (`public/music-render.js:925`).
- Produces:
  - `loadNotationLibrary(win = window) -> Promise<void>`: injects `/vendor/opensheetmusicdisplay.min.js` once (cached promise, reset on failure), resolves when `win.opensheetmusicdisplay` exists (pattern: `_loadCkEditor`, `language.js:17374`).
  - `createNotationPanel(el, { getVideoTime, seekVideo, onTimingChange, loadLibrary = loadNotationLibrary, makeRenderer = createMusicRenderer }) -> { show(card), hide(), tick(), destroy() }`. `show(card)` renders `card.notation.xml` (or a "No notation yet" state with the add buttons from Task 9). `tick()` (called from the existing 100 ms loop and the Practice clip watch) moves the cursor with `showCursorAtBeat(positionAt(...).cursorBeat)` or hides it when `null`. Controls: **Bar 1 starts here** (sets `anchor` to the current video time), **−0.05 s / +0.05 s** nudges, **Tap bar** (`addMark` at the current time; keyboard **B**), **Clear marks**, a tempo field (initial `readTempo(xml) ?? DEFAULT_BPM`). Each change calls `onTimingChange(timing)`, which saves the card with `_saveRecording()`.
  - Failure states (no throw): library load failure → "Couldn't load the sheet music viewer. Check your connection." with a Retry button; render failure → "This score couldn't be shown." Video, chords and takes keep working.

- [ ] **Step 1: Write failing tests** with a fake renderer (`{ loadDetail, showCursorAtBeat, hideCursor, applyResponsiveZoom }` spies) and a fake `loadLibrary`: `show` calls `loadDetail({format:'musicxml', source, meta:{}})`; `tick` with the video at a mapped time calls `showCursorAtBeat` with the expected beat, and before `anchor` calls `hideCursor`; "Bar 1 starts here" calls `onTimingChange` with `anchor` = video time; a rejecting `loadLibrary` shows the connection message and a Retry button; a rejecting `loadDetail` shows the render message.
- [ ] **Step 2: Run** `npx jest public/language/notation-panel.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement** the module and wire it in `language.js` for music clip cards (Practice) and the player (when the playing item is a music clip card).
- [ ] **Step 4: Run** the unit test (PASS), `node --check`, and the language suite.
- [ ] **Step 5: Verify in the app** with a clip that has notation: set bar 1, play, watch the playhead; tap bar marks and see drift corrected. Screenshot.
- [ ] **Step 6: Commit** `Notation panel with a playhead that follows the video`.

### Task 9: Notation sources: import a file, or take bars from a music app piece

**Files:**
- Create: `public/language/notation-sources.js`, `public/language/notation-sources.test.js`
- Modify: `public/language/notation-panel.js`, `public/language/language.js`, `public/music.html` (`reopenFromUrl`, `:7060`)

**Interfaces:**
- Consumes: `checkMusicXml`, `readTempo` (Task 7); `loadIndex`, `getMusicResourceUrl` (`public/music-index.js:216,117`); `extractSegmentXml` (`public/music-embellish-xml.js:30`).
- Produces:
  - `notationFromFile(name, text) -> {ok:true, notation} | {ok:false, error}` with `notation = { xml, source:{kind:'import', name}, timing:{anchor:null, bpm:readTempo(xml) ?? DEFAULT_BPM, marks:[]} }`.
  - `async notationFromPiece({ system, pieceId, from, to, fetchJson }) -> {ok:true, notation} | {ok:false, error}`: fetches `${getMusicResourceUrl(system)}/details/${pieceId}.json`, takes `detail.source`, cuts `extractSegmentXml(source, [from, to])`, runs `checkMusicXml`; `notation.source = {kind:'piece', system, piece:pieceId, title, bars:[from,to]}`.
  - `replaceNotation(card, notation, { keepTiming }) -> card` (keeps `card.notation.timing` only when `keepTiming`; otherwise uses the new timing).
  - `openInScoreUrl(source) -> string|null`: `music.html?system=<system>&piece=<id>&bars=<from>-<to>` for `kind:'piece'`, else `null`.
  - Panel buttons: **Import score…** (`.musicxml,.xml`), **Bars from the music library…** (system select `western`/`sargam`, title search over `loadIndex(system)`, from/to inputs), **Open in score** (when `openInScoreUrl` is not null). A render failure after either source means nothing is saved.
  - `music.html`: when `?bars=a-b` is present after opening a piece, highlight those bars (`renderer.highlightMeasures([a, b])` or the existing segment view).

- [ ] **Step 1: Write failing tests**: `notationFromFile` valid/oversize/invalid; `notationFromPiece` with a fake `fetchJson` returning a fixture detail → extracted bars count equals `to - from + 1`; a 404 → `{ok:false}` with "Couldn't load that piece."; `replaceNotation` with and without `keepTiming`; `openInScoreUrl` for both kinds.
- [ ] **Step 2: Run** `npx jest public/language/notation-sources.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement** the module, the panel buttons, and the `music.html` `bars` handling.
- [ ] **Step 4: Run** the unit test, the language suite, and the music app tests from CI (`npx jest public/music-beats.test.js public/music-render.test.js public/music-suppression.test.js public/music-chord-what-if.test.js public/music-chords.test.js public/music-reference-data.test.js public/music-piece-key.test.js public/music-local-store.test.js --runInBand --silent`). Expected: PASS.
- [ ] **Step 5: Commit** `Clip notation from a file or from music library bars`.

### Task 10: Music clip cards in Practice

**Files:**
- Modify: `public/language/language.js` (`addManualEntry` at `:15255`, `_renderPracticeManualCard` at `:25854`, `_playPracticeManualVideo` at `:25813`)

**Interfaces:**
- Consumes: `addManualEntry`; `chordWindow` (Task 3); the notation panel (Task 8).
- Produces:
  - `function _addMusicClip(playlistName, { videoId, start, end, label })`: `addManualEntry(playlistName, { source: label, mediaUrl: 'https://www.youtube.com/watch?v=' + videoId })`, then sets `startTimestamp = start`, `endTimestamp = end` on the returned card and calls `_saveRecording()`. `label` defaults to the chords in range joined by spaces (max 40 chars) or `m:ss–m:ss`.
  - Player actions (music subject): **Make clip from selected chord lines** and **Make clip from loop**, choosing a playlist like existing "add to playlist" flows.
  - **Notes:** in the music subject the manual card editor labels the second field (`#meeTarget`, `language.js` ~17743) "Notes" (placeholder "Notes for this clip…"), and the first field "Title". In Practice, a music clip card shows its title on the card and its notes (the `target` field, rendered as the card's rich text is today) always visible under the notation panel; the card is not flipped and the flip/reveal control does nothing for it. Language subjects keep "Source"/"Target" and flipping exactly as today.
  - In `_renderPracticeManualCard`, when `isMusicSubject` and the card has a YouTube link: show `.practice-play` (plays `_playPracticeManualVideo`), `.practice-speed` (existing `cyclePracticePlaybackRate`), the chords display (Task 4), and the notation panel (Task 8). The existing loop and take controls apply to the clip range from `youtubeClipForItem`.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Verify in the app**: make a clip from three chord lines, open Practice, play at 0.75×, loop it, record one take, and hear it play back at its start time. Confirm a Swedish manual video card still hides play/speed as before. Screenshots of both.
- [ ] **Step 3: Run** `node --check` and the language suite. Expected: PASS.
- [ ] **Step 4: Commit** `Music clip cards with play, speed, loop and notation in Practice`.

### Task 11: Play the notation on its own

**Files:**
- Modify: `public/language/notation-panel.js`, `public/language/notation-panel.test.js`

**Interfaces:**
- Consumes: `createMusicPlayer`, `buildScheduleFromMusicXml` (`public/music-player.js:425,173`).
- Produces: `loadToneLibrary(win = window) -> Promise<void>` (same pattern, `/vendor/tone.js`, checks `win.Tone`). Panel button **Play notation** / **Stop**: pauses the video (`pauseVideo` dep), builds `buildScheduleFromMusicXml(xml, { tempo: timing.bpm })`, creates the player with `getCursor: () => renderer.osmd.cursor`, `instrument` left at the default synth, and plays. A **Mute video** toggle mutes the YouTube player while notation plays. While notation plays, `tick()` does not move the cursor (the player drives it). Stopping hides the cursor and returns control to `tick()`. Tone load failure shows "Couldn't load the sound player." and leaves the panel usable.

- [ ] **Step 1: Write failing tests** with fake Tone/player: Play calls `pauseVideo`, `setSchedule`, `play`; `tick` during playback does not call `showCursorAtBeat`; Stop calls `stop()` and `tick` resumes; a rejecting `loadToneLibrary` shows the message.
- [ ] **Step 2: Run** `npx jest public/language/notation-panel.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command and the language suite. Expected: PASS.
- [ ] **Step 5: Commit** `Play a clip's notation on its own`.

### Task 12: Fill the chord track from the score

**Files:**
- Modify: `public/language/clip-notation.js`, `public/language/clip-notation.test.js`, `public/language/notation-panel.js`, `public/language/language.js`

**Interfaces:**
- Consumes: `encodeMusicXml`, `inferChords`, `canonicalChordSpans` (`public/music-encoding.js:121,280,318`; need global `$`, present on the language page; in tests set `global.$ = global.jQuery = require('jquery')` as `music-encoding.test.js` does); `chordDisplayName`; `linesFromBarChords`, `lastLineEnd` (Task 3); `_saveChordLines` (Task 5).
- Produces:
  - `chordsByWrittenBar(xml) -> Array<string|null>` (index = written measure, display names).
  - `chordLinesFromScore(xml, timing, bars) -> Array<{start,end,text}>` = `linesFromBarChords(barStartTimes(timing, bars), bars.map(b => chordsByWrittenBar(xml)[b.written]))`.
  - Panel button **Fill chords from score**, enabled only when `timing.anchor` is set and `barStartTimes(...)[0] >= lastLineEnd(rawSrt)`; otherwise its tooltip says why. It shows the proposed lines for review; **Save** calls `_saveChordLines` with them numbered from `nextLineNumber`.

- [ ] **Step 1: Write failing tests**: `chordsByWrittenBar` on a fixture with `<harmony>` symbols returns those names per bar (e.g. `['C', 'Am', 'F', 'G']`); `chordLinesFromScore` on the repeat fixture produces one line per played bar run with times from `barStartTimes`.
- [ ] **Step 2: Run** `npx jest public/language/clip-notation.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the unit tests and the language suite. Expected: PASS.
- [ ] **Step 5: Commit** `Fill a chord track from a clip's score`.

### Task 13: Music recording mode

**Files:**
- Modify: `public/language/browser-speakover.js:40-55`, `public/language/language.js` (`_speakOverAudioRpc` at `:16918`, Practice record start at `:25180-25200`)
- Create: `public/language/browser-speakover.test.js`

**Interfaces:**
- Produces: recorder `start(id, { music = false } = {})`. With `music:true`, `getUserMedia` gets `{ audio: { echoCancellation:false, noiseSuppression:false, autoGainControl:false } }`; otherwise exactly today's `{ echoCancellation:true, noiseSuppression:true }`. `_speakOverAudioRpc('recordStart', {id, music})` passes it through for the browser recorder; the native `AudioBridge` payload is unchanged. The first music recording shows once (localStorage key `cupitor:music:headphonesHint`): "Use headphones, so the song doesn't leak into your recording."

- [ ] **Step 1: Write failing tests** with a fake `env` (`navigator.mediaDevices.getUserMedia` spy, fake `MediaRecorder`, fake `indexedDB`): default start passes today's constraints exactly; `{music:true}` passes the three `false` constraints.
- [ ] **Step 2: Run** `npx jest public/language/browser-speakover.test.js --runInBand`. Expected: FAIL.
- [ ] **Step 3: Implement**, including the one-time hint.
- [ ] **Step 4: Run** the unit test and the language suite. Expected: PASS.
- [ ] **Step 5: Commit** `Record takes without speech processing in the music subject`.

### Task 14: Documentation and final check

**Files:**
- Create: `docs/music-subject.md` (how the music subject works today: adding songs, chord tracks, clips, notation sources and timing, play notation, recording; no history)
- Modify: `docs/language-storage-and-search.md` (one paragraph: the music subject's data root and `.music.srt` tracks)

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run** everything CI runs for these areas: `node --check public/language/language.js`, `node scripts/build-page-scripts.cjs --check`, `npx jest public/language public/github-utils.test.js --runInBand --silent`, and the music test line from Task 9. Expected: all PASS.
- [ ] **Step 3: End-to-end check in the app** (Chrome): Swedish subject unchanged (menus, translation line, word maps present); music subject: add song → tap chords → make clip → import score → set bar 1 and marks → play along at 0.75× → record a take → play notation → fill chords from score. Save screenshots as evidence.
- [ ] **Step 4: Commit** `Document the music subject`.

---

## Research notes: entry-point inventory (for Task 2)

Line numbers are from `public/language/language.js` (`L`) and `public/language.html` (`H`) at commit `800ca7d8`. Re-check each before editing.

- **Dictionary:** word click popover `L:4698-4705`, `_showSubtitleWordPopover` `L:5297-5392`; `getWikiLink*` `L:5266-5270`, `L:5393` (callers `L:5413, 7651, 7653, 10856, 11080`); `getWikiShortcut` `L:5273` (callers `L:9031, 9235`); Svensk ordbok links `L:5283-5292`; `_renderTranslationPanel` `L:10652` (callers `L:10823, 11179, 5126, 10647, 10241`), `#translationSlot` `H:663`; host `filterData` lookup `L:635-665`, `H:41-52`; `_translationGuesses` `L:10324`, `_backTranslations` `L:10354`.
- **Translation:** `.translate-lines-btn` `L:8658` (click `L:26259`); `#recRecTranslate` `L:19332, 19638`; manual editor `showTranslate` `L:17657`, translator `L:18095-18249`; caption sidebar translate `caption-sidebar.js:326, 360-365`; `#toggleEnSubBtn` `H:897`, `#en-sub` `H:895`, shown at `L:7375, 7382`; result secondary line `L:8705-8714`; companion fetch `_loadPreferredSubtitleTrack` `L:6887-6939`, `getSubtitlesForLink` `.en.srt` `L:6968`, pack loading `L:6283-6294`; `#searchLanguageSelect` `H:371-375`, `#toggleLangCb` `H:377`; `#vocabularyLanguages` `H:362`; `.practice-dir` `L:23917`, `direction` shortcut `L:26244`; hint translations `_loadVocabularyCatalog` `L:4039-4077`, `_loadSharedHintTranslations` `L:4025`.
- **Speech:** TTS settings `H:471-479` (`settings-panel.js:92-98`); `_canSpeakSilentCard` `L:17145` (uses `L:17174, 19784, 22764, 24670, 25861, 26146`); `_togglePracticeTts` `L:23620`; `_playSilentCardTtsAndWait` `L:22272`; `_speakWord` `L:22843`/`L:20002`; manual-editor TTS locales `L:17714-17742`; dictation `showStt` `L:17651`, `_wireDictation` `L:16872`.
- **Word maps:** `#headerWordMapsBtn` `H:273`; mobile nav `H:923-926`; `#wordMapsBtn` `H:544`; `#wordMapSearchIncludeCb` `H:286`; `_ensureWordMapSearchBar` `L:13852` (from `L:13918`); `openWordMaps` `word-maps-entry.js:7`; shortcut scope `keyboard-shortcuts.js:30-39`; Sync Center `L:6072-6110`; account counts `account-panel.js:147-153`, `account.js:126-135`.
- **Rare words:** Manage item `H:529`; dialog `H:674-696`; `openRareWordsDialog` `L:1187`.
- **Stemming:** `L:11219-11235`; `_getVocabularyMatcher` `L:9306-9320`; `expandWords` `L:11014-11023`.
- **Study calls:** `#studyCallsBtn` `H:523`; `study-calls.js:949, 954, 971, 976-980`; install `L:18945`.
- **AI:** `#vocabAskAiBtn` `H:767`, `#hintsAskAiBtn` `H:770`; `openAskAi` `L:26726`; `openAiHints` `L:27004`; word-map AI `word-maps.js:361, 364, 1000`, `word-maps-entry.js:26-27`; Refine `.practice-ctx-refine` `L:23832, 25765`, `#playlistRefineAi` `playlist-browser.js:21`, `openAiSubtitleRefine` `L:27089`; `#playlistAskAi` `playlist-browser.js:20`; about-app Ask AI `about-app.js:75-90`.
- **Name clash to avoid:** the existing background-music feature (`music-bed.js`, `#openMusicPanel`, `_openMusicPanel`, `_music*`) is unrelated; do not rename or reuse it.
