# Note Group Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A **Notes** search mode on the music page finds where any set of note names sounds together (or within a sliding beat), across bar lines.

**Architecture:** `buildIndexEntry` (`public/music-index.js`) adds `search.noteTimeline`, a compact encoding of every note's pitch class, absolute start and end on one piece-wide timeline. `public/music-query.js` gains a `notes` query type and a sweep matcher. `public/music-search-ui.js` gains `buildNotesQuery`. `public/music.html` gets the mode, its controls, result rendering and sheet highlight.

**Tech Stack:** ES modules, Jest (`public/*.test.js`), Playwright browser tests (`tests/browser/*.cjs`).

**Spec:** `docs/superpowers/specs/2026-12-22-note-group-search-design.md`

## Global Constraints

- Query field names: `{ type: 'notes', notes: ['C','D','F#'], together: 'sounding' | 'beat', exact: bool, any_key: bool, max_results }`.
- Pitch classes compare as numbers 0–11; enharmonics equal; duplicates collapse.
- Timeline: absolute time in beats from the piece start, using measure order, per-measure onsets and `<duration>` in divisions; ties make one sounding span. Note-text pieces have no timeline and are left out of Notes search.
- A beat is the time signature's beat (dotted quarter in compound meters); unknown → quarter.
- A match needs at least two of the query notes stacked (sounding at the same moment). "Sounding together" always has this; "within a beat" requires that two query notes overlap in time inside the window, held notes included. A line of query notes with no overlap is not a match.
- Entries without `search.noteTimeline` are skipped in Notes mode, and the message says how many and to rebuild.
- One-note query refused: "Pick two or more notes".
- Results show the printed `bars A–B` (`bar A` for one bar) of the first match and the match count.
- Chord and Melody modes unchanged.
- Docs: the music page guide/docs (find where the search modes are documented) describe current behaviour only.
- Master, no push.

## Review Focus

- A note tied or held over a bar line plus a note struck in the next bar: matched by "sounding together".
- A broken chord starting on the last beat of a bar and ending on the next downbeat: matched by "within a beat".
- Several voices with `<backup>`: onsets from different voices on one timeline.
- Exact with a passing extra note in the same window: not a match.
- Any key: C–D–F# query finds D–E–G#.

---

### Task 1: Timeline in the index and the matcher

**Files:** `public/music-encoding.js` (expose per-note duration in divisions and divisions per measure if not already kept), `public/music-index.js`, `public/music-query.js`, `public/music-search-ui.js`, their tests.

**Interfaces (produces):**
- `noteTimelineOf(doc) -> string` and `parseNoteTimeline(str) -> [{ pc, start, end, measure }]` (start/end in beats).
- `matchNoteGroup(query, timeline) -> { count, first: { start, end, measureStart, measureEnd, noteIndexes } } | null`.
- `runQuery` handles `type: 'notes'`; result `match: { kind: 'notes', count, measureStart, measureEnd, noteIndexes }`; `matchSummary` gives `bars A–B · N matches`.
- `buildNotesQuery(notes, opts)`.

- [ ] Unit tests first for each Review Focus case (build small MusicXML strings through the existing encoder, as the current index tests do), note-text pieces, one-note refusal (validateQuery), entries without the field skipped. FAIL → implement → PASS. Commit.

### Task 2: The page

**Files:** `public/music.html`, the docs for the search, a browser test `tests/browser/music-note-search.cjs` (model on an existing music search browser test, e.g. `tests/browser/search-sources.cjs` or a music-*.cjs that runs a chord search).

- [ ] Browser test: seed a library with one piece holding C+D+F# across a bar line and one without; Notes mode, type `C D F#`, Search: one result with `bars`; open it, the matched notes are highlighted; a piece without the field gives the rebuild message.
- [ ] Implement the mode (radio `value="notes"`, reuse melody note buttons, text box, toggles **within a beat**, **exact**, **any key**), results, highlight. PASS. Docs. Full checks. Commit.
