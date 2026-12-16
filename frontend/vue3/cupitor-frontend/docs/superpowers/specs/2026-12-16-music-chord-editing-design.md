# Editing a song's chord track anywhere, and saving song changes on request

## Intent

A learner taps chords along with a song. Today the chord track only grows at its end: a wrong tap cannot be undone,
and a saved chord can never be moved, renamed or removed ("The chord track already runs until 2:12. Tap after that.").
They need to tap chords at any point of the song and set each chord's start precisely.

## Goals

- Tapping works anywhere in the song. Each chord lasts until the next chord starts.
  - A tap between two saved chords starts a new chord there; the chord before it now ends there.
  - A tap within 0.05 s of a chord's start replaces that chord.
  - Before the first chord and after the last one it works as today.
- **Undo last tap** in tap mode, next to Done and Cancel: removes the last tap of this session.
- In tap mode the position setter sits next to the chord input: `starts <m:ss.cc> [−0.05 s] [+0.05 s] [Start here]`.
  It acts on the chord just tapped (the last tap of the session), so a tap can be fixed right away without leaving
  tap mode; before the first tap it acts on the saved chord playing now. Same rules as the edit row below.
- An edit row in the song player acts on the chord playing now (pause on it, or click it in the line list, which seeks
  there): `<chord> starts <m:ss.cc>  [−0.05 s] [+0.05 s] [Start here] [Change chord] [Delete]`.
  - The nudges and Start here move the chord's start; the chord before it ends at the new start (no gaps appear).
    A start cannot move onto or past its neighbours' starts.
  - Change chord renames it, timing kept. Delete removes it; the chord before it then lasts until the next one.
- Song changes stay on the device until the learner saves them. This covers the chord track (taps — Done ends tap
  mode, it does not save — nudges, renames, deletes) and the song's score (a new or changed score, Bar 1, nudges,
  Tap bar, Clear marks, tempo). They are kept on the device, per user, repo and language, and survive a reload.
  One **Save changes (N)** button in the song player shows how many changes are waiting for this song; pressing it
  writes the chord file and the score file in one commit. Nothing is written to GitHub any other way: the score's
  5-second timing save, its immediate save of a new score, and the saves on leaving or closing the page go away.
  Leaving the song keeps the changes on the device; the Songs list marks a song with unsaved changes.
- A song from a file joins the song list (index entry) in the same commit as its first saved changes.
- A save never overwrites newer data without the learner's say-so: the commit writes only if the chord file and
  the score file on GitHub are still the text the edits were made on. Otherwise nothing is written, the waiting
  changes stay on the device, and the player says "This song changed on another device." with two choices:
  **Reload theirs** (drops the waiting changes and loads GitHub's version) and **Keep mine** (after a confirm,
  writes the device's version over GitHub's, again in one commit, checked against the text just seen).
- Clips are unchanged; they read their chords from the song, so they show the corrected chords.

## Non-goals

- No chord editing in Practice or the Playlist player (only the song player).
- Clip scores in playlists keep saving with their playlist, unchanged.
- No end time editing separate from the next chord's start (the last chord's end is the one exception: it keeps
  the end tapped with Done).
- Importing a .srt stays "add after the end"; it is not part of this change.

## Constraints

- The chord file stays an .srt the speech parts of the app can read; lines are renumbered 1..n on every save.
- Signed out or another user's song: the edit row is hidden and tapping says "Set up your repo to save changes."
- Pending edits survive a reload on this device (kept per user, repo and language, like pending score edits).

## Approaches

1. **Whole-file rewrite with a base check, batched (chosen).** The edit model is the list of chord lines; a save
   writes the whole file in one commit if GitHub still has the base text. Mirrors the song score store
   (`createSongScoreStore`: device copy, conflict reload), but saved only when the learner presses Save chords.
2. **Per-change patch commits.** Each edit is its own commit applied to the file as it is then. Fewer conflicts,
   but one commit per nudge goes against syncing explicitly.
3. **Keep append-only and add an "erase from here" action.** Smallest change, but cannot fix a single chord's
   position precisely.

## Left to the builder

- Whether the chord store reuses `createSongScoreStore` directly (it takes read/write/storage) or a sibling module.
- Edit-row layout on narrow screens (it follows the Score panel's "More…" rule only if it crowds the row).
