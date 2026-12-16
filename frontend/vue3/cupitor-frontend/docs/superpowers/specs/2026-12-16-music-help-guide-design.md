# Music guide in the help dialog

## Intent
A learner in the music subject opens the header **?** and gets a guide to the music features, not the language-study help.

## Behaviour
- Music subject: the help dialog's title is **Music guide**. Below the "Tell me about this app" box it shows collapsible topics (one open at a time), then Keyboard shortcuts.
- Other subjects: the dialog is unchanged (**Cupitor help**, Search / Explore results / Study tools).
- Topics: Songs (open, add from YouTube or a file, delete, discard); Chord track (display, import, Fill chords); Tapping chords (Tap/Space, Undo last tap, position setter, Done); Fixing a chord (edit row); Saving (Save changes (N), "This song changed on another device", Reload theirs / Keep mine); Score and clips (Bar 1, Tap bar, tempo, Play notation); Metronome (on/off, click volume); Recording takes.
- Text: plain, short steps, true to docs/music-subject.md and the current code. No history.

## Approaches
- Static sections in language.html, chosen at open time by subject (picked: works offline, no fetch, easy to test).
- Render docs/music-subject.md at runtime (rejected: needs a markdown renderer and the doc is written for maintainers).
- Separate page (rejected by the user: they want it in the dialog).

## Left to the builder
Markup and CSS for the collapsible topics (prefer native details/summary with a shared name for one-open-at-a-time), where the subject switch hooks in.

## Change (user)
In the music subject the "Tell me about this app" / Ask-AI box is hidden; the Music guide shows the music topics, then Keyboard shortcuts. Other subjects keep the box.
