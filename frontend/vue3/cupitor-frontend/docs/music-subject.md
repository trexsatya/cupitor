# Music subject

Music is a study subject in the language app. Open it with `?lang=music`.
You study a YouTube song the way you study a spoken language. You listen,
repeat short parts, slow them down and record yourself.

## What music turns off

Some features only make sense for spoken languages. They are hidden in the
music subject:

- dictionary lookup
- translation
- text-to-speech and speech input
- word maps
- rare words and stemming
- Study calls
- the AI features built for language

Music also hides the controls that only serve word lists and reveal or flip:
the Vocabulary category select, Add to Vocabulary, Search by prefix, Search
Similar, Show Edit Vocabulary Hints, Build playlist from category, Search this
word, Flip card, Answer reveal, Speakover mode, Swap Source and Target, Add card in
the Playlists dialog, previous and next search, search history, the Books, SRTs
and Cards switches, the search-controls and results toggles, and Copy and Clear
transcript in the player's line list. The `/` key (search a word in Practice),
the `v`, `f`, `r` and `d` keys and the Alt+Shift+arrow search history keys do
nothing. Playlists, Practice,
speed, loop, recording, sync, the chord tools and notation stay. The line list's
settings button also stays, and shows the replay strategies without the
translation fields.

Every other subject keeps all of them. A subject allows a feature unless its
definition in `public/language/language-config.js` says `false`. The check is
`subjectCan` in `public/language/subject-features.js`.

## Help

The header **?** opens the help dialog. In the music subject it is titled
**Music guide**. It shows one-at-a-time topics (Songs, Chord track, Tapping
chords, Fixing a chord, Saving, Score and clips, Metronome, Recording takes),
then Keyboard shortcuts. The "Tell me about this app" box and the
language-study sections are hidden. The choice is made once at startup, from
the subject.

## Songs

Choose **Songs** in the header, next to Playlists (on a phone it is in the
bottom bar; Settings has the same button). A dialog lists your saved songs by
title, newest first, with a filter box. Click a song to open it in the player
view. The filter matches any part of the title and ignores case and accents.
Songs from the other user's library open read-only. With no songs the dialog
says "No songs yet".

**Add a new song** offers two ways: **YouTube link** or **File on this
device**. With a YouTube link, the app reads the title and channel from
YouTube, shows the title above the player, and opens the video. If YouTube
does not answer, the video id is used as the name. If the song is already in
the library, it just opens. Settings closes when a song opens. Songs from a
file are described below.

The main search box in the music subject ("Search your songs…") finds songs by title the same way as
you type. Click a result to open the song. It shows "No songs match" when
nothing fits. The word, vocabulary and subtitle searches are not used.

### Deleting a song

Each of your own songs in the Songs dialog has a **Delete** button. Songs from
the other user's library have none. The button asks: `Delete "<song>" from
GitHub? This removes its chords and score and can't be undone here.` On
confirm, one commit removes the song from the list and deletes its chord track
and its score. Unsaved chord and score changes for the song on this device are
dropped, and so is tap mode for it. An open player closes. Clips made from the song stay
in their playlists with their own score and an empty chord row. A local song's
clip still asks for its file. If GitHub refuses the commit, the app says
"Couldn't delete this song. Nothing was changed on GitHub." and the song stays.
Signed out (with no repo of your own), no song has a Delete button.

### Unsaved changes in the Songs list

A song with changes waiting on the device shows the tag **Unsaved changes**
in the Songs list. A song that exists only as waiting changes (it is not on
GitHub yet) is listed too, and has a **Discard changes** button in place of
Delete. The button asks: `Discard unsaved chords and score for <song>? This
can't be undone.` On confirm, the waiting chord and score changes are dropped
from the device, the song leaves the list, and nothing is written to GitHub.
Tap mode for that song ends with "Tap mode ended because its unsaved changes
were discarded. Your taps were not kept." A song that is on GitHub has Delete
and no Discard button.

### Songs from files on your device

Pick an MP3, WAV or MP4 file in the Media panel, or press **Add a new song**
and choose **File on this device**. The file becomes a song. The song is keyed
by the file's name. The extension is ignored, and so is letter case:
`Moon River.mp3` and `moon river.WAV` are the same song.

In the Songs list, a song from a file shows the tag **On this device**.
Your browser does not keep the file between visits. After a reload, opening
the song shows a prompt: "Pick <name> (MP3, WAV or MP4) to open this song".
Pick the file to open it. A file with another name is refused with "That is
<file name>; this song needs <name>.", and the prompt stays open.

The chords and the score of a song from a file are saved to GitHub, like those
of a YouTube song, with **Save changes** (see Saving song changes). The media
file itself is never uploaded.

The **Speed** list in the local player's title row slows the file down or speeds
it up, from 0.5× to 1.5×, without changing the pitch. The choice stays for the
next file you open and goes back to 1× after a reload.

`.srt` files picked together with the media are ignored in music. The local
player has no "Open an SRT file" option. The song's lines are its chord track.

A new song (a YouTube link or a file) joins the song list on GitHub in the
same commit as its first saved changes. No empty chord file is written for a
YouTube song. A song from a file that has only a score gets an empty chord track
with its entry, so chords can be added later.

## Chord track

A song's chord track is its subtitle file, named `<base>.music.srt`. Each line
is one chord symbol with a start and end time. The music subject has no
companion file.

While the song plays, the page shows the current chord in large type. The
next two chords show beside it.

The music subject has no starring. The chord display is only a display: clicking
it does nothing, and the starred-lines controls are hidden. While a song is
minimized, the main page shows no chord column; **Back to player** brings the
player view back.

In the YouTube player view (the view that opens when you add or play a song),
and in the local player for a song from a file, the chords and the chord tools
sit in one row under the song title: the
current chord and the next two on the left, the song's controls on the right:
**Score**, **Save changes** (when changes wait), **Edit chords** and a **⋯**
menu. The chord there is only a display. Clicking it does nothing. The row goes back to the
main page when the player closes. The player's line list shows the chord
lines of the song, and it reloads after a chord save. Clicking a line, or a
chord in it, seeks to that line.

Chord symbols are checked against the music app's chord names. A symbol that
is not known, such as `N.C.` or `A/C#`, is still kept.

The row is for listening. **Edit chords** opens the chord edit bar under it
(see "The edit bar"). You can make a chord track in three ways:

- **Tap chords.** Play the song, type or pick a chord, and press **Tap**
  (or Enter in the chord box) at each change. The chords you used last appear as
  small chips; clicking one puts it in the chord box.
- **Import chords (.srt).** Pick an `.srt` file of chords. Only lines that
  start after the end of the last chord are added; the app says how many it
  skipped.
- **Line editor.** Change a single line with the usual subtitle line editor.

**Export chords (.srt)**, in the **⋯** menu, saves the song's chords, waiting changes included, as
`<song title> chords.srt`: a browser download, or the app's save dialog in the
installed app. It also works for the other user's songs. A song without chords says "This song has no chords to
export."

### Tapping

Tapping works anywhere in the song. A chord lasts until the next chord starts.

- A tap between two chords starts a new chord there, and the chord before it
  now ends there.
- A tap within 0.05 s of a chord's start replaces that chord.
- Before the first chord and after the last one, a tap adds a chord there.
- If the chord before had already ended, it stretches to the new tap, so a tap
  leaves no gap. For silence, tap `N.C.`.

Enter taps the chord in the box and leaves the box. In the song player, Space
plays or pauses the song, YouTube or local, in and out of tap mode. In the chord
box and other text boxes Space types a space. After a button is clicked, Space
still goes to the song; a button reached with the Tab key keeps its own Space.

**Undo last tap** removes the last tap of this tap session. Next to the chord
box, the position setter shows `starts <m:ss.cc>` with **-0.05 s**, **+0.05 s**
and **Player's position**. It acts on the chord just tapped. Before the first tap it
acts on the saved chord playing now. Seeking updates it.

In the song's line list, YouTube or local, each line shows its start as
`mm:ss.mmm`, with milliseconds.

While tap mode is on, the song's line list shows the chords as they are being
tapped. A chord this tap session added, moved or retyped shows greyed, in
italics, with "Tapped, not kept yet: press Done" on hover. The list keeps its
scroll and brings the chord just tapped or moved into view. An open last chord
runs to the end of the song in the list, or 2 s when the song's length is not
known yet. **Cancel** shows the saved lines again; **Done**
shows the kept ones.

**Done** ends tap mode and keeps the taps as waiting changes: "Done. Press Save
changes to save your chords." A chord tapped after the last one ends where you press Done. If
the song has not played on since the tap (it was paused, say), the chord lasts
to the end of the song.
Tap mode ends without keeping the taps if another song plays, Practice opens, a
playlist starts, the song's chords are reloaded or the song is deleted.

### The edit bar

**Edit chords** (a toggle with `aria-expanded`) opens the chord edit bar, a
bordered box under the song's row, like the score's sync bar. It has:

- **Add**: **Tap chords** and **Import chords (.srt)**.
- **Fix**: the edit row, described below.
- **Clear all chords** (red) and **Done** on the right. **Done** closes the
  bar and puts the focus back on **Edit chords**.

The bar closes when another song is shown. **Edit chords** is not offered when
the song is from the other user's library. Without an own repo it is offered, and
pressing it shows "Set up your repo to save changes." and does not open the bar. In tap mode the
tap panel takes the bar's place until its **Done** or **Cancel**, then the bar
shows again. **Save changes** and the status line show in both modes.

The edit row shows the chord playing now (pause on it, or click a line in the
line list, which seeks there):
`<chord> starts <m:ss.cc>` with six buttons.

With **⏸** (Go to a line and stay paused) on in the line list's bar, clicking a
line, or ⟨ and ⟩, goes to the line and leaves the song paused there, ready to
edit. Off, the song plays from the line. The choice is remembered on the device.
The language subjects' main player has the same button.

- **-0.05 s** and **+0.05 s** move the chord's start.
- **Player's position** moves the nearest chord's start to where the player is now. It also
  works before the first chord or in a gap, and says which chord moved.
- **Change chord** renames the chord and keeps its timing.
- **Delete** removes the chord. The chord before it then lasts until the next
  one.
- **Clear all chords** asks first, then removes every chord of the song as one
  waiting change. It works at any position. The score stays.

The chord before a moved chord ends at the new start, so no gaps appear. A start
cannot move onto or past its neighbours' starts (the minimum space is 0.05 s).
The edit row is hidden while no chord exists and in tap mode.

The chord file stays an `.srt`, and its lines are renumbered 1 to n on every save.

### Saving song changes

Chord changes (taps, edit row, import), the score (a new or changed score, Bar 1,
Remove notation, nudges, Tap bar, Clear marks, tempo) and **Fill chords from score** all wait on
the device. They are kept per user, repo and language, and survive a reload.
Leaving the song keeps them. Nothing is written to GitHub until you press
**Save changes (N)** in the song player; N is the number of waiting changes for
that song. One press writes the chord file and the score file (and, for a new
song, its entry in the song list) in one commit. The message "Saved N changes."
follows. Clip scores in playlists save with their playlist.

**Discard changes**, next to it, drops the song's waiting changes after you
confirm. The song stays open and shows GitHub's version. A song that is not on
GitHub yet starts empty again. Nothing is written. The button is hidden while
the song has a conflict, where **Reload theirs** does the same, and disabled
during a save. The score and chord controls pause until the discard is done.
Chords being tapped are dropped too; the question says so.

A save never overwrites newer data. Each song remembers the chord and score text
its changes were made on. At save time the app compares it with the files on
GitHub. If either changed on another device, nothing is written, the changes
stay on the device, and the player says "This song changed on another device."
with two choices:

- **Reload theirs** drops the waiting changes and loads GitHub's version.
- **Keep mine** asks first, then writes the device's version over GitHub's in
  one commit, checked against the text just seen.

An edit made while a save is running is kept and saved next. If the device has
no room to keep the changes, they still wait in the page, and the player warns
that a reload would lose them.

Before you import or fill chords, the page loads the song's whole chord file to
find where the track ends. If it cannot load it, it says so and stops.

## Clips

A clip is a card in a playlist with a start and end time on the song's video.
To make one, press **Select lines** in the player's line list, tick the chord
lines and press **Send**. Shift-click a line to tick or untick every line from
the one clicked last up to it. The clip runs from the start of the first to the
end of the last picked line.

If the ticked lines are not all next to each other in the list, the clip has
several parts. Each run of lines that sit together is one part. The card plays
the parts in song order and skips what lies between them, in the Playlist
player and in Practice, for songs from YouTube and from files. The card's
start is the first part's start and its end is the last part's end, so the
score panel shows the bars of that whole range. Loop goes back to the first
part. Speed applies to every part. Practice padding applies only before the
first part and after the last. A seek into a gap moves on to the next part.
The default title lists the chords of each part, parts separated by ` | `.
The card editor shows the parts as read-only text, such as
`Parts: 01:12.08–01:14.19, 01:20.73–01:23.59`. **Play notation** plays the drawn
bars and does not skip the gaps.

You then pick the playlist and position. Clips work for YouTube songs and for
songs from files on your device.

A clip of a song from a file plays in Playlists and in Practice from the file
you picked this session. If the file has not been picked (after a reload, say),
the player stops on that clip and shows "Pick <name> to play this clip". It
never skips the clip. Pick the right file and the clip plays. If you
play the clip again, its prompt stays open.

A clip does not follow the chord lines. If you edit the chord track later,
the clip stays where it is.

A music clip card has two fields:

- **Title.** By default it lists the chords inside the clip. You can edit it.
- **Notes.** Free text. Notes are always visible in Practice, below the
  notation. The card is not flipped to show them.

A music clip shows play, speed and loop buttons, and takes. In Practice,
Space plays the clip, pauses it, and resumes it from where it paused. With
loop on, Space goes back to the start of the loop.

## Notation

The score panel is dark, like the player around it: light notes and lines on a
dark sheet. While the song plays the score scrolls so that the notes above and
below the staff stay in view.

A clip can hold one MusicXML score. The score is saved inside the playlist
card and syncs with the card. There is no notation editor.

The score comes from one of two places:

- **Import score.** Pick a `.musicxml` or `.xml` file. The limit is 200 KB.
  Compressed `.mxl` files are not supported.
- **Bars from the music library.** Choose a system, search by title, pick a
  piece and give a first and last bar. Only pieces stored as MusicXML are
  listed. The bars are cut out as their own score. The card remembers the
  piece, the system and the bars.

The file is checked and drawn before it is saved. If either fails, you see a
message and nothing is saved. A score is also refused when the card with it
would be too big to sync (256 KiB as stored). If the sheet music viewer cannot load, the panel
says so and offers **Retry**. The video, chords and takes keep working.

**Change notation** replaces the score. You can keep the old bar 1 and marks
or start the timing again.

**Remove notation** asks first, then takes the score off the clip or song with
its bar 1, bar marks and tempo. The panel then offers the two sources again.
For a song it is a waiting change: **Save changes** deletes the score file.

For a score cut from the library, **Open in score** opens the music app at
that piece. The link is
`music.html?system=<system>&piece=<id>&bars=<first>-<last>`. The music app
then shows just those bars.

### Score panel controls

The panel shows one row while you practise: **Play notation**, **Metronome**,
**Mute video**, **Note names**, **Clip bars only** (clip panels, once Bar 1 is
set), **Sync score** and the **⋯** menu. The
**Click volume** slider shows next to Metronome while Metronome is ticked. The
row wraps on a narrow panel; no control is hidden behind a button.

- **Sync score** opens the sync bar. While Bar 1 is not set it reads **Sync
  score: not synced** and is highlighted. Where the panel cannot edit (another
  user's song) it is not shown, and neither is the sync bar.
- **⋯** opens the score menu: **Change notation…**, **Fill chords from score**,
  **Open in score** and **Remove notation**. An item that does not apply stays
  hidden, and the menu is hidden when it has no item. The menu closes after an
  item, on a click elsewhere and on Escape.

The **sync bar** has three steps and a **Done** button, which closes it:

1. **Start:** **Bar 1 starts here**.
2. **Mark bars:** **Tap bar** and **Undo tap**; **Bar**, **beat**, the time
   through, **Sync here** and **Keep tempo up to here**; **Sync on note click**.
3. **Fix:** the nudge buttons with the chosen point and **Remove**, **Tempo**
   and **Clear marks**.

Next to **Bar 1 starts here** and next to **Sync here** a readout says "player
at 0:32.44": the player's position, which is the time those buttons use. It
follows the song, also when it is moved while paused, and reads "player at —"
before the song has a time. The status line ("Bar 13 is now at 0:29.92.") sits
at the bottom of the sync bar.

The sync bar stays open while the same clip or song is shown. It closes when
another one is shown, and a take in progress ends. **Tap bar** (the B key),
**Undo tap** (Backspace) and **Sync on note click** work only while the sync bar
is open; with it closed the keys do nothing and the page keeps them. Clicking a
marker above a bar opens the sync bar with that point chosen.

On a phone the sync bar stacks its steps, and the controls area scrolls inside
the panel so the score keeps at least 60 px.

### Timing

Notation follows the video. Its timing is saved on the card. The controls
below are in the sync bar:

- **Bar 1.** Play to where bar 1 begins and choose **Bar 1 starts here**.
- **Nudge.** `-0.05 s` and `+0.05 s` move the chosen point: the one you set or
  picked last, Bar 1 at first. The text between them names it and its time, such
  as "Bar 3 at 0:18.20". They are off until Bar 1 is set. **Remove** removes
  the chosen point; Bar 1 cannot be removed.
- **Point markers.** Each point (Bar 1, a tapped bar, a synced beat) shows as a
  small blue marker above its bar in the score, at its beat. In a repeated bar
  the marker shows which time through it is (1, 2). Click a marker to choose its
  point; the chosen one is yellow.
- **Tempo.** It starts from the tempo written in the file. If the file has
  none, it is 90. You can change it.
- **Bar marks (takes).** While the song plays, press **Tap bar** (or the B key)
  as each bar starts. The taps form a take: the first tap goes to the bar after
  the last point when it comes within about a bar and a half of it, else to the
  bar start nearest to now, and each next tap is the next bar. To start at a
  given bar, Sync here on it, then tap on. From the third tap on, a gap of at
  least 1.75 bars at the pace of the last tapped bar skips bars, so a bar played
  slower stays one bar. A take ends when the song pauses, at a tap back in time, or after a
  gap of more than four bars; the next tap starts a new one. Each tap replaces the
  points since the take's last tap and removes later points that would be out of
  order, and says how many it replaced: "Bar 13 is now at 0:41.20. Tap 4.
  Replaced 1 point. Backspace undoes it." **Backspace** (outside a text box) or
  **Undo tap** takes back the last tap of the take. To fix a stretch, tap it again from its
  first bar. Between points the notation moves evenly. After the last one it uses
  the tempo.
- **Sync on note click.** With this box ticked, clicking a note in the score puts
  that note at the song's time now. With **stay paused** on in the subtitle list,
  clicking a line holds the song at the line's exact start, so a line and then a
  note links the two: a correct SRT, of chords, notes or text, can time the score
  this way. A note in a repeated bar uses the chosen time through, else the one
  nearest to now. Unticked, clicking a note does what it did before.
- **Sync here.** Pause on a note, type its **Bar** and **beat**, and press
  **Sync here** (or Enter). That beat then falls exactly at this moment. This
  works at any beat, also when the score is more than a bar off. The boxes
  follow the song until you type in them; Escape drops what you typed. Beats are
  the counts printed under the score: 1 to 6 in 6/8, and 4 for a one-beat pickup
  in 4/4. 2.5 is halfway through beat 2, and an empty beat box is the start of
  the bar. The same bar and beat again replaces the point.
  A point that would be
  out of order with another point is refused, and the panel says which one is in the way.
  The same holds for moving Bar 1 past a later point.
- **Keep tempo up to here.** Type a **Bar** and **beat** and press **Keep tempo up
  to here**. That place gets the time the **Tempo** puts it at, counted from the
  point before it, so the score keeps that tempo up to it. The song does not need
  to play. Use it for a stretch played at a known tempo before a hold, a pause or
  a tempo change: set the tempo, keep it up to the last beat at that tempo, then
  Sync here the first beat after the change. A repeated bar uses the chosen time
  through the list shows. It does not change the tempo. The **Tempo** counts
  quarter notes per minute: in 6/8 a dotted quarter of 60 is a tempo of 90.
  The typed bar and beat stay in the boxes.
- **Clear marks** removes every point but Bar 1.

Each of these controls says what it did ("Bar 1 is now at 0:10.00."), or in red
why it did nothing. The cursor in the score moves at once, also while the song is
paused.

The cursor follows the song on every note and on every counted beat (the counts
printed under the score). On a beat where no note starts, it sits between the note
before and the next note, or the end of the bar, spaced by beats. Play notation, and
Play on the music page and on its Variations sheet, step the cursor the same way.
Before a jump in the repeats, or a pause between kept bars, only the rest of that
bar steps.

The bar number is the one printed in the score. For a repeated bar a list next
to the boxes says which time through (1st time, 2nd time). It shows the one
nearest to now; pick another when the score is far off. Messages name it too:
"Bar 12 (2nd time) is now at 1:39.90."

When the bar or beat you set with Tap bar or Sync here is the last point, the
tempo is set to the speed played up to it, measured over at least four bars. With
fewer bars between the points the tempo stays. The score then stays in step after the last point. You can
still change the tempo by hand.

Bars are counted as they are played. Repeats are unfolded, so a repeated bar
counts each time. The display shows the printed bar for each played bar. All
timing uses video time, so slowing the video keeps the notation in place.

### Play notation

**Play notation** plays the score by itself, from its start, at its own
tempo. It is not in step with the video. It does not follow the video's
position, speed, jumps or loops. Starting it pauses the video. Tick **Mute
video** to silence the video. While the notes play, the playhead follows them.
Otherwise it follows the video.

### Fill chords from score

**Fill chords from score** adds the score's chords to the song's chord track.
It needs bar 1 to be set. The clip must start at or after the end of the last
chord.

Each played bar becomes a chord. A chord symbol written in the file is used.
A bar with no written symbol keeps the chord of the bar before it. The app
guesses a chord only where the score has none: before the first written chord,
or in every bar of a score with no written chords. Equal chords that follow
each other join into one line.

You see the list first. Press **Save** to add it to the song's waiting changes or **Cancel** to drop it. It is written to GitHub with **Save changes**.

The **Note names** box next to Mute video writes each note's name above it in the score. It is off by default, the choice is remembered on the device, and every score panel shares it. In the panels the score renderer sizes the labels of each staff line to fit the room between that line's notes, from 11.5 down to 8 screen pixels, so a busy line can have smaller labels than its neighbours. Where even 8 pixels would touch, every label on that line shows only its letter ("F#" instead of "F#4"). The sizes are worked out once per layout and kept until the score is laid out again or its width on screen changes; a hidden score keeps its last sizes and is measured when it is shown. A label with a staff or ledger line running through it has a small white background; the others have only a soft white outline. The score leaves room above the first line for the highest label, and the play cursor moves down with the staff. The music app's own note names are unchanged.

The **Clip bars only** box next to Note names is in the panels under a clip card (the Playlist player and Practice), not in the song view. It is on by default and the choice is remembered on the device, shared by those panels. It shows only when Bar 1 is set and the card has a clip start and end. Then the score draws just the bars the clip plays: from the played bar that holds the clip's start to the played bar that holds its end, and a clip that ends on a bar line stops at the bar before. A clip over a repeat shows the written bars from the first to the last it plays. Bar 1, the bar marks and the tempo decide which bars those are. While the sync bar is open the whole score shows and the box is greyed out; Done draws the clip bars again for the points set then. The cursor shows only on a drawn bar, markers over bars that are not drawn are left out, and **Play notation** plays only the drawn bars, in written order. The renderer's `showBars(first, last)` draws the bars by their place in the written score, so a pickup bar counts as the first bar whatever numbers the file prints. Unticking the box, a card without a clip range or a score that is not synced shows the whole score.

The **Metronome** box next to Note names clicks the beat while a song plays. It starts off every time a different card or song is shown. The clicks follow the score's bars, so they move with Bar 1, the tapped bar marks and the synced beats, and the first beat of each bar is louder. It clicks only while the song is playing and the score panel is visible; a seek moves the clicks to the new place. It does nothing before Bar 1 or after the last bar. If Bar 1 is not set, the panel says "Set bar 1 first." once. During Play notation the box makes a steady click at the score tempo, with the louder click on the bar lines. Unticking the box, hiding the panel or stopping Play notation stops it. The **Click volume** slider (0 to 100, 70 at first) sets the loudness. It is remembered on the device and shared with the music page's metronome. The slider shows only while the box is ticked.

In Practice the score panel spans the width of the screen. Its controls come
first and the score scrolls in its own box below them. The clip card sits under
the panel, above the speak-over bar. The player takes about a third of the
height until you drag the divider. The divider stops where the controls, one
line of the score and the start of the clip card would no longer fit.

In the Playlist player, a music clip shows its score panel in the text pane,
below the card's text. The panel has the same controls as in Practice. It
steers the clip's own media: the YouTube video for a YouTube clip, and the
picked file for a clip of a song from a file. The pane scrolls, so drag the
divider for more room. When the player stops, the panel leaves the pane.

## Song score

A song can have its own score, shown under the video in the YouTube player
view, or under the player of a song from a file. The **Score** button in the chord row shows or hides it. It is shown on
its own when the song has a score; with none, press **Score** to import a score
or take bars from the music library. The panel has the same controls as in
Practice. Fill chords from score works when bar 1 is at or after the end of the chord
track, anywhere later in the song, and only offers lines that start before the
end of the video.

The score is stored next to the song's chord file as
`<song name>.notation.json` (`source`, `xml`, `timing`). Every score change
waits on the device with the song's chord changes until **Save changes**
writes them (see Saving song changes). Your own scores are read through GitHub's
API, not a cached copy.

On a phone the score starts hidden. **Score** opens it: the video keeps a third
of the screen, the line list and chord tools step aside, and the score scrolls
inside the panel.

A YouTube song that is not on GitHub yet cannot take a score: the panel says
"Save a chord first." A song from a file can take a score at once. Its first
Save changes adds the song to GitHub. A song from the other user's library shows
its score without the controls that change it.

A clip made from a song with a score gets a copy of the score, so the clip's
own panel shows the same bars.

## Recording takes

Takes work as they do for speech: record over a clip, and each take plays back
at the video time where it began.

The main page's local media player has the same takes. Record pauses the song;
after Stop, the song plays from the take before the new one (or from the start
when there is none) up to where you recorded, then the new take plays and the
song goes on.

A music clip's speak-over bar has a **⟲** Loop switch next to Keep, beside the record button.
With it on, the clip loops and you record along with it; the latest take plays
back over the clip. With it off (the default), recording makes timestamped
takes. The switch changes the same setting as Practice settings, Speakover
mode, and can only be changed while no take is recording or playing.

In the music subject the browser asks the microphone for no echo
cancellation, no noise suppression and no automatic gain. This holds for
takes in Practice and for speak-over on the main page's local media player.
Speech subjects keep their settings. The first time you record in the music subject, a note
asks you to use headphones so the song does not leak into the take. It shows
once.

In the native app, recording goes through the app's own recorder.

## Where the controls are

The music app (`music.html`) puts the sheet first. From top to bottom and
left to right:

- **Top bar.** The column button (☰) shows or hides the left column. **Library**,
  **Search** and **Practice log** pick what the left column shows, and the
  moon/sun button switches the theme. A window
  1100 px wide or more remembers whether the column is shown; narrower windows
  and phones do not save that choice. On a phone the bar is a row of icons; each
  keeps its name for screen readers.
- **Left column.** One of three views: **Library** (Manage library and the piece
  list), **Search** (Chord, Melody and Notes search and the results) or the
  **Practice log**. At 1100 px and wider it sits beside the piece and starts as
  you last left it. From 700 to 1099 px it always starts collapsed; ☰ and the
  view buttons open it. On a phone (under 700 px) it is the home page and always starts
  shown; ☰ hides it for that visit only.
  In **Library**, each piece is one line: a checkbox, the title (cut with "…"
  when it is long; the full title is the tooltip), the key badge and the buttons
  for Preview (▶), tags (🏷), split (✂️, for files with several pieces) and delete
  (🗑). A piece that is not pushed shows "● not pushed" and a revert button (↩).
  A piece shows its tags as chips on a second line only when it has tags. The 🏷
  button or a chip opens a tag box; Enter or leaving the box saves, and Escape
  cancels and returns to the 🏷 button. The controls above the list are two short
  rows: **+ MusicXML**, **+ note-text** and **⟳ Rebuild**, then the name and key
  filters, with the tag filter below only when some piece has tags.
- **Piece header.** The title and key badge, **Piece key**, **Notes**,
  **Fullscreen** and **Close**.
- **Playback bar.** It stays in view under the top bar while the sheet scrolls
  (on a phone it scrolls with the page, and the floating Play button stays on
  screen). It holds the transport (Play, Pause, Loop segment, start delay, gap
  between repeats, Follow, Metronome, click volume, tempo, instrument, transpose
  and Combine) and four menus:
  - **Bars**: the measure range (from, to, step buttons, Full, Show segment).
  - **View**: what the sheet shows (chords, note names, beat counts and so on)
    and **Original view**.
  - **Media & vocab**: the YouTube link, Guess times and Add to vocab.
  - **Tools**: opens the tool drawer.

  A menu opens under its button. Escape closes it and puts focus back on the
  button.
- **Tool drawer.** It slides over the right side of the sheet without resizing
  the sheet. Its tabs are **Chords**, **Motifs**, **Phrases**, **Rhythm**,
  **Script** and **Variations**; one is open at a time and the open tab is
  remembered. Drag its left edge to change the width (also remembered). The ✕
  button, or Escape while focus is inside it, closes it. It stops above the
  Fretboard strip.
- **Fretboard strip.** It is docked under the sheet and collapses to one line.
  It stays open next to any drawer tab. The source is one choice (Chords |
  Window | Motifs | Phrases | Fingering). The ⚙ menu holds Suppressed, Match
  octave, Playable, Note names and the auto-play switch; the ⋯ menu holds the
  fingering options (String numbers, Follow the score's tab) and Reset.
  Shape and fingering rows show only for the sources that use them.

### On a phone

Under 700 px wide the open piece fills the screen and a round **Play** button
floats at the bottom right, above everything else. The tool drawer becomes a
**bottom sheet**: full width, at most 70% of the height, with a handle on its
top edge. Drag the handle up or down to resize the sheet, or down until it is
shorter than 120 px to close it. The ✕ button, or Escape while focus is inside the sheet,
closes it too. The sheet has the same tabs as the drawer plus **🎸 Fretboard**,
which shows the Fretboard panel in the sheet instead of the docked strip, with its
settings (Suppressed, Match octave, Playable, Note names, Auto-play) always
shown, so each is one tap away. The Variations tab's **🎸 Fretboard** button
opens this tab. The panel keeps its state when you switch tabs, so fingering
marks stay on the sheet. The Play button moves up to sit above the sheet. With **Chord window** on,
its move buttons, chord readout and Capture stay pinned at the bottom of the
screen; while the sheet is open they sit just above it.

## Searching the music library

The music app (`music.html`) has three search modes: **Chord**, **Melody**
and **Notes**.

**Notes** finds any group of note names, with or without a chord name. Type
the names (`C D F#`, flats and sharps allowed, upper or lower case) or tap
the note buttons. Octave does not matter, enharmonic names are the same note
and a name typed twice counts once. Pick at least two notes. Notes search
covers MusicXML pieces; a piece given as plain note text has no rhythm, so
none of its notes sound together and it is left out.

- By default a match is a moment where every note sounds at once, in any
  voice. A note that is still held or tied, also over a bar line, counts
  with notes struck later.
- **within a beat** finds a one-beat window, sliding along the piece, in
  which every note starts or sounds. At least two of the notes must sound
  together at some moment of the window (a held note counts while another
  one starts). So a broken chord whose first note is still ringing matches,
  and a one-voice arpeggio where each note ends before the next starts does
  not. This finds broken chords, also across a bar line. The beat is the
  time signature's beat (a dotted quarter in 6/8, 9/8 and 12/8; a quarter if
  the piece has no time signature). A time signature change later in the
  piece keeps the first time signature's beat.
- **exact** allows no other note names in that moment or beat.
- **any key** also finds the same notes moved up or down by any interval.

A piece has one match for each time the group is played. The same chord
ringing on, or with an octave added, is one match. A note of the group struck
again starts the next match, also on a very short note. With **any key** a
change to another transposition starts the next match. With **within a
beat**, a note struck again starts the next match only if it comes at least
one beat after the match began, so a window gives at most one match per beat,
and the notes shown for the first match are those of its first window.

Each result shows the printed bar numbers where the first match starts and
ends (`bars 12–13`, or `bar 12`) and how many matches the piece has. The
bars start at the earliest bar a matched note starts in, so a note held from
bar 12 into bar 13 gives `bars 12–13`. Pieces with the most matches come
first, and **max results** keeps those. Opening a result shows those bars and
colours the notes of the first match.

Notes search reads the `noteTimeline` field of the library index, which
**Rebuild** writes. A piece without it is left out. The search message says
how many pieces were left out. Press **Rebuild** in Manage library with
nothing ticked to add the field to every such piece at once. A piece that
cannot be read is named in the status and skipped; the others still go
through. Rebuild keeps a piece's YouTube link, source link and instrument.

## Guitar fingering

The music app (music.html) can plan an easy guitar fingering for the open piece. Open the Fretboard strip (docked under the sheet) and pick **Fingering** in its source control (Chords | Window | Motifs | Phrases | Fingering; the arrow keys move between them). The panel then shows one step per moment of the bars the sheet shows (the whole piece, or the segment picked under **Bars**), with the finger number inside each dot (0 is an open string, 1 index, 2 middle, 3 ring, 4 pinky). The plan itself covers the whole piece; changing the bars only changes which steps you walk. Each step moves the sheet cursor to its note and scrolls the page so the cursor stays between the playback bar and the Fretboard strip.

- **Options.** Up to three fingerings are offered, each in a different area of the neck (open position, middle, up the neck), ranked by effort. Pick one in the Fingering list. Frets 0 to 19 are used. The tuning is read from the score (any part that states six strings, so drop D works) and is standard tuning otherwise. The guitar is then fitted to the octave the notes are written in: the tuning is moved down or up an octave when that leaves fewer notes out of range. This covers parts that sound an octave below the written notes and tunings stated an octave off.
- **Out of range and big chords.** A note below the lowest open string or above fret 19 on the high string gets no fingering. In a chord too big for one hand, the highest and lowest notes are kept and as few inner notes as possible get none. The panel shows how many notes have no fingering.
- **On the sheet.** **On sheet** is on as soon as you pick Fingering; untick it to take the marks off (it then stays off while Fingering stays selected). The finger numbers are printed next to the notes. A circled string number is printed only on a note whose string is not obvious: when its string and fret are not the lowest-fret place for that pitch (an open high E gets none, the same E at string 2 fret 5 gets a 2). **String numbers** (in the ⋯ menu of the transport row) hides them all. While the marks are on, the chord names are hidden on the sheet; they return, as your **Show chords** setting says, when the marks go off. The marks are drawn on a copy of the score. The saved score is never changed, and they stay on when the sheet redraws (transpose, combine, align, shown bars).
- **Scores with a tab.** When the piece has its own TAB staff, **String numbers** starts unchecked (the tab shows the strings) and **Follow the score's tab** (in the ⋯ menu) is shown, checked. Following the tab, each note is played on the string its tab note gives (same onset and pitch). A tab note whose fret does not give its pitch on its string is ignored, and the panel says how many ("12 tab notes don't match their pitch and were ignored"). Untick the switch to plan without the tab.
- **Locking a finger.** Click a mark on the sheet and choose 0 to 4 for that note, or Clear. Every option is planned again around the locked fingers. The Kept option stays as it was saved; if it was selected, the cheapest new plan is shown instead. A lock the plan cannot keep is dropped, and the panel says how many. Fingers already printed in the score are used as locks too; those the plan cannot use are counted separately as "printed fingers ignored". Locks belong to the sheet they were made on: a transposed or combined sheet starts without them, and the saved sheet comes back with the kept fingering's locks.
- **Printed strings.** A string number already written in the score fixes the string.
- **Phrase locks.** A phrase is often played on one string or in one hand position for its sound. Turn on the Chord window and select bars (or notes) on the sheet. The lock box under the fingering row then shows **Lock selection (m12–m15):** (printed bar numbers) with a row of choice buttons, each showing its effort (the box shows only while a selection exists), planned from the selection plus up to two moments of context on each side, which keep their place in the current plan:
  - **As planned now (…) · effort E** is pressed at first. Pressing it adds no lock.
  - Up to four more lines: the 2 best string locks, then the 2 best position locks, lowest effort first (a lock every note can follow comes first). A choice that gives the melody the same strings and frets as a line already listed is left out. All choices are planned from the same start, so the efforts compare. The button for the lock that is active on the selection is always listed and pressed (it shows a ✓ and `aria-pressed="true"`): **String S · around fret F** (strings 1 to 6) and **Position P** (positions 1 to 12), with the effort and "all notes fit" or "N notes don't fit".
  - While a lock is active on the selection, a ✕ button beside its pressed button removes it, like the chip's ✕. "As planned now" is never pressed while a lock is active.
  - Pressing a button applies it at once to the marks and the fretboard. Each active lock also shows as a bracket over its bars on the sheet and as a chip in the Fretboard panel, such as "m12–m15 · string 2 ✕" or "m12–m15 · position 7 ✕". Click the bracket or the chip to remove the lock and plan the piece again without it.
  - A string lock holds the melody notes of the selection. With several voices that is the top note of each moment in the voice with the highest median pitch (the other notes of a chord in that voice are not locked), plus any note of another voice sounding above it. With one voice it is the top note of each moment, except a bass note between them (more than 6 semitones below the median of the top notes, with a leap of more than 6 semitones from the top note on each side), which is left free. A position lock keeps finger 1 at that fret for every fretted note in the selection; open strings stay allowed. Basses and inner notes are never locked to a string.
  - A note that cannot follow the lock is planned normally, and the panel says "N notes don't fit a phrase lock". A finger lock on a note wins over a phrase lock. A newer phrase lock over the same notes replaces the older one.
  - Phrase locks are saved with **Keep this fingering** (`detail.fingering.phraseLocks`, a list of `{ fromNoteIdx, toNoteIdx, string }` or `{ fromNoteIdx, toNoteIdx, position }`), belong to the sheet they were made on, and a transposed or combined sheet starts without them. A fingering kept without phrase locks loads as before.
- **Keep this fingering.** Saves the current plan and its locks with the piece, as a local change to push later. It is the first option, named **Kept**, the next time the piece opens. Nothing is saved until you press it. Keep, and the Kept option, are available only while the sheet shows the piece as saved; after a transpose or combine it is off ("Reset the transpose and combine to keep a fingering"). If the piece's notes changed since it was kept, the kept fingering is ignored and the panel says "Kept fingering no longer matches this piece".
