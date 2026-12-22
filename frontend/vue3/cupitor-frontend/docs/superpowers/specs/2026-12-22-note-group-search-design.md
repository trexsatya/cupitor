# Search for any group of notes

## Intent

On the music page a learner wants to find where a group of notes occurs
in their pieces, whether or not it has a chord name: clusters, added
notes, unusual voicings. Chord search knows only named chords, one per
bar. Melody search follows one voice. Neither finds notes that sound
together without a name, and real pieces often put such a group across a
bar line.

## Goals

- A third search mode, **Notes**, next to Chord and Melody.
- The query is a set of note names, typed (`C D F#`, flats and sharps
  allowed) or tapped on note buttons. Octave does not matter.
- **Sounding together (default):** a match is a moment where every
  query note is sounding in any voice. A note still ringing (held or
  tied, also over a bar line) counts with notes struck later.
- **Within a beat:** a match is a one-beat window, sliding along the
  piece's timeline, in which every query note starts or sounds and at
  least two of the query notes sound together at some moment of the
  window (a held note counts while another query note starts). A pure
  line, where the notes follow one another with no overlap, is not a
  match. It finds broken chords, also across bar lines.
- **Exact:** the moment or window has no other note names. Off by
  default (extra notes allowed).
- **Any key:** the same set of intervals in any transposition.
- Results list each piece with the printed bars where the first match
  starts and ends (`bars 12–13`, or `bar 12` for one bar) and the number
  of matches in the piece. The bars start at the earliest bar a matched
  note starts in. Pieces with the most matches come first. Opening a
  result highlights the matched notes on the sheet like the other modes.
- Respects the tag filter and max results like the other modes.

## Non-goals

- Octave-specific or voicing-order search (bass note fixed).
- Rhythm in the query.
- Changing Chord or Melody search.

## Approaches

1. **A per-piece timeline of note sets in the search summary (chosen).**
   The index entry's `search` gains a compact field with each note's
   pitch class, absolute start and end on one timeline through the whole
   piece (built from the measure order, per-measure onsets and note
   durations in divisions). The matcher sweeps it. Search stays as fast
   as the other modes and works offline from the index alone.
2. **Load each piece's detail at search time.** Rejected: one fetch per
   piece per search, slow for a large library.
3. **Name every moment with the chord engine and search names.**
   Rejected: a group with no name is exactly what this is for.

## Behaviour details

- Pieces whose index entry has no timeline field yet are left out of
  Notes results, and the message says how many and that **Rebuild**
  adds them. Rebuild with nothing ticked fills the field for every such
  piece. A piece with no pitched notes gets an explicit empty field.
- A match is one occurrence. Only note onsets are looked at, in whole
  ticks. Sounding together: the match goes on while the group keeps
  sounding without a break and no query name is struck again; a note
  struck again, a break, or another transposition starts the next match,
  however short the notes. Within a beat: a name struck again (an earlier
  note of that name in the match has ended) starts the next match only
  at least one beat after the match began; a gap or another transposition
  also starts one. A note that overlaps the ringing one (an octave)
  continues the match. The first match lists, for each query name, the
  earliest note of that name in view when the first match began.
- Note-text pieces have no rhythm, so none of their notes stack: they are
  left out of Notes search and not counted as missing the field.
- A time signature change keeps the first time signature's beat.
- A beat is the piece's time signature beat (quarter in 4/4, dotted
  quarter in 6/8); when unknown, a quarter.
- A query of one note is refused with a message ("Pick two or more
  notes"). Duplicate names count once; enharmonic names are the same
  note.

## Left to the builder

- The field's encoding (compact string, like `contour`), as long as the
  index stays small.
- How the highlight maps matched notes back to the sheet (reuse the
  mechanism the melody/chord results use).
- Button layout for note entry (reuse the melody mode's note buttons).
