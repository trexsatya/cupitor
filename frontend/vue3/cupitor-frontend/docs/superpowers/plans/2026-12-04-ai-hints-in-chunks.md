# Ask AI to write hints: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guided **Ask AI to write hints** window that sends a learner's English hints to an AI in parts, checks the AI's answer, and stages the hints the learner ticks for **Sync vocabulary**.

**Architecture:** There are two pure modules and one window.
- `ai-hints-parts.js` turns the vocabulary into words and parts, and keeps the progress.
- `ai-hints-exchange.js` writes the part file, reads the AI's answer and sorts it into groups. It builds on AI exchange's `reviewExchange`.
- `ai-hints-dialog.js` draws the four steps.

`language.js` opens the window from a wand next to **I know well** and saves through the same `stageVocabularyEdits` path the vocabulary editor uses.

**Tech Stack:** Vanilla ES modules, Jest 27 (jsdom), `node --test`, Playwright browser tests.

**Spec:** `docs/superpowers/specs/2026-12-04-ai-hints-in-chunks-design.md`

## Global Constraints

- **Before Task 1**, the AI exchange work on `feat/ai-exchange` must be committed. Create branch `feat/ai-hints` from it. Do not push.
- **Source files.** Code goes in `public/language/*.js`, `public/language.css` and `public/language.html`. Never edit the generated trexsatya.github.io outputs.
- **Commits** use the repo's own git identity, never `satya-digitalroute`. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Words on screen.** No visible text in the window may contain the words cue, cues, scope, snapshot or clash, or the word JSON in capitals. The file extension `.json` is fine.
- **Button name.** It is exactly `Ask AI to write hints`, in both `title` and `aria-label`.
- **Part sizes.** `PART_SIZES = [50, 100, 150, 300]` and `DEFAULT_PART_SIZE = 150`.
- **Phones.** The breakpoint is `max-width: 699px`, the same as `.ask-ai-btn`.
- **Copy fixed by the spec.** Use these strings verbatim (placeholders in `<>`):
  - Step titles:
    - `What should the AI do?`
    - `Give part <n> of <total> to your AI`
    - `Bring back the AI's answer`
    - `Check and save`
  - Step 1:
    - `Hints in`, `Words from`, `All categories`, `＋ Another language…`
    - `Fill in missing hints`, `Check and fix all hints`
    - `<n> words have no <Lang> hints`
    - `The AI gets them in <p> parts of up to <size> words.`
    - `More options`, `Start from the beginning`
    - `Every word in <Category> has <Lang> hints. Choose Check and fix all hints to have the AI look them over.`
  - Step 2:
    - `Download for AI`, `Copy instead`, `Copy for AI`, `Copy message`, `Skip to the next part`
    - `Saved "<file>". Attach it in your AI chat with the message above.`
  - Step 3:
    - `Import file…`, `Check the answer`
    - `This is the answer for part <n>.`
    - `The AI didn't change anything in this part.`
  - Step 4 groups:
    - `New hints`, `Changed hints`
    - `Hints to remove` with `The AI thinks these are wrong. Untick any you want to keep.`
    - `Please check`, `Couldn't use`
    - `Tick all`, `Untick all`, `Save <n> hints`
  - Step 4 reasons:
    - `You changed this after downloading the file.`
    - `This word wasn't in the file you gave the AI.`
    - `This answer came from another device or an older file, so the app can't tell whether you changed this since.`
    - `Not in your vocabulary.`
    - `A hint can't contain | or =.`
    - `This isn't text.`
  - After saving: `Saved <Lang> hints for <n> words on this device. Press Sync vocabulary to send them to GitHub.`
  - Progress:
    - `<Lang> hints · <Category> · <saved> of <total> parts saved`
    - `Done: <filled> of <all> words in <Category> now have <Lang> hints. <left> still have none.`
- **Singular wording.** When a number is 1, every counted phrase uses its singular form:
  - `1 word has no Thai hints`, `in 1 part of up to`, `1 still has none`;
  - `Save 1 hint`, `Saved Thai hints for 1 word`, `1 of 1 part saved`.
- **Unit tests.** Run them with `npx jest <files> --runInBand --silent`. Run device-data tests with `node --test public/language/user-data*.test.mjs`. Never run two test runs or builds at once.
- **Style.** Follow the house style: no semicolons, 2-space indent, buttons with class `lang-tool-btn`, and short comments that say why.

## Review Focus

1. **Case and spacing.** English hints that differ only in case or spacing, such as `(Cook)` and `(make  food)` against `cook` and `make food`, are one word. An AI cue written in another case still finds that word. *(Task 1, Task 2 tests.)*
2. **Repeated rows.** An AI lists a word twice, or splits one part's answer over two blocks: the rows merge and nothing fails. Blocks from two different parts are refused in plain words. *(Task 2.)*
3. **Language codes.** A code typed as `PT_br` or ` th ` is tidied to `pt-BR` or `th`. A name the app can't match, or English, is refused with a plain message. *(Task 2, Task 4.)*
4. **The vocabulary changed after a download.**
   - A word deleted since the download shows under **Couldn't use** with "Not in your vocabulary."
   - A word added since the download comes in at its place in the next part, and nothing repeats.
   *(Task 1, Task 2.)*
5. **The hint-file cache.** `_sharedHintTranslations` keeps only 3 languages. Counting, exporting and reviewing must load the chosen language first, or every word looks missing. *(Task 4: `prepare` before counts; Task 5 browser test switches languages.)*

---

### Task 1: Words, parts and progress

**Files:**
- Create: `public/language/ai-hints-parts.js`
- Test: `public/language/ai-hints-parts.test.js`

**Interfaces:**
- Consumes: `normalizeHint(value, language)` and `vocabularyLineParts(line) → { hints, forms }` from `vocabulary-hints.js`.
- Produces:
  - `PART_SIZES`, `DEFAULT_PART_SIZE`.
  - `hintWords(vocabulary, { category = '' } = {}) → Array<{ key, cue, category, lines }>`:
    - `key = normalizeHint(cue, 'en')`; the first line holding the word sets `cue` and `category`;
    - `lines` holds up to 2 lines using the word, in order;
    - it skips the categories `expansions`, `Expansions`, `_expansions` and `__empty__`, lines with no English hint, and hints starting with `--` (separator lines).
  - `hintCategories(vocabulary) → string[]`: categories that hold at least one word, in order.
  - `progressScope({ hintLanguage, category, mode }) → string`: `JSON.stringify([hintLanguage, category || '', mode])`, where `mode` is `'missing'` or `'all'`.
  - Progress for one scope: `{ round, only: string[] | null, parts: Part[] }`.
    - `Part = { number, keys, status: 'open' | 'saved' | 'skipped', exports: Array<{ exportId, items: Array<[key, string[]]> }> }`.
  - `planParts(words, progress, { size, mode, hasHints: key => boolean }) → { current: { number, keys, handedOut } | null, total, saved, done, again: string[] }`.
  - Pure updaters, each returning a new progress:
    - `recordExport(progress, { number, keys }, exportId, items: Map)`;
    - `setPartStatus(progress, { number, keys }, status)`;
    - `startRound(progress, keys)`.
  - `findPartExport(data, exportId) → { scope, part, snapshot: Map } | null`, which searches every scope.
  - The device record `{ version: 1, size, scopes: { [scope]: progress } }`:
    - `readHintsProgress(store, key)` returns the default `{ version: 1, size: 150, scopes: {} }` on anything invalid;
    - `writeHintsProgress(store, key, data)`;
    - `store` has `getItem` and `setItem` of strings.

**Rules `planParts` must follow (from the spec):**
- A word is **eligible** when all of these hold:
  - it is in `progress.only` (when `only` is set);
  - in `missing` mode, `!hasHints(key)`;
  - it is in no part of `progress.parts`.
- `current` is the first part whose status is `'open'` (`handedOut: true`). Otherwise it is the first `size` eligible words, with `number = parts.length + 1` and `handedOut: false`. When neither exists, it is `null`.
- `total = parts.length + Math.ceil(eligible.length / size)`, and `saved` counts the parts with status `'saved'`.
- `done = current === null`. Once `done`:
  - in `missing` mode, `again` lists every word in `words` that still `!hasHints`;
  - in `all` mode, it lists the keys of `'skipped'` parts.
- `recordExport` adds the part with status `'open'` if it is new. It keeps only the last 2 exports of a part.
- `setPartStatus` adds the part if it is missing. `'saved'` drops its exports.
- `startRound(progress, keys)` returns `{ round: progress.round + 1, only: keys, parts: [] }`.

- [ ] **Step 1: Write the failing tests**

```js
import { DEFAULT_PART_SIZE, PART_SIZES, findPartExport, hintCategories, hintWords, planParts, readHintsProgress, recordExport,
  setPartStatus, startRound } from './ai-hints-parts.js'

const fresh = () => ({ round: 1, only: null, parts: [] })
const words = keys => keys.map(key => ({ key, cue: key, category: 'C', lines: [`(${key})|x|`] }))
const none = () => false

test('words are the distinct English hints in vocabulary order, with up to two lines each', () => {
  const vocabulary = { Food: ['(cook, make food)|laga mat|', '(Cook)|koka|', '(stove)|spis|', '(--kitchen--)', '(cook)|tillaga|'],
    Expansions: ['laga=lagar'], Verbs: ['(make  food)|göra mat|', '(run)|springa|'], __empty__: ['(lost)|borta|'] }
  const found = hintWords(vocabulary)
  expect(found.map(w => w.key)).toEqual(['cook', 'make food', 'stove', 'run'])
  expect(found[0]).toEqual({ key: 'cook', cue: 'cook', category: 'Food', lines: ['(cook, make food)|laga mat|', '(Cook)|koka|'] })
  expect(hintWords(vocabulary, { category: 'Verbs' }).map(w => w.key)).toEqual(['make food', 'run'])
  expect(hintCategories(vocabulary)).toEqual(['Food', 'Verbs'])
})

test('missing mode hands out the next words that still have no hints', () => {
  const plan = planParts(words(['a', 'b', 'c', 'd', 'e']), fresh(), { size: 2, mode: 'missing', hasHints: key => key === 'b' })
  expect(plan).toEqual({ current: { number: 1, keys: ['a', 'c'], handedOut: false }, total: 2, saved: 0, done: false, again: [] })
  expect([PART_SIZES, DEFAULT_PART_SIZE]).toEqual([[50, 100, 150, 300], 150])
})

test('downloading again gives the same part until it is saved or skipped', () => {
  const all = words(['a', 'b', 'c', 'd'])
  let progress = recordExport(fresh(), { number: 1, keys: ['a', 'b'] }, 'e1', new Map([['a', []], ['b', []]]))
  expect(planParts(all, progress, { size: 2, mode: 'missing', hasHints: none }).current).toEqual({ number: 1, keys: ['a', 'b'], handedOut: true })
  progress = setPartStatus(progress, { number: 1, keys: ['a', 'b'] }, 'saved')
  expect(planParts(all, progress, { size: 2, mode: 'missing', hasHints: key => key < 'c' }).current).toEqual({ number: 2, keys: ['c', 'd'], handedOut: false })
})

test('skipped words come back only after every other word, through another round', () => {
  const all = words(['a', 'b', 'c', 'd'])
  let progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'skipped')
  progress = setPartStatus(progress, { number: 2, keys: ['c', 'd'] }, 'saved')
  const hasHints = key => key === 'c' || key === 'd'
  const plan = planParts(all, progress, { size: 2, mode: 'missing', hasHints })
  expect([plan.done, plan.again, plan.saved, plan.total]).toEqual([true, ['a', 'b'], 1, 2])
  expect(planParts(all, startRound(progress, plan.again), { size: 2, mode: 'missing', hasHints }).current.keys).toEqual(['a', 'b'])
})

test('all mode offers skipped parts again, not words the AI left alone', () => {
  let progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'skipped')
  progress = setPartStatus(progress, { number: 2, keys: ['c', 'd'] }, 'saved')
  expect(planParts(words(['a', 'b', 'c', 'd']), progress, { size: 2, mode: 'all', hasHints: () => true }).again).toEqual(['a', 'b'])
})

test('a line added between parts comes in at its place and nothing repeats', () => {
  const progress = setPartStatus(fresh(), { number: 1, keys: ['a', 'b'] }, 'saved')
  expect(planParts(words(['a', 'b', 'b2', 'c', 'd']), progress, { size: 2, mode: 'all', hasHints: none }).current.keys).toEqual(['b2', 'c'])
})

test('an answer for any downloaded part finds its saved copy, and only the last two downloads are kept', () => {
  let progress = fresh()
  for (const id of ['e1', 'e2', 'e3']) progress = recordExport(progress, { number: 1, keys: ['a'] }, id, new Map([['a', [id]]]))
  const data = { version: 1, size: 150, scopes: { s: progress } }
  expect(findPartExport(data, 'e1')).toBeNull()
  expect(findPartExport(data, 'e3')).toMatchObject({ scope: 's', part: { number: 1 }, snapshot: new Map([['a', ['e3']]]) })
  data.scopes.s = setPartStatus(progress, { number: 1, keys: ['a'] }, 'saved')
  expect(findPartExport(data, 'e3')).toBeNull()
})

test('a stored progress that is not valid starts afresh', () => {
  for (const raw of [null, '{bad', '[]', '{"version":2}']) {
    expect(readHintsProgress({ getItem: () => raw }, 'k')).toEqual({ version: 1, size: 150, scopes: {} })
  }
})
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest public/language/ai-hints-parts.test.js --runInBand`
Expected: FAIL, "Cannot find module './ai-hints-parts.js'".

- [ ] **Step 3: Implement `ai-hints-parts.js`**

Use the interfaces and rules above. Each updater returns a new object and never changes its input. In `hintWords`, take English hints from `vocabularyLineParts(line).hints`.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `npx jest public/language/ai-hints-parts.test.js --runInBand`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-hints-parts.js public/language/ai-hints-parts.test.js
git commit -m "AI hints: split the vocabulary into parts and remember progress"
```

---

### Task 2: The part file and the AI's answer

**Files:**
- Create: `public/language/ai-hints-exchange.js`
- Modify: `public/language/vocabulary-hints.js`. Export `canonicalHintLanguage`, built on the private `validLanguage` at lines 74-78.
- Modify: `public/language/ai-exchange.js`. Export `safeFileName(name)` out of `exchangeFileName`, with the same rule and the same 60-character limit. `exchangeFileName` keeps its output.
- Test: `public/language/ai-hints-exchange.test.js`

**Interfaces:**
- Consumes:
  - from `ai-exchange.js`: `findJsonObjects`, `reviewExchange`, `newExportId`, `exchangeFileText`, `ExchangeError`, `MAX_EXCHANGE_CHARS`;
  - `normalizeHint` and `vocabularyLineParts`;
  - the words from Task 1 (`{ key, cue, lines }`).
- Produces:
  - `canonicalHintLanguage(value) → string | null`. It trims, turns `_` into `-`, canonicalizes with `Intl.getCanonicalLocales`, and returns `null` when the result fails `validLanguage` or when `Intl` throws.
  - `hintsInstructions({ language, hintLanguage, languageName, scope, exportId }) → string[]`. These are the rules in the order below, with `<Lang>` standing for `languageName`. Rule 4's header is `JSON.stringify({ cupitor: 'hints', version: 1, language, hintLanguage, scope, exportId })` with the closing `}` replaced by `,"cues":[…]}`.
    1. `This is part of a learner's vocabulary from the Cupitor language app. Write <Lang> hints for its English cues, following these rules.`
    2. `Hints are <Lang> words a learner might type to find the vocabulary line. Write them in <Lang>'s own script, plus a Latin-letter spelling when <Lang> is not written in Latin letters.`
    3. `"lines" shows the vocabulary lines that use each cue, so you can tell which meaning is meant. Don't change them.`
    4. `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: <header>`
    5. `In "cues", list only the cues you add hints to or change, as {"cue":"…","hints":["…"]}. Cues you leave out keep their hints.`
    6. `To clear a cue's wrong hints without new ones, write "hints": [].`
    7. `Copy each cue exactly as it is in the file, and don't add cues that aren't in the file.`
    8. `A hint can't contain | or =.`
  - `hintsMessage({ languageName, copied }) → string`:
    - attached: `Please add <Lang> hints by following the instructions in the attached file. Reply with a file if you can.`;
    - copied: the same text with `in the text below` in place of `in the attached file`.
  - `exportHintsPart({ language, hintLanguage, languageName, category, mode, number, total, words, hintsOf }) → { exportId, fileName, text, items: Map<key, string[]> }`:
    - `scope = { category: category || null, cues: mode, part: number, parts: total }`;
    - `cues = words.map(w => ({ cue: w.cue, hints: hintsOf(w.key), lines: w.lines }))`;
    - `fileName = safeFileName(`${category || 'All categories'} - ${languageName} hints ${number} of ${total}`) + '.json'`.
  - `readHintsAnswer(text, { language, hintLanguage, nameOf: code => string }) → { exportId, part, rows }`. It throws an `ExchangeError` with exactly one of these messages (`Title` capitalizes the first letter):
    - no `cupitor: "hints"` block, `version` not 1, or no block with a `cues` array: `This doesn't look like hints from the AI. Import the file it made, or paste its whole answer.`
    - another studied language: `This answer is for your <Title(block.language)> vocabulary, but you're learning <Title(language)>.`
    - another hint language (compared with `canonicalHintLanguage`): `This answer has <A> hints, but you're working on <B> hints. Choose <A> in step 1, or give the AI the <B> part again.`
    - two different `exportId`s: `This answer mixes two parts. Paste the answer for one part at a time.`
  - `reviewHints({ rows, words: Map<key, {cue, lines}>, current: Map<key, string[]>, partKeys: Set | null, snapshot: Map | null, overrides: key => number, languageName }) → { entries }`. `current` holds every word in the learner's vocabulary, not only this part. Each entry is `{ group, key, cue, forms, before, after, now?, reason?, note?, ticked }`, where:
    - `group` is one of `'added' | 'changed' | 'removed' | 'check' | 'unusable'`;
    - `forms` is the first form of the word's first line.
  - `hintsPatch(hintLanguage, entries) → { sharedHints: { [hintLanguage]: { [key]: string[] } } }`. It takes ticked entries outside `unusable`; removals become `[]`.
  - `cleanHints(list)` trims, applies NFC, and drops empty and repeated hints. `sameHints(a, b)` compares the cleaned lists, ignoring order.
  - `saveMessage(languageName, count)`.

**How `reviewHints` sorts rows:**
1. **Merge rows by key first.**
   - Rows with the same `normalizeHint(cue, 'en')` merge their hints in order.
   - A `remove: true` row is ignored when another row for that key has hints.
   - A row that isn't an object, or has no string `cue`, becomes `unusable` with `This row has no English hint.`
   - Hints that aren't an array of strings: `This isn't text.`
   - A hint holding `|` or `=`: `A hint can't contain | or =.`
2. **Call `reviewExchange`** with `id = key` and `value = cleanHints(hints)` (or `remove: true`), `equal = sameHints` and `unknownIdsAreNew = false`.
3. **Map its entries into groups:**
   - `invalid`, or `added` with `unknownId`, becomes `unusable`. The reason is `Not in your vocabulary.` when the key isn't in `current`; otherwise the validator's reason.
   - Any entry with `conflict` goes to `check` with `You changed this after downloading the file.`, carrying `now`.
   - When `partKeys` is set and doesn't hold the key, the entry goes to `check` with `This word wasn't in the file you gave the AI.`
   - When there is no `snapshot` and `before.length > 0`, the entry goes to `check` with the no-saved-copy reason.
   - Otherwise:
     - `changed` from an empty list becomes `added`;
     - `changed` to an empty list, or `removed`, becomes `removed`;
     - any other `changed` stays `changed`.
   - A `removed` entry whose `before` is empty is dropped.
   - `check` and `unusable` start unticked; the other groups start ticked.
4. **Add the override note.** When `overrides(key) > 0`, `note` is `1 line uses its own <Lang> hints and won't change.` or `<n> lines use their own <Lang> hints and won't change.`

- [ ] **Step 1: Write the failing tests**

Fixture: `words` is a Map of `cook`, `stove`, `pan` and `oven`, each with one line.

```js
const current = new Map([['cook', []], ['stove', ['เตา']], ['pan', ['กระทะ']], ['oven', ['เตาอบ']]])
const snapshot = new Map(current)
const partKeys = new Set(current.keys())
const review = rows => reviewHints({ rows, words, current, partKeys, snapshot, overrides: () => 0, languageName: 'Thai' }).entries
  .map(e => [e.group, e.key, e.ticked, e.reason || ''])
```

The tests, each named after the behaviour it checks:

- **`a part file puts the rules first and lists each word with its hints and lines`**
  - In `JSON.parse(text)`, the first key is `instructions`. The fields are `cupitor: 'hints'`, `hintLanguage: 'th'` and `scope: { category: 'Food', cues: 'missing', part: 1, parts: 3 }`.
  - The first cue is `{ cue: 'cook', hints: [], lines: ['(cook)|laga mat|'] }`.
  - `fileName` is `'Food - Thai hints 1 of 3.json'`. With no category it is `'All categories - Thai hints 1 of 3.json'`.
- **`the rules say to list only what changes, and the message says where the instructions are`**
  - The instructions include rules 5, 6 and 7 verbatim.
  - `hintsMessage` returns both exact texts.
- **`an answer for another hint language or study language is refused in plain words`**
  - Asserts the two exact messages, with `nameOf: c => ({ th: 'Thai', fr: 'French' })[c]`.
- **`text without a hints block is refused; two blocks from one part are one answer; two parts are refused`**
  - A playlist block gives the "doesn't look like hints" message.
  - Two fenced blocks with the same `exportId` give their concatenated rows.
  - Different `exportId`s give the "mixes two parts" message.
- **`new, changed and removed hints are sorted into groups; left-out and unchanged words are not listed`**
  - The rows are `cook ['ทำอาหาร','tham aahaan']`, `stove ['เตาไฟ']`, `pan []`, `{cue:'oven',remove:true}` and `stove`, with its own hints repeated by a second identical row.
  - The result is `[['added','cook',true,''],['changed','stove',true,''],['removed','pan',true,''],['removed','oven',true,'']]`.
- **`anything the app cannot vouch for goes to Please check, unticked`**
  1. A clash: `current` stove becomes `['spis-th']` while `snapshot` keeps `['เตา']`. Expect `['check','stove',false,'You changed this after downloading the file.']`, with `now` set.
  2. Outside the part: `partKeys` without `oven`. Expect `['check','oven',false,"This word wasn't in the file you gave the AI."]`.
  3. No saved copy: `snapshot: null, partKeys: null`. A changed `pan` goes to `check` with the no-saved-copy reason. A new `cook` stays `['added','cook',true,'']`.
- **`rows that cannot be used say why`**
  - `{cue:'fridge',hints:['ตู้เย็น']}` gives `Not in your vocabulary.`
  - `{cue:'cook',hints:['a|b']}` gives `A hint can't contain | or =.`
  - `{cue:'cook',hints:[3]}` gives `This isn't text.`
  - `{hints:['x']}` gives `This row has no English hint.`
  - All are `unusable` and unticked.
- **`a word listed twice is merged, and case or spacing in the cue does not matter`** *(Review Focus 1, 2)*
  - The rows `{cue:' Cook ',hints:['ก']}` and `{cue:'cook',hints:['ข']}` give one `added` entry with `after: ['ก','ข']`.
- **`a word deleted from the vocabulary since the download cannot be used`** *(Review Focus 4)*
  - `current` without `pan`, while `snapshot` keeps it. `{cue:'pan',hints:['x']}` gives `['unusable','pan',false,'Not in your vocabulary.']`.
- **`lines with their own hints are noted on the row`**
  - With `overrides: k => (k === 'cook' ? 2 : 0)`, the note is `'2 lines use their own Thai hints and won't change.'`
- **`the patch holds the ticked rows, with removals as empty lists`**
  - The result is `{ sharedHints: { th: { cook: ['ทำอาหาร'], pan: [] } } }`. Unticked and `unusable` entries are left out.
- **`hint language codes are tidied, and anything else is refused`** *(Review Focus 3)*
  - `canonicalHintLanguage`: `'PT_br'` gives `'pt-BR'`, `' th '` gives `'th'`, and `'Thai'`, `''` and `'x'` give `null`.
- **`exchangeFileName keeps its output`**
  - `exchangeFileName('a/b', 'playlist')` returns `'a-b - Cupitor playlist.json'`.

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest public/language/ai-hints-exchange.test.js --runInBand`
Expected: FAIL, "Cannot find module './ai-hints-exchange.js'".

- [ ] **Step 3: Implement**

Add `canonicalHintLanguage` to `vocabulary-hints.js` and `safeFileName` to `ai-exchange.js`, then write `ai-hints-exchange.js` to the interfaces above.

- [ ] **Step 4: Run the new tests and the neighbouring suites**

Run: `npx jest public/language/ai-hints-exchange.test.js public/language/ai-exchange.test.js public/language/ai-exchange-playlist.test.js --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-hints-exchange.js public/language/ai-hints-exchange.test.js public/language/vocabulary-hints.js public/language/ai-exchange.js
git commit -m "AI hints: write the part file and sort the AI's answer"
```

---

### Task 3: The hints window

**Files:**
- Create: `public/language/ai-hints-dialog.js`
- Modify: `public/language/ask-ai.js`. Export the existing `readFileText` (line 121) unchanged.
- Modify: `public/language.css`. Add `.ai-hints` rules after the `.ask-ai` block (about line 2334).
- Test: `public/language/ai-hints-dialog.test.js`

**Interfaces:**
- Consumes: Task 1 and Task 2 exports, and `readFileText` from `ask-ai.js`.
- Produces: `openAiHintsDialog(app) → HTMLDialogElement`. The dialog is `#aiHintsDialog` with classes `ai-exchange ai-hints`, so it reuses the dialog frame styles. `app` holds:
  - `studyLanguage: string`;
  - `languages: string[]`, the hint codes to offer (no `en`), and `language: string`, the first choice;
  - `languageName: code => string`;
  - `vocabulary: () => ({ [category]: string[] })`, the learner's own lines;
  - `prepare: async code => void`, which loads that language's hint file and must finish before anything is counted, exported or reviewed;
  - `hintsOf: (code, key) => string[]`, the current hints including saved edits not synced yet;
  - `overrides: code => (key => number)`;
  - `store: { getItem, setItem }` and `progressKey: string`;
  - `saveFile: ((text, fileName) => void) | null`;
  - `copyText: async text => boolean`;
  - `save: async (code, patch) => void`.
- DOM hooks for tests and the browser test:
  - Steps:
    - each step is `section.ai-hints-step[data-step="1".."4"]`, holding `button.ai-hints-step-head[aria-expanded]` and `.ai-hints-step-body`;
    - the head contains `.ai-hints-step-summary`.
  - Step 1:
    - pickers: `select.ai-hints-language`, `select.ai-hints-category` and `input[name="ai-hints-mode"]` (values `missing` and `all`);
    - counts and split line: `.ai-hints-count` and `p.ai-hints-split`;
    - `details.ai-hints-more` with `select.ai-hints-size`;
    - Another language: `input.ai-hints-other` with a `datalist` of language names.
  - Step 2: the text boxes `textarea.ai-hints-message` and `textarea.ai-hints-copy-text`.
  - Step 3: `input.ai-hints-file` and `textarea.ai-hints-answer`.
  - Step 4:
    - `section.ai-hints-group[data-group]`, each holding `ul > li` rows with a checkbox;
    - `button.ai-hints-save`.
  - Footer: `p.ai-hints-progress`.
  - Status lines use `role="status"`.

**Behaviour (from the spec):**
- **Steps.** One step's body is open at a time. Pressing a step's head opens it and folds the others. A finished step's summary says what happened, for example `Part 1 of 3 downloaded`.
- **Step 1.**
  - On open, and on every language change, it calls `await app.prepare(code)` and only then shows the counts, reading `Loading <Lang> hints…` until then.
  - Any change in step 1 saves the part size to the device record, clears steps 3 and 4, and redraws step 2.
  - In `missing` mode with no word missing and no part open, step 2 shows `Every word in <Category> has <Lang> hints. Choose Check and fix all hints to have the AI look them over.` (`all categories` when no category is chosen) in place of its buttons.
  - **＋ Another language…** reveals the input. It accepts:
    - a name from `HINT_LANGUAGE_CODES` (a list of about 40 common codes in the module, named through `app.languageName`), matched case-insensitively;
    - or any code `canonicalHintLanguage` accepts.
  - It refuses English and anything else with `Choose a language from the list, or type its code, such as bn.`
  - **Start from the beginning** asks `window.confirm('Start <Lang> hints for <Category> from the beginning? Hints you saved stay.')`, then deletes this scope's progress.
- **Step 2.**
  - **Download for AI** (hidden when `saveFile` is null) and **Copy instead** (**Copy for AI** when `saveFile` is null):
    1. export `planParts(...).current`;
    2. `recordExport`, then write the progress;
    3. hand the file over, then open step 3.
  - A copy puts `hintsMessage({ copied: true })` followed by a blank line before the file text. When copying is blocked, the text appears in `textarea.ai-hints-copy-text`.
  - **Copy message** copies `hintsMessage({ copied: false })`.
  - **Skip to the next part** calls `setPartStatus(..., 'skipped')`.
  - When `done`:
    - in `missing` mode, the step shows the Done text;
    - in `all` mode, it shows `Done: the AI has looked at all <n> words.`;
    - either way, when `again` isn't empty it adds **Try those <n> again** (**Try that word again** when n is 1), which calls `startRound`.
- **Step 3.**
  - It reads the answer with `readHintsAnswer` and calls `findPartExport(data, exportId)`.
  - When the answer's scope differs from the pickers, step 1 switches to that scope first.
  - It then reviews against `current` built from `hintWords(app.vocabulary())`, for all categories, with `app.hintsOf`.
  - It shows `This is the answer for part <n>.` when the part is known.
  - **Import file…** goes through the hidden file input and `readFileText`, with the 2 MB limit from `MAX_EXCHANGE_CHARS`.
- **Step 4.**
  - Groups appear in this order: **New hints**, **Changed hints**, **Hints to remove**, **Please check**, **Couldn't use**. New, changed and couldn't-use start folded; the others start open.
  - Each row shows its change, for example `cook — laga mat` with `Thai: (none) → ทำอาหาร | tham aahaan`. A `check` row with `now` shows `Thai now: … · AI: …`.
  - **Save <n> hints** counts the ticked rows. It calls `await app.save(code, hintsPatch(...))`, then:
    1. `setPartStatus(part, 'saved')` when the part is known;
    2. the save message;
    3. clear steps 3 and 4, and open step 2.
  - While saving, every button is disabled and Escape is ignored, as `ai-exchange-dialog.js` does with `dataset.busy`.
- **Phones.** On phones the buttons are full width. The progress line stays visible below the open step.

- [ ] **Step 1: Write the failing tests** (jsdom; `HTMLDialogElement.prototype.showModal = function () { this.open = true }` as in `ai-content-guide.test.js`)

The fake `app` uses an in-memory `store` and a vocabulary generated in the test:
- category **Food** has 160 lines `(food 0)|mat0|` … `(food 159)|mat159|`;
- category **Verbs** has 2 lines.

`hintsOf` returns `['x']` for `food 0` only. `prepare` and `save` are `jest.fn`.

The tests, each named after the behaviour it checks:

- **`step 1 shows the counts and how the work is split`**
  - For Food, the counts are `159 words have no Thai hints` and `160 words`.
  - The split line is `The AI gets them in 2 parts of up to 150 words.`
  - `prepare` was called with `'th'` before the count text appeared.
- **`downloading twice gives the same words, and Skip moves to the next part`**
  - Two clicks on **Download for AI** make two `saveFile` calls whose `cues` match.
  - The step 2 title stays `Give part 1 of 2 to your AI`.
  - After **Skip to the next part**, it reads `Give part 2 of 2 to your AI`.
- **`a checked answer shows its groups, with Please check unticked and open`**
  - The answer gives hints to `food 1`, changes `food 0`'s, and adds `Verbs`' first word, which isn't in the part.
  - The groups are New hints (1), Changed hints (1) and Please check (1), and the Please check row is unticked.
  - The button reads `Save 2 hints`.
- **`saving sends the ticked hints and moves on to the next part`**
  - `app.save` gets `('th', { sharedHints: { th: { 'food 1': [...], 'food 0': [...] } } })`.
  - The progress line reads `Thai hints · Food · 1 of 2 parts saved`.
  - Step 2 opens on part 2.
- **`an answer for a part of another category switches step 1 to it`**
- **`without file saving only Copy for AI shows`**
- **`Another language… adds a language by name or code, and refuses English`**
  - `Bengali` and `bn` both add `bn` to `select.ai-hints-language`. `English` and `zz-qq-x` show the refusal.
- **`the window never shows technical words`**
  - This runs the whole flow, then joins `textContent` of every element except the `textarea`s.
  - It expects no match for `/\b(cue|cues|scope|snapshot|clash)\b/i` or `/\bJSON\b/`.
- **`a reload resumes at the same part`**
  - The test closes the window and opens it again with the same `store`, and step 2 still names part 2.

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest public/language/ai-hints-dialog.test.js --runInBand`
Expected: FAIL, "Cannot find module './ai-hints-dialog.js'".

- [ ] **Step 3: Implement `ai-hints-dialog.js`, the `readFileText` export and the `.ai-hints` CSS**

- [ ] **Step 4: Run the tests and watch them pass, then run the Ask AI suites**

Run: `npx jest public/language/ai-hints-dialog.test.js public/language/ask-ai.test.js public/language/ai-content-guide.test.js --runInBand`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/language/ai-hints-dialog.js public/language/ai-hints-dialog.test.js public/language/ask-ai.js public/language.css
git commit -m "AI hints: the Ask AI to write hints window"
```

---

### Task 4: Wire it into the app

**Files:**
- Modify: `public/language/user-data.js:48`. After the snapshots spec, add `{ key: key(`cupitor:aiHints:progress:${language}`), validate: object }`.
- Test: `public/language/user-data.test.mjs`
- Modify: `public/language.html:363`. Add the wand button inside `#vocabularyLanguages`, after the I know well label, in the same markup as `#vocabAskAiBtn` (line 766): `id="hintsAskAiBtn"`, `onclick="openAiHints()"`, title and aria-label `Ask AI to write hints`, `<i class="fas fa-magic">` and `<span class="ask-ai-btn-label">`.
- Modify: `public/language/language.js`. Add imports, then `openAiHints`, `_saveAiHints` and `_hintOverrideCounts` next to `openAskAi` (about line 26011), and add `window.openAiHints = openAiHints`.
- Create: `tests/browser/ai-hints.cjs`
- Modify: `/Users/satyendra.kumar/Personal-Projects/cupitor/.github/workflows/deploy-site.yml:195` and `:248`. Add `node tests/browser/ai-hints.cjs` after `ask-ai.cjs` in both blocks.

**Interfaces:**
- Consumes: `openAiHintsDialog(app)` from Task 3, and these `language.js` internals:
  - `_requireSelf()` (L2068) and `_vocabularyCatalogReady`;
  - `_vocabularyLookupChoices`, `_vocabularyLookupLanguage()` and `_vocabularyLanguageName` (L3727-3745);
  - `_loadSharedHintTranslations(code)` (L3882), `_sharedHintTranslations`, `_vocabularyCatalog` and `sharedVocabularyHints`;
  - `_getVocabularyMatcher()` and `_getVocabularyHintIndex(matcher, code)`;
  - `_ownVocabulary()` (L2103) and `_ownVocabularyCatalogForWrite()` (L3765);
  - `stageVocabularyEdits` with `_vocabularyHintEdits` and `_vocabSyncSnapshot`;
  - `_savePendingVocab()`, `_userData`, `_scopedKey` and `_installVocabularyCatalog()`;
  - `loadWholeVocabulary()`, `_refreshVocabPendingHint()`, `_familiarSearchLanguage()` and `doSearch`;
  - `export2txt` (L10820), `_inCupitorApp` (L25923), `_copyForAi` (L25912) and `_dsLangFromLocation`.
- Produces:
  - `window.openAiHints()`;
  - `_saveAiHints(code, patch) → Promise<void>`;
  - `_hintOverrideCounts(code) → key => number`.

**What the new `language.js` code does:**
- **`openAiHints()`**
  1. `if (!_requireSelf()) return`, so a guest gets `Set up your repo to save changes.`
  2. `await _vocabularyCatalogReady`.
  3. `languages = _vocabularyLookupChoices.filter(c => c !== 'en')`. The first choice is the I know well language, or `languages[0]` when that is English.
  4. Open the dialog with:
     - `vocabulary: _ownVocabulary` and `prepare: _loadSharedHintTranslations`;
     - `hintsOf: (code, key) => sharedVocabularyHints(_vocabularyCatalog, code, _sharedHintTranslations.get(code), key)`;
     - `overrides: _hintOverrideCounts`;
     - `store: _userData` and `progressKey: _scopedKey(`cupitor:aiHints:progress:${_dsLangFromLocation()}`)`;
     - `saveFile: _inCupitorApp() ? null : (text, name) => export2txt(text, name, 'application/json')`;
     - `copyText: _copyForAi` and `save: _saveAiHints`.
- **`_saveAiHints(code, patch)`** repeats the vocabulary editor's save tail (L4025, 4031-4033, 4036-4042) without the English-line branch:
  1. `_vocabularyHintEdits = stageVocabularyEdits(_vocabularyHintEdits, _ownVocabularyCatalogForWrite(), patch, _vocabSyncSnapshot)`;
  2. set the pending flag exactly as L4031 does;
  3. `_savePendingVocab()`, then `await _userData.flush()`;
  4. `_installVocabularyCatalog()`, then `loadWholeVocabulary()`, then `_refreshVocabPendingHint()`;
  5. refresh the familiar-language search as L4040-4042 does.
  - It first calls `_requireSelf()` and throws `Set up your repo to save changes.` when that fails.
- **`_hintOverrideCounts(code)`**
  - For each row of `_getVocabularyMatcher().rows` whose `index.groupFor(row.index)?.hintOverrides?.[code]` is set, it counts each `normalizeHint(cue, 'en')` of `vocabularyLineParts(row.line).hints`.

- [ ] **Step 1: Write the failing device-data test** in `user-data.test.mjs`, modelled on the snapshots test at line 60

```js
test('AI hints progress is a known device record, so a backup holding it can be restored', () => {
  const storage = { getItem: () => null, key: () => null, length: 0 }
  const spec = legacyUserDataKeys({ login: 'alice', repo: 'data', branch: 'main' }, 'swedish', storage)
    .find(item => item.key === 'cupitor:aiHints:progress:swedish@alice')
  assert.ok(spec, 'progress key is listed')
  spec.validate('{"version":1,"size":150,"scopes":{}}')
  assert.throws(() => spec.validate('[]'))
})
```

Run: `node --test public/language/user-data*.test.mjs`
Expected: FAIL, with "progress key is listed".

- [ ] **Step 2: Add the spec in `user-data.js`, then run the tests and watch them pass**

Run: `node --test public/language/user-data*.test.mjs`
Expected: PASS.

- [ ] **Step 3: Write the browser test `tests/browser/ai-hints.cjs`**

Model it on `tests/browser/ask-ai.cjs`: the same `verify(browser, width)` at 1280 and 390, `serveFixtures`, the account in `localStorage`, the blocked clipboard, `shot()` and `fits()`.

Add these routes after `serveFixtures` (later routes win):
- `**/vocabulary-hints/languages.txt` returns `th`;
- `**/vocabulary-hints/th.txt` returns `colorful = มีสีสัน | mii sii san\n`.

The steps:
1. **Open from the wand.**
   - Choose **I know well → Thai**, using `selectKnownLanguage` from `language-dialogs.cjs`, which also works on phones.
   - `#hintsAskAiBtn` passes `checkButton` (the label is hidden at 390 px). Click it.
2. **Check the counts.**
   - Choose **Words from → Weather**. Expect `3 words have no Thai hints` and `The AI gets them in 1 part of up to 150 words.`
3. **Download twice.**
   - Download, expecting the file name `Weather - Thai hints 1 of 1.json`, and parse it to the keys `['hail verb', 'hail', 'pastures']`.
   - Download again and expect the same keys.
4. **Paste an answer.** Paste a fenced answer built from the file's header with:
   - `hail` → `['ลูกเห็บ', 'luuk hep']`;
   - `pastures` → `['ทุ่งหญ้า', 'thung yaa']`;
   - `colorful` → `['สีสด']`, which is outside the part.

   Press **Check the answer**. Expect New hints (2) and Please check (1), unticked, then take a screenshot.
5. **Save.**
   - Press **Save 2 hints**.
   - Expect `Saved Thai hints for 2 words on this device. Press Sync vocabulary to send them to GitHub.`
   - The Sync vocabulary control shows `(2)`. Find its selector from `_refreshVocabPendingHint` (L2219).
6. **Done.** Step 2 shows `Done: 2 of 3 words in Weather now have Thai hints. 1 still has none.` and **Try that word again**.
7. **Search.** Close the window and search `luuk hep`. Expect a match showing `hagel`.
8. **Resume.** Reload, reopen, and step 2 still shows Done for Weather.
9. **Cache.** Switch **Hints in** to Hindi and back to Thai. The counts must match those in step 6 (Review Focus 5).
10. **Phone.** At 390 px, exactly one `.ai-hints-step-body` is visible at a time.

Collect `assert.deepEqual(errors, [])` from page errors, and take a screenshot at each step.

- [ ] **Step 4: Run the browser test and watch it fail**

Run: `node tests/browser/ai-hints.cjs`
Expected: FAIL, waiting for `#hintsAskAiBtn`.

- [ ] **Step 5: Add the button and the `language.js` wiring, then run it again**

Run: `node tests/browser/ai-hints.cjs`
Expected: `1280px: …passed` and `390px: …passed`.

- [ ] **Step 6: Add the test to `deploy-site.yml`**

- [ ] **Step 7: Run the neighbouring browser tests, one at a time**

Run them one after another, never at once:
- `node tests/browser/ask-ai.cjs`
- `node tests/browser/ai-exchange.cjs`
- `node tests/browser/language-dialogs.cjs`
- `node tests/browser/vocabulary-stop-words.cjs`

Expected: each passes.

- [ ] **Step 8: Commit**

```bash
git add public/language/user-data.js public/language/user-data.test.mjs public/language.html public/language/language.js tests/browser/ai-hints.cjs /Users/satyendra.kumar/Personal-Projects/cupitor/.github/workflows/deploy-site.yml
git commit -m "AI hints: open the window from I know well and save through Sync vocabulary"
```

---

### Task 5: The guide

**Files:**
- Modify: `public/language/skills/cupitor-language-content/SKILL.md`:
  - section 4 (line 561): a new `### Ask AI to write hints` subsection before `### Bring it into the app`;
  - "For learners" (line 12): name **Ask AI to write hints**;
  - section 4's last paragraph (lines 632-638): point to the button first.
- Test: `public/language/ai-content-guide.test.js`

**Interfaces:**
- Consumes: `hintsInstructions`, `readHintsAnswer` and `reviewHints` from Task 2.

The new subsection, for the AI, repeats rules 5, 6, 7 and 8 verbatim. It shows one answer example marked `<!-- validated: hints-answer swedish -->`, a fenced JSON block with a `hints` header and three cues: one added, one changed, one `"hints": []`. For learners, it gives the four steps in one short paragraph each.

- [ ] **Step 1: Write the failing tests**

```js
test('the guide repeats the rules the hints file gives the AI, and names the button', () => {
  const rules = hintsInstructions({ language: 'swedish', hintLanguage: 'th', languageName: 'Thai', scope: {}, exportId: 'e1' })
  for (const rule of rules.slice(4)) expect(guide).toContain(rule)
  expect(guide).toContain('**Ask AI to write hints**')
})

test('the hints answer example reads as one answer with an added, a changed and a cleared word', () => {
  const [{ text }] = examples('hints-answer')
  const { rows } = readHintsAnswer(text, { language: 'swedish', hintLanguage: 'th', nameOf: c => c })
  expect(rows.map(r => [r.cue, r.hints.length > 0])).toEqual([['cook', true], ['stove', true], ['pan', false]])
})
```

Run: `npx jest public/language/ai-content-guide.test.js --runInBand`
Expected: FAIL, with the first missing rule.

- [ ] **Step 2: Write the subsection, then run the tests and watch them pass**

Run: `npx jest public/language/ai-content-guide.test.js --runInBand`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add public/language/skills/cupitor-language-content/SKILL.md public/language/ai-content-guide.test.js
git commit -m "Guide: adding hints with Ask AI to write hints"
```

---

### Task 6: Real data, the full run, screenshots

**Files:** none committed. The probe script lives in the scratchpad.

- [ ] **Step 1: Run the real-data probe**

Write a node script in the scratchpad that:
1. fetches `https://trexsatya.github.io/db/language/swedish/vocabulary.txt` and `https://trexsatya.github.io/db/language/shared/vocabulary-hints/th.txt`;
2. reads them with `parseVocabularyFile` and `parseVocabularyHintTranslations`;
3. runs `hintWords` and `planParts` in `missing` mode at size 150;
4. exports the first part of one category with `exportHintsPart`.

Run it outside the sandbox only if fetching is refused; the allowed domain is `trexsatya.github.io`.

Expected:
- about 8,500 words, and about 4,400 of them missing Thai hints, which is 30 parts;
- the one-category file under 100 KB.

Record the real numbers in the ledger, because the data changes.

- [ ] **Step 2: Run the full suite, one command at a time**

Run:
- `npx jest public/language public/github-utils.test.js --runInBand --silent`
- `node --test public/language/user-data*.test.mjs public/language/word-map-library.test.mjs`
- `npm run build`

Expected: all pass, and the build succeeds.

- [ ] **Step 3: Run the browser tests against the build**

Run them one at a time with `CUPITOR_TEST_ASSETS` pointing at the build:
- `node tests/browser/ai-hints.cjs`
- `node tests/browser/ask-ai.cjs`

Expected: both pass.

- [ ] **Step 4: Collect the screenshots**

Gather the step screenshots at 1280 and 390 from `test-results/ai-hints-*.png` for the pull request.
