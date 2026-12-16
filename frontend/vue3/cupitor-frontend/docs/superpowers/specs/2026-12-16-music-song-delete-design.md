# Deleting a song

## Intent

In the music subject there is no way to remove a song from the Songs list. A learner needs to delete songs they no
longer want, together with their chords and score, without losing clips they made from them.

## Goals

- In the Songs dialog each of the user's own songs gets a small Delete button at the end of its row. Songs from the
  other user's library get none.
- Confirm: `Delete "<song>" from GitHub? This removes its chords and score and can't be undone here.`
- One commit removes the song's index entry, its chord file (`<name>.<CHORD_LANG>.srt`) and its score file
  (`<name>.notation.json`); a file that is already gone is skipped.
- Pending (unsaved) score or chord edits for the song are dropped from the device, so nothing writes it back.
- The song disappears from the list and search at once. If it is open in the player, the player closes.
- Clips made from it stay in their playlists. They keep their own score copy; their chord row is empty. A local
  song's clip still asks for its file.
- Signed out: `Set up your repo to save changes.`

## Non-goals

- No bulk delete, no undo, no deleting from the Media panel in music.

## Approaches

1. **One multi-file commit (chosen).** `GitHubUtils.commitMultipleFiles` already supports `delete: true` entries and
   a merge on `index.json`, so the whole delete is one batched, atomic commit.
2. **Reuse the speech Delete (`_deleteVideoByLink`).** It makes one commit per file, misses the score file and
   removes the video from every playlist — against "keep clips".

## Left to the builder

- Button look (text "Delete" vs an icon with that label), placed so a click on it never opens the song.
