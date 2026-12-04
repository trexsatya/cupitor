# Edit with AI for word maps

## Why

A learner can ask an AI for a **new** word map, but there is no safe way to
let an AI work on a map they already have. The only path is **More → Copy
JSON**, paste the AI's whole map back and **Apply JSON**, which overwrites the
open map. The learner can't see what the AI changed, and anything they
edited in the meantime is lost.

The learner wants an AI to do four jobs on one map:

- grow it with words from one of their vocabulary categories;
- fix notes and connections;
- add images and lookups;
- tidy the layout.

## Goals

- One guided window, **Edit with AI**, covers all four jobs. It works like
  **Ask AI to write hints**: four numbered steps, the app's own words, a
  changes-only answer, a check before anything changes.
- Growing uses one vocabulary category as the source of new words, and a
  big category goes to the AI in parts.
- Ticked changes go into the open map as one undo step. **Save map** keeps
  them and **Sync** sends them to GitHub, as for any map edit.
- Works at phone widths and in the installed app (copy instead of download).

## Non-goals

- Making a new map (**Ask AI to create a word map** does that).
- Renaming a map or moving it to another folder.
- Editing several maps in one go.
- Changing which category a vocabulary line is in, or the vocabulary itself.

## Anti-goals (a failure even if everything else works)

- A word or connection the answer leaves out disappears.
- An AI edit replaces something the learner changed after downloading,
  without the learner seeing it.
- New words land on top of each other or off the canvas.
- Anything changes in the map before the learner presses Apply, or is saved
  before they press **Save map**.

## Constraints

- A map is `{ version: 1, id, name, folder?, nodes, edges }`
  (`word-map-model.js` `readMap`):
  - **nodes**: `id`, `word` (up to 500 characters and 24 lines), `x`, `y`,
    `note`, `lookup`, `shape`, `color`, `textColor`, `images` (up to 12
    `https://` links). The canvas is 2400 × 1600; `keepNodeOnCanvas` keeps a
    box inside it.
  - **edges**: `id`, `from`, `to`, `relation` (`RELATIONS`, or custom text),
    `label`, `note`, `source`, `arrows`, `lineStyle`, `uncertain`.
  - Up to 500 words and 2,000 connections.
- Map edits are a draft until **Save map**. `commit()` makes one undo step
  (up to 50).
- The answer check builds on AI exchange (`reviewExchange`: saved copy at
  download, clashes, `remove: true`, items left out stay). The core already
  lists a `word-map` exchange type.
- The window shares its step frame with **Ask AI to write hints**
  (`ai-hints-dialog.js`) instead of copying it.
- Every AI feature can be limited to one category and split into parts
  (here: the category the new words come from).
- Vocabulary is `{ [category]: lines }`. A line is
  `(english hint)|form|form|`. The Expansions category and `__empty__` are
  never offered.

## Approaches

- **A. A guided window like Ask AI to write hints (picked).** It is the flow
  learners already know, the step frame is shared, and the answer check
  protects the learner's own edits.
- **B. A Word map type in the AI exchange window.** Its single picker can't
  hold a category and the job choices, and it is the less friendly window.
- **C. The AI returns the whole map and the app compares it.** Replies get
  long, and a word the AI drops by accident looks like a deletion, so "left
  out stays" can't hold.

## Design

### Where it opens

- In **Word maps → More**, **Edit with AI**, next to **Ask AI to create a
  word map**. It works on the map that is open.
- It shows in both Read and Edit mode, like **Ask AI to create a word
  map** *(my call)*. Applying switches the map to Edit.

### The window

The same frame as **Ask AI to write hints**: four numbered steps, one open
at a time, a progress line at the bottom.

```
Edit "Cooking" with AI                                        ✕
───────────────────────────────────────────────────────────────
1  What should the AI do?
     ☑ Grow it with words from   [ Food            ▾ ]
          At most [ 20 ▾ ] new words
          The AI gets Food's 312 words in 3 parts of up to 150.
     ☑ Fix notes and connections
     ☐ Add images and lookups
     ☐ Tidy the layout
     Anything else? [ add the past tense to every verb      ]
2  Give it to your AI           [Download for AI] [Copy instead]
3  Bring back the AI's answer   [Import file…] or paste
4  Check and apply
     ▸ New words (14)  ▸ Changed words (6)  ▾ Words to remove (1)
     ▸ New connections (15)  ▸ Changed connections (2)
     ▸ Layout: move 22 words (1)  ▾ Please check (2)  ▸ Couldn't use (1)
     [ Apply 41 changes ]
Cooking · Food · 1 of 3 parts done
```

#### 1. What should the AI do?

- Four tick boxes, at least one needed:
  - **Grow it with words from [category]**, with **At most [10 | 20 | 40]
    new words** *(my call: default 20 per answer, so a map stays readable;
    the guide keeps maps to about 40 words)*.
  - **Fix notes and connections**.
  - **Add images and lookups**.
  - **Tidy the layout**.
- **Anything else?**, an optional line passed to the AI as the learner's
  own request.
- When growing, a line says how the category is split: "The AI gets Food's
  312 words in 3 parts of up to 150."
- With growing off, there are no parts: the map goes in one piece.

#### 2. Give it to your AI

- **Download for AI** and **Copy instead** (the installed app shows **Copy
  for AI** only), a message to send with the file, and **Copy message**.
  The same steps and wording as the hints window.
- Downloading again gives the same part until its answer is applied, or
  the learner presses **Skip to the next part**.

#### 3. Bring back the AI's answer

- **Import file…**, or paste and press **Check the answer**.
- The learner's own file pasted back is refused, as for hints.
- An answer for another map is refused: "This answer is for "Travel".
  Open that map in Word maps first."

#### 4. Check and apply

| Group | Starts | Shown |
| --- | --- | --- |
| **New words** | ticked | folded |
| **Changed words** (what changed: text, note, lookup, images, look) | ticked | folded |
| **Words to remove**, with their connections | ticked | open |
| **New connections** | ticked | folded |
| **Changed connections** | ticked | folded |
| **Connections to remove** | ticked | open |
| **Layout**: one row, "Move 22 words" | ticked | folded |
| **Please check**, each with its reason | unticked | open |
| **Couldn't use**, each with its reason | can't be ticked | folded |

- A new connection to a new word is only applied when that word is ticked;
  unticking the word unticks its connections.
- **Please check** reasons:
  - "You changed this after downloading the file."
  - "This answer came from another device or an older file, so the app
    can't tell whether you changed this since."
  - "You didn't ask for this." (see What each job may change)
  - "More than the 20 new words you asked for."
  - "This word isn't from Food." (a new word that matches none of the
    lines sent)
- **Couldn't use** reasons include: a connection to a word that isn't in
  the map or the answer; a word over 500 characters or 24 lines; an image
  that isn't an `https://` link; going over 500 words; "To move a
  connection, remove it and add a new one."
- **Apply N changes** puts the ticked rows into the open map as one undo
  step and switches it to Edit. The status reads: "Applied 41 changes to
  "Cooking". Press Save map to keep them, then Sync." Step 2 moves to the
  next part when growing.
- **Undo after Apply** *(my call)*: the part counts as done once it is
  applied. Its saved copy is kept, so after **Undo** or discarding the
  map's changes, pasting the same answer again offers the same changes
  again, with no false clashes. Pasting it again without undoing offers
  nothing, because the map already has those changes.

### What each job may change *(my call)*

| Job | The AI may |
| --- | --- |
| **Grow** | add words from the lines sent, up to the chosen number, and connect them |
| **Fix notes and connections** | change a word's text or note; add, change or remove connections; remove words |
| **Add images and lookups** | change a word's images and lookup |
| **Tidy the layout** | move words; change shape and colours |

- The app enforces the ticked jobs. A change no ticked job covers goes to
  **Please check**, unticked, with "You didn't ask for this." The learner
  can still tick it, which suits a request typed in **Anything else?**.
- When growing, new words beyond the chosen number, and new words that
  match none of the lines sent, also go to **Please check**, unticked.

### Placing words *(my call)*

- New words come with the AI's `x` and `y`. The app keeps them on the
  canvas.
- When a new word is missing a position, or its box would overlap another
  word, the app puts it in the nearest free spot next to the first word it
  connects to (or near the middle when it connects to nothing).
- **Layout** moves only words whose position hasn't changed since the
  download. Words the learner moved since are left where they are, and the
  row says how many.

### Growing from a category *(my call)*

- The file's material is the category's lines that aren't in the map yet.
  A line is in the map when any of its forms matches a word's text or
  lookup, ignoring case.
- The AI picks only words that fit the map's topic, up to the chosen
  number, and connects each one to at least one word.
- A new word's text is the line's first form, its note the English hint,
  and its lookup the line's forms joined with `|`, so opening it finds that
  vocabulary line.
- Parts work like hints parts: the next N lines not handed out yet, the
  same part until applied or skipped, skipped lines come back after every
  other line, and progress is remembered per map and category on the
  device.

### The file

```json
{
  "instructions": ["…"],
  "cupitor": "word-map", "version": 1, "language": "swedish",
  "scope": { "map": "Cooking", "jobs": ["grow", "fix"], "category": "Food", "part": 1, "parts": 3, "maxNewWords": 20, "request": "add the past tense to every verb" },
  "exportId": "k2m8…",
  "map": { "nodes": [ … ], "edges": [ … ] },
  "material": ["(fry)|steka|stekte|", "(boil)|koka|kokade|"]
}
```

- `map` is the open map as it is now, including unsaved edits. `material`
  is there only when growing.
- The instructions, written into the file, say how to reply with one JSON
  block whose header is copied from the file and that lists only changes:
  - **a new word**: `{"id": "new1", "word": "…", "x": …, "y": …, …}` with
    an id that isn't in the map;
  - **a changed word**: its `id` plus only the fields that change;
  - **a removed word**: `{"id": "…", "remove": true}` (its connections go
    with it);
  - **a new connection**: `{"from": "…", "to": "…", "relation": "…"}`, with
    no `id` (it may use a new word's id);
  - **a changed connection**: its `id` plus only the fields that change,
    never `from` or `to`;
  - **a removed connection**: `{"id": "…", "remove": true}`.
- Words and connections left out stay as they are. The map's name and
  folder are not changed.
- Images must be `https://` links, never image data. Relations come from
  the six listed ones unless the learner asks otherwise. Layout rules match
  guide section 3.
- The file name says the map and the part, for example
  `Cooking - word map edit 1 of 3.json`.

### Storage

- The saved copy of each download and the parts progress live in one
  device record, `cupitor:aiWordMap:progress:<language>`. It is registered
  for device backup and restore. Each part keeps the saved copies of its
  last two downloads, done or not, until **Start from the beginning** for
  that map *(my call: so an answer can be pasted again after Undo)*.

### Guide

Section 3 gets a part on **Edit with AI**, before the manual **Copy JSON**
path. The rules in the file and the guide must match; the guide test checks
this, as it does for playlists and hints.

## Left to the builder

- How the step frame is shared with the hints window.
- The exact free-spot search.
- Labels beyond those quoted here, and the file name pattern.
- How "what changed" is worded on a changed word or connection.

## Testing

- Unit tests:
  - the file: header, instructions, map, material only when growing;
  - material: lines already in the map are left out; parts and progress;
  - review: each group, left-out items unchanged, clashes, a connection to
    an unticked or unknown word, from/to changes refused, the 500-word
    limit, changes no ticked job covers, more new words than asked, new
    words not from the lines sent;
  - placement: missing or overlapping positions, layout skips words the
    learner moved;
  - apply: one undo step, the map switches to Edit, nothing saved.
- A wording test: no screen text says cue, scope, snapshot, clash or JSON.
- A browser test at desktop and phone widths: open from More in Read mode,
  grow from a category, paste a changes-only answer, check the groups,
  apply, undo, paste the same answer again, apply, **Save map**.
- The guide test keeps the file's rules and section 3 in step.
- A probe on the real Swedish data: one real map and one real category,
  the file size and the number of parts.
- Before/after screenshots of each step.

## Delivery

Its own pull request, on top of `feat/ai-exchange`.
