# Gap After One Playlist Item Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A card can carry its own "Gap after" (seconds) that replaces the playlist gap for every wait that follows it.

**Architecture:** A new optional card field `gapAfter` (integer 0–600). A pure helper resolves the gap after an item; the playback loop in `public/language/language.js` (`playRecording`) uses it instead of the playlist gap. The manual entry editor gets a number box next to **Music**; `editManualCard` stores or clears the field. The playing bar shows the gap that applies.

**Tech Stack:** Plain ES modules in `public/language/`, jQuery UI dialogs, Jest (jsdom) for unit tests, Playwright browser tests in `tests/browser/*.cjs`.

**Spec:** `docs/superpowers/specs/2026-12-21-item-gap-after-design.md`

## Global Constraints

- Field name: `gapAfter`. Stored only when set; blank in the editor deletes it.
- Valid values: whole seconds 0–600 (same rails as `_setItemGap` in `language.js`). Unparseable input is refused (field unchanged), never treated as 0.
- No change to `_interItemGapSeconds`, `_setItemGap`, `_setSessionItemGap` or the source→target pause (`_effectiveSrcTgtGapSeconds` keeps following the playlist gap).
- The ± control and its typed value in the playing bar still change the playlist gap.
- Docs: `docs/music-subject.md` and the guide in `public/language.html` describe the current behaviour only, no history.
- Work on master; do not push.

## Review Focus

- A card with `gapAfter: 0` must give a 0 ms wait, not fall back to the playlist gap (0 is falsy).
- Loop "one" (repeat this item): the wait between repeats is the item's gap after.
- Loop "all": the wait before wrapping uses the last item's gap after.
- A card without media (text hold, the `_gapMs` hold near `language.js:24875`) uses the item's gap after.
- Editing another field of a card that has `gapAfter` must not drop it (patch without the key leaves it alone).

---

### Task 1: Store and resolve the gap

**Files:**
- Create: `public/language/item-gap.js`, `public/language/item-gap.test.js`
- Modify: `public/language/manual-card-edit.js`, its test file

**Interfaces:**
- Produces: `export function itemGapSeconds(item): number | null` — the card's own gap (integer 0–600) or `null` when it has none or it is invalid.
- Produces: `export function parseGapAfter(raw): { ok: boolean, value: number | null }` — `''`/whitespace → `{ok:true, value:null}`; a whole number → clamped 0–600; anything else → `{ok:false}`.
- Produces: `editManualCard(it, patch)` handles `patch.gapAfter`: key absent → untouched; `null` → delete; number → store clamped integer.

- [ ] Step 1: tests: `itemGapSeconds({gapAfter:0}) === 0`, `({}) === null`, `({gapAfter:'x'}) === null`, `({gapAfter:900}) === 600`; `parseGapAfter('')` → null ok, `'0'` → 0, `'12'` → 12, `'1.5'` → refused, `'abc'` → refused, `'-3'` → 0; `editManualCard` stores, deletes and leaves alone as above.
- [ ] Step 2: run `npx jest --no-watchman public/language/item-gap.test.js public/language/manual-card-edit` — expect FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run again — PASS. Commit.

### Task 2: Use it in playback, the editor and the playing bar

**Files:**
- Modify: `public/language/language.js` (`playRecording` waits at the three `currentGapMs()` uses; the manual entry editor near `#meeMusic` and its save near `patch.musicTrackId`; `_syncItemGapUI` / the playing-bar update), `public/language/renderer/playing-ui-vm.js` and its test if the readout text is built there.
- Modify: `docs/music-subject.md` (playlist section) and the guide in `public/language.html` (playback/gap help).
- Test: a new browser test `tests/browser/item-gap-after.cjs` modeled on an existing playlist playback test (e.g. `practice-manual-video.cjs` or `manual-card-duplicate-edit.cjs`).

**Interfaces:**
- Consumes: `itemGapSeconds`, `parseGapAfter`, `editManualCard` from Task 1.
- In `playRecording`, the wait after item `queue[i]` is `(itemGapSeconds(queue[i]) ?? _interItemGapSeconds()) * 1000`, read live at the moment of the wait.

- [ ] Step 1: browser test: a playlist of two text-only manual cards, first with `gapAfter: 0`, playlist gap 30 s; play; assert the second card is shown within ~3 s. Also: open the editor on the first card, see `0` in **Gap after (s)**, clear it, save, and the stored card has no `gapAfter`. Also: the playing bar readout says `0s · this item` on the first card and `30s` on the second.
- [ ] Step 2: run it — expect FAIL.
- [ ] Step 3: implement: editor box `#meeGapAfter` (type number, min 0, max 600, step 1, placeholder = current playlist gap + "s (playlist)"), shown for every manual card; on save, refuse invalid with the editor's existing refusal style and keep the dialog open; playback waits; readout.
- [ ] Step 4: run the new test and the unit tests — PASS. Rebuild page scripts only if `caption-sidebar.js` changed (it should not).
- [ ] Step 5: update docs; run the full check script; commit.
