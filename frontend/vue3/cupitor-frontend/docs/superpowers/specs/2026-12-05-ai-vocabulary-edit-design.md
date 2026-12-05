# Ask AI to update vocabulary

## Why

An AI can add new vocabulary lines (**Ask AI to write vocabulary**). It can
also write hints in other languages (**Ask AI to write hints**). But there
is no safe way to have an AI work on the lines a learner already has.

The learner wants an AI to do five jobs on their vocabulary:

- fix spelling and English hints;
- add missing forms;
- merge repeats;
- split lines that hold two meanings;
- move lines to a better category.

The learner's own data shows why. Of 9,385 lines, 1,607 forms appear in more
than one line. 301 of those repeats are inside one category; 1,306 are across
categories. For example, `vakna` is in both **Everyday Life** and **Sleep and
rest**.

## Goals

- The **Ask AI to write vocabulary** dialog gets a **New / Update** toggle
  (the learner's choice). **New** is today's dialog, unchanged.
- **Update** covers all five jobs. It works like **Ask AI to write hints**
  and **Edit with AI** for word maps:
  - four numbered steps;
  - the app's own words;
  - a changes-only answer;
  - a check before anything is kept.
- The AI works on one category at a time, in parts. Every line in the file
  says which category it is in.
- With each part, the AI also gets the lines elsewhere that repeat one of
  its forms: in other categories, or in the category's other parts. That
  way it can suggest merges across parts and across categories.
- A merge across categories is never applied unless the learner ticks it.
- Ticked changes are saved on this device like any vocabulary edit, and
  **Sync vocabulary** sends them to GitHub.
- A changed line keeps its hints in other languages unless its English hint
  changed (the learner's choice).
- Straight after saving, the learner can have AI fix the hints of the lines
  whose English hint changed, for all their languages in one round, in the
  same dialog (the learner's request).
- Works at phone widths and in the installed app (copy instead of
  download).

## Non-goals

- Adding new words. **Ask AI to write vocabulary** does that.
- New hints in other languages for lines that have none, including the new
  lines a split makes. **Ask AI to write hints** does that.
- Lines that were already waiting for a hint check before the edit.
- The Expansions category, and lines without an English hint (8 such lines
  outside Expansions in the learner's data).
- Lines from another user's data, which the learner can't save.
- Renaming or deleting categories.

## Anti-goals (a failure even if everything else works)

- A line the answer leaves out disappears.
- A line that is only changed or moved loses its id, and with it its own
  hints in other languages.
- An AI edit replaces something the learner changed after downloading,
  without the learner seeing it.
- A merge across categories is applied without the learner ticking it.
- A line whose English hint didn't change stops showing its hints in other
  languages.
- Anything is kept before the learner presses Save.

## Constraints

- Vocabulary is `{ [category]: lines }`. A line is
  `(english hint, …)|form|form|`. The rules are in guide section 1, "Line
  format".
- **Line ids.**
  - Lines keep a stable id (`vocabulary-entries.js`). The file stores it as
    a hidden `\t[entry:…]` marker, and the app keeps it in memory.
  - 9,535 of the learner's 9,707 lines already carry one. The app gives the
    rest an id when it loads.
  - `spliceVocabularyEntries` keeps a line's id only for a one-to-one edit.
    Anything else gets a new id.
  - `setVocabularyEntryId` can put an id back on a line.
- **Hints in other languages.**
  - A line's own hints are saved against its id, in a hint record that
    also keeps a copy of the line (catalog groups,
    `synchronizeVocabularyGroups`).
  - 2,798 of the learner's lines have their own hints, in up to 9 languages
    (French on 2,478 of them). The line's own hints win over the shared hints
    for its English hint.
  - When a line's English hint or forms differ from the record's copy, the line
    waits for a check (`vocabularyHintContentChanged`). Until it is checked
    in a language, it shows no hints in that language at all, not even
    shared ones (`createVocabularyHintIndex`). Checking is done one line
    and one language at a time, in the vocabulary editor.
  - Updating the record's copy together with the line avoids the check.
    The vocabulary editor's English-hint save already stages the line and
    its record together (`_stageVocabularyHintPatch`).
  - When a line is removed, its own hints go.
  - **Ask AI to write hints** writes shared hints for an English hint, one
    language at a time. It doesn't change a line's own hints or check a
    waiting line.
- **Saving.**
  - Line edits are held on this device per category
    (`window._vocabDirtyCategories`, `_savePendingVocab`).
  - **Sync vocabulary** commits them with an id-aware merge
    (`mergeIdentifiedVocabulary`).
  - Another user's lines (`window._vocabularyReadOnly`,
    `window._vocabularyOtherCategories`) are never saved. `_ownVocabulary()`
    leaves them out.
- **Shared code.**
  - **Ask AI to write vocabulary** is `openAskAiDialog` (`ask-ai.js`),
    opened by `openAskAi('vocabulary')` from `#vocabAskAiBtn`. It is a
    prompt to copy, the guide, and an import box. The same dialog also
    serves playlists and word maps, which get no toggle.
  - Update builds on the shared four-step parts (`ai-steps.js`) and the
    parts logic of the hints window (`ai-hints-parts.js`). Today
    `stepsWindow` makes its own dialog. Update needs the same steps inside
    the Ask AI dialog, including the guard that stops Escape from closing
    it mid-save.
  - Answers are read as AI exchange blocks (`findJsonObjects`, saved copy at
    download, clashes, items left out stay).
- Every AI feature can be limited to one category and split into parts.
- **Real sizes.**
  - A part of 100 lines brings in up to 84 related lines. The biggest is
    part 1 of "Communication and language", and its file is about 21 KB.
  - The largest category, "Feelings, emotions", has 496 lines.
  - 376 pairs of lines repeat a form inside one category; 43 of those pairs
    fall into different parts of 100.

## Approaches

- **A. Guided steps like hints and word maps (picked).** It is the flow
  learners already know. It carries line ids and their own hints through
  changes, moves, merges and splits, and it protects the learner's own later
  edits. The learner chose to put these steps in the **Ask AI to write
  vocabulary** dialog, behind a **New / Update** toggle, rather than in a
  window of their own.
- **B. A vocabulary type in the AI exchange window.** Its single picker can't
  hold a category and the job choices, and it is the less friendly window.
- **C. The AI returns the whole category and the app compares it.** A line
  the AI drops by accident looks like a deletion. Rewritten lines lose their
  ids and their own hints. Merges across categories can't be expressed.
- **Fixing hints after an edit: a second choice inside Update (picked, my
  call).** Reusing **Ask AI to write hints** wouldn't fix these lines. It
  writes shared hints one language at a time, and shared hints don't reach
  a line that has its own hints or is waiting for a check. Update's own
  hint check handles all languages in one file and checks the lines as it
  saves.

## Design

### Where it opens

- From **Ask AI to write vocabulary** in **Add to Vocabulary**
  (`#vocabAskAiBtn`), as today. The button stays as it is.
- Under the dialog's heading is a toggle: **New** | **Update** (the
  learner's choice).
  - **New** shows today's content: the prompt, the guide and the import
    box.
  - **Update** shows the four steps below in its place, and the heading
    reads **Ask AI to update vocabulary** *(my call)*.
  - The dialog opens on **New** the first time, then on the side used last
    on this device *(my call)*.
  - Switching back and forth keeps each side as it was until the dialog
    closes *(my call)*. The toggle is disabled while Update is saving.
- Update needs the learner's own data repository, like other vocabulary
  saves. Without one, choosing **Update** shows "Set up your repo to save
  changes." and the dialog stays on **New**.

### Update

Four numbered steps, one open at a time, and a progress line at the
bottom, as in the hints window.

```
Ask AI to update vocabulary                                   ✕
          [ New | Update ]
───────────────────────────────────────────────────────────────
1  What should the AI do?
     Update  (•) Lines   ( ) Hints of 3 lines with a new English hint
     Lines from [ Sleep and rest        ▾ ]
     ☑ Fix spelling and English hints
     ☑ Add missing forms
     ☑ Merge repeats
     ☑ Split lines with two meanings
     ☑ Move lines to a better category
     The AI gets the 214 lines in Sleep and rest in 3 parts of up to 100.
     Anything else? [ use Swedish spelling from SAOL          ]
     ▸ More options
2  Give it to your AI           [Download for AI] [Copy instead]
3  Bring back the AI's answer   [Import file…] or paste
4  Check and save
     ▸ Changed lines (18)  ▸ Moved lines (3)  ▸ Merged lines (2)
     ▸ Split lines (1)  ▾ Please check (4)  ▸ Couldn't use (1)
     [ Save 24 changes ]
Sleep and rest · 1 of 3 parts saved
```

#### 1. What should the AI do?

- **Update: Lines / Hints of N lines with a new English hint.** This choice
  shows only while some lines wait for a hint check after an AI edit. With
  **Hints**, step 1 shows the hint-check choices instead, and steps 2 to 4
  work with the hint-check file (see Checking hints with AI). Otherwise
  Update works on lines.
- **Lines from [category]**: one category at a time. The categories offered
  are the learner's own categories that have lines with an English hint.
- **The five jobs**, all ticked the first time *(my call)*. At least one is
  needed:
  - **Fix spelling and English hints**
  - **Add missing forms**
  - **Merge repeats**
  - **Split lines with two meanings**
  - **Move lines to a better category**
- **Anything else?**: an optional line passed to the AI as the learner's
  own request.
- A line says how the category is split: "The AI gets the 214 lines in
  Sleep and rest in 3 parts of up to 100."
- **More options**:
  - **Lines in each part**: 50, 100 or 150, default 100 *(my call: lines
    with all their forms are longer than hints, and related lines come
    along)*.
  - **Start from the beginning**.
- The category and jobs are remembered on the device.

#### 2. Give it to your AI

- The same steps and wording as the hints window:
  - **Download for AI** and **Copy instead**. The installed app shows
    **Copy for AI** only.
  - A message to send with the file, and **Copy message**.
- Downloading again gives the same part until its answer is saved. **Skip
  to the next part** moves on without it. Skipped lines come back after
  every other line, through **Try those N again**.

#### 3. Bring back the AI's answer

- **Import file…**, or paste and press **Check the answer**.
- The learner's own file pasted back is refused, as for hints.
- An answer for another language is refused in plain words.
- An answer for another category is checked for that category, using its
  saved copy.
- An answer this device has no saved copy for (made on another device, or
  older than the two kept downloads) is matched to the current lines by
  id. Every row then goes to **Please check** *(my call)*.

#### 4. Check and save

Each merge and each split is one row. It holds every line it touches, so
nothing needs ticking in pairs.

| Group | Starts | Shown | A row shows |
| --- | --- | --- | --- |
| **Changed lines** | ticked | folded | the line before and after |
| **Moved lines** | ticked | folded | the line, from category → to category (and its new text, if it changes too) |
| **Merged lines** | ticked | open | the lines merged away, and the line kept, before and after |
| **Split lines** | ticked | open | the line before, and the lines after, each with its category |
| **Please check**, each with its reason | unticked | open | as above |
| **Couldn't use**, each with its reason | can't be ticked | folded | the AI's text and the reason |

- **Please check** reasons:
  - "This merges lines from different categories."
  - "You changed this line after downloading the file."
  - "This answer came from another device or an older file, so the app
    can't tell whether you changed this since."
  - "You didn't ask for this." (see What each job may change)
  - "This line is in Sleep and rest." or "This line is in another part of
    Sleep and rest." This is for a change to a related line outside a
    merge.
  - "This makes a new category, Sleep." This is for a move or split into a
    category that doesn't exist.
- **Couldn't use** reasons, in plain words:
  - "A line needs an English hint in brackets first."
  - "Brackets must be balanced in each part of the line."
  - "A line can't start with #."
  - "A line can't contain =."
  - "Leave out spaces next to |."
  - "Each form needs at least two letters."
  - "This line isn't in the file you gave the AI."
  - "You removed this line after downloading the file."
  - "A line can't be merged into itself."
- **Save N changes**:
  - It keeps the ticked rows on this device and updates search.
  - It marks the part saved; unticked rows come back through **Try those N
    again**.
  - The status reads: "Saved 24 changes on this device. Press Sync
    vocabulary to send them to GitHub."
  - When some saved lines got a new English hint, it adds: "3 lines got a
    new English hint, so their hints in other languages need checking."
    and a **Check their hints with AI** button (see Checking hints with
    AI).
- A row whose English hint changes says so: "Its hints in French, Hindi
  and 7 more languages will need checking." The count is the languages the
  line has hints in.

### What each job may change *(my call)*

| Job | The AI may |
| --- | --- |
| **Fix spelling and English hints** | change or remove a form; change the English hint |
| **Add missing forms** | add forms to a line |
| **Merge repeats** | merge lines: one is kept (and may change), the others go |
| **Split lines with two meanings** | turn one line into two or more |
| **Move lines to a better category** | change a line's category |

- A changed line is compared with the line it was:
  - forms only added → **Add missing forms**;
  - any form changed or removed, or the English hint changed → **Fix
    spelling and English hints**;
  - both at once → both jobs.
- A change no ticked job covers goes to **Please check**, unticked, with
  "You didn't ask for this." The learner can still tick it, which suits a
  request typed in **Anything else?**.
- **Related lines** (from other categories or other parts) may take part in
  merges.
  - In a merge, a related line can be the line kept or a line merged away.
  - Any other change to a related line goes to **Please check**, unticked.
- Bare removals (a line removed without being merged into another) are
  not offered. They go to **Couldn't use** with "To remove a line, merge it
  into the line that stays."

### Saving *(my call, where marked)*

- Only the learner's own lines are ever changed. Related lines are only
  ever the learner's own lines.
- **Hints in other languages follow the English hint** (the learner's
  choice).
  - When a saved line has the same English hint as before, its hints keep
    working: forms added, fixed or removed, a move, a merge's kept line, a
    split's source line. The save stages the line's hint record with the
    new line and the line's id, the way the vocabulary editor's
    English-hint save does, so the line doesn't wait for a check, now or
    at Sync. A line that was already waiting for a check keeps waiting in
    the same languages.
  - When the English hint changed, the line waits for a check in each
    language, as today.
- **A changed line** keeps its id.
- **A moved line** keeps its id in its new category. It goes at the end of
  that category.
- **A merge** keeps the kept line's id. The lines merged away are removed,
  together with their own hints, as when a line is deleted today. The row
  says so when a removed line has its own hints in another language.
- **A split**:
  - The source line keeps its id, with its new text.
  - Each new line gets a new id and goes right after the source line, or at
    the end of another category *(my call)*.
- A move or split into a category that doesn't exist creates that category
  once ticked.
- After saving, the touched categories are marked as changed. The
  pending-vocabulary record and search are updated, and **Sync vocabulary**
  shows the count, as for any edit.

### Checking hints with AI (the learner's request)

This lets the learner fix, straight after saving, the hints of lines whose
English hint the AI changed.

- **Where it opens.** It is the **Hints** choice in Update's step 1, in the
  same dialog.
  - **Check their hints with AI** in the save message picks **Hints**, with
    those lines, and opens step 2.
  - The **Hints** choice stays in step 1 until every waiting line is
    checked *(my call: so the learner can come back to it later)*.
- **The steps.** The same four steps, with step 1 for hints:

```
Ask AI to update vocabulary                                   ✕
          [ New | Update ]
───────────────────────────────────────────────────────────────
1  What should the AI do?
     Update  ( ) Lines   (•) Hints of 3 lines with a new English hint
     Lines from [ All waiting lines   ▾ ]
     ☑ (wake up early)|vakna tidigt|            was (wake early)
     ☑ (short nap)|tupplur|                     was (nap)
     ☑ (go to bed)|gå och lägga sig|            was (lie down)
     Languages  ☑ French  ☑ Hindi  ☑ Thai  … 9 in all
2  Give it to your AI           [Download for AI] [Copy instead]
3  Bring back the AI's answer   [Import file…] or paste
4  Check and save
     ▾ Changed hints (11)
        (short nap)|tupplur|   French   sieste → petite sieste
     ▸ Hints that still fit (16)
     [ Save 27 hints ]
```

#### 1. What should the AI do? (Hints)

- **The lines** are those waiting for a check because an AI edit changed
  their English hint. Each one shows its old English hint, and all start
  ticked.
- **Lines from** narrows them to one category; the default is all
  waiting lines.
- **Languages** lists each of the learner's hint languages that at least
  one of these lines had hints in. All start ticked.
- Parts of up to 50 lines *(my call)*.

#### The file

```json
{
  "instructions": ["…"],
  "cupitor": "vocabulary-hint-check", "version": 1, "language": "swedish",
  "scope": { "languages": ["fr", "hi", "th"], "category": "", "part": 1, "parts": 1 },
  "exportId": "p4x9…",
  "lines": [
    { "id": "b71e44d0", "category": "Sleep and rest",
      "before": "(nap)|tupplur|", "line": "(short nap)|tupplur|",
      "hints": { "fr": ["sieste"], "hi": ["झपकी"], "th": [] } }
  ]
}
```

- `before` is the line before the AI edit, and `line` is the line now.
- `hints` gives the hints the line showed before the edit, in each chosen
  language. That is its own hints, or otherwise the shared hints for its old
  English hint. An empty list means it had none.
- The instructions ask the AI to give every line, in every language, the
  hints that fit its new line. This includes hints that stay the same, so
  the learner can confirm them in one go.
- The answer format is
  `{"id": "b71e44d0", "hints": {"fr": ["petite sieste"], "hi": ["झपकी"], "th": ["งีบสั้น"]}}`.
- A line or language left out stays waiting.
- Ids follow the same rule as in the vocabulary file.

#### 4. Check and save

- Each row is one line in one language, showing its hints before and
  after.

| Group | Starts | Shown |
| --- | --- | --- |
| **Changed hints** | ticked | open |
| **Hints that still fit** (unchanged) | ticked | folded |
| **Please check**, each with its reason | unticked | open |
| **Couldn't use**, each with its reason | can't be ticked | folded |

- **Please check** reasons are the same as for vocabulary: a change after
  downloading (to the line or its hints), or no saved copy on this device.
- **Couldn't use** reasons:
  - a language that wasn't chosen;
  - a line that isn't in the file;
  - a line that was removed since;
  - empty or unusable hints, using the hints window's rules (`cleanHints`).
- **Save N hints**:
  - Each ticked row becomes the line's own hints in that language and marks
    the line checked in that language. This is the same change the
    vocabulary editor makes when the learner saves a line's hints there.
  - Unticked rows stay waiting. They can be checked later, here or in the
    vocabulary editor.
  - The status reads: "Checked hints for 3 lines on this device. Press Sync
    vocabulary to send them to GitHub."

### The file

```json
{
  "instructions": ["…"],
  "cupitor": "vocabulary", "version": 1, "language": "swedish",
  "scope": { "category": "Sleep and rest", "jobs": ["spelling", "forms", "merge", "split", "move"], "part": 1, "parts": 3, "request": "use Swedish spelling from SAOL" },
  "exportId": "k2m8…",
  "categories": ["Everyday Life", "Sleep and rest", "Time", "…"],
  "lines": [
    { "id": "3f9a01c2", "category": "Sleep and rest", "line": "(fall asleep)|slockna|somna|" },
    { "id": "b71e44d0", "category": "Sleep and rest", "line": "(wake up)|vakna|" }
  ],
  "related": [
    { "id": "0c5d9e3a", "category": "Everyday Life", "line": "(wake up)|vakna|morna( sig)|" }
  ]
}
```

- **Fields.**
  - `lines` are the part's lines.
  - `related` are the lines outside the part that repeat one of their forms
    (ignoring case, bracket hints and expansion markers). They come from
    other categories and from the category's other parts.
  - Every line carries its category.
  - `categories` lists every category the learner can move a line to.
- **Ids** *(my call)*.
  - A line's `id` is the start of its real id: the first 8 characters after
    `entry-`, or more when two lines start the same way. None of the
    learner's 9,535 ids share their first 8 characters.
  - This lets an answer find its lines even when this device has no saved
    copy of the download.
  - Every line has a real id by the time it is downloaded, because the app
    gives new lines one when it loads.
- **The instructions in the file** say how to reply with one JSON block
  whose header is copied from the file and that lists only changes:
  - **a changed line**: `{"id": "b71e44d0", "line": "(wake up)|vakna|vaknar|vaknade|vaknat|"}`,
    with the whole new line;
  - **a moved line**: `{"id": "b71e44d0", "category": "Everyday Life"}`,
    which can come with `"line"`;
  - **a merge**: `{"id": "0c5d9e3a", "mergeInto": "b71e44d0"}` removes the
    first line and keeps the second. To give the kept line the forms it
    gains, list it as a changed line too;
  - **a split**: list the source line as a changed line holding its first
    meaning, and add each other meaning as
    `{"splitFrom": "3f9a01c2", "line": "…", "category": "…"}`. `category`
    defaults to the source's.
- Lines left out stay as they are.
- New lines follow guide section 1's line format.
- The rules ask the AI not to add new words or remove lines except by
  merging.
- The file name says the category and the part, for example
  `Sleep and rest - vocabulary edit 1 of 3.json`.

### Storage

- The saved copy of each download and the parts progress live in one
  device record, `cupitor:aiVocabulary:progress:<language>`.
  - The saved copy holds each file id's real line id, category and line
    text.
  - The record is registered for device backup and restore.
- Each part keeps its last two downloads until **Start from the beginning**
  for that category.
- The same record lists the lines waiting for a hint check after an AI
  edit, and keeps the saved copies of hint-check downloads.
  - A saved copy holds each line's text and its hints in each chosen
    language.
  - A line drops off the list once it is checked in every language it
    waits in, whether here or in the vocabulary editor, or once it is
    removed.

### Guide

Section 1 gets a part on **Update** in **Ask AI to write vocabulary**,
covering lines and the hint check, after "Bring it into the app". The rules
in both files and the guide must match; the guide test checks this, as it
does for hints and word maps.

## Left to the builder

- The exact wording of a row's before/after lines.
- The exact rule for "related": which forms count, and a cap if a part pulls
  in too many.
- How the save in `language.js` is split between pure helpers and the page.
- Labels beyond those quoted here, and the file name pattern.
- How the steps are built inside the Ask AI dialog: for example, splitting
  `stepsWindow` into the dialog and the steps it holds.
- How a hint-check row lays out a line with many languages on a phone.
- Which languages count as "had hints" for a line: its own hints, the
  shared hints for its old English hint, or both.

## Testing

- Unit tests:
  - parts: which lines are offered, parts and progress, related lines found
    across categories, another user's lines left out;
  - the file: header, instructions, a category on every line, `categories`,
    `related`;
  - reading the answer: refusals, numbers as text, the learner's own file;
  - review:
    - each group;
    - merges inside one category versus across categories;
    - splits and moves into a new category;
    - clashes and the no-saved-copy case;
    - the job of each change, and changes no ticked job covers;
    - related lines outside a merge;
    - each Couldn't use reason;
    - lines left out unchanged;
  - saving: ids kept for changed lines, moved lines and a merge's kept line;
    a split's source keeps its id; new lines get new ids and go in the right
    place; another user's lines are never touched; nothing saved before
    Save;
  - hints after saving:
    - a line with the same English hint keeps its hints in other
      languages, both straight away and after Sync, including a line whose
      hint record has no id yet;
    - a line with a new English hint waits for a check, and the waiting
      list records it;
  - checking hints:
    - which lines and languages are offered, and the parts;
    - the file and the answer;
    - each review group;
    - saving writes the line's own hints and marks it checked in that
      language only;
    - unticked rows stay waiting;
    - the waiting list shrinks after a check here or in the vocabulary
      editor.
  - the toggle: opens on **New** the first time, then on the side used
    last; each side keeps its state when switching; **Update** without the
    learner's own repository shows the setup message and stays on **New**;
    playlists and word maps show no toggle.
- **New** keeps working as today; its existing tests stay green.
- A wording test: no screen text says cue, scope, snapshot, clash or JSON.
- A browser test at desktop and phone widths. It goes: open **Ask AI to
  write vocabulary** from Add to Vocabulary, switch to **Update**, pick a
  category, download, paste an answer, check the groups, Save, see the
  count on **Sync vocabulary**, and find a fixed line in search. The answer
  has:
  - a spelling fix and an added form;
  - a merge inside the category, and one across categories (unticked);
  - a split;
  - a move;
  - a new English hint on one line, which is then fixed through **Check
    their hints with AI**, after which a Hindi search finds that line
    again.
- The guide test keeps the file's rules and section 1 in step.
- A probe on the real Swedish data: the largest category, its parts, the
  related lines per part, and the file size.
- Before/after screenshots of each step.

## Delivery

One pull request, on top of `feat/ai-exchange` (the learner's choice).
