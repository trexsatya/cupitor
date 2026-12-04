# AI exchange: export, edit with an AI, review and apply

- **Date:** 2026-12-03
- **Area:** `public/language/` (language study app), `public/language/skills/cupitor-language-content/SKILL.md`
- **Status:** Draft for review (builder check done)

## Why

Learners use AI chat tools (ChatGPT, Claude, Gemini and others) to create
and improve study content. The AI content guide
(`public/language/skills/cupitor-language-content/SKILL.md`) teaches an AI
the formats the app accepts for **new** content. The app cannot yet hand
**existing** content to an AI and take the AI's edits back:

| Content | Out of the app today | Into the app today |
| --- | --- | --- |
| Vocabulary | Nothing (only `vocabulary.txt` on GitHub) | Paste lines into one category at a time |
| Playlists | Nothing (only the whole-device backup) | One flashcard at a time; From Category for clips |
| Hint mappings | Nothing | Edit `vocabulary-hints/<code>.txt` on GitHub, or one line at a time |
| Word maps | Copy JSON / Export | Import as new map / Apply JSON (no review) |

The learner wants a round trip for every content type: take content out,
let an AI add to it **or edit it**, and bring the result back safely.

## Goals

1. Every content type has **Copy for AI** and **Paste from AI**.
2. **Copy for AI** copies a short instruction plus one JSON block that names
   the content type and gives every existing item a stable id.
3. **Paste from AI** finds the JSON block in the pasted text, compares it with
   the current content by id, and shows a review of what would be **added**,
   **changed** and **removed**. Only the items the learner ticks are applied.
4. Applying goes through each type's existing save path, so syncing,
   merging, hint links and device storage behave exactly as they do today.
5. Bulk flashcards are covered: pasting a playlist block with new cards adds
   them all at once, including into a new, empty playlist.
6. The AI content guide teaches the exchange format, and its test runs the
   guide's exchange examples through the real parsers.

## Non-goals

- Calling an AI from the app (no API keys, no network calls to AI services).
- Changing any GitHub file format (`vocabulary.txt`, the recordings
  manifest and parts, word map files, the vocabulary catalog).
- Creating video clips from AI output. Clips need a real video and subtitle
  line; an AI can only edit a clip's text fields.
- Editing read-only content: the other user's library, shared playlists,
  native-app (`external`) playlists, virtual playlists.
- Reordering. Existing items keep their position; new items are appended.
- Per-line hint overrides (`hintOverrides`). Hints are exchanged per English
  cue only (the shared hints the meaning editor already edits).

## Anti-goals (a failure even if everything else works)

- Any change that the review did not show, or that the learner did not tick.
- An edited vocabulary line losing its hidden entry id, and with it the link
  to its hints, because the AI changed its spelling or forms.
- A paste that cannot be read (bad JSON, wrong content type, wrong language)
  changing anything at all.
- Removals that happen because an AI shortened a long list. Removals must be
  visible and unticked by default.

## Constraints

- **Chat apps change pasted text.** They wrap JSON in ```` ``` ```` fences, add
  prose before and after, and turn tabs into spaces. The parser takes the
  first JSON object in the pasted text whose `cupitor` field names a content
  type; surrounding text and fences are ignored. Ids live in JSON fields,
  never in whitespace-sensitive markers.
- **AIs lose or invent ids.** An item whose id does not exist in the current
  content is treated as **added**, flagged "unknown id" and left unticked
  (word maps excepted, see below). Two items with the same id make the whole
  paste unreadable (error, nothing changes).
- **Only the learner's own content is editable.** Exports contain own items
  only; the other user's read-only vocabulary lines are left out.
- **Size limit:** 2,000,000 characters per paste, the same as word map import.
- **Works everywhere the app runs:** desktop and phone widths, and the native
  app's web view, where the clipboard API may be blocked. Copy for AI must
  fall back to a selectable text box.
- **Existing vocabulary machinery:** lines carry entry ids
  (`vocabulary-entries.js`); hint links follow those ids; a changed line keeps
  its id and the existing review flag (`reviseVocabularyGroup`) asks for its
  translation to be checked. Vocabulary and hint edits are pending until
  **Sync vocabulary (N)**.

## Approaches considered

- **A. One shared exchange pattern with a review step (chosen).** A shared
  core (find JSON, validate envelope, diff by id, review dialog) plus one
  small adapter per content type (export, parse items, validate, apply).
  The most work up front, but every type behaves the same, hint links survive
  edits, and nothing changes without a review.
- **B. Whole-file text with a line diff (rejected).** Less code, but a line
  diff cannot tell an edited line from a removed-and-added one, so edited
  vocabulary lines would lose their hints; chat apps also strip the tab before
  `[entry:…]` tags; playlists have no text file to diff.
- **C. Separate "replace" dialogs per type (rejected).** Fastest for one type,
  but each type would behave differently and replacing without a review can
  lose content silently.

## Exchange format (decided)

One JSON object per exchange, with a common envelope:

| Field | Meaning |
| --- | --- |
| `cupitor` | Content type: `vocabulary`, `playlist`, `hints` or `word-map` |
| `version` | Always `1` |
| `language` | The study language's data key, such as `swedish` |
| `scope` | What was exported: `{"categories": [...]}`, `{"playlist": "name"}` or `{"map": "id"}` |
| `exportId` | A random id for this export, used to find its snapshot (below) |

Items with an `id` are existing items; items without one are new. Fields the
AI may not change are exported for context and ignored on import.

**Removals are counted inside the scope only** *(builder check; my call)*:
an item counts as removed only if it belongs to the paste's `scope` and its
id is missing. A reply about one category never proposes removing the rest
of the vocabulary.

**Edits made after copying are protected** *(builder check; my call)*. Copy
for AI keeps a snapshot of the exported items on the device (the last 10
exports, keyed by `exportId`, in the existing user data store for the
account and language). On paste:

- With the snapshot, the review is three-way. An item the AI did not change
  is not shown, even if it changed in the app since copying (the newer app
  edit stays). An item both the AI and the app changed is shown as
  **changed in the app since you copied it**, unticked, with all three values.
- Without it (another device, or cleared storage), the review compares with
  current content and shows a notice: "Compared with what is in the app now.
  Check changed items: edits made after copying could be undone."

**Unknown ids start unticked** *(builder check; my call)*. An item whose id
does not match anything in scope is listed under Added with "Unknown id:
will be added as a new item", unticked, so a garbled id never quietly
duplicates a line. Word maps are the exception (below).

**Instructions differ by type** *(builder check; my call)*. For vocabulary
and playlists, where a missing item means "remove", the instruction asks for
every item back. For hints, where a missing cue means "unchanged", it asks
for only the cues the AI adds or changes, which keeps replies short.

### Vocabulary

```json
{
  "cupitor": "vocabulary", "version": 1, "language": "swedish",
  "scope": {"categories": ["cooking"]}, "exportId": "x7k2…",
  "entries": [
    {"id": "e3f9a12bc", "category": "cooking", "line": "(fry)|steka|steker|stekte|stekt|"},
    {"category": "cooking", "line": "(taste good)|smaka gott|smakar gott|smakade gott|smakat gott|"}
  ]
}
```

- Export scope: the categories the learner picks (default: all own
  categories, including the expansions category). Smaller scopes give
  shorter, more reliable AI replies; the dialog says so.
- **Short ids** *(builder check; my call)*: an entry's exchange id is `e`
  plus the shortest prefix (at least 8 characters) of the hex part of its
  entry id that is unique in the learner's vocabulary. On import it maps back
  by unique prefix, so it works on any device without the snapshot, and AIs
  copy short ids far more reliably than 64-character ones.
- **Changed** = same id, different `line` or `category` (a category change
  moves the line to the end of its new category). The entry keeps its entry
  id, so its hint links stay. **Removed** = an id in scope missing from the
  paste.
- Each line is validated with the app's rules (balanced brackets, no leading
  `#`, no `|` inside brackets; `base=…` lines only in the expansions
  category). An invalid item is shown with its reason and cannot be ticked.

### Playlist

```json
{
  "cupitor": "playlist", "version": 1, "language": "spanish",
  "scope": {"playlist": "Directions"}, "exportId": "p4m1…",
  "cards": [
    {"id": "mc-k3j9x", "type": "card", "source": "¿Dónde está la estación?", "target": "Where is the station?", "enabled": true},
    {"id": "mc-k3j9x#2", "type": "card", "source": "¿Dónde está la estación?", "target": "Where is the station?", "enabled": true},
    {"id": "clip:dQw4w9WgXcQ:12", "type": "clip", "phrase": "la estación", "line": "¿Dónde está la estación de tren?", "translation": "the station", "enabled": true, "video": "dQw4w9WgXcQ", "start": 61, "end": 64},
    {"type": "card", "source": "Gira a la izquierda.", "target": "Turn left."}
  ]
}
```

- Export scope: one own, non-virtual, non-`external` playlist.
- **Ids and copies** *(builder check; my call)*: **Duplicate** and **Copy…**
  keep an item's id, so one playlist can hold two items with the same id. The
  exchange id is the item's identity (`mc-…` for cards; `clip:<video>:<line
  index>` for clips, plus the search text and word if needed to be unique)
  followed by `#2`, `#3`… for later copies. Applying finds the item by that
  identity and its position among copies. Duplicate and Copy are not
  changed.
- Cards: `source`, `target` and `enabled` can change.
- **Clips** *(builder check; my call)*: a clip's `translation` is its
  `target`, which is the translation of the searched phrase (what **Translate
  phrases** fills), not of the subtitle line. `translation` and `enabled` can
  change. `phrase` (its search text), `line` (the subtitle line, when the
  subtitles are loaded), `video`, `start` and `end` are context only. An AI
  translation is stored like a typed one (not marked automatic), so
  **Translate phrases** will not overwrite it.
- New items must be `type: "card"` with a non-empty `source` or `target`;
  they get a fresh `mc-` id and go to the end of `items['Manual']['Card']`,
  the same shape as **Add card** creates.
- **Removed** = an id in the playlist missing from the paste.

### Hints

```json
{
  "cupitor": "hints", "version": 1, "language": "swedish", "hintLanguage": "hi",
  "scope": {"categories": ["cooking"]}, "exportId": "h9q3…",
  "cues": [
    {"cue": "cook", "hints": ["खाना बनाना", "khana banana"], "lines": ["(cook, make food)|laga mat|…"]},
    {"cue": "stove", "hints": []}
  ]
}
```

- Export scope *(builder check; my call)*: the English cues used in the
  categories the learner picks (default: all), for the chosen hint language,
  with their current hints and, for context, the lines that use them
  (`lines` is ignored on import).
- The cue is the id. **Changed** = different hints. A cue missing from the
  paste is **unchanged** (an AI shortening the list must not clear hints).
  `"hints": []` on a cue that had hints is shown as **removed**.
- A cue that is not in the learner's vocabulary is shown as invalid.
- Applying stages shared-hint edits for that language through
  `stageVocabularyEdits`, exactly as the meaning editor's shared fields do;
  they go to GitHub with **Sync vocabulary (N)**.

### Word map

The existing portable map JSON (`version: 1`, `name`, `nodes`, `edges`),
with `"cupitor": "word-map"` added on export. `readMap` already ignores
unknown fields, so exported maps still import through the existing
**Import as new map** and **Apply JSON** buttons.

- Export scope: the open map.
- Nodes and edges are compared by their ids. **Changed** lists the fields that
  differ (word, position, note, colour, label…). An edge pointing at a node
  that would not exist after the ticked changes cannot be ticked.
- **New nodes and edges** *(builder check; my call)*: here the AI gives new
  items its own ids (any id not already in the map), so a new edge can point
  at a new node. Unknown ids are expected for word maps: they start ticked
  and keep the AI's ids. The AI places new nodes (`x`, `y` are required, as
  the guide already says).
- Applying edits the open map as an unsaved draft; the learner presses
  **Save map**, then **Sync**, as today.

## Copy for AI (decided)

Copies a short plain instruction followed by the JSON in a ```` ```json ````
fence. The instruction depends on the type, for example:

> Edit this Cupitor vocabulary following the Cupitor AI guide. Keep every
> "id" exactly as it is. Leave "id" out for new items. Reply with the whole
> JSON block, including the items you did not change: a missing item is
> removed.

> Add or change hints in this Cupitor hint list following the Cupitor AI
> guide. Reply with one JSON block holding only the cues you add or change.

If the clipboard is blocked, the same text appears in a read-only box with
**Select all**.

## Review (decided)

One review dialog for every type:

```
Paste from AI · Vocabulary · Swedish
  + Added (3)    ☑ (taste good)|smaka gott|smakar gott|…
  ~ Changed (2)  ☑ (fry)|steka|steker|stekte|stekt|      was: (fry)|steka|
  − Removed (1)  ☐ (stove)|spis|spisen|
  ! Not usable (1)  (eat|äta)   Brackets must be balanced…
                               [Apply 5 changes]  [Cancel]
```

- Sections with counts; each item has a checkbox. Added and changed start
  ticked. Removed items, unknown-id items and items changed in the app since
  copying start unticked. Not-usable items have no checkbox.
- Changed items show before and after (and the app's newer value when there
  is one).
- A paste for a different language, or a playlist paste whose `playlist`
  name differs from the chosen playlist, shows a warning at the top. A
  different language blocks Apply.
- Nothing changes until **Apply**; **Cancel** discards everything.

## Where it lives (decided)

- **Settings → Tools → AI exchange…** opens one dialog with: content type,
  scope (categories / playlist / hint language / word map), **Copy for AI**
  and **Paste from AI** (a text box plus **Review changes**). On phones it is
  also under **Tools → Study**.
- Shortcuts open the same dialog with the type and scope preselected:
  **AI exchange…** in the Playlists toolbar (selected playlist) and in the
  Word maps **More** menu (open map).

## Testing

- Unit tests for the core (finding the JSON in chat text, envelope checks,
  duplicate ids, size limit) and for each adapter: export → parse → diff →
  apply round trips, including unknown ids, removals, invalid items,
  read-only content left out, clip fields that cannot change, entry ids kept
  on changed vocabulary lines, and hint cues missing from the paste.
- A browser test (`tests/browser/`), desktop and phone widths: copy, paste an
  edited block, check the review counts, apply, and check the resulting
  content and the **Sync** / **Sync vocabulary (N)** state.
- The AI content guide's examples for the exchange format are checked by
  `ai-content-guide.test.js`.
- Before/after screenshots of each type's flow.

## Delivery order

Each step is its own pull request, built on the previous one:

1. Core + review dialog + **playlists** (includes bulk flashcards).
2. **Vocabulary**.
3. **Hints**.
4. **Word maps** (review step for an existing map).

The guide and its test are updated in the same pull request as each type.

## Left to the builder

- Module layout (for example a pure `ai-exchange.js` core with one adapter
  module per type and a separate dialog module), CSS, and exact button labels
  where this document does not give them.
- The exact clip identity string, as long as it is unique within a playlist
  (with the `#n` suffix for copies) and survives a round trip.
- How the review renders long items on phones.
- Which counter **Sync vocabulary (N)** uses for applied changes, how the
  dialog opens the word map editor, and how a new empty playlist is created
  from the dialog (reuse **＋ New** behaviour).
