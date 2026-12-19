# Score Panel Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The score panel shows practising controls by default, opens the syncing controls in their own sync bar, and moves rare score actions into a ⋯ menu, with no More… button.

**Architecture:** One component, `createNotationPanel` in `public/language/notation-panel.js`, builds all three panels (clip player, Practice, song). The flat `.notation-controls` row becomes a default row, a ⋯ menu and a sync bar (`.notation-syncbar`). Existing controls are moved into these containers, not rebuilt, so their class names, listeners and tests stay. The sync bar's open state lives in the panel and resets when the card changes.

**Tech Stack:** Plain ES modules, DOM APIs, CSS in `public/language.css`; Jest (jsdom) for `public/language/*.test.js`; Playwright scripts in `tests/browser/*.cjs`.

**Spec:** `docs/superpowers/specs/2026-12-19-score-panel-controls-design.md`. Mockup: `panel-mockup.png` shown to the user (layout 1–4 there match the spec).

Work on `master` directly (the user's standing instruction). Never push.

## Global Constraints

- Every control keeps what it does today. This is a layout change; timing logic in `clip-notation.js` does not change.
- Existing control class names stay: `.notation-bar1`, `.notation-tap`, `.notation-undo-tap`, `.notation-sync-bar`, `.notation-sync-beat`, `.notation-sync-pass`, `.notation-sync-here`, `.notation-keep-tempo`, `.notation-nudge-back`, `.notation-nudge-fwd`, `.notation-point`, `.notation-remove-point`, `.notation-note-sync`, `.notation-clear`, `.notation-tempo`, `.notation-play`, `.notation-mute`, `.notation-names`, `.notation-metro`, `.notation-metro-vol`, `.notation-change`, `.notation-remove`, `.notation-fill`, `.notation-open-score`, `.notation-sync-note`, `.notation-mark`.
- `canEdit` keeps its meaning. Where it is false, Sync score, the sync bar and the edit items of ⋯ (Change notation…, Remove notation, Fill chords from score) are not shown; no "not synced" sign either. Open in score stays for everyone when it has a URL, as today.
- Copy, exact:
  - Sync toggle: `Sync score`; when Bar 1 is not set: `Sync score: not synced`.
  - Step labels: `Start`, `Mark bars`, `Fix`. Close button: `Done`.
  - Player readout: `player at m:ss.cc` using `formatChordStart`; before the song has a time: `player at —`.
  - Menu button: `⋯` with `aria-label="Score menu"`.
- The More… button (`.notation-more`, `MORE_TEXT`, `LESS_TEXT`, `.notation-more-open`, `.notation-extra`) is removed.
- Docs (`docs/music-subject.md`) and the Music guide in `public/language.html` describe the new layout; no historical wording ("used to", "now moved").
- Full checks before each commit: `/private/tmp/claude-502/s/932167099744/scratchpad/checks.sh` (see CLAUDE notes: run from the app folder with the CUPITOR_* env vars, sandbox off; it exits 0 even on failure, grep its log for `FAIL` and `✖`). Never run two test runs on the checkout at once.

## Review Focus

1. A song panel that can't edit (another user's song): no Sync score, no edit items in ⋯, markers not clickable — as today. Test: Task 2 step 1, `read-only panel shows no sync controls`.
2. Switching to another clip or song while the sync bar is open: the bar is closed for the new card, a take in progress ends, the status line clears. Test: Task 2 step 1, `a new card closes the sync bar`.
3. Pressing B or Backspace while the sync bar is closed: nothing happens and the key is not swallowed (the page keeps its own use of Backspace). Test: Task 2 step 1, `keys only tap while the sync bar is open`.
4. Phone width (< 640 px panel) with the sync bar open: the score keeps at least 60 px and the controls scroll. Test: Task 3, `music-phone-score.cjs` asserts score height ≥ 60 with the sync bar open.
5. Opening ⋯ then clicking elsewhere or pressing Escape closes the menu; a menu item runs once and closes it. Test: Task 1 step 1, `the score menu closes on outside click, Escape and after an item`.

---

### Task 1: Default row and the ⋯ score menu; More… removed

**Files:**
- Modify: `public/language/notation-panel.js` (control construction around lines 115–181, `setMoreOpen` ~562, narrow toggle ~570, `show()` ~576, listeners ~922)
- Modify: `public/language.css` (`.notation-panel` rules ~7417–7454, `#songNotationPanel`/Practice rules ~7364, ~7442, ~7491)
- Test: `public/language/notation-panel.test.js`

**Interfaces:**
- Produces: containers `.notation-row` (default row) and `.notation-menu` (a `<details class="notation-menu">` with `<summary class="notation-menu-btn" aria-label="Score menu">⋯</summary>` and a `.notation-menu-list` holding `change`, `fillBtn`, `openScore`, `remove` in that order). `fillNote` stays right after the row, outside the menu. The sync controls stay in the row for now (Task 2 moves them).
- Default row order: `playBtn`, `metroLabel`, `metroVolLabel` (shown only while Metronome is ticked), `muteLabel`, `namesLabel`, then (Task 2) the sync toggle, then the menu.

- [ ] **Step 1: Write the failing tests** in `notation-panel.test.js`, new `describe('score menu and default row')`:
  - `the default row holds Play, Metronome, Mute video and Note names; there is no More button`: `q('.notation-more')` is null; `.notation-row` contains `.notation-play`, `.notation-metro`, `.notation-mute`, `.notation-names`.
  - `click volume shows only while the metronome is on`: `.notation-metro-vol-label` hidden until `.notation-metro` is checked (dispatch `change`), hidden again when unchecked.
  - `the score menu holds Change, Fill chords, Open in score and Remove`: `[...q('.notation-menu-list').children].map(c => c.className)` starts with `notation-change`, `notation-fill`, `notation-open-score`, `notation-remove`.
  - `the score menu closes on outside click, Escape and after an item`: open (`details.open = true`), click `document.body` → closed; open, keydown Escape on the menu → closed; open, click `.notation-change` → `details.open === false` and the change box opened once.
  - `a panel that can't edit has no Change, Fill or Remove in the menu` (with `canEdit: () => false`): those three hidden; the menu itself hidden when Open in score is hidden too.
- [ ] **Step 2: Run** `npx jest --no-watchman public/language/notation-panel.test.js -t "score menu and default row"` — expect FAIL.
- [ ] **Step 3: Implement.** Build `.notation-row` and the `<details>` menu; move the existing nodes into them; delete `moreBtn`, `setMoreOpen`, `MORE_TEXT`, `LESS_TEXT`, `.notation-extra` tagging and the `setMoreOpen(false)` call in `show()`. Close the menu on `click` outside (document listener added on open, removed on close), on Escape, and after a menu item's click. Keep `notation-narrow` toggling (CSS still uses it). CSS: delete the More/extra rules (7428 second selector, 7442–7443 `.notation-more-open` rules, 7452–7454); the menu list is an absolutely positioned popover under the ⋯, right-aligned, dark style as in the mockup.
- [ ] **Step 4: Run** the same Jest command — PASS; then `npx jest --no-watchman public/language/notation-panel.test.js` — all pass (fix any old test that used `.notation-more`).
- [ ] **Step 5: Commit** `git commit -m "Score panel: default row and a score menu; no More button"` (sandbox off).

### Task 2: The sync bar

**Files:**
- Modify: `public/language/notation-panel.js`
- Modify: `public/language.css`
- Test: `public/language/notation-panel.test.js`

**Interfaces:**
- Consumes: `.notation-row`, `.notation-menu` from Task 1.
- Produces:
  - `.notation-sync-toggle` button in the default row, before the menu. `aria-expanded` mirrors the bar. Class `notation-unsynced` and text `Sync score: not synced` while `!Number.isFinite(timing.anchor)`.
  - `.notation-syncbar` (hidden unless open) placed right after `.notation-row`, holding three `.notation-step` groups, each with a `.notation-step-label` (`Start`, `Mark bars`, `Fix`):
    - Start: `bar1`, readout `.notation-now` (first).
    - Mark bars: `tap`, `undo`; `syncBox` (Bar, beat, pass, `syncBtn`, a second `.notation-now` right after `syncBtn`, `keepTempoBtn`); `noteSyncLabel`.
    - Fix: `nudgeBox` (−0.05 s, point, +0.05 s, Remove), `tempoLabel`, `clear`.
    - Then `syncNote` and `.notation-sync-done` (`Done`).
  - Panel API: `isSyncOpen(): boolean` added to the returned object.
  - `tapBar()` and `undoTap()` return `false` and do nothing while the sync bar is closed.

- [ ] **Step 1: Write the failing tests** (`describe('sync bar')`, reuse the `open()`/`click`/`type` helpers of `describe('Sync here')`):
  - `Sync score opens the sync bar with Start, Mark bars and Fix; Done closes it`: bar hidden at start; click `.notation-sync-toggle` → `.notation-syncbar` visible, labels `['Start','Mark bars','Fix']`, `aria-expanded="true"`; click `.notation-sync-done` → hidden.
  - `the toggle says not synced until Bar 1 is set`: with a card whose timing has `anchor: NaN`, toggle text `Sync score: not synced` and class `notation-unsynced`; after `.notation-bar1` click (time 9) → `Sync score`, class gone.
  - `the player readouts show the time the here buttons use`: open bar; `s.time.t = 32.44; s.panel.tick()` → both `.notation-now` read `player at 0:32.44`; `s.time.t = NaN; tick()` → `player at —`.
  - `a new card closes the sync bar`: open bar, start a take (`.notation-tap` at t=11), `show()` another card → bar hidden, `isSyncOpen()` false, `.notation-sync-note` hidden.
  - `keys only tap while the sync bar is open`: closed → `s.panel.tapBar()` returns `false` and `onTimingChange` not called; open → returns `true`. Same for `undoTap()` after a tap.
  - `clicking a marker opens the sync bar with that point chosen`: with a mark at bar 1, render marks, click the `.notation-mark` for it → bar open, `.notation-point` text names it.
  - `Sync on note click works only while the sync bar is open`: tick `.notation-note-sync`, close the bar, simulate a note click (as existing note-sync tests do) → `onTimingChange` not called.
  - `read-only panel shows no sync controls`: `canEdit: () => false` → `.notation-sync-toggle` hidden, `.notation-syncbar` hidden, `isSyncOpen()` false even after calling the toggle's click.
- [ ] **Step 2: Run** `npx jest --no-watchman public/language/notation-panel.test.js -t "sync bar"` — FAIL.
- [ ] **Step 3: Implement.** `let syncOpen = false`; `setSyncOpen(open)` sets `syncbar.hidden`, toggle `aria-expanded` and class `notation-sync-on`, and refuses to open when not editable. `show()` with a new card calls `setSyncOpen(false)` next to `endTake(); resetSync()`. The toggle label/`notation-unsynced` update wherever the readout `point` updates (the function that sets `point.textContent`). Readouts update in `tick()`: `player at ${formatChordStart(t)}` or `player at —`. Marker click: `setSyncOpen(true)` before `selectPoint(at)`. Note-sync clicks and `tapBar`/`undoTap` check `syncOpen`. Remove the old placement of these nodes in the row. CSS per the mockup: bordered blue-grey box, step label column (92 px) on wide panels, stacked on `.notation-narrow`; `.notation-now` dashed outline, tabular numbers.
- [ ] **Step 4: Run** the Jest file — all pass. Old tests that click sync controls in jsdom still pass (clicks don't need visibility); fix any that assert the old flat order.
- [ ] **Step 5: Commit** `git commit -m "Score panel: syncing opens its own sync bar"`.

### Task 3: Phones, browser tests, docs and guide

**Files:**
- Modify: `public/language.css` (song and Practice panels: `#songNotationPanel`, `#practiceMode .practice-notation`)
- Modify: `tests/browser/music-page.cjs` (new helper), and the browser tests that use sync or menu controls: `music-hidden-controls`, `music-local-clips`, `music-local-player`, `music-local-practice`, `music-local-video-height`, `music-notation-clicks`, `music-notation-metronome`, `music-note-names`, `music-phone-score`, `music-practice-layout`, `music-score-sync-takes`, `music-score-sync`, `music-song-notation`, `music-song-reset`, `music-song-score-conflicts`, `music-steady-layout`, `music-tap-pending-lines` (only if it touches the panel)
- Modify: `docs/music-subject.md`, `public/language.html` (Music guide; the "On a phone, the less used score controls (…)" sentence goes)

**Interfaces:**
- Consumes: `.notation-sync-toggle`, `.notation-syncbar`, `.notation-sync-done`, `.notation-menu`, `.notation-menu-btn` from Tasks 1–2.
- Produces: `openSyncBar(page, panelSel)` and `openScoreMenu(page, panelSel)` in `tests/browser/music-page.cjs` (click the toggle / ⋯ only if closed; wait until visible).

- [ ] **Step 1: Phone CSS.** With `.notation-narrow` and the sync bar open, the song and Practice panels let `.notation-controls` scroll (`overflow-y: auto; min-height: 0; flex: 0 1 auto`) and give `.notation-score` `flex: 1 1 60px`, replacing the deleted `.notation-more-open` rules.
- [ ] **Step 2: Update browser tests.** Before any sync control click, call `openSyncBar`; before Change/Remove/Fill/Open in score, call `openScoreMenu`. Replace More… assertions: `music-hidden-controls`/`music-phone-score` assert no `.notation-more`, the default row visible without scrolling at 390×844, and with the sync bar open `score.getBoundingClientRect().height >= 60`.
- [ ] **Step 3: Run** each changed browser test alone: `CUPITOR_CHROME_PATH="$C" PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="$C" node tests/browser/<name>.cjs` (sandbox off, `C=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`) — each prints its success line.
- [ ] **Step 4: Docs and guide.** `docs/music-subject.md`: the score panel section describes the default row, Sync score (with "not synced"), the sync bar's three steps and Done, the player readouts, the ⋯ menu, that B/Backspace and Sync on note click work while the sync bar is open, and that clicking a marker opens it. `public/language.html`: the timing paragraph starts "Press **Sync score**…"; drop the phone/More sentence. `npx jest --no-watchman public/language/music-guide*.test.js` (or the test that checks guide text, if any) passes.
- [ ] **Step 5: Screenshots for the user**: run `music-phone-score.cjs` and one desktop test with `CUPITOR_SHOTS=/private/tmp/claude-502/s/932167099744/scratchpad` and add a shot of the default row, the open menu and the open sync bar.
- [ ] **Step 6: Full checks** (Global Constraints) — 0 FAIL; then commit `git commit -m "Score panel: phones, tests and guide for the sync bar"`.

### Final review

After Task 3, one Opus review of the three commits together (read-only), with the spec. Stop rule: stop when a round finds no P0/P1, or after 3 rounds; P2/P3 left go to the user as a list.
