# Score sync: takes, note clicks and point markers

## Intent

A score follows a recording through sync points: a place in the score (played
bar and beat) and the time it is heard. Recordings drift in tempo, so a learner
sets many points. Two ways to get them must work well:

1. **From the media:** the learner taps bars while the song plays.
2. **From a correct SRT:** the subtitle lines already sit at the right times.
   They may hold chords, notes or any text, so the line text cannot say which
   bar a line belongs to. The learner links a line to its note in the score.

Fixing a point must never mean editing every point after it.

## Goals

- Tapping bars counts through the score instead of guessing each bar.
- A wrong stretch is fixed by tapping it again.
- A clicked note in the score can be synced to the song time, so a clicked
  subtitle line (held at its exact start) plus a clicked note makes a point.
- Every point is visible in the score and can be nudged or removed alone.

## Non-goals

- Finding beats in the audio automatically.
- Matching SRT text (chord names, note names) to the score.

## Approaches

- **A. Take tapping + note clicks + point markers (chosen).** The tap order sets
  the bar, the user's clicks set places, and markers make points editable.
- B. Ripple edits: moving a point moves every later point. Fixes a constant
  delay only, not taps given to the wrong bar.
- C. A timeline strip of points under the player. Clear, but most to build,
  crowded on phones and in long songs.
- D. Automatic beat detection. Local files only (YouTube audio is not
  readable), and weakest on the drifting recordings that need it most.

## Design

### Takes (Tap bar, key B)

- The first tap of a take goes to the bar after the last point when it comes
  soon after it (within 1.5 bars past that bar's start at the set tempo), else
  to the bar start nearest the tap. To start a take at a given bar, Sync here on
  it, then tap on. Text left in the Bar box does not move a take.
- Each next tap is the next played bar. From the third tap on, a gap that fits
  more than one bar at the pace of the last tapped bar skips the bars that fit
  it: a gap of at least 1.75 bars is two bars, so a bar played half again slower
  stays one bar. The second tap is always the next bar:
  the score's tempo can be far from the recording's, so it cannot judge a gap.
- A take ends when the song pauses or after a gap of more than 4 bars; the next
  tap starts a new take.
- Each tap replaces the points between it and the previous tap of the take, and
  removes later points that would now be out of order. The message says which.
- Backspace, outside a text box, or the Undo tap button undoes the last tap of
  the current take. Timing shown from elsewhere (a discard, another score) ends
  the take and its undo.
- Each tap says "Bar 13 (tap 4). Backspace undoes it." The tempo rule stays:
  the last point sets the tempo when it is at least 4 bars after another.

### Note clicks (Sync on note click)

- A checkbox in the score panel. When on, clicking a note sets a point: that
  note is heard at the song's current time.
- With "stay paused" on, clicking a subtitle line holds the song at the line's
  exact start, so line + note links the two.
- A note in a repeated bar uses the chosen time through, else the one nearest
  the song time that keeps points in order. Out-of-order points are refused
  with the same message as Sync here.
- When off, clicking a note does what it does today.

### Point markers

- Each point shows as a small marker at the top of its bar in the score, at its
  beat: Bar 1, tapped bars and synced beats. A repeated bar marks each time
  through it has a point for.
- Clicking a marker selects the point: the nudge buttons move it, and a Remove
  point button removes it (Bar 1 cannot be removed).
- Clear marks stays and removes every point but Bar 1.

## Left to the builder

- Marker look, within the dark sheet's colors.
- Where the new checkbox and Remove sit in the controls (in More on
  narrow panels).
