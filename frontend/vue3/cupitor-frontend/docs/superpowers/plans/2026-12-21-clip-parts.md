# Music Clip Parts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One music clip card can hold several parts of a song; playback plays each part in turn and skips the gaps, in the Playlist player and Practice, for YouTube and local songs.

**Architecture:** The card keeps `startTimestamp`/`endTimestamp` (first start, last end) and gains `clipParts: [{start,end},...]`. Pure helpers in `public/language/music-clip.js` group ticked lines into parts and say where to seek when the time is in a gap. Every playback loop that watches a clip's media time calls the helper and seeks.

**Tech Stack:** Plain ES modules, jQuery, Jest (jsdom), Playwright browser tests `tests/browser/*.cjs`.

**Spec:** `docs/superpowers/specs/2026-12-21-clip-parts-design.md`

## Global Constraints

- Field name `clipParts`: array of `{ start, end }` in seconds, rounded to 0.01 like `_addMusicClip`, sorted, non-overlapping, length ≥ 2. Absent on a one-part clip.
- `startTimestamp` = first part's start, `endTimestamp` = last part's end.
- Default title: each part's chord label (`clipLabel`) joined with ` | `.
- A card without `clipParts` behaves exactly as now.
- Practice padding only before the first part and after the last.
- Docs (`docs/music-subject.md`, guide in `public/language.html`) describe current behaviour only.
- Master, no push.

## Review Focus

- Loop on: after the last part it goes back to the first part's start, not into a gap.
- Speed other than 1: part ends are still caught (polling at 50 ms can overshoot a part end; the seek must still happen, and must not skip a whole short part).
- Pause in a gap is impossible to reach by playing, but a progress-bar seek or Practice Space resume at a gap time moves to the next part.
- YouTube clips: the player's time comes from its own polling (`getCurrentTime`), the seek uses `seekTo`; the playlist and Practice paths both need it.
- A card whose start/end is edited: parts are cut to the new range, empties dropped, fewer than two → field removed.

---

### Task 1: Pure helpers

**Files:** Modify `public/language/music-clip.js` and its test.

**Interfaces (produces):**
- `clipPartsOfTimedLines(lines, picked)`: given the panel's ordered lines and the picked ones (as the caption panel sends them, each `{start,end,...}`, in list order), returns `[{start,end}, ...]` — one per run of lines adjacent in the list. Decide adjacency from list order: the Send payload must therefore carry each line's list index; add `index` to each line in `sendSelected` (`caption-sidebar.js`) and rebuild the bundle with `node scripts/build-page-scripts.cjs`.
- `clipPartJump(parts, t)`: `null` when `t` is inside a part, before the first or at/after the last end; otherwise the next part's start.
- `trimClipParts(parts, start, end)`: cut to the range, drop empties, return `null` when fewer than two remain.

- [ ] Tests first for each (including t exactly at a part end → next start; t in a gap after overshoot; single-part input → null parts). Run, FAIL. Implement. PASS. Commit.

### Task 2: Make the card

**Files:** `public/language/language.js` (`onCapture` music branch near `_makeMusicClip(clipRangeOfTimedLines(...))`, `_makeMusicClip`, `_addMusicClip`), `caption-sidebar.js` (line index in payload), bundle.

- [ ] Browser test (new `tests/browser/music-clip-parts.cjs`, model on `tests/browser/music-local-clips.cjs`): tick two non-adjacent lines, Send, pick a playlist; the stored card has two `clipParts`, start/end = first start/last end, title has ` | `. Ticking adjacent lines still gives no `clipParts`.
- [ ] Implement; PASS; commit.

### Task 3: Play the parts

**Files:** `public/language/language.js`: the local clip loop (the `setInterval` in the local clip player near `el.currentTime = start`), Practice's local clip playback/Space resume, the YouTube clip playback for the playlist and for Practice (find where the clip end is enforced via `timeEnd`/`stop`); the card editor (show `Parts: mm:ss.cc–mm:ss.cc, …` read-only; on start/end change call `trimClipParts`).

- [ ] Extend the browser test: a local clip card with two parts plays part 1, jumps to part 2 (media time observed ≥ part 2 start shortly after part 1 end, never inside the gap for more than one poll), ends after part 2; with loop on it returns to part 1; in Practice the same. Add a YouTube-path test if the existing tests have a YouTube stub (check `tests/browser` for one); otherwise a unit test of the YouTube enforcement function if it is pure.
- [ ] Implement; PASS.
- [ ] Docs; full check script; commit.
