# Music page layout design

## Intent
The music page (public/music.html) has grown into rows of buttons above the sheet and many panels below it. The user finds it cluttered. The redesign puts the sheet first and groups every control by what you are doing, without removing any feature.

## Goals
1. **Top app bar** (one row, all widths): page title and system, then on the right **Library**, **Search**, **Practice log** and the theme toggle.
2. **Left column** (desktop): either the Library (Manage library contents: add, rebuild, push; filters by tag, key and name; the piece list) or Search (Chord / Melody / Notes search with results and the Vocabulary list). The top-bar buttons choose which one. The column can be collapsed to give the sheet more room.
3. **Piece header**: title, key badge (opens the Piece key panel), 📝 Notes (opens the piece notes), Fullscreen and Close.
4. **Playback bar**, which sticks to the top of the piece area while the sheet scrolls:
   - Play, Pause, Loop segment;
   - the bar range (the existing from/to steppers, Full, Show segment) shown compactly as "Bars 8 – 8 ▾";
   - Start delay, tempo, voice select, Combine…, transpose select, Follow, Metronome and "on play";
   - a **View ▾** menu: Original view, Color voices, Note names, Beat counts (with Adjust counts), Show chords, Dim beams/stems;
   - a **Media & vocab ▾** menu: YouTube link, Guess times, start/end, category, note, Add to vocab.
5. **The sheet** takes the full width of the piece area. The colour legend and the beat-count legend stay directly above it and appear only when their option is on.
6. **Tool drawer** on the right. It slides OVER the right side of the sheet at every width, so the sheet never re-draws when the drawer opens or closes. It has one set of tabs, only one tab is open at a time, and the drawer can be closed (Escape or ✕).
   - **Chords:** Chord window (Global, nudge, Capture window → vocab), Suppress notes, Hear all, Recalculate chords, What-if chords.
   - **Motifs, Phrases, Rhythm, Script, Variations:** today's panels, unchanged inside.
7. **Fretboard strip, docked under the sheet:** its own strip at the bottom of the piece area, collapsible to one line, open alongside any drawer tab (so the fretboard can follow the Variations sheet, or a Motifs/Phrases source, while that tab is visible). The drawer stops above the strip.
   - **Source:** a segmented control replaces the source chips: Chords | Window | Motifs | Phrases | Fingering.
   - **⚙ menu:** Suppressed, Match octave, Playable, Note names, Auto-play.
   - **Fingering row:** option select, "On sheet" switch (on by default when Fingering is picked), Keep, and a ⋯ menu for String numbers, Follow the score's tab and Reset. The status line sits under it.
   - **Phrase locks:** a "Selected bars X–Y · Play on:" box appears only when a selection exists. Its choices are buttons showing their effort; the active one has a ✓, and ✕ removes the lock.
   - **Active phrase locks** also show as small removable brackets over their bars on the sheet.
   - **Transport:** one row under the diagram (◀ step label ▶, 🔊 step, ▶ Play, speed). "shape N/M" only for the chord-based sources.
8. **Practice log:** opens as its own panel over the left column area, with the same contents as today.
9. **Widths:**
   - Wide (≥ 1100 px): left column beside the piece area; the drawer overlays the sheet's right side.
   - 700–1099 px: the left column collapses to the top-bar buttons; the drawer overlays as above.
   - Phone (< 700 px): the preview stays full-screen as today, with the floating Play button. The drawer becomes a bottom sheet with the same tabs, and the Fretboard strip becomes a tab of that sheet.
10. **Dark mode** works everywhere, using the existing theme variables.

## Non-goals
- No new features and no removed features.
- No behaviour changes inside the panels (Motifs, Phrases, Rhythm, Script, Variations, What-if).
- No changes to language.html or other pages.

## Anti-goals
- A control the user relied on is hard to find. Every control must be reachable in at most two clicks from the piece view.
- Existing flows break: search → open result → highlighted bars; vocab capture; practice clips; YouTube sync.

## Constraints
- **Keep every element id and every existing event behaviour.** Code and the 16 browser tests that open music.html depend on them (tests/browser/music-*.cjs that load music.html). Elements move in the DOM; they are not renamed. Where a panel's `<details>` `toggle` event drives behaviour (e.g. opening Phrases points the fretboard at phrases, except in fingering mode), opening or closing its drawer tab must fire the same open/close state.
- **The sheet's width changes** only when the left column collapses or expands (or the window resizes). The renderer re-lays out as it does on window resize today, keeping scroll, cursor, highlights and fingering marks. The drawer never changes the sheet's width.
- **Fullscreen** (#previewFullscreenBtn) still puts the piece area in fullscreen, with the playback bar and drawer available.
- **Accessibility:** menus and the drawer tabs are keyboard reachable (role="tablist"/"tab"/"tabpanel" and menu roles), Escape closes an open menu or overlay drawer, and focus returns to the opener.

## Approaches
- **A · Sheet first, tools in a side drawer (chosen by the user).** The sheet keeps its width, playback is always reachable, and only one tool is open at a time.
- **B · Ribbon tabs above the sheet.** A smaller change, but tools still push the sheet around when they open.

## Left to the builder
- The exact drawer width (resizable or fixed), animation, and spacing.
- Whether to remember open/closed states in localStorage. The calls: remember the left column collapsed state, the drawer's open tab, and the drawer width.
- How menus are built (existing `<details>` popovers or a small menu helper), as long as they are keyboard accessible.
