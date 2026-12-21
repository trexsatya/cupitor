# A music clip made of several parts

## Intent

A learner wants to hear separate parts of a song back to back, for
example the line at 01:12 and then the line at 01:20, and practise them
as one thing: in a playlist, in Practice, with Space, loop, speed and
takes. A clip today is one continuous stretch, so ticking two lines that
are apart also plays every line between them.

## Goals

- Ticking lines that are not next to each other in the line list and
  pressing Send makes **one** clip card with several parts. Each run of
  ticked lines that sit next to each other is one part.
- The card plays each part in turn and skips what lies between, in the
  Playlist player and in Practice, for songs from YouTube and from files.
- Loop repeats the whole set of parts. Speed applies to all of them.
  Space in Practice pauses and resumes inside a part as now.
- The score panel shows the bars from the first part's start to the last
  part's end (the clip's whole range), as for any clip.

## Non-goals

- Seamless joins: a jump is a seek, with the short pause it costs.
- Reordering parts or playing them out of song order.
- Parts from different songs.
- Score-only playback (Play notation) skipping the gaps. It plays the
  drawn range.

## Approaches

1. **Parts stored on the card, gaps skipped during playback (chosen).**
   The card keeps `startTimestamp` (first part's start) and
   `endTimestamp` (last part's end) as today, so every place that reads
   the range keeps working. A new field `clipParts: [{ start, end }, ...]`
   (seconds, sorted, not overlapping, at least two) lists what plays.
   Each playback loop that watches the media time asks one pure helper
   whether the time is in a gap and, if so, seeks to the next part's
   start. A card without `clipParts` plays as now.
2. **Two cards with no gap between them.** Rejected: Practice shows and
   plays one card at a time, so the second part never follows.
3. **A list of ranges replacing start and end.** Rejected: every reader
   of the range (score panel, padding, progress, labels) would change.

## Behaviour

- **Making it:** the music Send (`onCapture` → `clipRangeOfTimedLines`)
  groups the ticked lines into runs by their position in the line list.
  One run makes a clip as now. Two or more runs make one clip with
  `clipParts`. The default title lists the chords of each part, parts
  separated by ` | `.
- **Playing:** when the media time is at or past a part's end and before
  the next part's start, the player seeks to the next part's start. Past
  the last part's end the clip ends (or loops to the first part's start)
  as now. A seek or Play that lands in a gap (for example a click on the
  progress bar) moves on to the next part.
- **Practice padding** applies only before the first part and after the
  last.
- **Progress / time readouts** keep showing song time.
- **Card editor:** shows the parts as read-only text, for example
  `Parts: 01:12.08–01:14.19, 01:20.73–01:23.59`. Where the editor lets
  the start or end be changed, parts are cut to the new range; parts
  left empty are dropped; fewer than two parts left removes
  `clipParts`.
- **Gap after** (per card) still applies after the whole card.

## Left to the builder

- The helper's name and module (pure, unit-tested).
- Which playback loops need the check: at least the local clip loop
  (`playLocalClip` in `language.js`), the YouTube clip playback in the
  playlist and in Practice, and Practice's local clip loop.
- Exact editor wording and placement.
