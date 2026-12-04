# Edit with AI for word maps: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guided **Edit with AI** window in Word maps that hands the open map (and, when growing, a part of one vocabulary category) to an AI, checks its changes-only answer, and applies the ticked changes to the open map as one undo step.

**Architecture:** The hints window's four-step frame moves into `ai-steps.js`, and both windows build on it. These modules hold the word map logic:

- `ai-word-map-parts.js`: the category lines the map doesn't have yet, the progress record, and the saved copies.
- `ai-word-map-exchange.js`: the file for the AI, and reading its answer.
- `word-map-placement.js`: free spots for new words.
- `ai-word-map-review.js`: sorts the answer into groups, and applies the ticked rows to a map.

`ai-word-map-dialog.js` draws the window. Word maps hands it two functions, one to read the open map and one to apply changes. `language.js` adds the vocabulary, device storage, download and copy.

**Tech Stack:** Vanilla ES modules, Jest 27 (jsdom), `node --test`, Playwright browser tests.

**Spec:** `docs/superpowers/specs/2026-12-04-ai-word-map-edit-design.md`

## Global Constraints

- **Before Task 1:**
  - Create branch `feat/ai-word-map-edit` from `feat/ai-exchange`.
  - Commit the spec and this plan as its first commit: `Design and plan: Edit with AI for word maps`.
  - Do not push.
- **Source files.**
  - Code goes in `public/language/*.js`, `public/language.css` and `public/language.html`.
  - Never edit the generated trexsatya.github.io outputs.
- **Commits.**
  - Use the repo's own git identity, never `satya-digitalroute`.
  - Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Git runs outside the sandbox (`.git` is above the session folder).
- **Tests.**
  - Jest: `npx jest --roots='<rootDir>/public' --runInBand --silent <paths>`. The `--roots` form keeps Jest out of `.claude/worktrees`.
  - Node tests: `node --test <file>`.
  - Browser tests run outside the sandbox, with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/Users/satyendra.kumar/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
  - Never run two test runs or builds at once.
- **The hints window must keep working unchanged.** After Task 1, both of these pass with no edits to their files:
  - `ai-hints-dialog.test.js`;
  - `tests/browser/ai-hints.cjs`.
- **Words on screen.** No visible text in the window may contain these words:
  - cue, scope, snapshot or clash;
  - JSON in capitals.

  The file extension `.json` is fine.
- **Phones.** The breakpoint is `max-width: 699px`.
- **Jobs.** The keys are `['grow', 'fix', 'images', 'tidy']`.
- **Limits.** These values are fixed:
  - `NEW_WORD_LIMITS = [10, 20, 40]`;
  - `DEFAULT_NEW_WORDS = 20`;
  - `MAP_PART_SIZE = 150`;
  - `EXPORTS_PER_PART = 2`.
- **Device record.**
  - The key is `_scopedKey('cupitor:aiWordMap:progress:' + language)`.
  - It is registered in `legacyUserDataKeys` with `validate: object`.
- **Copy fixed by the spec.** Use these strings verbatim. `<…>` marks a placeholder. Counts use the shared `plural` helper, for example `1 word` and `2 words`.
  - **Word maps → More**: the button `Edit with AI`.
  - **Heading**: `Edit "<map name>" with AI`.
  - **Step titles**:
    - `What should the AI do?`
    - `Give it to your AI`, or `Give part <n> of <total> to your AI` when growing
    - `Bring back the AI's answer`
    - `Check and apply`
  - **Step 1**:
    - The job labels:
      - `Grow it with words from`, followed by the category picker, and `At most`, followed by the limit picker and `new words`
      - `Fix notes and connections`
      - `Add images and lookups`
      - `Tidy the layout`
    - `Anything else?`
    - `The AI gets <Category>'s <n words> in <p parts> of up to 150.`
    - `Every word in <Category> is already in this map.`
    - `Your vocabulary has no categories to grow from.`
    - `Tick at least one thing for the AI to do.`
    - `More options`
    - `Start from the beginning`
    - The confirm: `Start "<map name>" from the beginning? Changes you applied stay.`
  - **Step 2**:
    - The buttons:
      - `Download for AI`
      - `Copy instead`, or `Copy for AI` where files can't be saved
      - `Copy message`
      - `Skip to the next part`
    - The done line: `Done: the AI has looked at all <n words> in <Category>.`
    - The retry button: `Try that word again`, or `Try those <n> again`
    - The message: `Please edit my word map "<map name>" by following the instructions in the attached file. Reply with a file if you can.` When copying, `the attached file` becomes `the text below`.
    - The saved status: `Saved "<file name>". Attach it in your AI chat with the message above.`
    - The copied status: `Copied. Paste it into your AI chat.`
    - The blocked status: `Your browser blocked copying. Select the text below and copy it.`
  - **Step 3**:
    - `Import file…`
    - `Check the answer`
    - `Paste the AI's answer or import its file first.`
    - `This is the answer for part <n>.`
  - **Answer refusals**:
    - `This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made.`
    - `This doesn't look like a word map answer from the AI. Import the file it made, or paste its whole answer.`
    - `This answer is for your <Language> word maps, but you're learning <Language>.`
    - `This answer is for "<map name>". Open that map in Word maps first.`
    - `This answer mixes two files. Paste the answer for one file at a time.`
  - **After checking**:
    - `The AI didn't change anything in this map.`
    - `None of the AI's answer could be used. Give the AI the file again.`
  - **Step 4 groups, in this order**:
    - `New words`
    - `Changed words`
    - `Words to remove`, with the hint `Their connections go with them. Untick any you want to keep.`
    - `New connections`
    - `Changed connections`
    - `Connections to remove`, with the hint `Untick any you want to keep.`
    - `Layout`
    - `Please check`
    - `Couldn't use`
  - **Step 4 buttons and rows**:
    - `Tick all` and `Untick all`
    - The layout row: `Move <n words>`, plus ` · <k> you moved stay where they are` when k > 0
    - `Apply <n changes>`
    - The applied status: `Applied <n changes> to "<map name>". Press Save map to keep them, then Sync.`
  - **Please check reasons**:
    - `You changed this after downloading the file.`
    - `This answer came from another device or an older file, so the app can't tell whether you changed this since.`
    - `You didn't ask for this.`
    - `More than the <n> new words you asked for.`
    - `This word isn't from <Category>.`
    - `The map already has this word.`
  - **Couldn't use reasons**:
    - `This isn't a word or a connection.`
    - `A word needs text.`
    - `Use at most 500 characters and 24 lines.` (this is `nodeTextError`)
    - `Positions must be numbers.`
    - `Images must be https:// links.`
    - `The map can't hold more than 500 words.`
    - `The map can't hold more than 2,000 connections.`
    - `This connects to a word that isn't in the map or the answer.`
    - `A connection needs two different words.`
    - `To move a connection, remove it and add a new one.`
    - `There is no word with this id to remove.`
    - `There is no connection with this id to remove.`
  - **Progress line**:
    - `<map name> · <Category> · <s> of <p parts> done` when growing
    - `<map name>` otherwise

## Review Focus

1. **An answer that repeats the whole map.** The AI may list every word and connection unchanged, instead of only the changes. The window should say `The AI didn't change anything in this map.` The test goes in Task 5.
2. **Values the app stores in another form.** An answer may write the same value differently from the map, for example `"color": "#DC3636"` against `#dc3636`, a missing `shape`, or `"uncertain": 0`. None of these counts as a change. The test goes in Task 5.
3. **Ids written as numbers.** An answer may write `"id": 3`, or `"from": 3` for the word `"3"`. These match as text. The test goes in Task 5.
4. **Positions written as text.** For a new word, `"x": "1200"` means the app places the word itself. For a changed word, it becomes a `Positions must be numbers.` row, and the word's other changes are still offered. The test goes in Task 5.
5. **Bracket hints and expansion markers in a vocabulary form.** A form may carry a bracket hint or an expansion marker, for example `ta hand om (någon)`. The app matches and looks up the form as learners read it. The test goes in Task 2.

---

### Task 1: Share the four-step frame

**Files:**
- Create: `public/language/ai-steps.js`
- Create: `public/language/ai-steps.test.js`
- Modify: `public/language/ai-hints-dialog.js`
  - It uses the frame instead of its own copies of `element`, `button`, `field`, `option` and `plural`.
  - It also stops building its own steps, status, hand-over row, answer row, groups and busy state.
- Modify: `public/language.css`
  - The frame rules move from `.ai-hints .ai-hints-step…`, `-progress`, `-group summary`, `-tick-row`, `-tick` and the phone block to `.ai-steps .ai-steps-…`.
  - The rules only the hints window uses stay under `.ai-hints`: `-modes`, `-mode` and `-other`.

**Interfaces:**
- Produces (all exported from `ai-steps.js`):
  - The helpers:
    - `plural(count, one, many) → string`
    - `element(tag, text, className) → HTMLElement`
    - `button(text, className) → HTMLButtonElement`. Its class is `lang-tool-btn <className>`.
    - `field(label, control) → HTMLLabelElement`
    - `option(value, text) → HTMLOptionElement`
  - `stepsWindow({ id, prefix, heading, titles }) → { dialog, heading, steps, openStep(n), status, setStatus(text), progressLine, setBusy(value), isBusy() }`
    - `dialog` is a `<dialog class="ai-exchange ai-steps <prefix>">` with the given `id`.
    - It has a header holding an `h2` and a `✕` close button with `aria-label="Close"`.
    - Escape does nothing while the window is busy, and closing removes it.
    - `steps[i]` is `{ section, title, summary, body }`. The `section` has `data-step="<i+1>"`.
  - `handOverControls({ prefix, canSave }) → { row, download, copy, message, skip, messageBox, copyBox }`
  - `answerControls({ prefix, setStatus, onCheck }) → { fileInput, fileButton, answerBox, checkButton, row, note }`
    - `fileButton` opens the file picker.
    - A file over `MAX_EXCHANGE_CHARS` sets `The file is too big (over 2 MB).`.
    - Otherwise its text goes into `answerBox` and `await onCheck()` runs. An error shows its message in the status. The picker always clears.
    - `checkButton` calls `onCheck`.
  - `reviewGroups({ box, prefix, groups, entries, rowBody, onTick }) → { refresh() }`
    - It draws one `section[data-group]` per group that has entries. Each section holds a `details` (open as `groups[i][3]` says) and a summary `<Title> (<n>)`.
    - Each section shows the group's hint, then `Tick all` and `Untick all`, then one row per entry.
    - The group `unusable` has no tick boxes.
    - A tick box change sets `entry.ticked`, calls `onTick(entry)`, then `refresh()`.
    - `Tick all` and `Untick all` set each entry, call `onTick(entry)` for each, then `refresh()`.
    - `refresh()` sets every box from its `entry.ticked`.
- **Class contract.** Every frame part carries two classes: `ai-steps-<part>`, which the styles use, and `<prefix>-<part>`, which tests use. The parts are:
  - `step`, `step-head`, `step-number`, `step-title`, `step-summary` and `step-body`;
  - `status` and `progress`;
  - `download`, `copy`, `copy-message`, `skip`, `message` and `copy-text`;
  - `file`, `import`, `answer`, `check` and `answer-note`;
  - `groups`, `group`, `tick-row` and `tick`.

  With `prefix: 'ai-hints'`, the hints window keeps every class it has today. Buttons that fill the width on phones also carry `ai-steps-wide`.

- [ ] **Step 1: Write the failing frame tests** in `ai-steps.test.js` (Jest, jsdom; `showModal` and `close` stubbed as in `ai-hints-dialog.test.js`):

```js
test('one step is open at a time and the heads say which', () => {
  const w = stepsWindow({ id: 'x', prefix: 'p', heading: 'H', titles: ['A', 'B', 'C', 'D'] })
  document.body.append(w.dialog)
  w.openStep(2)
  expect(w.steps.map(s => s.body.hidden)).toEqual([true, false, true, true])
  expect(w.dialog.querySelector('[data-step="2"] .p-step-head').getAttribute('aria-expanded')).toBe('true')
  expect(w.dialog.querySelector('.ai-steps-step-head.p-step-head')).not.toBeNull()
})

test('busy disables every control and restores only what was enabled', () => { /* a disabled and an enabled button; setBusy(true) then false */ })

test('Escape is ignored while busy, and closing removes the window', () => { /* dispatch cancel: defaultPrevented only while busy; close() removes */ })

test('groups draw in order, skip empty ones, and keep boxes in step with entries', () => {
  const entries = [{ group: 'a', ticked: true }, { group: 'c', ticked: false }, { group: 'u', ticked: false, reason: 'r' }]
  const onTick = jest.fn(entry => { if (entry === entries[0] && !entry.ticked) entries[1].ticked = false })
  const box = document.createElement('div')
  const view = reviewGroups({ box, prefix: 'p', groups: [['a', 'A', '', false], ['b', 'B', '', true], ['c', 'C', 'hint', true], ['unusable', 'U', '', false]],
    entries: [...entries.slice(0, 2), { ...entries[2], group: 'unusable' }], rowBody: e => document.createTextNode(e.group), onTick })
  expect([...box.querySelectorAll('section')].map(s => s.dataset.group)).toEqual(['a', 'c', 'unusable'])
  expect(box.querySelector('[data-group="unusable"] input')).toBeNull()
  // Tick all in C ticks C's entry, calls onTick once per entry and refreshes the boxes.
})

test('a file over 2 MB is refused and a readable file is checked', async () => { /* answerControls with a stub onCheck */ })
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-steps.test.js`
Expected: FAIL. The module is not found.

- [ ] **Step 3: Write `ai-steps.js`.** Move the code out of `ai-hints-dialog.js` with its behaviour unchanged:
  - the helpers (lines 27 and 33–56);
  - the frame (lines 80–120);
  - the busy state (lines 605–619);
  - the hand-over row (lines 155–172);
  - the answer row and file import (lines 176–188 and 511–526);
  - the group drawing (lines 556–599).

- [ ] **Step 4: Point `ai-hints-dialog.js` at the frame** with `prefix: 'ai-hints'` and `id: 'aiHintsDialog'`.
  - Its own logic stays as it is: language loading, parts, checking and saving.
  - Its `drawGroups` becomes `reviewGroups(…)`, with `onTick: () => updateSave()`.
  - It keeps setting its own step 4 summary and save button.
  - Move the CSS rules as the Files list says.

- [ ] **Step 5: Run the frame and hints tests**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-steps.test.js public/language/ai-hints-dialog.test.js`
Expected: PASS, with `ai-hints-dialog.test.js` unchanged.

- [ ] **Step 6: Run the hints browser test** (outside the sandbox).

Run: `node tests/browser/ai-hints.cjs`
Expected: both widths pass.

- [ ] **Step 7: Commit:** `Share the four-step AI window frame`

---

### Task 2: Category lines and progress for a map

**Files:**
- Create: `public/language/ai-word-map-parts.js`
- Create: `public/language/ai-word-map-parts.test.js`
- Modify: `public/language/ai-hints-parts.js`
  - Export `SKIPPED_CATEGORIES`.
  - Add `openPart(progress, part)`, which returns `withPart(progress, part, found => found)`.
- Modify: `public/language/user-data.js`
  - Register the device record from Global Constraints.
- Modify: `public/language/user-data.test.mjs`
  - Add a test like `AI hints progress is a known device record…`, for `cupitor:aiWordMap:progress:swedish@alice`.
  - It validates `'{"version":1,"scopes":{},"exports":[],"last":{}}'` and throws on `'[]'`.

**Interfaces:**
- Consumes these from `ai-hints-parts.js`:
  - `planParts`, `setPartStatus`, `startRound` and the new `openPart`;
  - `SKIPPED_CATEGORIES`.
- Consumes `vocabularyLineParts` from `vocabulary-hints.js`.
- Consumes `stripBracketHints` and `stripExpansionMarkers` from `vocab-search.js`.
- Produces (all exported from `ai-word-map-parts.js`):
  - `NEW_WORD_LIMITS`, `DEFAULT_NEW_WORDS` and `MAP_PART_SIZE` (values in Global Constraints).
  - `readableForm(form) → string`. It strips bracket hints and expansion markers, folds repeated spaces and trims.
  - `mapCategories(vocabulary) → string[]`. These are the categories with at least one material line, leaving out `SKIPPED_CATEGORIES`.
  - `mapMaterial(vocabulary, category, map) → [{ key, line, forms, hint }]`
    - It returns the category's lines that aren't in the map yet, in file order, each line once.
    - `key` and `line` are the raw line.
    - `forms` are its readable forms.
    - `hint` is its first English hint, or `''`.
    - It leaves out lines with no forms, and separator lines (a hint starting `--`).
    - A line is in the map when any readable form matches, ignoring case, either a word's `word` or any `|`-separated piece of its `lookup`.
  - `materialItems(lines) → [{ key, line, forms, hint }]`. It turns raw lines into material items, without the in-map check. `mapMaterial` builds on it.
  - `materialMatch(material, node) → material item | null`. This uses the same rule, for one new word.
  - `progressScope(mapId, category) → string`. It returns `JSON.stringify([mapId, category])`.
  - `readMapProgress(store, key)` and `writeMapProgress(store, key, data)`.
    - The record is `{ version: 1, scopes: {}, exports: [], last: {} }`.
    - Any other shape reads as this empty record.
    - `last[mapId]` is `{ jobs, category, maxNewWords }`. A `last` entry with unknown jobs or an unknown limit is dropped.
  - `recordMapExport(data, entry) → data`
    - `entry` is `{ exportId, mapId, mapName, category, part, jobs, maxNewWords, items }`.
    - Only the newest `EXPORTS_PER_PART` (2) entries are kept for each `(mapId, category || '', part || 0)`.
  - `findMapExport(data, exportId) → { entry, snapshot: Map, scopeKey: string|null, part: object|null } | null`
    - `part` is the progress part with that number, when the export belonged to one.
  - `restartMap(data, mapId) → data`. It drops that map's scopes and exports, and keeps `last`.

- [ ] **Step 1: Write the failing tests:**

```js
const VOC = { Food: ['(fry)|steka|stekte|', '(boil)|koka|', '(--kitchen--)|', '(care for)|ta hand om (någon)|', '(fry)|steka|stekte|'],
  Expansions: ['(x)|y|'], Empty: [] }
const MAP = { id: 'm1', name: 'Cooking', nodes: [{ id: 'n1', word: 'Koka', lookup: '', x: 1, y: 1 }], edges: [] }

test('material is the category lines the map does not have yet, once each', () => {
  expect(mapMaterial(VOC, 'Food', MAP).map(m => m.line)).toEqual(['(fry)|steka|stekte|', '(care for)|ta hand om (någon)|'])
})
test('a form matches a word or any piece of its lookup, ignoring case and bracket hints', () => {
  const map = { ...MAP, nodes: [{ id: 'n2', word: 'x', lookup: 'Stekte|y', x: 1, y: 1 }, { id: 'n3', word: 'ta hand om', lookup: '', x: 1, y: 1 }] }
  expect(mapMaterial(VOC, 'Food', map).map(m => m.hint)).toEqual(['boil'])
  expect(mapMaterial(VOC, 'Food', MAP)[1].forms).toEqual(['ta hand om'])
})
test('categories skip Expansions and categories with nothing to offer', () => {
  expect(mapCategories(VOC)).toEqual(['Food'])
})
test('a part stays the same until applied, and skipped lines come back after the rest', () => {
  // planParts(material, scope, { size: 2, mode: 'all', hasHints: () => false }) → part 1;
  // openPart keeps it; setPartStatus(…, 'skipped') moves on; when every part is done, again = part 1's lines.
})
test('each part keeps its last two downloads; Start from the beginning drops only that map', () => {
  // record three exports for (m1, Food, 1), one for (m1, '', 0) and one for m2;
  // m1/Food/1 keeps the newest two, and findMapExport finds them with their part;
  // restartMap(data, 'm1') leaves only m2's export, and last stays.
})
test('progress that is not a version 1 record reads as empty', () => { /* '[]', '{"version":2}', 'oops' */ })
```

- [ ] **Step 2: Run and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-parts.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `ai-word-map-parts.js`, and the two additions to `ai-hints-parts.js`**

- [ ] **Step 4: Run the parts and hints tests, and the user-data test**

Run:
- `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-parts.test.js public/language/ai-hints-parts.test.js`
- `node --test public/language/user-data.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit:** `Word map material, parts and progress for Edit with AI`

---

### Task 3: The file for the AI, and reading its answer

**Files:**
- Create: `public/language/ai-word-map-exchange.js`
- Create: `public/language/ai-word-map-exchange.test.js`

**Interfaces:**
- Consumes these from `ai-exchange.js`:
  - `ExchangeError`, `exchangeFileText` and `findJsonObjects`;
  - `newExportId` and `safeFileName`.
- Consumes `RELATIONS` from `word-map-model.js`.
- Produces (all exported from `ai-word-map-exchange.js`):
  - `JOBS = ['grow', 'fix', 'images', 'tidy']`
  - `wordMapInstructions({ language, scope, exportId }) → string[]`. These are exactly the 12 rules below, in order. `<header>` is `JSON.stringify({ cupitor: 'word-map', version: 1, language, scope, exportId })`.
    1. `This is a word map from the Cupitor language app. Change it as the learner asks in "scope", following these rules.`
    2. `"scope.jobs" says what the learner asked for: "grow" adds words from "material", "fix" fixes words, notes and connections, "images" adds image links and lookups, and "tidy" moves words and changes shapes and colours. Change nothing else, unless "scope.request" asks for it.`
    3. `Each "material" line is "(English hint)|form|form|". When growing, add at most "scope.maxNewWords" words, only from "material" lines that fit the map's topic, and connect each new word to at least one word. A new word's "word" is the line's first form, its "note" the English hint, and its "lookup" the line's forms joined with |.`
    4. `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: <header without its closing brace>,"nodes":[…],"edges":[…]}`
    5. `List only changes. Words and connections you leave out stay as they are.`
    6. `A new word: {"id":"new1","word":"…","x":…,"y":…}, with an id that isn't in the map. Add "note", "lookup", "shape", "color" or "images" when it needs them.`
    7. `A changed word: its "id" plus only the fields that change. A removed word: {"id":"…","remove":true}; its connections go with it.`
    8. `A new connection: {"from":"…","to":"…","relation":"…"}, with no "id". It may use a new word's id.`
    9. `A changed connection: its "id" plus only the fields that change, never "from" or "to". A removed connection: {"id":"…","remove":true}.`
    10. `"relation" is one of: <RELATIONS joined with ", ">.`
    11. `"images" are https:// links to image files, never image data.`
    12. `Keep "x" between 200 and 2200 and "y" between 100 and 1500, with about 400 between words in a row and 140 between rows. Don't change the map's name or folder.`
  - `wordMapMessage({ mapName, copied }) → string`. The copy is in Global Constraints.
  - `exportWordMap({ language, map, jobs, category, maxNewWords, request, part, parts, material }) → { exportId, fileName, text, items }`
    - The `scope` is `{ map: map.name, jobs }`, plus `category`, `part`, `parts` and `maxNewWords` when `jobs` has `grow`, plus `request` when it isn't empty.
    - The envelope is `{ cupitor: 'word-map', version: 1, language, scope, exportId, map: { nodes, edges } }`, plus `material: [lines]` when growing.
    - The text is `exchangeFileText(instructions, envelope)`.
    - `items` are `[['node:<id>', node], …, ['edge:<id>', edge], …]`, as deep copies.
    - `fileName` is `safeFileName('<map name> - word map edit' + (parts ? ' <part> of <parts>' : '')) + '.json'`.
  - `readWordMapAnswer(text, { language }) → { exportId, scope, nodes, edges }`
    - It takes the blocks where `cupitor === 'word-map'` and `Number(version) === 1`.
    - An answer block has neither `instructions` nor `map`.
    - When blocks are found but none is an answer, it is the learner's own file.
    - A block whose `language` is missing or not a string reads as "doesn't look like" an answer.
    - It throws `ExchangeError` with the refusal copy from Global Constraints.
    - `nodes` and `edges` are the blocks' lists joined, with a missing list read as `[]`.
  - `otherMapMessage({ found, scopeMap, map }) → string`. The result is the refusal `This answer is for "<name>"…`, or `''`.
    - With a found export, it compares `found.entry.mapId` with `map.id`, and names `found.entry.mapName`.
    - Otherwise it compares `scopeMap` with `map.name`, trimmed and ignoring case.
    - When `scopeMap` is not a string, there is nothing to compare, so the result is `''`.

- [ ] **Step 1: Write the failing tests.** They check that:
  - the file holds the header, the 12 rules, `map`, and `material` only when growing;
  - `scope` leaves out `category`, `part`, `parts` and `maxNewWords` when not growing, and leaves out an empty `request`;
  - the file name says the part only when growing;
  - an answer in prose and code fences reads, with `nodes` and `edges` joined across two blocks;
  - each refusal from Global Constraints throws for its case: own file, nothing found, another language, mixed exports;
  - `otherMapMessage` covers a found export for another map, a name-only match ignoring case, and no name.

- [ ] **Step 2: Run and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-exchange.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `ai-word-map-exchange.js`**

- [ ] **Step 4: Run the tests**

Same command. Expected: PASS.

- [ ] **Step 5: Commit:** `Word map file for the AI and reading its answer`

---

### Task 4: Free spots for new words

**Files:**
- Create: `public/language/word-map-placement.js`
- Create: `public/language/word-map-placement.test.js`

**Interfaces:**
- Consumes these from `word-map-model.js`:
  - `nodeWidth` and `nodeHeight`;
  - `keepNodeOnCanvas`.
- Produces:
  - `boxesOverlap(a, b, gap = 20) → boolean`. It compares the boxes around the centres, sized by `nodeWidth` and `nodeHeight`, with `gap` added on every side.
  - `freeSpot(nodes, node, anchor) → { x, y }`
    - It tries rings around `anchor`, starting at radius 180 and growing by 120, with 12 directions per ring.
    - It returns the first spot that stays on the canvas (`keepNodeOnCanvas` leaves it unmoved) and overlaps none of `nodes`.
    - When no ring up to radius 1600 has room, it returns `keepNodeOnCanvas({ ...node, ...anchor })`.
  - `placeNewWords(placed, added, edges) → added nodes with x and y set`. It handles each added word in order:
    - It finds the word's anchor. This is the first word it connects to through `edges`, among `placed` and the words already handled, in either direction. With no connection, the anchor is `{ x: 1200, y: 800 }`.
    - When the word's own `x` and `y` are finite numbers, it keeps them on the canvas. If the box then overlaps nothing, the word stays there.
    - Otherwise the word goes to `freeSpot` next to its anchor.
    - Each handled word is added to `placed` before the next one.

- [ ] **Step 1: Write the failing tests.** They check that:
  - an AI position that fits is kept;
  - an off-canvas position is pulled onto the canvas;
  - a missing position goes next to the first connected word, within radius 300 of it;
  - two new words given the same position don't overlap;
  - a word that connects to nothing goes near the middle;
  - a full canvas falls back to the anchor without throwing.

- [ ] **Step 2: Run and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/word-map-placement.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run the tests**

Expected: PASS.

- [ ] **Step 5: Commit:** `Find free spots for new words in a map`

---

### Task 5: Sort the answer into groups

**Files:**
- Create: `public/language/ai-word-map-review.js`
- Create: `public/language/ai-word-map-review.test.js`

**Interfaces:**
- Consumes these:
  - `ExchangeError` from `ai-exchange.js`;
  - `nodeTextError`, `normalizeNodeColor`, `defaultNodeTextColor`, `NODE_SHAPES`, `LINE_STYLES` and `imageLink` from `word-map-model.js`;
  - `materialMatch` and `readableForm` from Task 2.
- Produces (all exported from `ai-word-map-review.js`):
  - `NODE_FIELDS = ['word', 'note', 'lookup', 'x', 'y', 'shape', 'color', 'textColor', 'images']`
  - `EDGE_FIELDS = ['relation', 'label', 'note', 'source', 'arrows', 'lineStyle', 'uncertain']`
  - `JOB_OF`. This maps each field to the job that covers it:
    - `word` and `note` → `fix`;
    - `lookup` and `images` → `images`;
    - `x`, `y`, `shape`, `color` and `textColor` → `tidy`;
    - every edge field → `fix`.
    - A new word is covered by `grow`.
    - A new connection to a new word goes with that word. A new connection between two words already in the map is covered by `fix`.
    - Removing words and connections is covered by `fix`.
  - `normalizeField(kind, field, value) → value`. It returns what `readMap` would store. Two values are the same when their normalized forms are deep-equal.
  - `derivedId(exportId, aiId) → string`. It returns `exportId ? exportId + '-' + aiId : ''`.
  - `reviewWordMap({ answer, map, snapshot, exportId, jobs, maxNewWords, material, categoryName }) → rows`
    - It throws `ExchangeError` when the answer lists the same word or connection id twice.
  - `settleTicks(rows, changed)`. It changes `ticked` in place.

**Row shape:**
- Every row is `{ key, group, kind: 'node'|'edge'|'layout', op: 'add'|'change'|'remove'|'move', ticked, reason? }`.
- Node rows add `{ target, word, fields, before, now? }`.
  - `target` is the map id, or the AI's id for a new word.
  - `fields` are the values to set; `before` and `now` are for display.
- Edge rows add `{ target?, from, to, ends: [fromText, toText], fields, before?, needs: [row keys], existing: [map ids] }`.
- Removal rows add `{ connections: n }` for a word.
- The layout row adds `{ moves: [{ id, x, y }], kept }`.
- `group` is one of these: `newWords`, `changedWords`, `removedWords`, `newLinks`, `changedLinks`, `removedLinks`, `layout`, `check` or `unusable`.

**Rules (this is the decision the implementer can't make alone):**
1. **Ids are text.** `String(id)` is used everywhere, and a missing id is `null`.
2. **What each entry is.**
   - A node entry that isn't an object is `unusable`: `This isn't a word or a connection.`
   - `remove: true` is a removal.
   - An id that isn't in the map is a new word.
   - An id in the map is a change.
   - Edges work the same way, except that an entry with no id, or an id the map doesn't have, is a new connection.
3. **Field-level changes.** For each field the AI gave:
   - The field is dropped when the AI's value is the same as the saved copy's (the AI left it alone).
   - It is also dropped when it is the same as the map's value now (the map already has it).
   - The fields left are then sorted:
     - A **clash** is when the saved copy and the map differ on that field. The reason is `You changed this after downloading the file.`
     - With **no saved copy** for the item, the reason is the other-device one.
     - When **no ticked job** covers the field, the reason is `You didn't ask for this.`
     - The other fields are **fine**.
   - When a field has several reasons, the order is clash, then no saved copy, then not asked.
   - The fine fields that aren't positions make one `changedWords` row, ticked. Each reason's fields make one `check` row, unticked.
   - Positions (`x`, `y`) never make a word row:
     - Fine moves go into the one `layout` row (ticked).
     - Clashing moves are dropped and counted in `kept`.
     - Moves with no saved copy, or not asked for, make one `check` row with `op: 'move'`, unticked. It has that reason and all those moves.
   - A non-numeric `x` or `y` makes one `unusable` row for that word: `Positions must be numbers.`
   - An empty or too-long `word` makes an `unusable` row (`A word needs text.`, or `nodeTextError`). The word's other fields are still sorted.
4. **Removals.**
   - A removal of an item the map has goes to `removedWords` or `removedLinks`, ticked.
   - It goes to `check` instead when the saved copy and the map differ (a clash), when there is no saved copy, or when `fix` isn't ticked.
   - When the item is gone from the map but in the saved copy, there is no row.
   - When it is in neither, the row is `unusable` (`There is no … with this id to remove.`).
5. **New words.**
   - There is no row when `derivedId(exportId, id)` is already in the map (an answer pasted again).
   - An invalid word, or an image that isn't `https://`, makes an `unusable` row.
   - Past `500 − map.nodes.length` new words, rows are `unusable`: `The map can't hold more than 500 words.`
   - Otherwise these checks go in order, and the first one that applies gives a `check` row, unticked:
     - `grow` isn't ticked: `You didn't ask for this.`
     - Its readable text matches a map word, ignoring case: `The map already has this word.`
     - `material` is given and `materialMatch` finds nothing: `This word isn't from <categoryName>.`
     - It is past `maxNewWords`, counting only words that passed the checks above: `More than the <n> new words you asked for.`
   - The rest go to `newWords`, ticked.
   - When a word matches a material line and has no `lookup`, its `fields.lookup` is the line's readable forms joined with `|`.
6. **New connections.**
   - Each end is resolved: first a map id, then a new word's id in this answer, then (with `exportId`) a derived id already in the map.
   - An end that resolves to nothing makes an `unusable` row: `This connects to a word that isn't in the map or the answer.`
   - `from === to` makes an `unusable` row: `A connection needs two different words.`
   - There is no row when the map has an edge with the same resolved `from`, `to` and `relation` (the relation defaults to `association`).
   - Past `2000 − map.edges.length` new connections, rows are `unusable`.
   - A connection to a new word goes to `newLinks`. It is ticked only when every new-word end is ticked, and `needs` holds those rows' keys.
   - A connection between two words in the map goes to `newLinks` when `fix` is ticked. Otherwise it goes to `check` with `You didn't ask for this.`
7. **Changed connections.** A `from` or `to` that differs from the map makes the whole entry `unusable`: `To move a connection, remove it and add a new one.` Otherwise the fields are handled as in rule 3, with groups `changedLinks` and `check`.
8. **Settling ticks.** Order the rows by group, as in Global Constraints. Then run `settleTicks(rows)` once, with no row given.

**`settleTicks(rows, changed)`:**
- When `changed` is a new connection that was just ticked:
  - tick the rows in its `needs`;
  - untick the ticked removal rows of its `existing` ends.
- When `changed` is a new-word row that was just ticked, tick its connections whose other `needs` are all ticked.
- Then, always:
  - every new connection whose `needs` aren't all ticked is unticked;
  - every new connection with an `existing` end whose removal row is ticked is unticked.

- [ ] **Step 1: Write the failing tests.** Use a 3-word map (`n1` "laga mat", `n2` "steka", `n3` "koka") with two connections, a saved copy equal to the map, all jobs ticked, `maxNewWords: 2`, and `material` with "fry", "boil" and "bake" lines. One test per behaviour:
  - Each group gets its row from a small answer:
    - a new word "baka" plus a connection to `n1`;
    - a note change on `n2`;
    - removing `n3`;
    - a new connection `n2`→`n1` "opposite of";
    - a label change on `e1`;
    - removing `e2`;
    - moving `n1`.
  - Items left out of the answer make no rows.
  - **Review Focus 1:** an answer listing every map word and connection unchanged gives `[]`.
  - **Review Focus 2:** `color` written as `#DC3636` (in upper case), a missing `shape`, and `uncertain: 0` against `false` make no rows.
  - **Review Focus 3:** with a map word whose id is `"3"`, a change `{"id":3,…}` and a connection `{"from":3,…}` match it.
  - **Review Focus 4:**
    - a new word with `"x":"1200"` is a `newWords` row with no `x` in `fields`;
    - a change with `"x":"5"` plus a note is an `unusable` row and a `changedWords` row.
  - A note the learner also changed since the download goes to `check` with the clash reason, while the same word's untouched lookup change stays in `changedWords`.
  - With no saved copy, changes and removals go to `check` with the other-device reason, and new words don't.
  - Moves:
    - with `tidy` not ticked, they make one `check` row (`op: 'move'`);
    - a word the learner moved is counted in `kept`.
  - New words:
    - with `grow` not ticked, they go to `check`;
    - a third material word past `maxNewWords: 2` goes to `check`;
    - a word matching no line goes to `check` with `This word isn't from Food.`;
    - "Steka" goes to `check` with `The map already has this word.`
  - A missing lookup is filled from the line.
  - Pasted again after applying, the derived-id words and their duplicate connections give no rows.
  - A connection to an unknown word, a self-connection and a `from` change are each `unusable`.
  - The 500-word and 2,000-connection limits.
  - `settleTicks`:
    - unticking a new word unticks its connections;
    - ticking a connection ticks its word and unticks a removal of its other end;
    - ticking a removal unticks connections to that word.
  - Duplicate ids throw.

- [ ] **Step 2: Run and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-review.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `reviewWordMap`, `settleTicks`, `normalizeField` and `derivedId`**

- [ ] **Step 4: Run the tests**

Expected: PASS.

- [ ] **Step 5: Commit:** `Sort a word map answer into groups, field by field`

---

### Task 6: Apply the ticked rows

**Files:**
- Modify: `public/language/ai-word-map-review.js`
- Modify: `public/language/ai-word-map-review.test.js`

**Interfaces:**
- Consumes `readMap` and `newId` from `word-map-model.js`, and `placeNewWords` from Task 4.
- Produces `applyWordMapChanges(map, rows, { exportId }) → { nodes, edges }`
  - It uses only ticked rows outside `unusable`, and goes by `kind` and `op`, not by group.
  - The order is:
    1. remove connections;
    2. change connections;
    3. remove words, together with their connections;
    4. change words;
    5. apply the moves of `move` rows, kept on the canvas;
    6. add words:
       - each word's id is `derivedId(exportId, aiId)`, or `newId()` without an export;
       - the words are placed with `placeNewWords`, using the final nodes and the ticked new connections;
    7. add connections:
       - each gets `newId()`;
       - its ends are resolved through the new ids;
       - a connection is skipped when an end is gone, or when it duplicates an edge already there.
  - The result is `readMap({ version: 1, id: map.id, name: map.name, ...folder, nodes, edges })` with only `nodes` and `edges` kept, so it is always a valid map.
  - It never changes `map`.

- [ ] **Step 1: Write the failing tests.** Building on the Task 5 fixture, they check that:
  - applying every row of the full answer gives the expected words and connections, and `readMap` accepts it;
  - the input map is unchanged;
  - an unticked new word drops its connections;
  - a ticked `check` change applies;
  - layout moves land on the canvas;
  - a new word without a position doesn't overlap any word;
  - new word ids are `<exportId>-<aiId>`;
  - applying, then running `reviewWordMap` on the result with the same answer and saved copy, gives `[]` (pasting again without undo offers nothing);
  - running `reviewWordMap` on the original map again gives the same rows as the first time (pasting again after Undo).

- [ ] **Step 2: Run and see them fail**

- [ ] **Step 3: Implement `applyWordMapChanges`**

- [ ] **Step 4: Run the review tests**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-review.test.js`
Expected: PASS.

- [ ] **Step 5: Commit:** `Apply ticked word map changes as a valid map`

---

### Task 7: The Edit with AI window

**Files:**
- Create: `public/language/ai-word-map-dialog.js`
- Create: `public/language/ai-word-map-dialog.test.js`
- Modify: `public/language.css`. Add rules for:
  - the jobs list;
  - the grow line, whose category and limit pickers wrap under the label on phones;
  - the "Anything else?" field.

**Interfaces:**
- Consumes:
  - the frame from Task 1;
  - everything from Tasks 2, 3, 5 and 6.
- Produces `openAiWordMapDialog(app) → HTMLDialogElement`. The id is `aiWordMapDialog` and the prefix is `ai-word-map`.
  - `app` is `{ studyLanguage, vocabulary(), map(), apply(next), store, progressKey, saveFile(text, fileName) | null, copyText(text) → Promise<boolean> }`.
  - `map()` returns a deep copy, `{ id, name, nodes, edges }`, of the open map.
  - `apply(next)` returns `true` when the open map took `{ nodes, edges }` as one undo step.

**Behaviour:**
- **Opening.** Step 1 is open.
  - Jobs, category and limit come from `last[map.id]`.
  - On a first open, the defaults are:
    - `grow` and `fix` ticked;
    - the first category from `mapCategories`;
    - 20 new words.
  - With no categories, Grow is unticked and disabled, with the line `Your vocabulary has no categories to grow from.`
  - Step 2 opens when this map has an open part.
- **Step 1.**
  - Changing anything saves `last[map.id]`, clears the answer and redraws step 2.
  - The parts line shows only when Grow is ticked.
  - With no job ticked, step 2 shows only `Tick at least one thing for the AI to do.`
  - "Anything else?" is a text input with `maxlength="500"`, and its value goes into `scope.request`.
  - `More options` holds `Start from the beginning`. The button is enabled when this map has any scopes or exports. After confirming, it runs `restartMap` and redraws.
- **Step 2.**
  - **Growing.** `planParts(mapMaterial(…), scope, { size: MAP_PART_SIZE, mode: 'all', hasHints: () => false })`.
    - Each hand-over runs `openPart` and `recordMapExport` for the current part, and its material is that part's lines still in the material.
    - `Skip to the next part` runs `setPartStatus(…, 'skipped')`.
    - When every part is done, the step shows the done line. When `again` is not empty, it also shows the retry button, which runs `startRound`.
  - **Not growing.** There are no parts and no Skip, and every hand-over exports the whole map with `part: 0`.
  - Download and copy work as in the hints window. The copied text is the message, a blank line, then the file text.
- **Step 3 (`onCheck`).**
  - First run `readWordMapAnswer`, then `findMapExport`, then `otherMapMessage`.
  - From a found export, take its `jobs`, `maxNewWords` and `category`. The material is `materialItems(part.keys)`: the lines that were sent, whether or not the map has them now.
  - With no found export, take the answer's `scope.jobs` (only known jobs, or all four when none are left), `scope.maxNewWords` (a number, or 20) and `scope.category`. The material is then `materialItems(vocabulary[category])` when the vocabulary has that category, or none.
  - Then run `reviewWordMap` against `app.map()`.
  - With no rows, show `The AI didn't change anything in this map.` For a found part, also mark it `saved`, clear the answer and open step 2.
  - When every row is `unusable`, show `None of the AI's answer could be used. Give the AI the file again.`
  - Otherwise draw the groups and open step 4.
- **Step 4.**
  - `reviewGroups` uses `onTick: entry => { settleTicks(rows, entry); updateApply() }`.
  - Each row shows its word or its connection's ends, what changes, and its reason. The wording of "what changes" is the builder's call, inside the words-on-screen rule.
  - `Apply <n changes>` counts the ticked rows outside `unusable`, and is disabled at 0.
  - **Pressing Apply:**
    - It runs `next = applyWordMapChanges(app.map(), rows, { exportId })`.
    - When `app.apply(next)` returns `false`, the status reads `Could not apply the changes. Close this window, finish what you are doing in the map, and try again.`, and nothing else changes.
    - On success:
      - a found part is marked `saved` with `retry: []`;
      - the window writes its progress;
      - it shows the applied status, clears the answer, redraws, and opens step 2.
    - The part's saved copies stay (Task 2's `recordMapExport` keeps them).
- **Progress line** as in Global Constraints.

- [ ] **Step 1: Write the failing tests** in `ai-word-map-dialog.test.js`. Use a `makeApp` like `ai-hints-dialog.test.js`, with a store backed by a `Map` and `apply` as a `jest.fn` that returns `true`. They check that:
  - step 1 shows the four jobs with Grow and Fix ticked, the Food category, 20 new words, and the parts line for 160 lines (`… in 2 parts of up to 150.`);
  - unticking every job hides the step 2 buttons and shows the tick-one line;
  - Download saves a file named `Cooking - word map edit 1 of 2.json` whose `material` holds 150 lines, and downloading again gives the same lines;
  - Skip moves to part 2;
  - with Grow unticked, the file has no `material`, the name has no part, and there is no Skip;
  - pasting the downloaded file is refused with the own-file copy;
  - an answer for another map is refused with its name;
  - a good answer opens step 4 with the groups in order and `Apply 4 changes`;
  - unticking a new word unticks its connection and makes it `Apply 2 changes`;
  - Apply:
    - calls `app.apply` with a map that has the new word;
    - shows the applied status;
    - marks part 1 done;
    - shows part 2 in step 2;
  - pasting the same answer again, with `app.map()` now returning the applied map, says `The AI didn't change anything in this map.`;
  - `app.apply` returning `false` keeps step 4 and shows the could-not-apply status;
  - with `saveFile: null`, the copy button reads `Copy for AI`, a blocked clipboard shows the copy box, and the copied text starts with the message;
  - Start from the beginning, after confirming, goes back to part 1;
  - no visible text in any step contains `cue`, `scope`, `snapshot`, `clash` or `JSON` (the wording test).

- [ ] **Step 2: Run and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-dialog.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement `ai-word-map-dialog.js` and the CSS**

- [ ] **Step 4: Run the window, frame and hints tests**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-word-map-dialog.test.js public/language/ai-steps.test.js public/language/ai-hints-dialog.test.js`
Expected: PASS.

- [ ] **Step 5: Commit:** `Edit with AI window for word maps`

---

### Task 8: Open it from Word maps

**Files:**
- Modify: `public/language/word-maps.js`
  - Add the `onEditWithAi` option.
  - Add the button after `Ask AI to create a word map`.
- Modify: `public/language/word-maps-entry.js`. Pass `onEditWithAi: host => window.openAiWordMapEdit?.(host)`.
- Modify: `public/language/language.js`. Add `openAiWordMapEdit(host)` and `window.openAiWordMapEdit`.
- Modify: `public/language/word-maps.test.mjs`.

**Interfaces:**
- **`word-maps.js`.** It gets `openWordMaps({ …, onEditWithAi })`. When `onEditWithAi` is given, the toolbar gets `button('Edit with AI', editWithAi)`. It is a plain `button`, not an `editBtn`, so it shows in Read and Edit mode and lands in More with the other secondary actions.
  - `editWithAi()` returns at once while saving.
    - In Edit mode, it first runs `applyPendingEdits()`, and stops when that returns `false`.
    - Then it calls `onEditWithAi({ map, apply })`.
  - `map()` returns `JSON.parse(JSON.stringify({ id: map.id, name: map.name, nodes: map.nodes, edges: map.edges }))`.
  - `apply(next)`:
    - It returns `false` while saving or syncing.
    - In Read mode, it switches with `setMode('edit')`, and returns `false` if that fails.
    - It then runs `commit(() => { map.nodes = next.nodes; map.edges = next.edges })` and returns `true`.
- **`language.js`.**
  - Import `openAiWordMapDialog`.
  - `openAiWordMapEdit(host)` returns `openAiWordMapDialog({ … })` with these fields:
    - `studyLanguage: _dsLangFromLocation()`;
    - `vocabulary: _ownVocabulary`;
    - `map: host.map` and `apply: host.apply`;
    - `store: _userData`;
    - `progressKey: _scopedKey('cupitor:aiWordMap:progress:' + _dsLangFromLocation())`;
    - `saveFile: _inCupitorApp() ? null : (text, fileName) => export2txt(text, fileName, 'application/json')`;
    - `copyText: _copyForAi`.
  - `window.openAiWordMapEdit = openAiWordMapEdit`.

- [ ] **Step 1: Write the failing tests** in `word-maps.test.mjs`, following `Ask AI sits in the More menu next to New map…`:
  - `Edit with AI sits in More in both modes, only when the app offers it`.
  - `Edit with AI applies to a saved map in Read mode as one undo step, and saves nothing`:
    - Save a map with one word and reopen it, so it opens in Read mode.
    - Click `Edit with AI`, and capture the host.
    - Changing `host.map().nodes` doesn't change the map.
    - `host.apply({ nodes: [...two words], edges: [] })` returns `true`.
    - The Read/Edit switch is now on Edit, and the canvas has 2 words.
    - Storage still holds 1 word.
    - One Undo leaves 1 word on the canvas.
    - Save map stores 2 words after redo.

- [ ] **Step 2: Run and see them fail**

Run: `node --test public/language/word-maps.test.mjs`
Expected: the two new tests FAIL. The rest pass.

- [ ] **Step 3: Implement the three files**

- [ ] **Step 4: Run the tests and the syntax check**

Run:
- `node --test public/language/word-maps.test.mjs`
- `node --check public/language/language.js`

Expected: PASS.

- [ ] **Step 5: Commit:** `Open Edit with AI from Word maps`

---

### Task 9: The guide

**Files:**
- Modify: `public/language/skills/cupitor-language-content/SKILL.md`
- Modify: `public/language/ai-content-guide.test.js`

**Content:**
- **Quick reference.** Add a row after `Word map`:

  `| Editing an existing word map | One JSON block with only the words and connections to add, change or remove | **Word maps → More → Edit with AI**: download the file for the AI, then bring its answer back |`

- **Section 3, "Bring it into the app".** Replace the paragraph that starts `To let an AI change an existing map:` with:

  `To let an AI change a map you already have, use **Edit with AI** (below).`

- **New subsection `### Edit with AI`.** It goes after "Bring it into the app" and before "Checklist", and holds, in order:
  - The four steps for learners. These follow the "Ask AI to write hints" subsection, using the Global Constraints copy:
    - the job tick boxes, the category, and the new-word limit;
    - parts when growing;
    - Download or Copy, and Copy message;
    - the answer, then **Check the answer**;
    - the groups, then **Apply N changes**, then **Save map** and **Sync**;
    - Undo works as for any edit.
  - `For the AI:`, followed by `wordMapInstructions` rules 5 to 12 as a list, verbatim.
  - An answer example marked `<!-- validated: word-map-answer swedish -->`. It is for the Cooking example map, with:
    - one new word `"baka"` (`new1`), connected to `n1`;
    - a note change on `n2`;
    - removing `e4`.
  - The manual path last, beginning with `Or by hand:`. It is the paragraph removed above, unchanged.

- [ ] **Step 1: Write the failing guide tests:**

```js
test('the guide repeats the rules the word map file gives the AI, and names the button', () => {
  const rules = wordMapInstructions({ language: 'swedish', scope: {}, exportId: 'e1' })
  for (const rule of rules.slice(4)) expect(guide).toContain(rule)
  expect(guide).toContain('**Edit with AI**')
})

test('the word map answer example reads as a new word, a changed note and a removed connection', () => {
  const [{ text }] = examples('word-map-answer')
  const [{ text: mapText }] = examples('word-map')
  const map = readMap(mapText)
  const answer = readWordMapAnswer(text, { language: 'swedish' })
  const snapshot = new Map([...map.nodes.map(n => ['node:' + n.id, n]), ...map.edges.map(e => ['edge:' + e.id, e])])
  const rows = reviewWordMap({ answer, map, snapshot, exportId: answer.exportId, jobs: ['grow', 'fix'], maxNewWords: 20 })
  expect(rows.map(r => r.group)).toEqual(['newWords', 'changedWords', 'newLinks', 'removedLinks'])
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-content-guide.test.js`
Expected: the two new tests FAIL.

- [ ] **Step 3: Write the guide changes**

- [ ] **Step 4: Run the guide test**

Expected: PASS.

- [ ] **Step 5: Commit:** `Guide: editing a word map with Edit with AI`

---

### Task 10: Browser test, real data, the full run

**Files:**
- Create: `tests/browser/ai-word-map.cjs`
- Modify: `.github/workflows/deploy-site.yml` (at the cupitor repo root). Add `node tests/browser/ai-word-map.cjs` after each of its two `node tests/browser/ai-hints.cjs` lines.

**Browser test.** It runs at 1280 and 390 wide, set up like `tests/browser/ai-hints.cjs`: fixtures, an account, and a blocked clipboard. It fails on any page error.
1. Open Word maps with `window.openWordMaps()`. Use **More → JSON → Import as new map** to bring in a map, "Väder", with two words from the fixture Weather category, then **Save map**.
2. Switch to **Read**. Open **More → Edit with AI**.
3. Check that the heading is `Edit "Väder" with AI`, that Grow (category Weather) and Fix are ticked, and that the parts line is shown.
4. Press **Download for AI**. Check that the file's `material` holds no line already in the map.
5. Build a changes-only answer:
   - two words from `material`, each connected to an existing word;
   - one note change;
   - one move.

   Wrap it in prose and a code fence, paste it, and press **Check the answer**.
6. Check the groups: New words (2), Changed words (1), New connections (2), and Please check (1), which is the move, since Tidy isn't ticked.
7. Press **Apply 5 changes**. Check the status, that Word maps is now in **Edit**, and that it has 4 words.
8. Close the window and press **Undo** in Word maps. Check that it is back to 2 words.
9. Reopen **Edit with AI**, paste the same answer, and check the same groups.
10. Apply, close, and press **Save map**. Reload. Check that "Väder" has 4 words.
11. Check that the window fits the width at each step (`scrollWidth <= clientWidth + 1`).
12. Take screenshots `ai-word-map-<step>-<width>.png` for steps 1 to 4 and the applied map.

**Real-data probe.** Write a node script in the scratchpad that:
1. fetches these, outside the sandbox only if refused (allowed domain `trexsatya.github.io`):
   - `https://trexsatya.github.io/db/language/swedish/vocabulary.txt`;
   - `https://trexsatya.github.io/db/language/swedish/word-maps.json`, plus any part files it points to;
2. reads them with `parseVocabularyFile` and `parseWordMaps`;
3. takes the largest map and the largest category;
4. runs `mapMaterial`, then `planParts` at 150, then `exportWordMap` for part 1.

Expected: the part 1 file is under 200 KB. Record the map's word count, the category's line count, the material count, the parts and the file size in the ledger.

- [ ] **Step 1: Write the browser test and see it fail** (outside the sandbox).

Run: `node tests/browser/ai-word-map.cjs`
Expected: this FAILS only when an earlier task is missing.

- [ ] **Step 2: Fix what it finds,** each fix with a unit test that fails first.

- [ ] **Step 3: Run the real-data probe and record the numbers**

- [ ] **Step 4: Run the full suite, one command at a time:**
  - `npx jest --roots='<rootDir>/public' --runInBand --silent public/language public/github-utils.test.js`
  - `node --test public/language/user-data.test.mjs public/language/user-data-store.test.mjs`
  - `node --test public/language/word-map-search.test.mjs public/language/word-map-model.test.mjs public/language/word-maps.test.mjs public/language/word-maps-sync.test.mjs public/language/word-maps-store.test.mjs public/language/word-maps-github.test.mjs`
  - `node --test public/language/word-map-library.test.mjs public/language/data-source-loading.test.mjs`
  - `npm run build`
  - each of these: `node tests/browser/ai-word-map.cjs`, `ai-hints.cjs`, `ask-ai.cjs`, `ai-exchange.cjs`, `word-map-search.cjs` and `language-dialogs.cjs`

  Expected: all pass. The exception is the known local failures of `card-selection-search.test.mjs`, which come from the old top-level jsdom 15.2.1. That file is not in this list, and CI uses jsdom 26.1.0.

- [ ] **Step 5: Commit:** `Browser test for Edit with AI on word maps`
