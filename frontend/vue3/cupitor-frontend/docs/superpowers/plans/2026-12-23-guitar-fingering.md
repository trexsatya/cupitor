# Guitar Fingering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plan an easy guitar fingering (string, fret, finger) for every note of the piece on music.html, and show it on the sheet and on the Fretboard panel.

**Architecture:**
- Three new pure modules:
  - read notes from MusicXML;
  - plan fingering;
  - write fingering marks into a display copy of the MusicXML.
- The renderer gains a reload that keeps view state, like `setPhraseAlign`, so marks can be put on and taken off.
- The Fretboard panel gains a "Fingering" chip that drives everything.
- music.html saves a kept fingering in `detail.fingering`.

**Tech Stack:** Plain ES modules in `public/`, OSMD for the sheet, Jest (jsdom) for unit tests, Playwright `.cjs` browser tests in `tests/browser/`.

**Spec:** `docs/superpowers/specs/2026-12-23-guitar-fingering-design.md`

## Global Constraints

- Standard tuning E A D G B E. Strings are numbered 1 = high E … 6 = low E, as in `fretboard-core.js`.
- The planner uses frets 0–19. Existing chord-shape features keep frets 0–12, so "Ways to play" and "Combinations" stay unchanged.
- Finger numbers: 0 = open string, 1 = index, 2 = middle, 3 = ring, 4 = pinky.
- Up to 3 options, each in a different neck area: open position, middle, up the neck. They are ranked by effort, and duplicates are dropped.
- Marks go into a display copy of the MusicXML as `<notations><technical><fingering>` and `<string>`. The saved source is never changed.
- Nothing is saved unless the user presses "Keep this fingering".
- A note is identified by its index among the `<note>` elements of the first `<part>`, in document order (`noteIdx`).
- Notes out of range (below E2, above fret 19 on string 1 = B5) get no mark. Their count is shown in the panel.
- In a chord too big for one hand, keep the highest and lowest notes and drop inner notes. Dropped notes get no mark.
- Held notes keep their finger down until they end.
- A lock fixes the finger, and the planner picks the string. A `<string>` printed in the file fixes the string too.
- Cue notes are skipped. Grace notes are planned. A tied-to note gets no new mark and keeps the same position.
- Keep is enabled only while the sheet shows the piece's saved source unchanged (not transposed, not combined).
- Speed: 1,600 notes (about 200 bars) plan in under 1 s.
- Docs are kept true to the current code, with no history (user rule).

## Review Focus

1. **Locks that can't be kept.** A locked finger the plan cannot honour (for example after transpose) is dropped, not silently replaced, and the panel says how many. Test in Task 3.
2. **Held bass under a moving melody.** The held note's finger is not reused for another note while it sounds. Test in Task 3.
3. **Sheet reload paths lose the marks.** Phrase align, the shown-bar range, transpose, combine and reset must all show marks again when the switch is on. Tests in Task 5 (renderer) and Task 7 (browser).
4. **Mapping a mark click to the right note.** The picker must lock the clicked note, not a neighbour at the same beat. Test in Task 5.
5. **A kept fingering for a different source.** If the piece's source no longer matches the kept note count, the kept fingering is ignored with a message, not applied to the wrong notes. Test in Task 7.

---

### Task 1: Extend the tuning table to 19 frets

**Files:**
- Modify: `public/fretboard-core.js`
- Test: `public/fretboard-core.test.js`

**Interfaces:**
- Produces: `findPositions(noteName, octave, { maxFret = 12 } = {})`, returning `[{string, fret, octave}]`. `STANDARD_TUNING` arrays now run to fret 19 (20 entries).

- [ ] **Step 1: Write the failing tests**

```js
test('findPositions reaches fret 19 when asked', () => {
  expect(findPositions('B', 5, { maxFret: 19 })).toEqual([{ string: 1, fret: 19, octave: '5' }]);
});
test('findPositions keeps frets 0..12 by default', () => {
  expect(findPositions('B', 5)).toEqual([]);
  expect(Math.max(...findPositions('E').map((p) => p.fret))).toBe(12);
});
```

- [ ] **Step 2: Run** `npx jest public/fretboard-core.test.js`. Expect FAIL.
- [ ] **Step 3: Implement.** Extend the `notes` and `octaves` arrays to 20 entries each. Add the `maxFret` option (default 12) to `findPositions`.
- [ ] **Step 4: Run** `npx jest public/fretboard-core.test.js public/fretboard-panel.test.js public/fretboard-render.test.js`. Expect PASS, including the existing tests unchanged.
- [ ] **Step 5: Commit** "Fretboard: tuning table to fret 19".

### Task 2: Read the notes to finger from MusicXML

**Files:**
- Create: `public/fingering-notes.js`
- Test: `public/fingering-notes.test.js`

**Interfaces:**
- Produces: `fingeringNotesFromXml(xml: string)`. It returns `FNote[]` sorted by `onset`, then by `midi`.

  `FNote = { noteIdx, midi, onset, end, measure, beatInMeasure, grace, tieContinue, printedFinger, printedString }`

  - `onset` and `end` are integer ticks, 48 per quarter.
  - `measure` is the printed measure number (`number` attribute).
  - `printedFinger` and `printedString` are `number|null`.
  - It returns `[]` for invalid XML.
- Only the first `<part>` is read. Rests and cue notes are skipped, but they still count in `noteIdx` (index among all `<note>` elements of part 1).
- A grace note gets `onset = end` = the onset of the next real note.
- A tie-stop note gets `tieContinue: true`.

- [ ] **Step 1: Write failing tests.** Build fixtures with the `piece()`/`n()` helper style from `public/music-note-group.test.js`. The tests:
  - `two quarters C4 D4 → onsets [0,48], ends [48,96], noteIdx [0,1]`
  - `a rest in between still counts in noteIdx`
  - `<chord/> note shares the onset`
  - `backup/forward give a second voice its own onsets`
  - `cue note skipped, grace note kept with zero length`
  - `tie-stop note has tieContinue true`
  - `printed <fingering>3</fingering><string>2</string> are read`
  - `second part ignored`
  - `invalid xml → []`
- [ ] **Step 2: Run** `npx jest public/fingering-notes.test.js`. Expect FAIL.
- [ ] **Step 3: Implement** with `DOMParser`, following the divisions/backup/forward/chord handling of `buildScheduleFromMusicXml` in `public/music-player.js`.
- [ ] **Step 4: Run** the same command. Expect PASS.
- [ ] **Step 5: Commit** "Fingering: read notes from MusicXML".

### Task 3: The fingering planner

**Files:**
- Create: `public/fingering-plan.js`
- Test: `public/fingering-plan.test.js`

**Interfaces:**
- Consumes: `FNote[]` (Task 2), `findPositions` with `maxFret: 19` (Task 1).
- Produces:
  - `planFingering(notes, { anchor, locks = {} })` returns `Plan = { assign: { [noteIdx]: {string, fret, finger} }, cost, unplaced: noteIdx[], droppedLocks: noteIdx[] }`. Here `locks` is `{ [noteIdx]: finger }`.
  - `fingeringOptions(notes, { locks = {} })` returns up to 3 `Plan & { label }`, using the labels `'Open position'`, `'Middle of the neck'` and `'Up the neck'`.

**Algorithm:**
- Beam search over onset groups (notes with the same `onset`).
- The state is:
  - the hand position `pos` (the fret under finger 1, from 1 to 16);
  - the pressed fingers still held, `{finger → {string, fret, end}}`.
- A fretted note at fret `f` takes finger `f - pos + 1` when that is between 1 and 4.
- A stretch is allowed:
  - finger 4 at `pos + 4`;
  - finger 1 at `pos - 1`.
- Open strings take finger 0.
- Within a group, each string is used once and each finger once. The one exception is a barre: finger 1 on several strings at the same fret.
- A held note keeps its string and finger blocked until its `end`.
- `tieContinue` notes copy the position of the note they continue, at no cost.
- Effort is counted from:
  - hand shifts, larger costing more;
  - each stretch;
  - the same finger on a different string in the next group;
  - barres;
  - frets above 12, at a small cost.
- Each option adds `|pos - anchor|` as a search bias, using anchors 1, 5 and 9. The reported `cost` excludes that bias.
- Weights are the builder's to tune, so the tests below pass.

- [ ] **Step 1: Write failing tests:**

```js
const scale = ['C3','D3','E3','F3','G3','A3','B3','C4'];   // quarters, one voice
test('C major scale, open position = classic first position', () => {
  const [open] = fingeringOptions(notesOf(scale));
  expect(open.label).toBe('Open position');
  expect(scale.map((_, i) => open.assign[i])).toEqual([
    { string: 5, fret: 3, finger: 3 }, { string: 4, fret: 0, finger: 0 }, { string: 4, fret: 2, finger: 2 },
    { string: 4, fret: 3, finger: 3 }, { string: 3, fret: 0, finger: 0 }, { string: 3, fret: 2, finger: 2 },
    { string: 2, fret: 0, finger: 0 }, { string: 2, fret: 1, finger: 1 }]);
});
test('options are in different neck areas and distinct', () => { /* labels unique, assigns differ */ });
test('a held bass note keeps its finger: no other note uses that finger while it sounds', () => {});
test('locked finger is honoured', () => { /* lock D3 (idx 1) to finger 1 → D3 at string 5 fret 5 finger 1 */ });
test('a lock that cannot be honoured is dropped and listed', () => { /* E2 locked to 3 → droppedLocks [idx] */ });
test('printed string fixes the string', () => {});
test('note above B5 or below E2 is unplaced', () => {});
test('7-note cluster keeps highest and lowest, inner notes unplaced', () => {});
test('tieContinue note gets the same string/fret/finger as its start', () => {});
test('1600 notes plan in under 1000 ms', () => {});
```

- [ ] **Step 2: Run** `npx jest public/fingering-plan.test.js`. Expect FAIL.
- [ ] **Step 3: Implement** as described above.
- [ ] **Step 4: Run** the same command. Expect PASS.
- [ ] **Step 5: Commit** "Fingering: planner".

### Task 4: Write marks into a display copy

**Files:**
- Create: `public/fingering-xml.js`
- Test: `public/fingering-xml.test.js`

**Interfaces:**
- Produces: `addFingeringMarks(xml, assign, { showString = true } = {})`, returning a string.
- For every `noteIdx` in `assign` that is not a `tieContinue` note, it puts `<fingering>` (and `<string>` when `showString` is set) inside that note's `<notations><technical>`, creating them where they are missing.
- It replaces any existing `<fingering>`/`<string>` in that note. Everything else in the XML is byte-for-byte equal.

- [ ] **Step 1: Write failing tests:**
  - `adds technical marks to the right notes`
  - `showString false omits <string>`
  - `existing notations kept, existing fingering replaced`
  - `note count and pitches unchanged`
  - `empty assign returns the input unchanged`
- [ ] **Step 2: Run** `npx jest public/fingering-xml.test.js`. Expect FAIL.
- [ ] **Step 3: Implement** with `DOMParser`/`XMLSerializer`, finding notes of part 1 by `noteIdx`. Elements go in MusicXML schema order: `<technical>` children placed as the standard orders them.
- [ ] **Step 4: Run** the same command. Expect PASS.
- [ ] **Step 5: Commit** "Fingering: marks in a display copy".

### Task 5: Renderer support

**Files:**
- Modify: `public/music-render.js`
- Test: `public/music-render.test.js`, plus the browser check in Task 7

**Interfaces:**
- Produces on the renderer object:
  - `setSheetDecorator(fn | null)`, returning a Promise. Here `fn(xml) → xml`. It reloads the sheet through the same path `setPhraseAlign` uses: zoom, shown range and overlays are kept. Factor one internal `reloadKeepingView()` that both call, and one `loadedXml()` = decorator(setSystemBreaks?(sourceXml)).
  - `loadDetail` clears the decorator.
  - `getSourceXml()`, returning a string or null.
  - `onFingeringClick(cb)`. Here `cb({ measure, midi, beats, x, y })` is called when a `.vf-fingering` element is clicked. The note is the drawn note (`drawnNotesOf`) in the same measure whose notehead is nearest that mark horizontally. Ties go to the one whose pitch is closest to the mark vertically.

- [ ] **Step 1: Write failing jest tests** for any pure helper you extract, for example `nearestDrawnNote(drawn, x, y)`. The test is `picks the note under the mark in a two-note chord`.
- [ ] **Step 2: Run** `npx jest public/music-render.test.js`. Expect FAIL.
- [ ] **Step 3: Implement.** `setPhraseAlign` must keep working: run `tests/browser` phrase-align tests in Task 7's full check.
- [ ] **Step 4: Run** `npx jest public/music-render.test.js`. Expect PASS.
- [ ] **Step 5: Commit** "Renderer: sheet decorator reload and fingering click".

### Task 6: Fretboard panel — Fingering chip and controls

**Files:**
- Modify: `public/fretboard-panel.js`, `public/fretboard-render.js`, `public/music.html` (panel markup only)
- Test: `public/fretboard-panel.test.js`, `public/fretboard-render.test.js`

**Interfaces:**
- Consumes: `fingeringNotesFromXml`, `fingeringOptions`, `addFingeringMarks`, renderer `getSourceXml`/`setSheetDecorator`.
- Produces:
  - `renderFretboard(svg, { …, fingers })`. Here `fingers` is a `Map('string:fret' → finger)`. When it is given, each dot's label is the finger number, and open strings show `0`.
  - Panel controller additions:
    - `setLocks(locks)`;
    - `getFingering()`, returning `{ plan, notes } | null`;
    - `replanFingering()`, called by music.html after every sheet load;
    - `hooks.onFingeringChange({ plan, notes })`.
  - `pure fingeringSteps(notes, plan)`. It returns one step per onset group: `{ name: 'm<measure> · beat <n>', measures: [m, m], events, voicing: [{string, fret}], fingers }`.

**Markup:**
- In `.fb-bar`, add a chip `#fbSrcFingering` with the text "Fingering".
- In `.fb-paths`, add a row (shown only while that chip is selected):
  - `<select id="fbFingerOpts">`, with option text like `Open position · effort 12`;
  - a checkbox `#fbFingerSheet` "Fingering on sheet";
  - a checkbox `#fbFingerString` "String numbers" (checked);
  - a button `#fbFingerKeep` "Keep this fingering";
  - a status `#fbFingerMsg`, for example "3 notes have no fingering · 1 lock dropped".

**Behaviour:**
- Selecting the chip plans the fingering and steps through `fingeringSteps`. Play, step, the step band and the cursor work as for the other chips.
- "Ways to play" and "Combinations" are hidden for this chip.
- With "Fingering on sheet" on, call `setSheetDecorator(xml => addFingeringMarks(xml, plan.assign, { showString }))`. With it off, call `setSheetDecorator(null)`.

- [ ] **Step 1: Write failing tests:**
  - `fingeringSteps groups by onset`
  - `renderFretboard draws finger labels when fingers given`
  - `chip switches hide Ways to play`
  - `sheet switch calls setSheetDecorator with marks / null`
- [ ] **Step 2: Run** `npx jest public/fretboard-panel.test.js public/fretboard-render.test.js`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expect PASS.
- [ ] **Step 5: Commit** "Fretboard: Fingering chip".

### Task 7: music.html wiring — locks, Keep, reloads, docs, browser test

**Files:**
- Modify: `public/music.html`, `docs/music-subject.md`
- Create: `tests/browser/music-fingering.cjs` (use `openMusicPage`, `fakeScoreRepo` and `scoreXml` from `tests/browser/music-page.cjs`)

**Interfaces:**
- Consumes: everything above.
- Stored shape: `detail.fingering = { noteCount, notes: [{ noteIdx, string, fret, finger, locked }] }`. It is saved with `store.putPieces(system, [{ entry, detail }])` plus `unpushedIds.add(id)`, the same way `onBeatCountersChange` saves.

**Behaviour:**
- **Opening a piece with `detail.fingering`:**
  - If `noteCount` matches the source, the kept fingering is the first option, labelled "Kept".
  - If not, it is ignored and `#fbFingerMsg` says "Kept fingering no longer matches this piece".
- **Locks:** a click on a fingering mark opens a small picker with 0 1 2 3 4 and Clear. The choice updates the locks and re-plans. Locks of the kept fingering load as locks.
- **Keep:** it is disabled with the title "Reset the transpose and combine to keep a fingering" unless `renderer.getSourceXml()` equals the piece's saved source.
- **Re-planning:** after `applyTranspose`, `reloadPieceSource` (combine/reset) and piece open, call `fbPanel.replanFingering()`, which re-applies the decorator when the sheet switch is on.
- **Docs:** add a "Guitar fingering" section to `docs/music-subject.md` describing the current behaviour.

- [ ] **Step 1: Write the failing browser test** `tests/browser/music-fingering.cjs`. Given a scale piece:
  - When the Fingering chip is selected, then the fretboard dot shows `3` on step 1 (C3).
  - When "Fingering on sheet" is on, then the sheet has `.vf-fingering` elements, one per note.
  - When phrase align is toggled, then the marks are still there.
  - When a mark is clicked and `1` is picked, then that note's mark becomes 1.
  - When Keep is pressed, the page reloads and the piece reopens, then the marks show without re-planning and the lock is kept.
  - When transposed, then Keep is disabled.
  - Given a kept fingering with the wrong `noteCount`, then the message is shown.
- [ ] **Step 2: Run** `node tests/browser/music-fingering.cjs`, with the env from the session check script. Expect FAIL.
- [ ] **Step 3: Implement** the wiring and the docs.
- [ ] **Step 4: Run** the browser test (expect PASS), then the full check script. Expect no new failures. The known flaky test is `music-chord-editing.cjs`.
- [ ] **Step 5: Commit** "Fingering: sheet locks, Keep, docs".

### Task 8: Real-score fixes (tab staff, shared notes, tuning)

Found by running the planner on the library's tabbed pieces (Ave Maria, Capricho Árabe, Samba do Avião, Carcassi Op. 60 No. 1, Recuerdos). Spec sections: goals 2–3, rules for awkward input.

**Files:** `public/fingering-notes.js`, `public/fingering-plan.js`, `public/fingering-xml.js`, `public/fretboard-panel.js` and their tests.

**Interfaces:**
- `fingeringNotesFromXml(xml)` skips notes on a staff whose clef sign is `TAB` (noteIdx numbering unchanged). It also returns `tuning` via a new `tuningFromXml(xml)` → array of 6 open-string MIDI numbers, string 1 first, from `<staff-details><staff-tuning line=…>` (line 1 = lowest string); `null` when absent.
- `fingeringOptions(notes, { locks, tuning })`: `tuning` defaults to standard `[64,59,55,50,45,40]`.
- Unison notes (same onset, same midi, different voices) share one assignment; neither is unplaced.
- `addFingeringMarks` never marks notes on a TAB staff.

**Tests:**
- A two-staff part with a TAB staff gives FNotes for staff 1 only.
- Drop-D `<staff-tuning>` gives `[64,59,55,50,45,38]`, and D2 is planned on string 6, fret 0.
- A unison in two voices: both get the same position, and unplaced is empty.
- An open bass under a high hand is not penalised: an A2 open bass under E4 at s2 f5 keeps the bass open.
- A real-score check script (not in CI) compares strings and fingers on the 5 library pieces. It reports the numbers before and after, and the open-position string match must not drop on any piece.

### Task 9: Melody stays in position, open strings ease shifts, octave tie-break

Spec: goal 2 (melody exception and open-string shifts) and goal 3 (tuning).

**Files:** `public/fingering-plan.js`, `public/fingering-plan.test.js`, `public/fretboard-panel.js` (one flag), `scripts/fingering-real-scores.mjs` if needed.

**Behaviour:**
- **Melody:** the top voice is the highest note of each onset group, plus any note still sounding above it. When the hand position is above the open area and the melody note has a fretted candidate within the hand's reach, the open-string candidate costs more. Notes that are not the melody are unaffected.
- **Open-string pivot:** a hand shift whose group, or whose previous group, holds an open-string note that is still sounding or just played, gets a reduced shift cost.
- **Octave tie-break:** in `fitTuningToNotes`, when the out-of-range counts tie, prefer the shift implied by the part's `<transpose><octave-change>` (−1 means the notes are written an octave up, so shift the tuning +12). Otherwise use 0. Mood Indigo and Siete Piezas must then plan near first position.
- **Panel flag:** `decoratorFor` marks the sheet decorated only after the load succeeds.

**Tests:**
- The Recuerdos-style case: given the hand is at position 5 and the melody E4 is repeated over a fretted chord, the melody is on s2 f5.
- The open A2 bass under E4 at s2 f5 stays open (the existing test).
- Fret 2 → open E → fret 7: the shift happens at the open E, and its cost is lower than the same shift without the open note.
- The octave tie-break: notes written an octave up with `octave-change -1` and no out-of-range difference → shift +12.
- All existing tests pass unchanged.

**Acceptance:** the real-score script, against hand-made tabs only (Ave Maria, Capricho Árabe, Recuerdos, Gnossienne No. 1) and printed fingers: no option of any piece gets worse on either metric. Report the table before and after for every option. Speed stays under the limits.

### Task 10: Phrase locks with suggestions

**Spec:** `docs/superpowers/specs/2026-12-23-fingering-phrase-locks-design.md`

**Files:**
- `public/fingering-plan.js` (constraints, suggestions);
- `public/fretboard-panel.js` (Lock selection control, chips);
- `public/music.html` (selection wiring, saving);
- `docs/music-subject.md`;
- their tests, plus `tests/browser/music-fingering.cjs`.

**Interfaces:**
- Planner option `phraseLocks: [{ fromNoteIdx, toNoteIdx, string?, position? }]`. Each lock is a hard preference: a candidate that breaks it is allowed only when no candidate obeys it. The plan reports `phraseMisfits: noteIdx[]`.
- `suggestPhraseLocks(notes, { locks, phraseLocks, tuning, fromNoteIdx, toNoteIdx })` returns up to 5 `{ label, string?, position?, effort, misfits }`. The first is "As planned now".

**Tests:**
- Recuerdos-style: a melody E4 repeated over a chord, with a string-2 lock, lands at s2 f5. The bass stays open.
- A position-7 lock puts the fretted notes at frets 6–11 with finger 1 at 7.
- Misfits are counted when a note can't obey the lock.
- A finger lock wins over a phrase lock.
- Suggestions: "As planned now" is first, the list has distinct entries, and 2 bars take under 300 ms.
- Saved shape: Keep, reload, and the phrase locks come back. Transpose clears them.
- Real-score check: on the Recuerdos tab, a string-2 lock over the phrase the editor plays at frets 5–9 brings that phrase's string match close to the tab. Report before/after for inside and outside the phrase. Outside must be unchanged.
- Browser:
  - select bars, and the suggestions appear;
  - pick one, and the marks change;
  - a chip appears, and removing it restores the plan.
