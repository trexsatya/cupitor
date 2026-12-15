# Local songs in the music subject — design

## Intent

The music subject works with YouTube songs. A learner can tap a chord track,
attach a score, read note names, make clips and practise them. A learner who
plays along with audio they own wants the same tools for that audio. Examples
are a recording, a backing track or a lesson file that is not on YouTube. A
"local song" is an MP3, WAV or MP4 file picked on the device. It must behave
like a YouTube song in the music features listed under Goals.

## Goals

- A local file becomes a song. It has an entry in the song list (srts index),
  a chord track `<base>.music.srt` and a song score `<base>.notation.json`.
  These are saved to the user's data repo on GitHub, exactly like a YouTube song.
- The same file on another device finds the same song, matched by file name.
- In the local player the learner gets everything the YouTube player view
  has:
  - the chord row with the Score toggle;
  - tap-along (Tap chords, Done);
  - the song notation panel with Bar 1, Tap bar, Play notation, Note names
    and Change notation;
  - Fill chords from score;
  - Select and Send from the caption panel, and Clip from here, to make
    clips.
- Clips of a local song go into playlists and play in the Playlist player and
  in Practice. This includes the clip's score, chords, looping and
  speak-over takes. They play wherever the file has been picked in this
  session.
- The Songs dialog and the song-title search list local songs with an
  "On this device" tag.

## Non-goals

- Uploading or syncing the media file itself. Only the chords and score go to
  GitHub.
- Remembering file access across reloads. The browser forgets a picked file.
  The native app's file access is unchanged.
- Local songs in speech subjects. Local media there stays as it is today.
- Matching by file content (hash, size or date).

## Anti-goals (a failure even if it works)

- A save from a local song overwrites newer data on GitHub. The song score
  store's base and gen rules and the chord add-only rule apply unchanged.
- The YouTube song flow changes behaviour or breaks.
- A local clip card is skipped silently. When the file is missing, the
  learner is always told which file to pick.
- A local link with `:` or the file extension leaks into file names in the
  repo.

## Constraints

- Source lives in `public/language/*.js`, `public/language.html` and
  `public/language.css`. Keep the music app (`public/music-render.js`) display
  unchanged except through options.
- Reads and writes of the chord track and score go through the song's index
  entry `name`. The link only finds the entry.
- The existing local media flow for speech subjects stays the same. Its
  `local:<file name>` subtitle key, the subtitle picker and speak-over
  identity are unchanged.
- `music-bed.js` also uses a `local:` prefix for background tracks. Do not
  share its helpers.

## Decided with the user

- **Storage:** on GitHub, like YouTube songs (not sidecar files on the device).
- **Identity:** by file name. The extension is ignored, and the match folds
  case and Unicode form. A renamed file is a new song. Two different files
  with the same name share one song. Both are accepted.
- **Approach A:** a local file is one more kind of song. The YouTube-only
  parts become "any song" parts. Player differences go behind one small
  media interface. Saving and conflict handling are reused as they are.
- **Scope:** player and clips in one pull request.

## Approaches considered

- **A. Local file as one more kind of song (chosen).** Reuses the reviewed
  storage, conflict handling and panels. It generalises the spots that assume
  a YouTube link. The cost is touching many YouTube-only call sites.
- **B. A separate local-song feature.** It would leave YouTube code untouched.
  But it duplicates the saving and conflict logic and would bring back the
  "overwrites newer data" bug class. Rejected.
- **C. Rebuild all media handling on one shared media source first.** It is
  the cleanest end state, but it touches every media path, including speech
  subjects, Practice and the native app. Far larger than needed. Rejected.

## Design

### Song identity

- The song link of a local song is `local:<stem>`, with the stem in NFC form.
  This is separate from today's per-file subtitle key `local:<file name>`.
  The match key is the stem folded to lower case.
- The index entry is `{ link: 'local:<stem>', name: <base>, source: 'local' }`.
- `<base>` is `On this device || <sanitised stem> || local-<8 hex>`. The hex
  part is taken from a SHA-256 of the match key, so it stays unique after
  sanitising. `songTitle()` shows the middle part.
- The entry is created like a YouTube song's, on the first chord save. The
  first score save also creates it, so "Save a chord first" goes away for
  local songs. It uses a `songFromLocalFile(file)` counterpart of
  `songFromOembed`. `chordCaptureDetail` accepts the source and has no
  YouTube URL for local songs.
- Lookup: when a file is picked in the music subject, its match key is
  compared with every `local:` entry in the song list (own library first,
  then other libraries). A hit opens that song. Other libraries are
  read-only, as for YouTube songs.

### Picking files and the session file list

- The app keeps a session list of picked media files, keyed by match key, in
  memory only. Every media file picked in this session goes into it. This
  includes the main "Open audio or video" chooser and the new pick prompts.
  Picking several files at once adds them all.
- The Songs dialog shows local songs with an "On this device" tag. If the
  file is in the session list, it opens directly. Otherwise a prompt reads
  "Pick *<stem>* (MP3, WAV or MP4) to open this song", with a button that
  opens the file chooser. A picked file whose key does not match is refused
  by name: "That is *x.mp3*; this song needs *<stem>*."
- "Add a new song" in music offers a YouTube link or a file on this device.

### The local player view

- In music, the local player shows the same chord row as the YouTube view
  (`#mediaChordRow`, the chord display, the chord tools and the Score
  button), plus the song notation panel. Today these sit inside
  `#mediaContainer`, which is hidden for local media. They move into a host
  that is visible in both player views.
- A song media interface gives the panels what they need from the player:
  time, seek, play, pause, muted on/off and duration. It has a YouTube
  implementation (today's `ytPlayer` calls) and a local implementation (the
  native `<audio>`/`<video>` element). Every notation-panel callback, the
  Fill duration clamp, the chord display and the notation tick use it. The
  tick runs from the element's time updates for local media.
- Tap-along and "Clip from here" already read the generic `getCurrentTime`.
  They keep using it and must work in the local view.

### Clips of local songs

- A clip card has `mediaUrl: 'local:<stem>'`, `mediaKind: 'local'`,
  `startTimestamp`, `endTimestamp` and `notation` (copied from the song
  score, as today). `parseMediaUrl` recognises `local:`.
- Playlist player and Practice: a local clip plays through the session file
  list in a native media element with the same clip rules as YouTube clips.
  It starts at the clip start, stops or loops at the clip end, and follows
  Speed and Loop. Takes, the score panel, chords and note names work as for
  YouTube clips.
- If the file is not in the session list, the card stops with the pick
  prompt ("Pick *<stem>* to play this clip"). Picking the right file resumes
  that card. In auto-advance the player waits on the prompt and does not
  skip.
- Video files show the video where the YouTube clip's video shows. Audio
  files show the compact audio bar.

### Other music paths (calls made in the design, not by the user)

- Every other path that reaches a song by its link never builds a YouTube URL
  for a `local:` link. Examples are `getInfoAboutMedia`, line links,
  `changeMediaIfNeededTo` and the YouTube branch of caption capture.
  - Where the path switches to the song, it uses the local path: the session
    file if it is there, otherwise the pick prompt.
  - Where a path only makes sense for YouTube, it does nothing for a local
    song (for example, opening the video on youtube.com).
- Starred-line playback is already removed in music, so it is out of scope.

### Subtitle files in music (call made in the design)

- In music, picking a media file does not open the companion-subtitle picker.
  `.srt` and `combined.json` files picked along with it are ignored.
- The local caption panel's "Open an SRT file" option is hidden in music.
- The song's lines are its chord track from GitHub. Importing an SRT as a
  chord track is out of scope.
- Speech subjects keep today's flow unchanged.

## Left to the builder

- Where the shared chord-row and score host lives in the markup, and how it
  moves between the two player views.
- The shape of the song media interface and the module it lives in.
- How the local clip runner shares code with the YouTube clip runner.
- Test fixtures (a short generated WAV or MP4 is fine).
