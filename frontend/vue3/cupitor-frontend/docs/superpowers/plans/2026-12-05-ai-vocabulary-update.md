# Ask AI to update vocabulary: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A **New / Update** toggle in **Ask AI to write vocabulary**. **Update** hands one category's lines, in parts, to an AI with the lines elsewhere that repeat their forms. It checks the AI's changes-only answer (changes, moves, merges, splits) and saves the ticked ones like any vocabulary edit. A second choice in Update lets AI fix the hints in other languages of lines whose English hint changed.

**Architecture:** The four-step frame in `ai-steps.js` learns to build its steps inside any dialog. Pure modules hold the logic:

- `ai-vocabulary-parts.js`: the lines offered, related lines, short ids, the device record and the waiting list.
- `ai-vocabulary-exchange.js`: the file for the AI and reading its answer.
- `ai-vocabulary-review.js`: line rules, jobs, and the answer sorted into rows.
- `ai-vocabulary-apply.js`: ticked rows applied to the vocabulary with ids kept, plus the hint record for each saved line.
- `ai-vocabulary-hint-check.js`: the hint-check file, answer, rows and hint record.

`ai-vocabulary-update.js` draws the Update steps. `ask-ai.js` adds the toggle. `language.js` hands the steps the learner's own vocabulary, saving, the hint index and device storage.

**Tech Stack:** Vanilla ES modules, Jest 27 (jsdom), `node --test`, Playwright browser tests.

**Spec:** `docs/superpowers/specs/2026-12-05-ai-vocabulary-edit-design.md`

## Global Constraints

- **Before Task 1:**
  - Create branch `feat/ai-vocabulary-update` from `feat/ai-exchange`.
  - Commit the spec and this plan as its first commit: `Design and plan: Ask AI to update vocabulary`.
  - Do not push.
  - One pull request in the end, on top of `feat/ai-exchange`.
- **Source files.**
  - Code goes in `public/language/*.js`, `public/language.css` and `public/language.html`.
  - Never edit the generated trexsatya.github.io outputs.
- **Commits.**
  - Use the repo's own git identity, never `satya-digitalroute`.
  - Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Git runs outside the sandbox (`.git` is above the session folder).
- **Tests.**
  - Jest: `npx jest --roots='<rootDir>/public' --runInBand --silent <paths>`.
  - Node tests: `node --test <file>`.
  - Browser tests run outside the sandbox, with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/Users/satyendra.kumar/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
  - Never run two test runs or builds at once.
- **What must keep working unchanged.** These pass with no edits to their files after every task:
  - `ai-hints-dialog.test.js`, `ai-word-map-dialog.test.js`, `ask-ai.test.js`;
  - `tests/browser/ai-hints.cjs`, `tests/browser/ai-word-map.cjs`.
- **Words on screen.** No visible text in Update may contain these words:
  - cue, scope, snapshot or clash;
  - JSON in capitals.
- **Phones.** The breakpoint is `max-width: 699px`.
- **Values.**
  - `JOBS = ['spelling', 'forms', 'merge', 'split', 'move']`;
  - `PART_SIZES = [50, 100, 150]`, `DEFAULT_PART_SIZE = 100`;
  - `HINT_PART_SIZE = 50`;
  - `EXPORTS_PER_PART = 2`;
  - `SHORT_ID_LENGTH = 8`.
- **Device record.**
  - The key is `_scopedKey('cupitor:aiVocabulary:progress:' + language)`.
  - It is registered in `legacyUserDataKeys` with `validate: object`.
- **Plan decisions** (the spec leaves these open or real data forced them):
  - **Spaces next to `|` are tidied, not refused.** 171 of the learner's lines have them, for example `(dizzy)| yr |`. An answer line has them removed before it is checked, and a change that only removes them counts as **Fix spelling and English hints**. So the spec's Couldn't use reason "Leave out spaces next to |." is never shown.
  - **Lines go into the file exactly as they are**, `<*` marks included (472 lines have them). An answer line replaces the whole line, so stripping the marks would delete them.
  - **No cap on related lines.** The most in one part of 100 is 84, which makes a file of about 21 KB.
  - **A line needs at least one form.** A line with no form gets the Couldn't use reason `A line needs at least one form.`
  - **"Had hints" for the hint check** means the hints the line showed in that language before the edit: its own hints, or else the shared hints for its old English hint. The save loads every hint language's shared table first (`_prepareHintLanguage`).
  - **The hint check has no parts progress.** It hands out up to 50 ticked waiting lines at a time. Lines drop off the waiting list as they are checked, so the next download carries the next ones.
- **Copy fixed by the spec or this plan.** Use these strings verbatim. `<…>` marks a placeholder. Counts use the shared `plural` helper, for example `1 line` and `2 lines`.
  - **Toggle**: the buttons `New` and `Update`, in a group labelled `What to do`.
  - **Heading**: `Ask AI to write vocabulary` on New, `Ask AI to update vocabulary` on Update.
  - **Step titles**:
    - `What should the AI do?`
    - `Give it to your AI`, or `Give part <n> of <total> to your AI` for lines
    - `Bring back the AI's answer`
    - `Check and save`
  - **Step 1, the choice** (shown only while lines wait): `Update`, then the radios `Lines` and `Hints of <n lines> with a new English hint`.
  - **Step 1, lines**:
    - `Lines from`, followed by the category picker
    - The jobs: `Fix spelling and English hints`, `Add missing forms`, `Merge repeats`, `Split lines with two meanings`, `Move lines to a better category`
    - `The AI gets the <n lines> in <Category> in <p parts> of up to <size>.`
    - `Your vocabulary has no lines to update.`
    - `Tick at least one thing for the AI to do.`
    - `Anything else?`
    - `More options`, holding `Lines in each part` and `Start from the beginning`
    - The confirm: `Start <Category> from the beginning? Changes you saved stay.`
  - **Step 1, hints**:
    - `Lines from`, with the first option `All waiting lines`
    - Each line: the line, then `was (<old English hint>)`
    - `Languages`
    - `Tick at least one line.` and `Tick at least one language.`
    - `The AI gets <n lines> at a time, up to 50.`
  - **Step 2**:
    - `Download for AI`, `Copy instead` or `Copy for AI`, `Copy message`, `Skip to the next part` (lines only)
    - The done line: `Done: the AI has looked at all <n lines> in <Category>.`
    - The retry button: `Try that line again`, or `Try those <n> again`
    - The lines message: `Please improve my vocabulary in "<Category>" by following the instructions in the attached file. Reply with a file if you can.`
    - The hints message: `Please check the hints in my vocabulary by following the instructions in the attached file. Reply with a file if you can.`
    - When copying, `the attached file` becomes `the text below`.
    - The saved status: `Saved "<file name>". Attach it in your AI chat with the message above.`
    - `Copied. Paste it into your AI chat.` and `Your browser blocked copying. Select the text below and copy it.`
  - **Step 3**:
    - `Import file…`, `Check the answer`
    - `Paste the AI's answer or import its file first.`
    - `This is the answer for part <n>.`
  - **Answer refusals**:
    - `This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made.`
    - `This doesn't look like a vocabulary answer from the AI. Import the file it made, or paste its whole answer.`
    - `This answer is for your <Language> vocabulary, but you're learning <Language>.`
    - `This answer mixes two files. Paste the answer for one file at a time.`
    - `This is the answer for the hints check. Choose Hints in step 1 first.`
    - `This is the answer for vocabulary lines. Choose Lines in step 1 first.`
  - **After checking**:
    - `The AI didn't change anything in these lines.`
    - `None of the AI's answer could be used. Give the AI the file again.`
  - **Step 4 groups, lines**: `Changed lines`, `Moved lines`, `Merged lines`, `Split lines`, `Please check`, `Couldn't use`.
  - **Step 4 groups, hints**: `Changed hints`, `Hints that still fit`, `Please check`, `Couldn't use`.
  - **Row notes**:
    - `Its hints in <languages> will need checking.`
    - `Its own hints in <languages> go with it.` (a line merged away)
    - `<languages>` is `French`, `French and Hindi`, `French, Hindi and Thai`, or `French, Hindi and 7 more languages` past three.
  - **Save**:
    - `Save <n changes>` and `Save <n hints>`
    - `Saved <n changes> on this device. Press Sync vocabulary to send them to GitHub.`
    - Added when some lines got a new English hint: ` <n lines> got a new English hint, so their hints in other languages need checking.`, plus the button `Check their hints with AI`
    - `Checked hints for <n lines> on this device. Press Sync vocabulary to send them to GitHub.`
  - **Please check reasons**:
    - `This merges lines from different categories.`
    - `You changed this line after downloading the file.`
    - `This answer came from another device or an older file, so the app can't tell whether you changed this since.`
    - `You didn't ask for this.`
    - `This line is in <Category>.` and `This line is in another part of <Category>.`
    - `This makes a new category, <name>.`
  - **Couldn't use reasons**:
    - `A line needs an English hint in brackets first.`
    - `A line can't start with #.`
    - `Brackets must be balanced in each part of the line.`
    - `A line can't contain =.`
    - `A line needs at least one form.`
    - `Each form needs at least two letters.`
    - `This isn't a change to a line.`
    - `This line isn't in the file you gave the AI.`
    - `You removed this line after downloading the file.`
    - `A line can't be merged into itself.`
    - `This line is merged into another one.`
    - `To remove a line, merge it into the line that stays.`
    - `A category must be a name.`
    - Hints: `This language wasn't in the file you gave the AI.` and `Give at least one hint.`
  - **Progress line**: `<Category> · <s> of <p parts> saved` for lines; `Hints · <n lines> waiting` for hints.

## Review Focus

1. **Lines with spaces next to `|`.** 171 real lines look like `(dizzy)| yr |`. When the AI repeats one with a form added, the change is offered, with the spaces gone. The test goes in Task 4.
2. **Ids in another form.** An answer may write the full id (`"entry-3f9a01c2…"`), the short id, or a number. All three find the line. The test goes in Task 2.
3. **An answer that repeats the whole part.** The AI may list every line unchanged. That gives no rows, and the window says `The AI didn't change anything in these lines.` The tests go in Tasks 4 and 7.
4. **The same line twice in a category.** 308 real lines appear more than once. A change or merge must touch the line with that id, not the first copy of the text. The test goes in Task 5.
5. **`<*` marks.** A line with `för<*se` goes into the file as it is. A change that only drops a mark counts as a spelling change, not as no change. The tests go in Tasks 3 and 4.

---

### Task 1: Steps inside any dialog

**Files:**
- Modify: `public/language/ai-steps.js`
- Modify: `public/language/ai-steps.test.js`

**Interfaces:**
- Produces:
  - `stepSections({ dialog, prefix, titles }) → { nodes, steps, openStep(n), status, setStatus(text), progressLine, setBusy(value), isBusy() }`
    - `nodes` is `[...step sections, status, progressLine]`. The caller appends them where it wants.
    - `setBusy` disables every `button, select, input` in `dialog`, and restores them as `stepsWindow` does today.
    - It adds the Escape guard to `dialog`: `cancel` is prevented while busy.
  - `stepsWindow({ id, prefix, heading, titles })` keeps its result and behaviour. It now builds the dialog and header, then calls `stepSections` and appends `nodes`.

- [ ] **Step 1: Write the failing test** in `ai-steps.test.js`:

```js
test('steps can live inside another dialog, which then ignores Escape while busy', () => {
  const dialog = document.createElement('dialog')
  const toggle = document.createElement('button')
  dialog.append(toggle)
  const s = stepSections({ dialog, prefix: 'q', titles: ['A', 'B', 'C', 'D'] })
  const box = document.createElement('div')
  box.append(...s.nodes)
  dialog.append(box)
  s.openStep(3)
  expect(s.steps.map(step => step.body.hidden)).toEqual([true, true, false, true])
  s.setBusy(true)
  expect(toggle.disabled).toBe(true)
  const cancel = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true)
  s.setBusy(false)
  expect(toggle.disabled).toBe(false)
})
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-steps.test.js`
Expected: FAIL. `stepSections` is not a function.

- [ ] **Step 3: Write `stepSections`** by moving the step, status, progress and busy code out of `stepsWindow`. Point `stepsWindow` at it.

- [ ] **Step 4: Run the frame and both windows' tests**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-steps.test.js public/language/ai-hints-dialog.test.js public/language/ai-word-map-dialog.test.js`
Expected: PASS, with the two dialog test files unchanged.

- [ ] **Step 5: Commit:** `Let the AI steps live inside another dialog`

---

### Task 2: Lines, related lines, short ids and the device record

**Files:**
- Create: `public/language/ai-vocabulary-parts.js`
- Create: `public/language/ai-vocabulary-parts.test.js`
- Modify: `public/language/user-data.js` (one line after the `aiWordMap` line)
- Modify: `public/language/user-data.test.mjs`

**Interfaces:**
- Consumes:
  - `SKIPPED_CATEGORIES` from `ai-hints-parts.js`;
  - `readableForm` from `ai-word-map-parts.js`;
  - `vocabularyLineParts` from `vocabulary-hints.js`;
  - `vocabularyEntries` from `vocabulary-entries.js`.
- Produces (all exported from `ai-vocabulary-parts.js`):
  - The constants `JOBS`, `PART_SIZES`, `DEFAULT_PART_SIZE`, `HINT_PART_SIZE`, `EXPORTS_PER_PART`, `SHORT_ID_LENGTH`, with the values in Global Constraints.
  - `offeredLines(vocabulary, category) → [{ key, id, category, line }]`
    - It returns the category's lines that have an English hint (not a `--` separator) and at least one form, and have an entry id.
    - `key` equals `id`, so `planParts` can use them.
    - It returns `[]` for a skipped category.
  - `updateCategories(vocabulary) → string[]`: the categories where `offeredLines` is not empty, in vocabulary order.
  - `relatedLines(vocabulary, part) → [{ id, category, line }]`
    - It returns every offered line outside `part`, in any category, that shares a form with a line in `part`. Forms are compared with `readableForm(form).toLowerCase()`.
    - It keeps vocabulary order, has each line once, and has no cap.
  - `shortIds(ids) → Map<id, short>`
    - The short id is the id without `entry-`, cut to `SHORT_ID_LENGTH` characters, or longer until no other id in `ids` starts the same way.
    - An id without the `entry-` start keeps its whole text.
  - `resolveId(written, ids) → id | null`
    - `written` may be the full id, a short id, or a number (compared as text).
    - It returns the one id that equals it or starts with `entry-<written>`. With no match, or more than one, it returns `null`.
  - `progressScope(kind, category) → string`, which is `JSON.stringify([kind, category || ''])`. `kind` is `'lines'` or `'hints'`.
  - `readUpdateProgress(store, key) → { version: 1, scopes, exports, last, waiting }`
    - It returns an empty record for anything unreadable.
    - It drops `last` fields that fail validation: `mode` must be `'new'` or `'update'`, `kind` must be `'lines'` or `'hints'`, `category` must be a string, `jobs` must be a non-empty subset of `JOBS`, and `size` must be in `PART_SIZES`.
    - It keeps only `waiting` items shaped `{ id, category, before, line, hints: object }`.
  - `writeUpdateProgress(store, key, data)`
  - `recordUpdateExport(data, entry) → data`
    - `entry` is `{ exportId, kind, category, part, jobs, languages, items }`.
    - It keeps the newest `EXPORTS_PER_PART` per `[kind, category, part]`.
  - `findUpdateExport(data, exportId) → { entry, snapshot: Map<short, item>, scopeKey, part } | null`. `part` is the progress part for lines, or `null`.
  - `restartCategory(data, category) → data`: the category's line parts and line exports go; `last` and `waiting` stay.
  - `addWaiting(data, items) → data`: an item with the same `id` is replaced.
  - `pruneWaiting(data, stillWaits) → data`: it keeps the items where `stillWaits(item)` is true.

- [ ] **Step 1: Write the failing tests** in `ai-vocabulary-parts.test.js`. The vocabulary fixture gives ids with `setVocabularyEntryId`.

```js
test('offered lines leave out separators, lines without a hint or form, and skipped categories', () => {
  const v = vocab({ Sleep: ['(--night--)', '()|redig|', '(wake up)|vakna|', '(nap)|'], Expansions: ['(x)|y|'] })
  expect(offeredLines(v, 'Sleep').map(l => l.line)).toEqual(['(wake up)|vakna|'])
  expect(offeredLines(v, 'Expansions')).toEqual([])
  expect(updateCategories(v)).toEqual(['Sleep'])
})

test('related lines repeat a form, ignoring case, bracket hints and <* marks, from any category or another part', () => {
  const v = vocab({ Sleep: ['(wake up)|vakna|', '(sleep)|sova|', '(doze)|Slumra|'], Life: ['(wake)|Vakna|morna( sig)|', '(nap)|slumra|'] })
  const part = offeredLines(v, 'Sleep').slice(0, 2)
  expect(relatedLines(v, part).map(l => l.line)).toEqual(['(wake)|Vakna|morna( sig)|'])
  expect(relatedLines(v, offeredLines(v, 'Sleep')).map(l => l.line)).toEqual(['(wake)|Vakna|morna( sig)|', '(nap)|slumra|'])
})

test('short ids are 8 characters, longer only when two ids start the same way', () => {
  const ids = ['entry-3f9a01c2aa', 'entry-3f9a01c2bb', 'entry-0c5d9e3a11', 'legacy-1']
  expect([...shortIds(ids).values()]).toEqual(['3f9a01c2a', '3f9a01c2b', '0c5d9e3a', 'legacy-1'])
})

test('an answer may name a line by its full id, its short id or a number', () => {
  const ids = ['entry-3f9a01c2aa', 'entry-12345678ff']
  expect(resolveId('entry-3f9a01c2aa', ids)).toBe('entry-3f9a01c2aa')
  expect(resolveId('12345678', ids)).toBe('entry-12345678ff')
  expect(resolveId(12345678, ids)).toBe('entry-12345678ff')
  expect(resolveId('3f9a', ['entry-3f9a01c2aa', 'entry-3f9a99'])).toBeNull()
  expect(resolveId('nothere', ids)).toBeNull()
})

test('the record keeps two downloads per part, restarts one category, and keeps the waiting list', () => { /* record 3 exports for ['lines','Sleep',1]: 2 stay; restartCategory('Sleep') keeps Life's parts, last and waiting */ })

test('an unreadable or wrongly shaped record reads as empty, and bad last choices are dropped', () => { /* '[]', '{"version":2}', last.jobs ['fly'], waiting item without hints */ })

test('waiting lines are replaced by id and pruned by the check', () => { /* addWaiting twice with the same id → one item; pruneWaiting(data, item => item.id !== 'a') */ })
```

  In `user-data.test.mjs`, add `Ask AI to update vocabulary progress is a known device record, so a backup holding it can be restored`, modelled on the word map test, with the key `cupitor:aiVocabulary:progress:swedish@alice`.

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-parts.test.js` and `node --test public/language/user-data.test.mjs`
Expected: FAIL. The module is not found, and the key is not listed.

- [ ] **Step 3: Write `ai-vocabulary-parts.js`** and register `{ key: key(\`cupitor:aiVocabulary:progress:${language}\`), validate: object }` in `user-data.js`.

- [ ] **Step 4: Run them and see them pass** (same commands). Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: lines, related lines, ids and progress`

---

### Task 3: The file for the AI, and its answer

**Files:**
- Create: `public/language/ai-vocabulary-exchange.js`
- Create: `public/language/ai-vocabulary-exchange.test.js`

**Interfaces:**
- Consumes: `ExchangeError`, `exchangeFileText`, `findJsonObjects`, `newExportId` and `safeFileName` from `ai-exchange.js`.
- Produces:
  - `vocabularyUpdateInstructions({ language, scope, exportId }) → string[]`, these lines in order, where `HEADER` is `JSON.stringify({ cupitor: 'vocabulary', version: 1, language, scope, exportId })`:
    1. `This is part of a learner's vocabulary from the Cupitor language app. Improve it as "scope" asks, following these rules.`
    2. `"scope.jobs" says what the learner asked for: "spelling" fixes the spelling of forms and English hints, "forms" adds missing forms, "merge" merges lines that repeat each other, "split" splits a line that holds two meanings, and "move" moves a line to a better category. Change nothing else, unless "scope.request" asks for it.`
    3. `` `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ${HEADER.slice(0, -1)},"changes":[…]}` ``
    4. `List only changes. Lines you leave out stay as they are.`
    5. `"lines" are the lines to work on. "related" are lines elsewhere that repeat one of their forms: use them only in merges.`
    6. `Each line is "(English hint)|form|form|" as section 1 of the Cupitor guide says: no spaces next to |, no =, never a # at the start, balanced brackets, and at least two letters in each form.`
    7. `Some forms contain "<*", for example "för<*se". Keep it exactly where it is.`
    8. `A changed line: {"id":"…","line":"…"}, with the whole new line.`
    9. `A moved line: {"id":"…","category":"…"}, with "line" too if it also changes. "category" is one of "categories".`
    10. `A merge: {"id":"…","mergeInto":"…"} removes the first line and keeps the second. If the kept line gains forms, list it as a changed line too.`
    11. `A split: list the line as a changed line holding its first meaning, and add each other meaning as {"splitFrom":"…","line":"…"}, with "category" if it belongs elsewhere.`
    12. `Never remove a line except by merging it, and never add new words.`
  - `vocabularyUpdateMessage({ category, copied }) → string` (copy in Global Constraints).
  - `exportVocabularyUpdate({ language, category, jobs, request, part, parts, lines, related, categories, shortIdOf }) → { exportId, fileName, text, items }`
    - The envelope is `{ cupitor: 'vocabulary', version: 1, language, scope, exportId, categories, lines, related }`.
    - `scope` is `{ category, jobs, part, parts }`, plus `request` when it isn't empty.
    - Each line and related line is `{ id: shortIdOf(id), category, line }`, with the line exactly as it is.
    - `items` is `[[short, { id, category, line, related: boolean }]]`.
    - The file name is `safeFileName(\`${category} - vocabulary edit ${part} of ${parts}\`) + '.json'`.
  - `readVocabularyAnswer(text, { language }) → { kind: 'lines' | 'hints', exportId, scope, changes, checks }`
    - It reads blocks whose `cupitor` is `'vocabulary'` or `'vocabulary-hint-check'` and whose `version` is 1.
    - Blocks with `instructions` are the learner's own file.
    - It uses the refusals in Global Constraints.
    - `changes` is the `changes` array for lines. `checks` is the `checks` array for hints (Task 6).

- [ ] **Step 1: Write the failing tests:**

```js
test('the file carries every line with its category, the related lines and the category list', () => {
  const file = exportVocabularyUpdate({ language: 'swedish', category: 'Sleep', jobs: ['forms'], request: '  ', part: 1, parts: 3,
    lines: [{ id: 'entry-aaaaaaaa11', category: 'Sleep', line: '(provide)|för<*se|' }], related: [{ id: 'entry-bbbbbbbb22', category: 'Life', line: '(wake)|vakna|' }],
    categories: ['Sleep', 'Life'], shortIdOf: id => id.slice(6, 14) })
  const block = JSON.parse(file.text)
  expect(block.scope).toEqual({ category: 'Sleep', jobs: ['forms'], part: 1, parts: 3 })
  expect(block.lines).toEqual([{ id: 'aaaaaaaa', category: 'Sleep', line: '(provide)|för<*se|' }])
  expect(block.related[0].category).toBe('Life')
  expect(block.categories).toEqual(['Sleep', 'Life'])
  expect(file.items[1]).toEqual(['bbbbbbbb', { id: 'entry-bbbbbbbb22', category: 'Life', line: '(wake)|vakna|', related: true }])
  expect(file.fileName).toBe('Sleep - vocabulary edit 1 of 3.json')
})

test('the file pasted back is refused, and so is an answer in another language or mixing two files', () => { /* each refusal string */ })

test('an answer is read from prose and code fences, and says whether it is for lines or hints', () => { /* kind 'lines' with changes; kind 'hints' with checks */ })

test('the rules the AI gets are the twelve in the plan', () => {
  const rules = vocabularyUpdateInstructions({ language: 'swedish', scope: {}, exportId: 'e1' })
  expect(rules).toHaveLength(12)
  expect(rules[6]).toBe('Some forms contain "<*", for example "för<*se". Keep it exactly where it is.')
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-exchange.test.js`
Expected: FAIL. The module is not found.

- [ ] **Step 3: Write `ai-vocabulary-exchange.js`.** Follow `ai-word-map-exchange.js`.

- [ ] **Step 4: Run them and see them pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: the file for the AI and its answer`

---

### Task 4: Sort the answer into rows

**Files:**
- Create: `public/language/ai-vocabulary-review.js`
- Create: `public/language/ai-vocabulary-review.test.js`

**Interfaces:**
- Consumes:
  - `isProperlyBracketed` from `vocab-merge.js`;
  - `vocabularyLineParts` and `normalizeHint` from `vocabulary-hints.js`;
  - `resolveId` from Task 2.
- Produces:
  - `tidyLine(line) → string`: trimmed, with spaces next to `|` removed.
  - `lineProblem(line) → string`. It gives the first matching Couldn't use reason, checked in this order: `#` at the start, no English hint, brackets, `=`, no form, a form under two characters. It gives `''` for a good line.
  - `englishHintChanged(before, after) → boolean`: compares the hints, normalised with `normalizeHint(hint, 'en')` and sorted.
  - `changeJobs(before, after) → string[]`
    - Forms are compared as trimmed text, so dropping a `<*` mark changes a form.
    - `'spelling'` when a form is removed or changed, the English hint changed, or only spacing or order differs.
    - `'forms'` when more forms are added than removed.
    - Both when both apply.
  - `reviewVocabularyUpdate({ answer, current, snapshot, ids, category, jobs, categories, notes }) → rows`
    - `current` is `Map<id, { category, line }>` of the learner's own lines now.
    - `snapshot` is the saved copy (`Map<short, item>`) or `null`. Without it, ids resolve with `resolveId(written, ids)`, and a line counts as related when its category isn't `category`.
    - `notes(id, kind)` returns the row note. `kind` is `'checking'` (English hint changed) or `'goes'` (merged away). It may return `''`.
    - Each row is one of these:
      - `{ kind: 'change', id, category, before, after }`
      - `{ kind: 'move', id, from, to, before, after }`
      - `{ kind: 'merge', keep: { id, category, before, after }, gone: [{ id, category, line }] }`
      - `{ kind: 'split', source: { id, category, before, after }, added: [{ category, line }] }`
      - `{ kind: 'unusable', text, reason }`
    - Each row also has `group`, `ticked`, and `reason` or `note` when one applies.
    - **Groups:** `changed`, `moved`, `merged` and `split` start ticked; `check` starts unticked; `unusable` can't be ticked.
    - **The rules:**
      - Each line is in at most one row. A merged-away line's other changes become `This line is merged into another one.`
      - A merge into a line that is itself merged away becomes `This line is merged into another one.`
      - `{ id, remove: true }` becomes `To remove a line, merge it into the line that stays.`
      - A `category` that isn't a string becomes `A category must be a name.`
      - A change that equals the line after `tidyLine` is no row.
      - Check reasons, in this order: no saved copy; a change since the download (the text or category differs from the saved copy); a merge across categories; a job not ticked (`changeJobs`, `merge`, `split`, `move`); a related line outside a merge; a new category.
  - `GROUP_ORDER = ['changed', 'moved', 'merged', 'split', 'check', 'unusable']`

- [ ] **Step 1: Write the failing tests.** A helper builds `current`, `snapshot` and `ids` from a list of `{ id, category, line, related }`.

```js
test('a line with spaces next to | gains a form and the spaces go', () => {
  const rows = review({ changes: [{ id: 'aaaaaaaa', line: '(dizzy)| yr | yra|' }] }, [line('a', 'Body', '(dizzy)| yr |')], { jobs: ['forms', 'spelling'] })
  expect(rows).toMatchObject([{ kind: 'change', group: 'changed', after: '(dizzy)|yr|yra|' }])
})

test('jobs follow what changed: added forms, a fixed form, a new English hint, a dropped <* mark', () => {
  expect(changeJobs('(wake)|vakna|', '(wake)|vakna|vaknar|')).toEqual(['forms'])
  expect(changeJobs('(wake)|vakan|', '(wake)|vakna|')).toEqual(['spelling'])
  expect(changeJobs('(wake)|vakan|', '(wake)|vakna|vaknar|')).toEqual(['spelling', 'forms'])
  expect(changeJobs('(wake)|vakna|', '(wake up)|vakna|')).toEqual(['spelling'])
  expect(changeJobs('(provide)|för<*se|', '(provide)|förse|')).toEqual(['spelling'])
})

test('a change no ticked job covers is offered unticked', () => { /* forms added with jobs ['merge'] → group 'check', reason "You didn't ask for this." */ })

test('an answer that repeats every line unchanged gives no rows', () => { /* every line echoed → [] */ })

test('a merge inside a category is one ticked row; across categories it waits for a tick', () => {
  const rows = review({ changes: [{ id: 'bbbbbbbb', mergeInto: 'aaaaaaaa' }, { id: 'cccccccc', mergeInto: 'aaaaaaaa' }, { id: 'aaaaaaaa', line: '(wake)|vakna|vaknar|' }] },
    [line('a', 'Sleep', '(wake)|vakna|'), line('b', 'Sleep', '(wake)|vaknar|'), line('c', 'Life', '(wake)|vakna|', true)], { jobs: ['merge'] })
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'merge', group: 'check', reason: 'This merges lines from different categories.', keep: { after: '(wake)|vakna|vaknar|' } })
  expect(rows[0].gone.map(g => g.id)).toEqual(['entry-bbbbbbbb', 'entry-cccccccc'])
})

test('a split is one row with its new lines, and a split into a new category waits for a tick', () => { /* splitFrom with category 'Sleepy' → check, 'This makes a new category, Sleepy.' */ })

test('a move needs the move job, and a related line may only be merged', () => { /* related change → 'This line is in Life.'; same-category related → 'This line is in another part of Sleep.' */ })

test('changes since the download, and answers without a saved copy, wait for a tick', () => { /* current text differs → 'You changed this line after downloading the file.'; snapshot null → other-device reason on every row */ })

test('each Couldn't use reason', () => { /* one change per reason in Global Constraints, including a removed line, merging into itself, and chained merges */ })

test('row notes come from the page for new English hints and merged-away lines', () => { /* notes = (id, kind) => kind; change with new hint → note 'checking'; gone line → note on the merge row includes 'goes' */ })
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-review.test.js`
Expected: FAIL. The module is not found.

- [ ] **Step 3: Write `ai-vocabulary-review.js`.**

- [ ] **Step 4: Run them and see them pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: sort the AI's answer into rows`

---

### Task 5: Apply ticked rows, keeping ids and hints

**Files:**
- Create: `public/language/ai-vocabulary-apply.js`
- Create: `public/language/ai-vocabulary-apply.test.js`

**Interfaces:**
- Consumes:
  - `spliceVocabularyEntries`, `setVocabularyEntryId`, `copyVocabularyEntryIds` and `vocabularyEntries` from `vocabulary-entries.js`;
  - `reviseVocabularyGroup` from `vocabulary-hints.js`;
  - `englishHintChanged` from Task 4.
- Produces:
  - `applyVocabularyUpdate(own, rows) → { vocab, touched, saved, added, removed }`
    - `own` is never changed. `vocab` is a copy with ids.
    - It applies the rows that are ticked and not `unusable`, finding each line by id at the moment it is changed.
    - **change:** a one-to-one splice, so the id stays.
    - **move:** the line is removed, then added at the end of `to` (created if missing). Its id is put back with `setVocabularyEntryId`.
    - **merge:** the kept line changes, keeping its id; the `gone` lines are removed.
    - **split:** the source changes, keeping its id. Added lines in the source's category go right after it; others go at the end of their category (created if missing). They get new ids.
    - `touched` is the categories that changed.
    - `saved` is `[{ id, category, before, after, hintChanged }]` for every surviving line whose text or category changed. `before` is the old line.
    - `added` counts changed, moved and new lines. `removed` counts lines merged away.
  - `keptHintRecord(group, { entryId, category, before, after }) → group`
    - It returns `reviseVocabularyGroup({ ...group, entryId }, before, { category, line: after })`.
    - When `englishHintChanged(before, after)` is false, the review state is set back to the group's own: `reviewRequired` and `reviewedHints` are copied when the group had them, or deleted.
    - When it is true, the line waits: `reviewRequired: true`, `reviewedHints: []`.

- [ ] **Step 1: Write the failing tests:**

```js
test('a changed line keeps its id, and the copy given in is untouched', () => { /* own unchanged after; vocab has new text with the same id */ })

test('a moved line keeps its id at the end of its new category, which is created when new', () => { /* move to 'Sleepy' → vocab.Sleepy = [line], same id */ })

test('a merge keeps the kept line's id and removes the others; the same text twice is told apart by id', () => {
  // Sleep holds '(wake)|vakna|' twice (ids a and b) and '(wake)|vaknar|' (id c). Merge a into c.
  const { vocab, removed } = applyVocabularyUpdate(own, [mergeRow({ keep: 'c', gone: ['a'] })])
  expect(entries(vocab).map(e => [e.line, e.id])).toEqual([['(wake)|vakna|', 'b'], ['(wake)|vaknar|', 'c']])
  expect(removed).toBe(1)
})

test('a split keeps the source id and puts new lines after it, or at the end of another category', () => { /* new ids differ from every old id */ })

test('only ticked, usable rows are applied, and touched lists the changed categories', () => { /* unticked check row ignored */ })

test('a line with the same English hint keeps its hints in other languages; a new English hint makes it wait', () => {
  const group = { language: 'sv', category: 'Sleep', line: '(wake up)|vakna|', forms: [], hintOverrides: { hi: ['जागना'] } }
  const kept = keptHintRecord(group, { entryId: ID, category: 'Sleep', before: '(wake up)|vakna|', after: '(wake up)|vakna|vaknar|' })
  const vocab = withIds({ Sleep: ['(wake up)|vakna|vaknar|'] })
  const rows = createVocabularyMatcher(vocab).rows
  expect(createVocabularyHintIndex(rows, 'sv', { groups: { g: kept }, meanings: {} }, 'hi').hintsFor(rows[0].line, rows[0].index)).toEqual(['जागना'])
  const reworded = keptHintRecord(group, { entryId: ID, category: 'Sleep', before: '(wake up)|vakna|', after: '(wake early)|vakna|' })
  expect(reworded).toMatchObject({ reviewRequired: true, reviewedHints: [], entryId: ID })
})

test('a line already waiting keeps waiting in the same languages', () => { /* group with reviewRequired, reviewedHints ['fr'] → same after a forms-only change */ })

test('Sync does not make a kept line wait', () => {
  // synchronizeVocabularyGroups(catalog with the kept record, 'sv', previous, next) leaves reviewRequired unset
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-apply.test.js`
Expected: FAIL. The module is not found.

- [ ] **Step 3: Write `ai-vocabulary-apply.js`.**

- [ ] **Step 4: Run them, then the vocabulary suites they lean on**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-apply.test.js public/language/vocabulary-entries.test.js public/language/vocabulary-hints.test.js`
Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: apply ticked rows, keeping ids and hints`

---

### Task 6: The hint check: file, answer, rows and record

**Files:**
- Create: `public/language/ai-vocabulary-hint-check.js`
- Create: `public/language/ai-vocabulary-hint-check.test.js`

**Interfaces:**
- Consumes:
  - `cleanHints` and `sameHints` from `ai-hints-exchange.js`;
  - `reviseVocabularyGroup` from `vocabulary-hints.js`;
  - `exchangeFileText`, `newExportId` and `safeFileName` from `ai-exchange.js`.
- Produces:
  - `hintCheckInstructions({ language, scope, exportId }) → string[]`, where `HEADER` is `JSON.stringify({ cupitor: 'vocabulary-hint-check', version: 1, language, scope, exportId })`:
    1. `These are lines from a learner's vocabulary in the Cupitor language app whose English hint changed. Their hints in other languages were written for the old English hint, shown in "before".`
    2. `For each line, give the hints that fit its new line in each language in "scope.languages": short words or phrases a learner would search for, written in that language.`
    3. `` `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ${HEADER.slice(0, -1)},"checks":[…]}` ``
    4. `Give every line in every language, also when its hints stay the same. A line or language you leave out stays waiting.`
    5. `Each item: {"id":"…","hints":{"<language code>":["…","…"]}}.`
  - `hintCheckMessage({ copied }) → string` (copy in Global Constraints).
  - `exportHintCheck({ language, languages, category, lines, shortIdOf }) → { exportId, fileName, text, items }`
    - `lines` is `[{ id, category, before, line, hints }]`, taken from the waiting list.
    - The envelope is `{ cupitor: 'vocabulary-hint-check', version: 1, language, scope: { languages, category }, exportId, lines }`, with each line as `{ id: short, category, before, line, hints }` and `hints` limited to `languages`.
    - The file name is `safeFileName(\`${category || 'Vocabulary'} - hint check\`) + '.json'`.
    - `items` is `[[short, { id, category, line, hints }]]`.
  - `reviewHintCheck({ checks, current, snapshot, ids, languages, nameOf }) → rows`
    - There is one row per line and language: `{ id, code, language: nameOf(code), line, before, after, group, ticked, reason }`.
    - `changed` starts ticked, open. `same` (equal by `sameHints`) starts ticked, folded. `check` and `unusable` work as in Task 4.
    - Reasons: an unknown language; a line not in the file; a removed line; `Give at least one hint.` when `cleanHints` leaves nothing; `You changed this line after downloading the file.`; no saved copy.
  - `HINT_GROUP_ORDER = ['changed', 'same', 'check', 'unusable']`
  - `checkedHintRecord({ group, owned, entryId, category, line, code, hints }) → group`
    - This is the vocabulary editor's save for one line and one language (`language.js`, the non-English branch of `save` in the editor opener), as a pure function.
    - The result is `reviseVocabularyGroup({ ...current, entryId }, line, { category, line })`, where `current` is `owned` when it exists and isn't a storage placeholder, otherwise `group`. Its review state is copied from `owned`.
    - `hintOverrides` is `{ ...owned?.hintOverrides, [code]: hints }`.
    - `code` is added to `reviewedHints` when the record waits.
    - `language.js` stays as it is.

- [ ] **Step 1: Write the failing tests:**

```js
test('the hint-check file has each waiting line with its old line and its hints in the chosen languages only', () => { /* languages ['fr'] drops hi from hints */ })

test('rows split into changed hints and hints that still fit, one per line and language', () => { /* fr changed, hi same */ })

test('unknown languages, empty hints, removed lines and changes since the download get their reasons', () => { /* each reason */ })

test('a checked line shows its new hints in that language, and still waits in the others', () => {
  const waiting = { language: 'sv', category: 'Sleep', line: '(wake early)|vakna|', entryId: ID, forms: [], reviewRequired: true, reviewedHints: [], hintOverrides: { fr: ['se réveiller'], hi: ['जागना'] } }
  const next = checkedHintRecord({ group: waiting, owned: waiting, entryId: ID, category: 'Sleep', line: '(wake early)|vakna|', code: 'fr', hints: ['se réveiller tôt'] })
  expect(next.hintOverrides).toEqual({ fr: ['se réveiller tôt'], hi: ['जागना'] })
  expect(next.reviewedHints).toEqual(['fr'])
  // createVocabularyHintIndex(..., 'fr').hintsFor(line) → ['se réveiller tôt']; (..., 'hi') → []
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-hint-check.test.js`
Expected: FAIL. The module is not found.

- [ ] **Step 3: Write `ai-vocabulary-hint-check.js`.** In `readVocabularyAnswer` (Task 3), make sure `checks` items are passed through unchanged.

- [ ] **Step 4: Run them and see them pass**, with the Task 3 tests. Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: the hint check file, answer and record`

---

### Task 7: The Update steps for lines

**Files:**
- Create: `public/language/ai-vocabulary-update.js`
- Create: `public/language/ai-vocabulary-update.test.js`
- Modify: `public/language.css` (an `.ai-vocabulary-update` block next to `.ai-word-map`)

**Interfaces:**
- Consumes: Tasks 1–5, plus `planParts`, `openPart`, `setPartStatus` and `startRound` from `ai-hints-parts.js`.
- Produces:
  - `buildVocabularyUpdate({ dialog, container, app }) → { refresh() }`
    - It fills `container` (class `ai-steps ai-vocabulary-update`) with `stepSections({ dialog, prefix: 'ai-vocabulary-update', titles })`.
    - `refresh()` re-reads the vocabulary, the record and the waiting list, then redraws. The toggle calls it each time Update shows.
  - The `app` it needs:

```js
{
  studyLanguage,                    // 'swedish'
  vocabulary: () => ownVocabulary,  // with entry ids, never another user's lines
  hintLanguages: () => [{ code, name }],
  notes: (id, kind) => string,      // row notes (Task 4)
  waitsIn: id => codes,             // hint languages the line still waits in
  save: async rows => ({ waiting }),// Task 9; waiting = [{ id, category, before, line, hints }]
  saveHints: async rows => {},      // Task 9
  store, progressKey, saveFile /* or null */, copyText,
}
```

- **Behaviour** (as the word map window, `ai-word-map-dialog.js`, unless said here):
  - Step 1 remembers category, jobs and size in `last`. Any change there clears steps 3 and 4.
  - Each row shows what the spec's step 4 table says: the line before and after, from and to categories for a move, every line of a merge or split, and its reason or note.
  - Parts use `planParts(offeredLines(...), scope, { size, mode: 'all', hasHints: () => false })` and `progressScope('lines', category)`.
  - Each hand-over exports the current part with `relatedLines(vocabulary, partLines)`, `updateCategories(vocabulary)`, and short ids built over every own entry id. Then `openPart` and `recordUpdateExport` run.
  - **Check the answer:**
    - `readVocabularyAnswer` reads it. A hints answer is refused here.
    - `findUpdateExport` finds the saved copy. With a copy, the jobs and category come from it; without one, from `scope`.
    - Then `reviewVocabularyUpdate` runs with `notes: app.notes`.
    - No rows gives `The AI didn't change anything in these lines.`, and the part is marked saved.
  - **Save:**
    - It sets busy, then `await app.save(tickedRows)`.
    - The part is marked saved, with unticked rows' line ids as `retry`.
    - `addWaiting(data, result.waiting)` runs, and the record is written.
    - The saved status shows. When `result.waiting` isn't empty, the extra sentence and **Check their hints with AI** show too.
    - An error from `save` shows its message, keeps the rows, and clears busy.

- [ ] **Step 1: Write the failing tests.** Use a fake `app` with an in-memory store, and stub `showModal`/`close` as in `ai-word-map-dialog.test.js`.

```js
test('step 1 offers the categories with lines, all five jobs ticked, and the split line', () => {
  expect(text('.ai-vocabulary-update-split')).toBe('The AI gets the 214 lines in Sleep and rest in 3 parts of up to 100.')
})
test('downloading gives part 1 with related lines, and again gives the same part until it is saved', () => { /* saveFile calls; JSON lines length 100 */ })
test('an answer that repeats every line says nothing changed and marks the part saved', () => { /* status text; progress line '… · 1 of 3 parts saved' */ })
test('Save hands only ticked rows to the page, then says what it saved and offers the hint check', async () => {
  // app.save resolves { waiting: [one item] } → status includes ' 1 line got a new English hint, so their hints in other languages need checking.'
  // and the button 'Check their hints with AI' shows
})
test('a failed save keeps the rows and says why', async () => { /* app.save rejects with Error('Could not save') */ })
test('Skip, Try those again and Start from the beginning work as in the word map window', () => {})
test('no screen text says cue, scope, snapshot, clash or JSON', () => {
  expect(container.textContent).not.toMatch(/\b(cue|scope|snapshot|clash)\b|JSON/)
})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-update.test.js`
Expected: FAIL. The module is not found.

- [ ] **Step 3: Write `ai-vocabulary-update.js`** for lines, and the CSS block (job list, split line, row lines with `dir="auto"`, the phone rules).

- [ ] **Step 4: Run them and see them pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: the steps for lines`

---

### Task 8: The Update steps for hints

**Files:**
- Modify: `public/language/ai-vocabulary-update.js`
- Modify: `public/language/ai-vocabulary-update.test.js`
- Modify: `public/language.css`

**Interfaces:**
- Consumes: Task 6, plus `pruneWaiting` from Task 2.
- Produces (inside `buildVocabularyUpdate`):
  - `refresh()` first runs `pruneWaiting(data, item => app.waitsIn(item.id).some(code => code in item.hints))` and writes the record when it shrinks.
  - The step 1 choice shows only while `waiting` isn't empty. Picking **Hints** draws the hint choices and remembers `last.kind`.
  - **Hints step 1:**
    - **Lines from** has `All waiting lines` plus the categories of the waiting lines.
    - Each line has a tick box, labelled with the line and `was (<old English hint>)`.
    - **Languages** lists the codes found in the waiting lines' `hints`, named by `app.hintLanguages()`.
  - **Hand-over:** the first 50 ticked lines go to `exportHintCheck`, with `recordUpdateExport({ kind: 'hints', category, part: 0, languages, … })`. There is no Skip and no parts progress.
  - **Check the answer:** a lines answer is refused here. Then `reviewHintCheck` runs.
  - **Save:**
    - `await app.saveHints(tickedRows)`, then the prune runs again.
    - The status is `Checked hints for <n lines> on this device. Press Sync vocabulary to send them to GitHub.`
    - When nothing waits any more, the step 1 choice goes away and Update returns to **Lines**.
  - **Check their hints with AI** (from the lines save) picks **Hints**, with all waiting lines from that save ticked, and opens step 2.

- [ ] **Step 1: Write the failing tests:**

```js
test('the hints choice shows only while lines wait, and lists each line with its old English hint', () => {})
test('Check their hints with AI picks Hints with those lines and opens step 2', async () => {})
test('the hint file holds at most 50 ticked lines and only the ticked languages', () => {})
test('saving hints hands ticked rows to the page and drops checked lines from the waiting list', async () => {
  // app.waitsIn returns [] for the saved line afterwards → the choice goes away, Lines is shown
})
test('a hints answer pasted under Lines, and a lines answer under Hints, are refused', () => {})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-vocabulary-update.test.js`
Expected: FAIL on the new tests.

- [ ] **Step 3: Add the hints mode.**

- [ ] **Step 4: Run them and see them pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit:** `Vocabulary update: the steps for checking hints`

---

### Task 9: The New / Update toggle and the page wiring

**Files:**
- Modify: `public/language/ask-ai.js`
- Modify: `public/language/ask-ai.test.js` (new tests only; the existing ones stay unchanged)
- Modify: `public/language/language.js` (near `openAskAi` and `_saveAiHints`)
- Modify: `public/language.css` (`.ask-ai-modes`, `.ask-ai-mode`)

**Interfaces:**
- Consumes: `buildVocabularyUpdate` from Task 7.
- Produces:
  - `openAskAiDialog({ …today's options, update })`. `update` is optional, and only vocabulary passes it:

```js
update: { initialMode: 'new' | 'update', canOpen: () => boolean, build: (container, dialog) => { refresh() }, remember: mode => void }
```

    - With `update`, a `div.ask-ai-modes[role=group][aria-label="What to do"]` sits under the header. It holds `button.ask-ai-mode` **New** and **Update**, with `aria-pressed`.
    - Today's content is wrapped in `div.ask-ai-new`. Update's goes in `div.ask-ai-update`, built on first use with `build`, and `refresh()` runs each time it shows.
    - Choosing **Update** runs `canOpen()` first. On `false` the dialog stays on **New**.
    - The heading follows the toggle. `remember(mode)` runs on each switch.
    - Each side keeps its state while the dialog is open.
  - In `language.js`:
    - `openAskAi('vocabulary')` passes `update` from `_vocabularyUpdateOptions()`:
      - `canOpen: _requireSelf`;
      - `initialMode` and `remember` read and write `last.mode` in the device record;
      - `build: (container, dialog) => buildVocabularyUpdate({ dialog, container, app: _vocabularyUpdateApp() })`.
    - `_vocabularyUpdateApp()` returns the `app` from Task 7:
      - `vocabulary: _ownVocabulary`;
      - `hintLanguages`: `_vocabularyLookupChoices` without `en`, named by `_vocabularyLanguageName`;
      - `notes(id, kind)`: names the languages where the line shows hints now (`'checking'`), or has its own hints (`'goes'`). It uses `_getVocabularyHintIndex(_getVocabularyMatcher(), code)` and `groupFor`.
      - `waitsIn(id)`: the hint languages where the line's record waits and `reviewedHints` lacks the code. It returns `[]` when the line is gone.
      - `store: _userData`, `progressKey`, `saveFile`, `copyText: _copyForAi`.
    - `async _saveAiVocabularyUpdate(rows) → { waiting }`:
      1. `_requireSelf()`. Before changing anything, read the hint record of each line in the rows, as the editor does (`index.groupFor`, `owned = ownCatalog.groups[id]`). For lines whose English hint changes, `await _prepareHintLanguage(code)` for each hint language, then record the hints the line shows in each language.
      2. Run `applyVocabularyUpdate(_ownVocabulary(), rows)`.
      3. Run `_setVocabularyLayers(_dsMergeVocabularyLayers(vocabularyToText(result.vocab), window._vocabularyOtherText))`.
      4. Mark `result.touched` in `window._vocabDirtyCategories`. Add `result.added` to `_vocabPendingCount` and `result.removed` to `_vocabPendingDeleteCount`. Set `_vocabHasPendingChanges`.
      5. Build `patch.groups[recordId] = keptHintRecord(current, { entryId: saved.id, category: saved.category, before: saved.before, after: saved.after })` for every saved line with a record. `recordId` and `current` are found as the editor finds them. Then `await _stageVocabularyHintPatch(patch, ownCatalog)`. With no records, use `_savePendingVocab()` and `await _userData.flush()`.
      6. Run `_installVocabularyCatalog()`, `loadWholeVocabulary()` and `_refreshVocabPendingHint()`, then refresh search as `_saveAiHints` does.
      7. Return `waiting`: the saved lines with `hintChanged` that had hints in at least one language.
    - `async _saveAiHintChecks(rows)`: one patch, `patch.groups[id] = checkedHintRecord(...)` for each ticked row (rows for the same line build on each other). Then stage and refresh as in step 6.

- [ ] **Step 1: Write the failing tests** in `ask-ai.test.js`:

```js
test('vocabulary shows New and Update; Update swaps the content and the heading, and each side keeps its state', () => {})
test('Update stays on New when it cannot open, and the dialog opens on the side used last', () => {})
test('playlists and word maps show no toggle', () => {})
test('Escape does not close the dialog while Update is saving', () => {})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ask-ai.test.js`
Expected: FAIL on the new tests; the existing ones pass.

- [ ] **Step 3: Write the toggle and the wiring.**

- [ ] **Step 4: Run the Ask AI tests, the guide test and the full Jest suite**

Run: `npx jest --roots='<rootDir>/public' --runInBand --silent > $TMPDIR/jest.log 2>&1; tail -20 $TMPDIR/jest.log`
Expected: every suite passes.

- [ ] **Step 5: Commit:** `Ask AI to write vocabulary: New / Update toggle`

---

### Task 10: The guide

**Files:**
- Modify: `public/language/skills/cupitor-language-content/SKILL.md`
  - Section 1 gets `### Update vocabulary with AI` after `### Bring it into the app`.
  - The quick reference gets a row.
- Modify: `public/language/ai-content-guide.test.js`

**Interfaces:**
- Consumes: `vocabularyUpdateInstructions`, `readVocabularyAnswer` and `reviewVocabularyUpdate` (Tasks 3 and 4); `hintCheckInstructions` (Task 6).

The section covers:
- the toggle;
- the five jobs;
- parts and related lines;
- each answer shape, with one example answer;
- what Please check means;
- that hints follow the English hint;
- the hint check.

It repeats rules 4–12 of the lines file and rules 4–5 of the hint-check file word for word.

- [ ] **Step 1: Write the failing tests:**

```js
test('the guide repeats the rules the vocabulary update file gives the AI, and names the toggle', () => {
  const rules = vocabularyUpdateInstructions({ language: 'swedish', scope: {}, exportId: 'e1' })
  for (const rule of rules.slice(3)) expect(guide).toContain(rule)
  for (const rule of hintCheckInstructions({ language: 'swedish', scope: {}, exportId: 'e1' }).slice(3)) expect(guide).toContain(rule)
  expect(guide).toContain('**Update**')
})
test('the vocabulary update answer example reads as a change, a merge, a split and a move', () => {})
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx jest --roots='<rootDir>/public' --runInBand public/language/ai-content-guide.test.js`
Expected: FAIL. The guide lacks the rules.

- [ ] **Step 3: Write the guide section.**

- [ ] **Step 4: Run them and see them pass** (same command). Expected: PASS.

- [ ] **Step 5: Commit:** `Guide: updating vocabulary with AI`

---

### Task 11: Browser test, real data and screenshots

**Files:**
- Create: `tests/browser/ai-vocabulary-update.cjs` (modelled on `tests/browser/ai-word-map.cjs`)
- Modify: `/Users/satyendra.kumar/Personal-Projects/cupitor/.github/workflows/deploy-site.yml` (add `node tests/browser/ai-vocabulary-update.cjs` after both `ai-word-map.cjs` lines; this needs the sandbox off)

- [ ] **Step 1: Write the browser test**, run at 1280×800 and 390×844. It goes:
  1. Open Add to Vocabulary, then **Ask AI to write vocabulary**, then **Update**.
  2. Pick a category of the test vocabulary and download.
  3. Paste an answer holding:
     - a spelling fix and an added form;
     - a merge inside the category;
     - a merge across categories (unticked);
     - a split;
     - a move;
     - a new English hint on a line with a Hindi hint.
  4. Check the groups and counts, then Save.
  5. **Sync vocabulary** shows a higher count. Search finds the fixed line, and a Hindi search still finds the line that only gained forms.
  6. **Check their hints with AI**, then paste a hint answer and Save. A Hindi search finds the reworded line again.
  7. Reload: the saved lines and the hint check are still there.

- [ ] **Step 2: Run it outside the sandbox on source, then on the build**

Run: `node tests/browser/ai-vocabulary-update.cjs`, then `npm run build` followed by `CUPITOR_TEST_ASSETS=dist node tests/browser/ai-vocabulary-update.cjs`
Expected: both widths pass, both times.

- [ ] **Step 3: Probe the real Swedish data.** A scratchpad script, not committed, reads `probe/vocabulary.txt` through `offeredLines`, `relatedLines` and `exportVocabularyUpdate`. It reports:
  - the largest category and its parts;
  - the related lines in each part;
  - the largest file size.

  Expected: "Feelings, emotions" in 5 parts of 100; at most 84 related lines in any part; the largest file about 21 KB.

- [ ] **Step 4: Take screenshots** into the scratchpad: the dialog on **New** (as before), then each Update step, then the hint check, at both widths.

- [ ] **Step 5: Run the full checks once, one after another:** Jest, `node --test` for the `.test.mjs` files, the build, then the browser tests `ai-hints.cjs`, `ai-word-map.cjs` and `ai-vocabulary-update.cjs` on source and on `dist`.

- [ ] **Step 6: Commit:** `Browser test for updating vocabulary with AI`
