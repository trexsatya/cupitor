# Music Library Rows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make each Manage library row one line, show tags only when a piece has them (edited inline on demand), and compact the controls above the list.

**Architecture:** Change the row markup that `render()` in public/music.html builds, and add a small inline tag editor through the existing #pieceList click and change listeners. Rearrange the #managerSection controls into two rows. Use CSS in the music.html <style> block, next to the existing #managerSection rules.

**Tech Stack:** Plain HTML/CSS/JS in public/music.html; Playwright `.cjs` browser tests.

**Spec:** `docs/superpowers/specs/2026-12-23-music-library-rows-design.md`

## Global Constraints
- Keep every id, plus the classes `.sel`, `.previewBtn`, `.pieceTags`, `.pieceSplit`, `.pieceDel` and `.pieceRevert`, with `data-id`.
- No behaviour changes: Preview, split, delete, revert, Rebuild selection, filters and pending pieces work as today.
- Every icon button has `aria-label` and `title`. The tag box and the chips are keyboard reachable.
- Dark mode uses the existing theme variables (`--bg-*`, `--fg-*`, `--bd-*`).
- It works in the narrow left column (1400 px window) and on a phone (390 px).
- The 15 music browser tests and music-layout.cjs keep passing. An existing test may open the tag editor first; its behaviour assertions stay unchanged.

## Review Focus
1. A tag edit saves through the existing `change` handler (`setPieceTags`). After a save, the list re-renders with chips and the row stays one line.
2. Escape in the tag box cancels without saving, and focus returns to that row's 🏷 button.
3. Clicking a chip opens the editor. It must not toggle the row's `.sel` checkbox (the row is a `<label>` today).
4. A pending (new) piece row and a "● not pushed" row still fit on one line at 1400 px, cut with "…" if needed.
5. The tag filter row stays hidden when no piece has tags.

---

### Task 1: One-line library rows, inline tags, compact controls

**Files:**
- Modify: `public/music.html` (#managerSection markup ~781-804, `render()` ~1636-1656, #pieceList listeners ~3584-3598, CSS near the `#managerSection` rules ~247)
- Modify: `tests/browser/music-layout.cjs` (new section "library rows")
- Modify, only if it uses `.pieceTags` directly: `tests/browser/music-dependent-controls.cjs` (open the tag editor first)
- Modify: `docs/music-subject.md` (the Library description)

**Interfaces:**
- Row markup: `<div class="lib-row">`, holding:
  - a `<label class="lib-main">` with `.sel` and a `.lib-title` span (full title in `title=`), then the key badge;
  - `.previewBtn` ▶, `.pieceTagsBtn` 🏷, optional `.pieceSplit` ✂️ and `.pieceDel` 🗑, with "● not pushed" + `.pieceRevert` when unpushed;
  - a `.lib-tags` line with `<button class="tagPill" data-id>` chips, only when the piece has tags;
  - a hidden `<input class="pieceTags" data-id>` shown by the editor.
- `openTagEditor(id)` shows and focuses that row's `.pieceTags`. Escape restores the old value, hides the box and focuses `.pieceTagsBtn`.

- [ ] **Step 1: Write the failing browser test** in music-layout.cjs, at 1400×900 with 3 pieces (one tagged, one with a long title):
  - every `.lib-row` main line is one line: its height is under 1.6 × the row's line-height, or all its children share one top within 4 px;
  - an untagged row has no `.lib-tags`;
  - the tagged row shows a `.tagPill` with the tag text;
  - `.pieceTags` is hidden until 🏷 is clicked; the box is then visible and focused;
  - typing "scales" and pressing Enter shows a "scales" chip, and the row's `.sel` is unchanged;
  - Escape after typing restores the old tags and focuses `.pieceTagsBtn`;
  - clicking a chip opens the editor without toggling `.sel`;
  - every icon button has a non-empty `aria-label`;
  - the top controls take at most 2 rows (`.controls` plus the filter row; the tag filter row only when tags exist);
  - repeat the one-line check at 390×844.
- [ ] **Step 2: Run** `node tests/browser/music-layout.cjs` (env from house rules). Expected: FAIL on the one-line check.
- [ ] **Step 3: Implement** the markup, the CSS (flex row, `.lib-title` with `overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0`) and `openTagEditor`. Make button clicks inside the `<label>` use `preventDefault` (as today's listener does) so they don't toggle `.sel`. The 🏷 and chip clicks go through the existing #pieceList click listener. Short button labels: "+ MusicXML", "+ note-text", "⟳ Rebuild". Keep the full meaning in `title`.
- [ ] **Step 4: Run** music-layout.cjs. Expected: PASS. Then run the 15 browser tests once, sequentially. Expected: all exit 0 (music-chord-editing.cjs:63 is a known flake and is not in the 15).
- [ ] **Step 5: Update** the Library description in docs/music-subject.md, describing current behaviour only. Take before/after screenshots of #leftCol at 1400 and 390 into /private/tmp/claude-502/s/836785587743/scratchpad/library/.
- [ ] **Step 6: Commit** by path: "Music library: one line per piece, tags only when set, compact controls".
