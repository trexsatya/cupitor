# Metronome in the Score panel, with a volume control

## Intent

In the music subject, a learner practises along with a song while its score follows on screen. A metronome that
clicks in time with that score lets them keep time with the song and hear whether their bar marks really sit on the
beat. The click's loudness must be adjustable, on the language app and on the music page alike.

## Goals

- A "Metronome" checkbox and a volume slider in the language app's Score panel (notation panel), after Note names.
- When on, the metronome clicks along with whatever moves the score cursor:
  - **Song playing (YouTube or a local file), Bar 1 set:** one click per beat, timed from the bar start times the
    cursor uses (Bar 1, the tempo and any tapped bars), so tempo changes from taps are followed. The first beat of
    each bar is the accented click. Pausing the song silences it; seeking lines it up again from the new position.
  - **Play notation:** lined up with the score as the music page does it (`downbeatAlignment`), pickup bar included;
    it stops when playback stops.
  - **Song playing, Bar 1 not set:** silent, and the panel shows "Set bar 1 first."
- Volume: one setting, remembered on this device, shared by the Score panel and the music page. The music page gets
  the same slider next to its two Metronome buttons.
- The checkbox starts off each time a song (or clip) is opened.

## Non-goals

- No free-running metronome in the Score panel when nothing plays (the music page already has one).
- No change to how the music page's metronome times its clicks.
- No per-song saved metronome setting.

## Anti-goals

- Clicks drifting off the song over a long play, or piling up after a seek.
- The metronome adding sound when its checkbox is off.

## Constraints

- Reuse `public/music-metronome.js`; both pages load it. Its pure timing helpers stay unit-tested.
- Tone.js is loaded lazily in the Score panel (`loadToneLibrary`); the metronome is created only after Tone loads.
- The accented click stays louder than the other beats at every volume; volume 0 is silent.
- Score panel controls follow the panel's existing visibility rules: the checkbox and slider show to everyone who can
  see Play notation (they change nothing saved).

## Approaches

1. **Clicks scheduled from the song's clock (chosen).** A pure helper turns bar start times and a song time window
   into the beats due in that window; a coarse timer reads the song's current time and schedules those clicks ahead
   on the audio clock, like the music page's lookahead scheduler. Follows tapped tempo changes and seeks naturally.
2. **A steady metronome at the panel tempo, re-phased at Bar 1.** Simpler, but ignores tapped bars and drifts when
   the song's tempo moves — fails the "hear whether marks sit on the beat" goal.
3. **Click on each cursor step.** The cursor stops on notes, not beats, so the click would follow rhythm, not pulse.

## Decided

- Volume is a 0–100 slider, default 70, stored under one localStorage key used by both pages.
- The metronome module gains a volume setter; the accent/normal ratio stays as today.
- Song-following uses each bar's `beats` (quarter beats) from `playedBars` and the times from `barStartTimes`; beat k
  of bar p falls at `times[p] + k·(times[p+1]−times[p])/bars[p].beats`.

## Left to the builder

- Timer period and lookahead for song-following (YouTube's reported time is coarser than a media element's).
- How a seek is detected (a jump in song time larger than the timer can explain is enough).
- The exact label text of the slider ("Click volume" is a sensible default) and its width.
