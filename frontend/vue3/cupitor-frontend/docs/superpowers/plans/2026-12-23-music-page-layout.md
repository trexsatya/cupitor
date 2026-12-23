# Music Page Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Regroup music.html into a top bar, a collapsible left column, a sticky playback bar with View and Media menus, an overlay tool drawer and a docked Fretboard strip, without adding or removing any feature.

**Architecture:**
- Existing elements are moved in the DOM, keeping every id.
- The analysis panels stay `<details>` elements inside the drawer. A drawer tab opens its `<details>` and closes the others, so every existing `toggle` listener keeps working.
- Two small modules hold the new behaviour: `music-menu.js` (accessible popover menus) and `music-drawer.js` (tabs over `<details>`, one open, overlay, Escape).

**Tech Stack:** Plain HTML/CSS/ES modules in `public/`, Jest (jsdom), Playwright `.cjs` browser tests.

**Spec:** `docs/superpowers/specs/2026-12-23-music-page-layout-design.md`

## Global Constraints
- Keep every element id and every existing event behaviour. Move elements; never rename them.
- No new features and no removed features. Every control is reachable in at most 2 clicks from the piece view.
- The drawer slides OVER the right side of the sheet at every width, so the sheet never re-draws when it opens or closes.
- The Fretboard strip is docked under the sheet, collapsible to one line, and open alongside any drawer tab. The drawer stops above it.
- Widths:
  - ≥ 1100 px: the left column sits beside the piece area.
  - 700–1099 px: the left column collapses to the top-bar buttons.
  - < 700 px: the preview stays full-screen with the floating Play button. The drawer is a bottom sheet with the same tabs plus Fretboard.
- Dark mode uses the existing theme variables (`--bg-*`, `--fg-*`, `--bd-*`, `--score-*`).
- Menus and tabs are keyboard reachable, using `role="tablist"`/`"tab"`/`"tabpanel"` and menu roles. Escape closes an open menu or drawer, and focus returns to the opener.
- Remember the left column's collapsed state, the drawer's open tab and the drawer width in localStorage, under keys prefixed `cupitor:music:layout:`.
- No changes to language.html.
- Docs describe the current behaviour only (user rule).
- All 15 browser tests that open music.html must pass after every task (music-page.cjs is their shared helper):
  music-beat-counts, music-chord-what-if, music-dark-tab, music-dependent-controls, music-fingering-tab, music-fingering, music-metronome-volume, music-note-names, music-note-search, music-page-cursor-beats, music-piece-key, music-play-delays, music-practice-overview, music-suppression, music-theme.
  - Where a control has moved into a menu or tab, a test may first open that menu or tab. Its behaviour assertions stay unchanged.

## Review Focus
1. **A panel's `toggle` side effects:**
   - opening Phrases points the fretboard at phrases (unless in fingering mode);
   - Rhythm, Motifs and Variations have their own listeners.

   All must fire when opened through a drawer tab. Test in Task 3.
2. **The sheet re-lays out when the left column collapses or expands,** keeping scroll position, cursor, highlighted bars and fingering marks. Test in Task 1.
3. **Search → open result → highlighted bars** still works with the new layout, and the result opens in the piece area. Test in Task 1, using the existing music-note-search flow.
4. **Fullscreen** keeps the playback bar, drawer and strip usable. Test in Task 3.
5. **Phone:** the bottom sheet does not cover the floating Play button, and the fretboard tab works. Test in Task 5.

---

### Task 1: Page shell — top bar, left column, Practice log panel

**Files:** modify `public/music.html`, `public/music.css`, `.github/workflows/deploy-site.yml` (add `node tests/browser/music-layout.cjs` after `music-fingering-tab.cjs`); create `tests/browser/music-layout.cjs`.

**Interfaces:**
- Produces:
  - `#topBar` holds `#systemLabel`, plus the buttons `#tbLibrary`, `#tbSearch`, `#tbPractice` and the existing theme toggle.
  - `#leftCol` holds `#managerSection` contents and the library list (Library view), or `#searchView` (Search view).
  - `document.body.dataset.leftView` is `'library' | 'search'`, and `#leftCol` has a `collapsed` class.
  - `#practiceSection` opens as a panel over the left column area.

**Steps:**
- [ ] Write the failing browser test `music-layout.cjs`. It must check:
  - the top-bar buttons switch the column view, and an active button shows `aria-pressed="true"`;
  - collapse/expand changes the `#osmdPreview svg` width and keeps the highlighted bars;
  - the collapsed state survives a reload;
  - every id from a fixed list taken from today's page is still present (generate the list from the current music.html before editing, and hard-code it);
  - search → open result still highlights the bars.
- [ ] Run it and see it FAIL.
- [ ] Implement the shell with CSS grid. Move the elements, and make the renderer re-layout on column change through the same path as window resize.
- [ ] Run music-layout.cjs plus all 15 browser tests. Expect PASS.
- [ ] Commit "Music page: top bar and left column".

### Task 2: Piece header, sticky playback bar, View and Media & vocab menus

**Files:** create `public/music-menu.js` and `public/music-menu.test.js`; modify `public/music.html`, `public/music.css`, `tests/browser/music-layout.cjs`.

**Interfaces:**
- Produces: `createMenu({ button, panel })` returns `{ open(), close(), isOpen() }`.
  - It sets `aria-haspopup`/`aria-expanded`/`aria-controls`.
  - Escape and outside click close the menu, and focus returns to the button.
  - Arrow keys move between the panel's focusable items.
- Header: title, `#pieceKeyBadge`, 📝 Notes (`#pieceNotesPanel`), `#previewFullscreenBtn`, `#previewCloseBtn`.
- Playback bar `#playbackBar` (`position: sticky`) holds the `#transport` controls. The segment from/to steppers, Full and Show segment are shown compactly as "Bars A – B ▾", which opens them.
- `#viewMenu` holds the existing `#viewOptions` buttons.
- `#mediaMenu` holds the existing `#mediaRow` controls.
- The colour legend and the beat-count legend stay directly above the sheet.

**Steps:**
- [ ] Write jest tests for music-menu (aria states, Escape, outside click, focus return) and browser assertions:
  - the bar stays visible after scrolling the sheet;
  - every View and Media control works after opening its menu;
  - "Bars 8 – 8" updates when a search result opens.
- [ ] See them FAIL, implement, and see them PASS. Run the 15 browser tests.
- [ ] Commit "Music page: playback bar and menus".

### Task 3: Tool drawer

**Files:** create `public/music-drawer.js` and `public/music-drawer.test.js`; modify `public/music.html`, `public/music.css`, `tests/browser/music-layout.cjs`.

**Interfaces:**
- Produces: `createDrawer({ host, tabs: [{ id, label, panel }], storageKey })` returns `{ open(id), close(), current() }`.
  - Opening a tab whose panel is a `<details>` sets `open = true` on it and `false` on the others, so native `toggle` events fire.
  - Non-`<details>` panels are shown or hidden.
  - Escape and ✕ close the drawer.
- Tabs:
  - **Chords:** a new wrapper `#chordsTab`, holding `#chordWindowChk`, Global, `#windowPanel`, `#suppressPanel` and its buttons, and `#chordWhatIfPanel`.
  - **Motifs:** `#tagPanel`.
  - **Phrases:** `#phrasePanel`.
  - **Rhythm:** `#rhythmPanel`.
  - **Script:** `#scriptPanel`.
  - **Variations:** `#variationsSection`.
- The drawer is absolutely positioned over the piece area's right side and stops above the Fretboard strip.

**Steps:**
- [ ] Write the tests.
  - jest: one tab open at a time; `toggle` fires on `<details>`; Escape closes the drawer; the stored tab is restored.
  - browser: opening the drawer leaves the `#osmdPreview svg` width unchanged; opening Phrases through its tab points the fretboard source at phrases (and not in fingering mode); Motifs, Rhythm and Variations behave as when their `<details>` opened before; fullscreen keeps the drawer usable.
- [ ] See them FAIL, implement, and see them PASS. Run the 15 browser tests.
- [ ] Commit "Music page: tool drawer".

### Task 4: Docked Fretboard strip and redesigned fretboard controls

**Files:** modify `public/music.html`, `public/music.css`, `public/fretboard-panel.js`, `public/fretboard-panel.test.js`, `tests/browser/music-fingering.cjs`, `tests/browser/music-fingering-tab.cjs`.

**Interfaces:**
- `#fretboardPanel` stays a `<details>`, moved to a strip under `#osmdPreview` (collapsed = summary line only).
- Source: one segmented control (`role="radiogroup"`) with the existing chip ids as its buttons (`#fbSrcGuessed`, `#fbSrcWindow`, `#fbSrcMatched`, `#fbSrcPhrases`, `#fbSrcFingering`), labelled Chords | Window | Motifs | Phrases | Fingering.
- **⚙ menu** (music-menu.js): Suppressed, Match octave, Playable, Note names, Auto-play (the existing inputs and buttons).
- **Fingering row:** `#fbFingerOpts`, `#fbFingerSheet` ("On sheet"), `#fbFingerKeep`, and a ⋯ menu holding `#fbFingerString`, the Follow-tab switch and Reset.
- **Phrase locks:** the lock box shows only when a selection exists. Each suggestion is a button showing its effort; the active one has `aria-pressed="true"` and a ✓; ✕ removes the lock. This replaces the radio list.
- **Locked bars on the sheet:** active locks show as a small bracket over their bars on the sheet. Clicking the bracket removes the lock (renderer overlay, the same layer approach as the step band).
- **Transport:** one row, `#fbPrev`, step label, `#fbNext`, `#fbPlayStep`, `#fbPlay`, `#fbSpeed`. The shape controls show only for the chord-based sources.

**Steps:**
- [ ] Update and extend the tests first:
  - panel jest: lock buttons replace radios, the active lock is pressed, ✕ removes it;
  - browser: the strip stays visible with the Variations tab open and the fretboard follows the variation sheet (`#varFret`); the bracket click removes the lock; the shape controls are hidden in fingering mode.
- [ ] See them FAIL, implement, and see them PASS. Run the 15 browser tests.
- [ ] Commit "Music page: docked Fretboard strip".

### Task 5: Phone layout and docs

**Files:** modify `public/music.css`, `public/music.html` (only if needed), `docs/music-subject.md`, `tests/browser/music-layout.cjs`.

**Interfaces:**
- < 700 px:
  - the drawer is a bottom sheet (max 70% of the height, drag handle, Escape or ✕ closes it);
  - the Fretboard strip becomes a "🎸 Fretboard" tab of that sheet;
  - the top bar collapses to icons;
  - the floating Play button stays above the sheet.

**Steps:**
- [ ] Write browser tests at 390×844:
  - the bottom sheet opens and closes;
  - the Fretboard tab works;
  - the floating Play button is not covered;
  - the preview is still full-screen;
  - all controls are reachable.
- [ ] See them FAIL, implement, and see them PASS. Run the 15 browser tests plus `music-layout.cjs`.
- [ ] Update `docs/music-subject.md` with where each control lives now.
- [ ] Take screenshots (desktop light, desktop dark, 900 px, phone) to `/private/tmp/claude-502/s/932167099744/scratchpad/layout/`.
- [ ] Commit "Music page: phone layout and docs".
