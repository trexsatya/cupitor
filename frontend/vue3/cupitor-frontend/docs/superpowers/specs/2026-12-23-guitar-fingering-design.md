# Guitar fingering design

## Intent

Players work out guitar fingering by trial and error. The app plans an easy
fingering for the piece and shows it two ways:

- on the 🎸 Fretboard panel: each dot carries its finger number;
- on the sheet: a finger number (and a string number) on each note, drawn like
  printed fingering in an edition.

Guitar first. Piano comes later as its own design.

## Current state

- The Fretboard panel (`public/fretboard-panel.js`, `public/fretboard-core.js`)
  turns each step (a guessed chord, the chord window, motifs or phrases) into a
  note set. It then picks one string/fret per note and searches for the path
  with the least hand movement along the neck (`findPaths`).
- It knows strings and frets only, never fingers. It uses frets 0–12. Its
  "playable" rule is "two fretted notes at most 3 frets apart".
- The sheet is drawn by OSMD from MusicXML. OSMD draws `<technical>`
  `<fingering>` and `<string>` marks.

## Goals

1. A fingering planner works note by note over the piece's notes in time
   order. Notes that sound together are one hand shape. For every note it
   gives string, fret and finger (0 = open string, 1 = index … 4 = pinky).
2. Effort is what gets minimised, counted as:
   - hand position shifts (larger shifts cost more);
   - stretches wider than one finger per fret;
   - the same finger used on two different strings in a row (a barre in one
     chord does not count);
   - barres;
   - high frets, with a small extra cost.
   Open strings are cheap: pressing a string costs a little, an open string
   costs nothing, for every voice alike.
3. Frets 0–19. The tuning is read from the score (`<staff-tuning>` in the
   staff details, e.g. drop D). Without one, standard tuning (E A D G B E).
4. Up to 3 fingering options are offered, each kept in a different neck area
   (open position, middle, up the neck), ranked by effort. Options that turn
   out the same are dropped.
5. **Sheet:** a "Fingering on sheet" switch in the Fretboard panel, on as soon
   as the Fingering chip is picked (the user can untick it; it stays off while
   the chip stays selected). When it is on, the sheet shows the chosen option's
   finger number above each note, and the chord names are hidden (they return,
   as the page's Show chords setting says, when the marks go off). A string
   number in a circle is shown only on a note whose string is not obvious: its
   (string, fret) is not the lowest-fret place for its pitch in the tuning
   (frets 0-19). A second switch, "String numbers", hides them all; it starts
   unchecked when the score has its own TAB staff and checked otherwise. The
   marks are added to a display copy of the MusicXML, and the sheet redraws
   when the option changes.
6. **Fretboard:** a new "Fingering" chip next to the existing source chips.
   It steps through the piece note by note: notes that start together are one
   step. Each dot sits where the chosen option puts it and shows its finger
   number. Play, step and the step band on the sheet work as for the other
   chips. The other chips are unchanged.
7. **Locks:** clicking a note's finger number on the sheet lets you set it to
   0–4 or clear it. Locked notes keep their finger, and the rest is re-planned
   around them. Fingering already printed in the file counts as locked.
8. **Keep:** a "Keep this fingering" button saves the shown fingering and
   locks into the piece, the same way other piece edits are saved. A kept
   fingering shows next time without re-planning. Until then, the fingering is
   display only and the piece is not changed.

## Decisions on the details

- **Which notes:** the whole piece on the main sheet (the staff it shows).
  Variation sheets are not planned. The display copy with marks must survive
  every sheet reload (shown-bar range, phrase align, combine, transpose).
- **Held notes:** a note still sounding keeps its finger down. The planner
  tracks pressed fingers, so a held bass note limits what the melody can use.
- **A lock fixes the finger.** The planner picks the string. A `<string>` mark
  printed in the file also fixes that note's string.
- **Storage:** a kept fingering is saved in its own field of the piece,
  next to its patterns and phrases, never in the MusicXML source. Each note
  stores string, fret, finger and whether the user locked it. Printed marks in
  the file stay separate, so a kept finger that was not locked can still be
  re-planned.
- **Transpose:** a kept fingering belongs to the piece's own key. While the
  piece is transposed, the sheet shows a fresh plan (locks kept where the note
  can still take that finger, the rest dropped and counted in the panel), and
  Keep is disabled with a hint to reset the transpose.

## Non-goals

- Piano or any other instrument.
- Right-hand (p i m a) fingering.
- Capo.
- Changing the existing chord-shape "Ways to play" and "Combinations" lists.
- Fingering for variation sheets.

## Anti-goals

- Saving to a piece without the user pressing Keep.
- Marks that overlap or move the notes. The marks must go through the score
  (MusicXML), not an overlay.
- Breaking the existing Fretboard panel sources, stepping or playback.

## Rules for awkward input

- A note outside the guitar's range (below the lowest open string, above
  fret 19 on the highest string) gets no mark, and the panel says how many notes have none.
- More notes at once than one hand can hold: the planner keeps the highest
  and lowest notes and drops inner notes. Dropped notes get no mark.
- Multi-part pieces: the planner uses the staff the sheet shows (the combined
  staff when parts are combined).
- Transpose: the fingering is planned again for the new pitches. Kept
  fingering is planned again around its locks.
- Tied notes continue: no new mark on the tied-to note.
- Grace notes get a fingering. Cue notes do not.
- Notes on a tablature staff are not planned and get no marks; they repeat
  the notation staff. The tab still gives the strings: a switch "Follow the
  score's tab" (shown only when there is a TAB staff, checked by default) makes
  each notation note's string the string of the first tab note with the same
  onset and pitch. Only a consistent tab note counts: its pitch must equal the
  open string (in the fitted tuning) plus its fret. The others are ignored and
  the panel says how many ("12 tab notes don't match their pitch and were
  ignored"). A string the notation note prints itself wins.
- The same pitch at the same moment in two voices is one note on the
  guitar: both get the same string, fret and finger.

## Approaches considered

- **A. Write the marks into a display copy of the MusicXML (chosen by the
  user).** OSMD lays them out like printed fingering without collisions, and
  they can be saved with the piece. The cost is a sheet redraw when the option
  changes.
- **B. Float numbers over the drawn sheet.** Switching is instant, but numbers
  can overlap stems, slurs and chord symbols, and they can't be saved.

## Left to the builder

- The planner's search method (dynamic programming or beam) and the exact
  cost weights. Tune them on real pieces in the library so the open-position
  option for a simple melody in C uses the familiar first-position fingering.
- How sheet notes map back to MusicXML `<note>` elements.
- Where the switches and the Keep button sit in the panel, matching its
  existing chip/button style.
- Speed: a 200-bar piece should plan in under a second.
