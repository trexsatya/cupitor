# Fingering phrase locks design

## Intent
Editors often play a whole phrase on one string or in one hand position for its sound (for example, the Recuerdos tremolo on string 2 around fret 5). A per-note cost cannot make that choice. The player makes it: select a phrase, pick a string or a position, and the planner fits the rest around it.

## What the user sees
- With the Fingering chip on, the user selects bars or notes with the existing chord-window selection on the sheet.
- The fingering row shows **Lock selection (m12–m15):** with a list of suggestions, computed when the selection changes:
  - "As planned now (string N, …) · effort E" (pre-selected; picking it adds no lock);
  - up to 4 more lines: the 2 best string locks, then the 2 best position locks, each by effort (a lock every note can follow first). Choices that give the melody the same strings and frets as a line already listed are left out. Every choice is planned from the same start, and the active lock on the selection always has its line, which is checked. They are "String S · around fret F" (S = 1–6) and "Position P" (P = 1–12), each with effort and "all notes fit" / "N notes don't fit".
- Picking a line applies it at once to the sheet marks and the fretboard (step and play work as usual).
- Active phrase locks show as removable chips, e.g. "m12–m15 · string 2 ✕".

## Rules
- A string lock applies to melody notes only. Within the selection:
  - with several voices, the melody is the top note of each onset in the voice with the highest median pitch (the other notes of a chord in that voice are not melody), plus any note that sounds above one of them at the same moment;
  - with one voice, the melody is the highest note of each onset group, except a bass note between melody notes: one more than 6 semitones below the median of the top notes, with a leap of more than 6 semitones from the top note on each side. A stepwise dip is melody.
  - Basses and inner notes stay free.
- A position lock keeps finger 1 at that fret for every fretted note in the selection (normal stretches allowed); open strings stay allowed.
- A note that cannot obey the lock is planned normally; the panel says how many notes did not fit.
- Single-note finger locks win over phrase locks.
- Phrase locks are saved with Keep together with finger locks (detail.fingering gains `phraseLocks: [{ fromNoteIdx, toNoteIdx, string? , position? }]`), belong to the source they were made on, and are cleared on transpose or combine like other locks.
- Suggestions plan only the selection plus a short context either side, so they appear in well under a second.

## Non-goals
Automatic phrase detection; locks on basses or inner voices; more than one lock per note (a newer phrase lock over the same notes replaces the older one).

## Approaches
- Phrase locks as planner constraints (chosen): exact, reuses the DP, the rest of the piece re-plans around them.
- Post-editing the plan for the phrase: breaks hand continuity at the phrase edges.

## Check
On the Recuerdos tab, a "String 2" lock over the phrase the editor plays at frets 5–9 must bring that phrase's string match close to the tab, with the rest of the piece unchanged.
