# Music library rows design

## Intent
In the music page's Manage library section, every piece row wraps onto two lines because of an empty "tags…" box. The controls above the list take five loose lines. The user wants a tidier section that only spends space on things that exist.

## Goals
1. **One line per piece:**
   - checkbox, title, key badge, then icon buttons: ▶ Preview, 🏷 edit tags, ✂️ split (only when the piece has several parts) and 🗑 delete;
   - "● not pushed" and "↩ revert" stay on the row when they apply;
   - a long title is cut with "…" and shows in full on hover.
2. **Tags only when they exist:** a piece's tags show as small chips under its title. An untagged piece shows no tag line.
3. **Editing tags:** 🏷 or a tag chip opens the piece's tags box inline, focused. Enter or leaving the box saves through the existing change handler. Escape cancels and closes the box. After saving, the chips update.
4. **Compact top area:**
   - one row with + MusicXML, + note-text and ⟳ Rebuild;
   - one row with the name filter and the key filter;
   - the tag filter chips row shows only when any piece has tags.
   - Buttons keep their tooltips, and `#status` and `#retryBtn` keep working.

## Non-goals
- No behaviour changes: Preview, split, delete, revert, selection for Rebuild, filters and pending (new) pieces work as today.
- No changes outside the Manage library section.

## Constraints
- Keep every id and the classes that code and tests use: `.sel`, `.previewBtn`, `.pieceTags`, `.pieceSplit`, `.pieceDel`, `.pieceRevert`, `data-id`.
- Every icon button has an accessible name (`aria-label` and `title`).
- The tags box and its chips are keyboard reachable.
- Dark mode uses the existing theme variables.
- Works in the narrow left column and on a phone (390 px).

## Approaches
- **A · Icon row plus chips; tags edited inline on demand (chosen).** It uses the least space and stays close to today's code.
- **B · A ⋯ menu per row for all actions.** This is tidier, but Preview and delete take two clicks. Rejected.
- **C · Keep the tags box, but shrink it.** This keeps two lines in a narrow column. Rejected.

## Left to the builder
- Exact spacing and chip styling.
- Whether the title button opens Preview. The default is no: it keeps today's label/checkbox behaviour.
