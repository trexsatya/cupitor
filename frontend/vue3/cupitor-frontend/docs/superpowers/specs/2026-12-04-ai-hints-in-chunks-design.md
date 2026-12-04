# Ask AI to write hints: fill, fix and start hint languages with an AI

## Why

Learners search their vocabulary by typing a word from a language they know
well (**I know well → Hindi**, then search `peena` to find *dricka*). That
works only for English cues that have hints in that language. The Swedish
vocabulary has 8,509 distinct cues across 9,394 lines:

| Hint language | Cues with hints | Missing |
| --- | --- | --- |
| Hindi | 97% | 291 |
| French, German | 69% | about 2,600 |
| Thai, Ukrainian | 48% | about 4,400 |

Today hints change only through the GitHub hint files
(`db/language/shared/vocabulary-hints/<code>.txt`) or one line at a time in
the vocabulary editor. The learner wants an AI to do three jobs: fill missing
hints, fix wrong ones, and start a new familiar language. There are far too
many cues for one AI reply, so the work goes in parts, and (as for every AI
feature in the app) it can be limited to one category.

## Goals

- One flow covers all three jobs.
- A learner who has never used AI exchange can finish a part on their own:
  one window, numbered steps, the app's own words, nothing technical to read.
- The learner picks the hint language and, if they like, one category. The
  app splits the words into parts, walks through them one after another and
  remembers where it got to.
- Each part goes to the AI as a file with its rules inside. The AI answers
  with changes only. The learner checks them and saves the ones they tick.
- Saved hints go where **Edit vocabulary hints** puts shared hints, and
  **Sync vocabulary (N)** sends them to GitHub.
- Works at phone widths and in the installed app (copy instead of download).

## Non-goals

- Per-line hint overrides (`hintOverrides`). Hints are exchanged per English
  cue, the shared hints the editor already edits.
- Writing the GitHub hint files or `languages.txt`.
- English as a hint language: changing English cues changes the vocabulary
  lines themselves.
- Catalog meanings and examples.

## Anti-goals (a failure even if everything else works)

- A word the AI leaves out loses its hints.
- An AI edit replaces a hint the learner changed after downloading, without
  the learner seeing it.
- Parts skip or repeat words in a way the learner can't predict.
- A wrong or half answer is saved without the learner checking it.
- The learner has to read JSON, know language codes, or learn words like
  "cue", "scope" or "snapshot" to finish a part.

## Constraints

- Builds on AI exchange as it is on `feat/ai-exchange`:
  - the core review (`reviewExchange`: snapshots, clashes, explicit removal, cues left out stay);
  - **Download for AI** / **Copy instead**, and copy only in the installed app;
  - reading several blocks in one reply;
  - the rule that every AI feature can be limited to a category and split into chunks.
- A cue's current hints for a language are `sharedVocabularyHints(catalog,
  language, translations, cue)`: the catalog's `sharedHints[language][cue]`
  when present (an empty list counts), otherwise the hint file's translation.
  The cue key is `normalizeHint(cue, 'en')`.
- Writing uses `stageVocabularyEdits` with `patch.sharedHints = {[language]:
  {[cue]: hints}}`, exactly as the vocabulary editor saves shared hints. The
  edits stay pending (and survive a reload through `_savePendingVocab`) until
  **Sync vocabulary (N)**.
- A line with its own override for the language (`hintOverrides[language]`)
  shows that override, not the cue's shared hints.
- Language codes must pass the catalog's check (BCP 47, canonical form). The
  **I know well** list already includes every language that has shared hints
  in the catalog, so a new language appears there once it has hints.
- Real data: 175 categories, median 27 lines, largest 496.

## Approaches

- **A. Hints as an AI exchange content type (picked).** Download a part, the
  AI answers with changes, check, save, next part. It reuses the review and
  clash detection that playlists already have, and the check is what keeps
  a bad AI edit from replacing a good hint unseen. It takes a few more
  clicks per part; a guided window keeps those clicks obvious.
- **B. An Ask AI prompt and a direct import.** Quicker, but there is no
  review, so fixing wrong hints risks silently overwriting good ones.
- **C. Whole hint files.** The AI returns a full hint file and the app
  replaces it on GitHub. The app cannot write those files, and in-app shared
  hints would still win over the file.

## Design

### Words on screen

Edit vocabulary hints already calls a line's English part its **English
hint** ("Applies to entries with the same English hint"). The hints window
uses the same plain words: "words", "English hint", "Thai hints", "part 1
of 3", "Please check". It never shows "cue", "scope", "snapshot", "clash",
"export" or JSON.

### Where it opens

- A magic wand button, **Ask AI to write hints**, next to the **I know well**
  picker. It keeps its label on phones too (it sits in the search Options menu there).
- It opens with the **I know well** language chosen. When that is English,
  it opens on the first other language that has hints.
- **One way in** *(my call)*: AI exchange's Content list doesn't get a Hints
  entry. There is one place to learn, and AI exchange's single picker can't
  hold the choices hints need. Underneath, the window uses AI exchange's
  file, changes-only review and safety checks.

### The window

Four numbered steps. The step the learner is on is open. Done steps fold
to one line that says what happened ("Part 1 of 3 downloaded") and can be
opened again. On a phone that means one step on screen at a time. A
progress line stays at the bottom.

```
Ask AI to write hints                                         ✕
───────────────────────────────────────────────────────────────
1  What should the AI do?
     Hints in     [ Thai             ▾ ]
     Words from   [ Food             ▾ ]
     (•) Fill in missing hints     312 words have no Thai hints
     ( ) Check and fix all hints   401 words
     The AI gets them in 3 parts of up to 150 words.
     ▸ More options
───────────────────────────────────────────────────────────────
2  Give part 1 of 3 to your AI
     [ Download for AI ]  [ Copy instead ]
     Attach the file in your AI chat and send this message:
     ┌─────────────────────────────────────────────────────┐
     │ Please add Thai hints by following the instructions │
     │ in the attached file. Reply with a file if you can. │
     └─────────────────────────────────────────────────────┘
     [ Copy message ]                 Skip to the next part
───────────────────────────────────────────────────────────────
3  Bring back the AI's answer
     [ Import file… ]   or paste it here:
     ┌─────────────────────────────────────────────────────┐
     │                                                     │
     └─────────────────────────────────────────────────────┘
     [ Check the answer ]
───────────────────────────────────────────────────────────────
4  Check and save
     ▸ New hints (140)                 Tick all · Untick all
     ▸ Changed hints (6)               Tick all · Untick all
     ▾ Please check (2)
       ☐ cook — laga mat
           Thai now: ทำ (tham)    AI: ทำอาหาร (tham aahaan)
           You changed this after downloading the file.
       ☐ …
     ▸ Couldn't use (3)
     [ Save 146 hints ]
───────────────────────────────────────────────────────────────
Thai hints · Food · 1 of 3 parts saved
```

#### 1. What should the AI do?

- **Hints in**: the **I know well** languages other than English, plus
  **＋ Another language…**. That opens a searchable list of language names;
  a code such as `bn` works too. *(my call: names, so no one needs codes.)*
- **Words from**: **All categories** or one of the learner's own categories
  (not Expansions).
- **Fill in missing hints** (default) or **Check and fix all hints**. One
  count line shows the count for the chosen option.
- A line says how the work is split: "The AI gets them in 3 parts of up to
  150 words."
- **More options**, folded *(my call)*: words per part (50, 100, 150 or
  300) and **Start from the beginning**, which forgets the progress for this
  language, category and choice.
- Nothing to do: "Every word in Food has Thai hints. Choose Check and fix
  all hints to have the AI look them over."
- Changing anything here clears steps 3 and 4.

#### 2. Give part 1 of 3 to your AI

- **Download for AI** and **Copy instead**. The installed app shows **Copy
  for AI** only.
- A short message to send with the file, with **Copy message**. When the
  part is copied instead, the message is already at the top of the copied
  text, so it's one paste.
- After a download: "Saved "Food - Thai hints 1 of 3.json". Attach it in
  your AI chat with the message above." Step 2 stays open.
- **Same part until it's saved** *(my call)*: downloading or copying again
  gives the same words, so a lost file or a failed AI chat costs nothing.
  The step moves on once this part's answer is saved, or when the learner
  presses **Skip to the next part**. Skipped words come back at the end.

#### 3. Bring back the AI's answer

- **Import file…**, or paste the answer and press **Check the answer**.
- An answer for any part downloaded on this device works at any time. The
  window says which part it is for ("This is the answer for part 1"). So
  two parts can be in two AI chats at once, with no extra buttons.
- Plain messages when the answer can't be used:
  - "This answer has French hints, but you're working on Thai hints. Choose
    French in step 1, or give the AI the Thai part again."
  - "This answer is for your Swedish vocabulary, but you're learning German."
  - "This doesn't look like hints from the AI. Import the file it made, or
    paste its whole answer."
  - "The AI didn't change anything in this part."

#### 4. Check and save

Each row shows the English hint, the words of its first vocabulary line,
and the change: `cook — laga mat · Thai: (none) → ทำอาหาร (tham aahaan)`.

| Group | Starts | Shown |
| --- | --- | --- |
| **New hints** | ticked | folded |
| **Changed hints** (before → after) | ticked | folded |
| **Hints to remove**: "The AI thinks these are wrong. Untick any you want to keep." | ticked | open |
| **Please check**, each with its reason | unticked | open |
| **Couldn't use**, each with its reason | can't be ticked | folded |

- Every group has **Tick all** / **Untick all**. **Big groups fold** *(my
  call)*, so 140 new hints don't need scrolling; one tap opens them.
- **Please check** collects everything the app can't vouch for *(my call:
  one group with plain reasons rather than several warnings)*:
  - "You changed this after downloading the file." The row also shows
    what's in the app now.
  - "This word wasn't in the file you gave the AI."
  - "This answer came from another device or an older file, so the app
    can't tell whether you changed this since." This applies to every
    changed or removed word when the device has no saved copy of that part.
- **Couldn't use** reasons: "Not in your vocabulary", "A hint can't contain
  | or =", "This isn't text".
- When some lines with that English hint have their own hints for the
  language, the row says so: "2 lines use their own Thai hints and won't
  change."
- **Save 146 hints** saves the ticked rows: "Saved Thai hints for 146 words
  on this device. Press Sync vocabulary to send them to GitHub." Step 2 then
  opens on part 2.

#### The progress line

- It always reads like "Thai hints · Food · 1 of 3 parts saved".
- When every part is done, step 2 shows "Done: 298 of 312 words in Food now
  have Thai hints. 14 still have none." with **Try those 14 again**.
  In **Check and fix all hints** it reads "Done: the AI has looked at all
  312 words."
- Closing the window and coming back, even after a reload, opens it where
  the learner left off for that language, category and choice. Another
  device starts its own progress. In **Fill in missing hints** that still
  works out, because synced hints count as filled.

#### Guests

A guest without their own repository gets the vocabulary editor's usual
message when they press the wand, before any steps.

## Behind the screens

### Parts and progress

- Words are distinct cues (`normalizeHint(cue, 'en')`) in vocabulary order:
  category order, then line order.
- The device remembers, per hint language + category + choice, which cues
  it has handed out and which parts are saved or skipped. This is kept in
  the device's user data, next to the AI exchange snapshots.
- The current part is the first handed-out part that isn't saved or
  skipped. If there is none, it is the next N cues not handed out yet. In
  **Fill in missing hints** those cues must still have no hints, counting
  saved edits not synced yet.
- Because the app works from "not handed out yet" rather than fixed part
  boundaries, a line added or deleted between parts never makes it skip or
  repeat a cue.
- Downloading the current part again gives the same cues, with a fresh
  saved copy.
- Cues the AI skipped, the learner unticked or that couldn't be used come
  back only after every other cue has had a turn (**Try those again**).
- The device keeps enough saved copies for every part handed out and not
  saved yet.

### The file

```json
{
  "instructions": ["…"],
  "cupitor": "hints", "version": 1, "language": "swedish", "hintLanguage": "th",
  "scope": { "category": "Food", "cues": "missing", "part": 1, "parts": 3 },
  "exportId": "h9q3…",
  "cues": [
    { "cue": "cook", "hints": [], "lines": ["(cook, make food)|laga mat|lagar mat|"] },
    { "cue": "stove", "hints": ["เตา", "tao"], "lines": ["(stove)|spis|spisen|"] }
  ]
}
```

- `hints`: the cue's current hints in that language. `lines`: up to two
  vocabulary lines that use the cue, so the AI can tell which meaning is
  meant. They're context only.
- The instructions, written into the file the way playlists do it:
  - write hints in the hint language, in its own script plus a Latin-letter
    spelling when it isn't written in Latin letters (as guide section 4 says);
  - reply with one JSON block whose header is copied from the file, listing
    only the cues you add hints to or change, as
    `{"cue": "…", "hints": ["…"]}`, where `"hints"` is the cue's complete
    new list (keep the hints that are right);
  - `"hints": []` clears a cue's hints;
  - cues you leave out keep their hints;
  - copy each cue exactly, and don't add cues that aren't in the file.
- The file name says the category, language and part, for example
  `Food - Thai hints 1 of 3.json`.

### Review rules

- The item id is the normalized cue.
  - **New hints**: a cue that had no hints gets some.
  - **Changed hints**: the answer's hints differ from the current ones,
    after trimming and removing duplicates.
  - **Hints to remove**: `"hints": []`, or `"remove": true`, on a cue that
    had hints.
- **Please check**: a clash with the saved copy, a cue that is in the
  vocabulary but wasn't in that part's file, and, when there is no saved
  copy of that part, every changed or removed cue (reviewed against the app
  now).
- **Couldn't use**:
  - a cue that isn't in the learner's vocabulary;
  - a hint that isn't text, or that holds `|` or `=`.
- A block for another hint language or another studied language refuses
  the whole answer, with the messages in step 3.

### Save

- The ticked rows become one `stageVocabularyEdits` call with
  `patch.sharedHints = {[hintLanguage]: {[cue]: hints}}`. Then the same
  follow-up as the editor's save: pending flags, `_savePendingVocab`,
  reinstall the catalog, refresh the pending hint and the **I know well**
  list.

### Guide

Section 4 gets a part on adding hints with **Ask AI to write hints**. The rules in
the file and the guide must match; the guide test checks this, as it does
for playlists.

## Left to the builder

- Exact labels beyond the ones quoted here, the file name pattern, and how
  the progress line looks.
- The details of hint validation beyond the rules above.
- Which counter **Sync vocabulary (N)** shows for saved hints.
- How many saved copies to keep.
- Where the language names for **Another language…** come from (for
  example the browser's own language names).

## Testing

- Unit tests:
  - parts: category, order, missing vs all, saved edits not synced yet counted as filled;
  - progress: same part on a second download, **Skip to the next part**,
    skipped words come last, an answer for an earlier part, a line added
    between parts, **Try those again**, **Start from the beginning**;
  - the file: header, instructions, context lines;
  - review: new, changed, removed, left-out words unchanged, couldn't use,
    the three **Please check** reasons;
  - the `sharedHints` patch that saving stages;
  - choosing a new language by name or by code.
- A wording test: no text in the window says "cue", "scope", "snapshot",
  "clash" or "JSON".
- A probe on the real Swedish data: Thai's 4,387 missing cues in parts of
  150, which is 30 parts, and one category's part end to end.
- A browser test at desktop and phone widths:
  - open from the wand and check the counts;
  - download part 1, then download it again and get the same words;
  - paste a changes-only answer and see **Please check** unticked;
  - save, then check the **Sync vocabulary (N)** count and the new hints in a search;
  - step 2 is on part 2; reload and the window resumes there;
  - a phone shows one open step at a time.
- The guide test keeps the file's rules and section 4 in step.
- Screenshots of each step at both widths.

## Delivery

Its own pull request, on top of `feat/ai-exchange`.
