# Gap after one playlist item

## Intent

A learner wants to hear two separate parts of a song back to back, for
example the line at 01:12 and then the line at 01:20, with nothing in
between. Each part is its own playlist item. Today every item in a
playlist waits the same gap before the next one, so the two parts are
always split by that gap (30 s by default).

## Goals

- One item can carry its own **Gap after** in seconds. Blank means the
  item uses the playlist's gap, as now.
- `0` plays the next item straight away.
- Works for any card in any playlist, not only music clips.

## Non-goals

- Seamless joins. Moving from one stretch of a song to another still
  costs the short seek the player needs.
- One item that plays several stretches.
- Changing how the playlist gap itself is set (settings, the ± control,
  a playlist's own session gap).

## Approaches

1. **A gap per item (chosen).** A card field `gapAfter` (whole seconds,
   0–600). Small, general, and follows the card's existing per-card
   **Music** choice, which also falls back to the playlist.
2. **One item with several stretches.** Rejected for now: the score
   panel, Clip bars only and syncing all assume one stretch per item.

## Behaviour

- **Card editor** (the manual entry editor, next to **Music**): a
  number box **Gap after (s)**, placeholder showing the playlist's gap.
  Blank clears the field; a whole number 0–600 sets it; anything else
  is refused the same way the playlist gap refuses it.
- **Playback:** every wait that follows an item uses the item's own
  gap when it has one, otherwise the playlist gap. That covers the
  natural advance to the next item, the wait before a looping playlist
  starts over (after the last item), the repeat of a single item, and
  the hold on a card without media.
- The source→target pause inside one card is unchanged. When it has no
  override it still follows the playlist gap, not the card's gap after.
- **Playing bar:** the gap readout shows the gap that applies after the
  current item. When the item has its own, the readout says so (for
  example `0s · this item`). The ± control and its typed value still
  change the playlist gap.
- The field is saved with the card like other card fields and survives
  export/import and copy to another playlist wherever cards are copied
  whole.

## Left to the builder

- Exact markup and wording of the readout, matching the playing bar.
- Where the read of the effective gap lives (a small pure helper is
  preferred so it can be unit-tested).
