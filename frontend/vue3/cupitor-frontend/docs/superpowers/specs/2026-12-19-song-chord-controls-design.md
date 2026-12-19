# Song view chord controls: read by default, edit in its own bar

## Intent

The song view's control row mixes listening with editing: the chord display,
Score, Tap chords, Import chords (.srt), Export chords (.srt), Save changes, and
under it, whenever a chord plays, an edit row with −0.05 s, +0.05 s, Player's
position, Change chord, Delete and Clear all chords (two of them red). The
score panel was split the same way (practise by default, Sync score opens a
sync bar); the chord controls follow that pattern.

## Design (approved in conversation: "Looks good")

Read view (default):

`[chord display]   [Score]   [Save changes (n)]   [Edit chords]   [⋯]`

- **⋯** menu: `Export chords (.srt)`.
- Save changes (and Discard, as today) stays visible in both modes: it covers
  score changes too.

**Edit chords** (a toggle, `aria-expanded`) opens the chord edit bar right under
the row:

- **Add**: `Tap chords`, `Import chords (.srt)`
- **Fix** (only while a chord is playing, as the edit row today):
  `<chord> starts m:ss.cc` `−0.05 s` `+0.05 s` `Player's position`
  `Change chord` `Delete`
- `Clear all chords` (red), and **Done** on the right.

Tap chords works as today: the tap panel takes the place of the edit bar until
its own Done or Cancel; then the edit bar shows again.

The edit bar closes when another song is shown (as the sync bar does), and the
Edit chords button is not shown where the song can't be edited (read-only
songs of the other user, not signed in), as these buttons are hidden today.
The status line (`#chordToolsMsg`) shows under the row in both modes.

## Constraints

- Every control keeps what it does today; ids stay (`#tapChordsBtn`,
  `#importChordsBtn`, `#exportChordsBtn`, `#chordEditRow`, `#chordEarlierBtn`,
  `#chordLaterBtn`, `#chordHereBtn`, `#chordRenameBtn`, `#chordDeleteBtn`,
  `#chordClearBtn`, `#tapPanel`, `#chordToolsMsg`). Tests find them by id.
- Same look as the score panel's sync bar and ⋯ menu (dark, bordered box).
- The phone layout keeps working (the row wraps; nothing hidden behind More).
- Docs (`docs/music-subject.md`) and the Music guide in `public/language.html`
  describe the new layout, current state only.

## Approaches

1. **Read row + Edit chords bar + ⋯** (chosen): same pattern as the score panel,
   so one mental model for both.
2. Keep one row and only move the red buttons into ⋯: smaller, but the edit row
   still appears under every playing chord while listening.

## Left to the builder

Styling details, focus after Done (to the Edit chords button), the ⋯ menu
element (match the score panel's `<details>` menu).
