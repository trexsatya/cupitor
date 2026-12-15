# Music in the language app: chord tracks, notation and recorded takes

## Intent

Music is learned much like a language: by listening, repeating short
passages, slowing them down and playing along. The language app already does
this well for speech. This design adds music as a new study subject in the
language app, so a learner can take any YouTube song and:

- **play along**: see the chords on time, loop a passage, slow it down, and
  record themselves playing over the original;
- **study it**: see the passage as real notation (MusicXML), not only chord
  names, and jump to the full analysis when the song has a score in the
  music app.

## Goals

1. Any YouTube song can be studied, with or without a score.
2. A playlist item (clip) can carry a **chord track**, timed like subtitles.
3. A clip can carry **MusicXML** notation, shown in time with the video.
4. The learner can **record takes** over a clip and play them back against the
   original, as Practice already does for speech.
5. It works in an ordinary browser. No native app change is needed.

## Non-goals (for this design)

- AI drafting of chord tracks or notation.
- Detecting chords or notes from audio.
- Music vocabulary review (saving chords as vocabulary items).
- Lyrics. The companion subtitle file pairs lines by line number, not by
  time, so lyrics would not line up with chord changes. Lyrics need their own
  design.
- Spotify music tracks. The Spotify embed only supports podcast clips today
  (`docs/spotify-clips.md`).
- Changes to the native app's recorder (`AudioBridge`).
- Moving or replacing the music app (`public/music.html`).

## Anti-goals

- Language-only features (dictionary, translation, text-to-speech, speech
  input, word maps, AI features built for language) showing up in the music
  subject and failing or doing something meaningless.
- A clip's notation that drifts away from the recording with no way to
  correct it.
- Music recordings that sound broken because the microphone is tuned for
  speech.
- Any change in behavior for existing language subjects.

## What exists today

- **Language app** (`public/language.html`, `public/language/`): YouTube
  clips in playlists (cards with start and end times, see
  `card-playback.js`), subtitle pairs per video (study-language file
  `<base>.<code>.srt` plus an optional `<base>.en.srt` companion, stored in
  JSON bundles, see `subtitle-bundles.js`), line looping and clip windows
  (`practice-clip.js`), speed steps (`practice-speed.js`), recorded takes
  pinned to video time (`practice-rec.js`), and recordings Sync to GitHub
  (`docs/language-storage-and-search.md`).
- **Subjects** are defined in `language-config.js`. Each has a name, code,
  locale, subtitle suffix, data root `db/language/<name>`, and three
  capability flags (`study`, `calls`, `morphology`). The capability flags are
  barely used; most language-only features are not gated at all.
- **Browser recording** (`browser-speakover.js`) uses `getUserMedia` with
  `echoCancellation` and `noiseSuppression` on, and keeps audio in IndexedDB
  on the device. In the native app, `AudioBridge` records instead.
- **Music app** (`public/music.html`): score-first. It renders MusicXML with
  OpenSheetMusicDisplay through `createMusicRenderer` (`music-render.js`),
  plays it with Tone.js (`music-player.js`), and guesses chords per bar
  (`music-chords.js`). Both libraries live in `/vendor` and are loaded as
  page scripts. The modules are plain ES modules with the library injected or
  read from the global, so the language page can load them too.

## Approaches considered

1. **Add music to the language app as a new subject (chosen).** Clips,
   playlists, looping, speed, recorded takes and Sync are reused as they are.
   Notation reuses the music app's renderer and player modules. The cost is
   that the language app assumes every subject is a spoken language, so
   language-only features must be switched off for music.
2. **Build it in the music app.** Keeps all music in one place, but
   playlists, practice looping, recorded takes and Sync would have to be
   rebuilt or copied. The music app also assumes every piece starts from a
   score.
3. **Keep the apps separate and link them.** Cheapest, but the learner
   would switch apps while playing along, which defeats seeing notation in
   time with the video.

The user chose approach 1 because play-along depends on clip timing, looping
and takes, which the language app already does well.

## Design

### 1. Music as a subject

- Add a `music` entry to `language-config.js`. It is studied (`study: true`),
  so it appears in the subject picker and opens with `?lang=music`. Its data
  root is `db/language/music`.
- Its code and subtitle suffix must not clash with a real language code.
  *Builder's call, proposed:* code `music`, suffix `.music.srt`.
- Add capability flags for the language-only features and turn them off for
  music: dictionary lookup, translation, text-to-speech, speech input, word
  maps, rare words and stemming, Study calls, and the language AI features
  (Refine with AI, AI hints, AI vocabulary, AI word maps, AI exchange
  playlists). Existing languages keep every feature as today.
- *Builder's task:* inventory every place these features are reached (menus,
  buttons, keyboard shortcuts, startup steps, background loads) and gate each
  one on its capability. Hidden, not shown-and-failing.

### 2. Adding a song and making clips

Today a new YouTube video enters the subtitle library only through the
native app's `capturedSubtitle` event (`language.js:671`).
`upsertSrtIndexEntry` has no callers. The music subject needs a browser way
in.

- **Add song:** paste a YouTube link. The app reads the video's title and
  channel, builds the usual `channel || title || id` base name
  (`buildCapturedSubtitleBaseName`), and opens the video at once. The song is
  saved to the library with its first chord lines (from tap-along, import or
  fill-from-score): the index record and the chord-track file go in one
  commit through `pushCapturedSubtitlesBatched`, as subtitle storage requires
  (`docs/subtitle-bundles.md`). No empty chord-track file is ever written.
  Adding a song that is already in the library opens it instead.
- **Clip cards are manual cards** with a YouTube `mediaUrl` and start and end
  times, as manual cards already support (`manual-card-edit.js`). They are not
  tied to chord line numbers, so editing a chord track never moves a clip.
  The notation and its timing (section 4) live on this card.
- A clip can be made from a selection of chord lines (start of the first,
  end of the last) or from the current loop range.
- **Clip title and notes.** A clip card's first field is its title (by
  default the chords in its range, editable). Its second field is **Notes**:
  free rich text edited with the existing card editor, labelled "Notes" in the
  music subject. Notes are always visible in Practice, under the notation
  panel; music clip cards are not flipped to reveal them.
- Practice hides the play and speed buttons for manual video cards today
  (`_renderPracticeManualCard`). In the music subject, music clip cards show
  play, loop and speed, because play-along depends on them.

### 3. Chord track

- In the music subject, a video's study-language subtitle file **is** its
  chord track. Each line holds one chord symbol with its start and end time:

  ```
  12
  00:01:12,400 --> 00:01:14,800
  Am7
  ```

- The music subject has no companion file. Lyrics are out of scope.
- Because it is an ordinary subtitle file, loading, storage, line looping,
  line editing, and search across songs reuse the existing code.
- **Display while playing:** the current chord is shown large enough to read
  from an instrument, with the next one or two chords after it.

  ```
  ┌──────────── video ────────────┐
  │            Am7                │
  │     next: D9   then: Gmaj7    │
  └───────────────────────────────┘
  ```

- **Ways to create a chord track** (all three in scope):
  1. **Import** an existing `.srt` file of chords.
  2. **Tap along:** while the video plays, pick or type the next chord and tap
     at each change. Each tap ends the previous line and starts a new one.
     Taps work at slowed speed; times are video times, so slowing down does
     not distort them. **Tap-along only adds lines after the last existing
     line.** Line numbers identify lines (stars and queued edits use them).
     A chord save is one commit whose check runs on the file's text on GitHub
     at commit time (`appendChordBlocks` in `chord-track.js`): new lines are
     numbered after the highest number there and added at the end, and the
     existing text is kept as it is. So a save never overwrites or renumbers
     earlier lines. Earlier lines are fixed with the line editor.
  3. **Edit lines** with the existing line editor (`upsertSrtEntry`).
- **Chord symbols are checked, not enforced.** Each line is parsed with the
  music app's chord names (`chordByAnyName` in `music-reference-data.js`).
  Unknown symbols are kept and marked, because real chord sheets use symbols
  like `N.C.` or `A/C#` that a strict parser could reject.

### 4. Notation for a clip

- A clip (playlist card) can carry one MusicXML score for its passage. There
  is no notation editor. A clip's notation comes from one of two places:
  1. **Import** a `.musicxml` or `.xml` file, for example exported from
     MuseScore. Compressed `.mxl` is out of scope for the first version.
  2. **Bars from a music app piece:** pick a piece from the music app's
     library (`db/music/<system>/index.json`; each piece's MusicXML is the
     `source` of `details/<id>.json`) and a bar range. The clip's notation is
     those bars, cut out as a standalone score by `extractSegmentXml(xml,
     [from, to])` (`music-embellish-xml.js`), renumbered from bar 1. The card
     remembers the piece, system and bar range.
- Either way, before saving, the MusicXML is parsed and rendered once. A file
  that fails either step is refused with a clear message; nothing is saved.
- Replacing a clip's notation (re-import or new bars) keeps its timing
  (`anchor`, `bpm`, bar marks) only if the learner chooses to; otherwise the
  timing is reset.
- **Storage (proposed, builder may revise with reason):** the MusicXML text
  is stored in the card itself, so the existing Sync, three-way merge and
  conflict chooser cover it with no new storage. A card over 256 KiB is
  already refused by Sync. A lead sheet for one clip is usually well under
  that. The import refuses files over a set limit (proposed 200 KiB) with a
  message.
- **Display:** a notation panel under the video in Practice and the player,
  rendered by `createMusicRenderer`. A playhead follows the video.

  ```
  ┌──────────── video ────────────┐
  │            Am7   → D9         │
  └───────────────────────────────┘
   ┌ notation for this clip ──────┐
   │ 𝄞 ♩ ♪♪ ♩ | ♩. ♪ ♩ ♩ |        │   ← playhead follows the video
   └──────────────────────────────┘
   [loop] [0.75×] [● record take] [▶ my takes] [open in score]
  ```

- **Keeping notation in time with the video.** The card stores:
  - `anchor`: the video time where bar 1, beat 1 starts;
  - `bpm`: taken from the file's tempo mark, adjustable;
  - optional **bar marks**: video times of bar starts, tapped along while the
    video plays. Between marks the playhead moves evenly; beyond the last mark
    it uses `bpm`.

  Real recordings speed up and slow down, so bar marks are the way to fix
  drift. Because everything is based on video time, slow-down keeps the
  playhead correct.
- **Bars are counted as played, not as written.** A recording plays each bar
  in time order, including repeats. So `anchor`, bar marks and the playhead
  use played-bar positions, with repeats unfolded as the player already does
  (`expandRepeats` in `music-player.js`). The display converts a played bar
  to the printed bar it shows (including the pickup-bar offset that
  `createMusicRenderer` applies). "Fill chord track from score" makes one
  line per played bar.
- **Hearing the notation:** "Play notation" plays the clip's score on its
  own with the music app's player (`createMusicPlayer`, Tone.js), from the
  start of the score at its own tempo. It is not synchronized with the video:
  it does not follow the video's position, speed, seeks or loops. Starting it
  pauses the video, and the video can be muted. The playhead on the notation
  follows the synthesized notes while they play, and follows the video
  otherwise. Playing the notes locked to the video is out of scope for now.
- **From a chord track:** when a clip has notation with bar timing and its
  range starts at or after the end of the chord track's last line (the same
  add-only rule as tap-along), offer to fill the chord track from the
  score's chords (`guessChords` per bar, or chord symbols written in the
  file). The learner reviews them before saving.
- **Open in score:** a clip whose bars came from a music app piece shows
  "Open in score", which opens `music.html?system=<system>&piece=<id>` (a
  link the music app already supports), with the clip's bar range shown.

### 5. Recording takes

- Practice takes (`practice-rec.js`) work in the music subject unchanged:
  record over a clip, and each take plays back at the video time it began.
- **Music recording mode:** in the music subject, the browser recorder asks
  for `echoCancellation: false`, `noiseSuppression: false` and
  `autoGainControl: false`. Speech subjects keep today's settings.
- The first time a learner records in the music subject, a short hint says to
  use headphones, so the video's sound does not leak into the take.
- In the native app, recording goes through `AudioBridge` as today. Its
  microphone settings are not in this repository; checking them is a
  follow-up in the native app.

## Constraints

- Source lives in `public/language/`, `public/language.html` and
  `public/language.css` (see `AGENTS.md`). The deployed site is generated
  from `master`. Regression tests go in this project.
- Browser only: no native app change, no new server.
- Existing subjects must behave exactly as before. The gating work must not
  change any language subject's menus or startup.
- Music app modules are reused, not copied. Changes to them must keep the
  music app working and its tests passing.

## Left to the builder

- The exact capability flag names and where each gate goes.
- How the tap-along chord picker looks and which chords it offers first.
- How bar marks are entered and edited.
- The import size limit, within Sync's 256 KiB card limit.
- How OpenSheetMusicDisplay and Tone.js are loaded on the language page
  (only for the music subject, to avoid slowing language subjects).
