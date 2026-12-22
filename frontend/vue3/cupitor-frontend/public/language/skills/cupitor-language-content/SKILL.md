---
name: cupitor-language-content
description: Use when a learner of the Cupitor language app asks for help adding vocabulary, building a playlist, making a word map, or writing hint mappings for a language they already know, or shares Cupitor vocabulary lines, word map JSON or hint files to check, fix or extend.
---

# Creating content for the Cupitor language app

This guide teaches an AI assistant to write content that the Cupitor language
app accepts as-is. It covers six jobs: vocabulary, playlists, word maps,
hint mappings, subtitle corrections and study calls. Every format below is the one the app's own code reads.

The app's prompts and files tell you which language to talk to the learner in,
for example "Talk to me in Hindi.". Use it for your messages to the learner,
and ask first when the prompt says to or when you are not sure it is the
language they prefer. Formats, JSON field names and the content you write, such
as vocabulary lines, cards and subtitle text, keep the language and form this
guide gives.

## For learners: how to use this guide

- **From the app:** press **✨ AI** in **Playlists** and choose **Create or edit a playlist**,
  which opens **Ask AI to create or edit a playlist**,
  **Ask AI to create a word map** (in **Word maps**, under **More**),
  **Ask AI to write vocabulary** (**Add to Vocabulary** → **✨ AI** → **Write vocabulary**) or
  **Ask AI to write study calls** (in **Study calls**, in the installed app). On a phone the
  playlist button shows only a magic wand icon. Each one gives
  you a prompt to paste into any AI chat. The prompt links to this guide and
  has the AI ask what it needs to know first. If the AI can't open the link,
  press **Download AI guide** and attach the file (an older Cupitor app shows
  **Copy AI guide**, which copies it instead). When the AI has made it, bring
  it back in the same dialog: press **Import file…** for the AI's file, or
  paste its whole reply and press **Import pasted reply**.
- **Hints for searching:** choose **Ask AI to write hints** (in **Add to
  Vocabulary**: **✨ AI** → **Write hints**) and follow its four steps. See section 4.
- **Any AI chat** (ChatGPT, Claude, Gemini, Copilot and others): attach this
  file or paste its text into the chat, then ask for what you want.
- **Tools that support skills** (for example Claude): add the folder
  `cupitor-language-content`, which holds this `SKILL.md`, as a skill. In
  Claude Code, put it at `~/.claude/skills/cupitor-language-content/SKILL.md`.

Example requests:

- "I'm learning Swedish. Give me 15 vocabulary lines about cooking."
- "Make a Spanish playlist about ordering food in a restaurant."
- "Here is my playlist file from **Download file**. Add an English
  translation to every clip."
- "Make a word map around the Swedish word *laga mat*."
- "Here are my vocabulary lines. Write Hindi hint mappings for them."

## For the AI: ground rules

1. **Find out what you need first.** Ask once, in one message, only for what
   is missing:
   - which language the learner studies (the app supports **Swedish**,
     **Spanish**, **French**, **German**, **Portuguese**, **Chinese** and
     **Thai**);
   - the topic and roughly how many items;
   - for playlists and word maps: whether they want images. Images must be
     links to image files online (https://…), never image data. Use only
     links you are sure work, or links the learner gives you;
   - for hint mappings: their familiar language and their vocabulary lines
     (you must copy the English cues exactly, see section 4).
2. **Put each thing the learner will paste in its own code block**, so it can
   be copied whole. Put nothing else inside that block: no explanations, no
   numbering, no Markdown.
3. **Check your output** against the checklist of that section before you
   send it.
4. **Then give the steps to bring it into the app**, copied from the "Bring it
   into the app" part of that section.
5. **Never tell the learner to hand-edit these files:** `recordings.json`,
   anything in `recordings/`, `word-maps.json`, anything in `word-maps/`,
   `vocabulary-meanings.json`, or anything in `vocabulary-catalog/`. The app
   manages them, and a hand edit can stop the learner's playlists, word maps
   or hints from loading.
6. **Write real, natural language.** Use forms and phrases a native speaker
   would actually say. If you are unsure of a form, leave it out.

## Quick reference

| Job | You produce | The learner brings it in with |
| --- | --- | --- |
| Vocabulary | Vocabulary lines | **Add to Vocabulary** dialog |
| Updating existing vocabulary | One JSON block with only the lines to change, move, merge or split | **Add to Vocabulary → ✨ AI → Write vocabulary → Update**: download the file for the AI, then bring its answer back |
| Playlist of video clips | Vocabulary lines for a new category | **Add to Vocabulary**, then **Playlists → From Category** |
| Playlist of flashcards | One playlist JSON block of new cards | **Playlists → ✨ AI → Create or edit a playlist → Create**: import the file or the pasted reply |
| Editing an existing playlist | One JSON block with only the cards to add, change or remove | **Playlists → ✨ AI → Create or edit a playlist → Edit**: **Download file**, attach the file, then **Import file…** with the AI's file or paste its reply and **Review changes**, then **Apply** |
| Playlists from a video, podcast or other media | One JSON block of cards in three levels, each with a clip start and end taken from the media's subtitles | **Playlists → ✨ AI → Playlist from a video or audio**, or **✨ AI** → **Playlist from these subtitles** in the subtitle panel of the media being played: give the link and the SRT subtitles, copy the prompt, paste the reply, preview and import. The AI first asks which language or languages the cards should be in, and the reply states `mediaLanguages` and `cardLanguages`. Each card carries `lines`, the subtitle lines of its clip in the media's language. The cards go into one folder of three playlists: **1 Practical**, **2 Concepts** and **3 Deep dive** |
| Word map | One JSON object | **Word maps → Edit → More → JSON → Import as new map** |
| Editing an existing word map | One JSON block with only the words and connections to add, change or remove | **Word maps → More → Edit with AI**: download the file for the AI, then bring its answer back |
| Hint mappings | Lines for a hint file | A file in the learner's GitHub data repository |
| Study calls | One JSON block of questions | **Study calls → Ask AI to write study calls**: import the file or the pasted reply, then review and schedule the calls |
| Correcting misheard subtitle lines | One JSON block with only the lines that change | **Refine with AI** on a Practice card, or **Playlists → ✨ AI → Refine subtitles**: download the file for the AI, then bring its answer back |

**Before saving anything**, the learner needs their own data repository on
GitHub. Open Settings → **Data & account** → **Account** and sign in: in the
installed Cupitor app, press **Sign in with GitHub**; in a web browser,
paste a classic GitHub token with the `repo` scope (the panel links to
GitHub to create one). Then press **Set up your repo**. The new repository is
private unless the learner ticks **Make my repo public**; only learners with a
public repository appear in the list of users other learners can load from. Without a repository
the app cannot save vocabulary ("Set up your repo to save changes.") and
**Sync** does not work, so playlists and word maps stay on this device only.
The repository is called `cupitor-data` unless the learner chose another name.

**On a phone or narrow window** (under about 1000 pixels wide), some buttons
move to the bar at the bottom of the screen:

- **Playlists** and **Word Maps** are buttons on that bar.
- **Add to Vocabulary**, **Show Edit Vocabulary Hints** and
  **Sync** are under **Tools → Study**. **Settings** is under
  **Tools** too.
- **I know well** is inside the search **Options** menu.

## 1. Vocabulary

### Line format

One entry per line:

```text
(english cue)|form 1|form 2|form 3|
```

- **The English cue comes first, in round brackets.** Give one or more short
  English meanings separated by commas: `(can, acceptable)`.
- **Then the forms in the language being learned, separated by `|`.** List
  the forms a learner will meet:
  - verbs: infinitive, present, past, supine/participle;
  - nouns: indefinite and definite, singular and plural;
  - adjectives: the common and neuter/plural forms.
- **End the line with `|`.** It is optional, but it keeps lines uniform.
- **Phrases are fine.** A form may contain spaces between its words:
  `laga mat`.
- **Use lowercase** unless the word is always capitalised.

Rules the app enforces or relies on:

- Never start a line with `#`. The app reads such a line as a category name.
- No spaces next to `|`. Write `|laga mat|`, not `| laga mat |`: a space
  there changes how the form is searched.
- Never put `|` inside brackets.
- Close every `(` with `)` before the next `|`. Otherwise the app rejects the
  whole paste with "Invalid line — brackets must be balanced".
- Apart from the extras below, forms contain only letters, spaces, hyphens
  and apostrophes. Leave out
  punctuation such as `? ! . , ¿ ¡` and symbols such as `* + ^ $ \ [ ] { }`:
  search treats many of them as pattern symbols, so `¿qué tal?` would not
  find *qué tal*.
- Do not use `=` in a vocabulary line. It is only for expansions (below).
- Give every form at least two characters; a single letter matches far too
  much.

<!-- validated: vocabulary-lines swedish -->
```text
(cook, make food)|laga mat|lagar mat|lagade mat|lagat mat|
(fry)|steka|steker|stekte|stekt|
(boil)|koka|kokar|kokade|kokat|
(cutting board)|skärbräda|skärbrädan|skärbrädor|skärbrädorna|
(stove)|spis|spisen|spisar|spisarna|
(taste good)|smaka gott|smakar gott|smakade gott|smakat gott|
```

<!-- validated: vocabulary-lines spanish -->
```text
(cook)|cocinar|cocino|cocina|cocinó|cocinado|
(boil)|hervir|hierve|hirvió|hervido|
(frying pan)|sartén|sartenes|
```

### Optional extras

Use these only when they help. Plain listed forms always work.

- **Placeholders (Swedish):** `(ngn)` stands for "someone" and `(ngt)` for
  "something". `ta hand om (ngn)` matches *ta hand om barnen*, *ta hand om
  henne*, and so on.
- **Expansions (Swedish):** `<*bestå av` adds every form of *bestå* that is
  listed in a category named `expansions`. Each line there is
  `base=form,form,form` with no spaces around `=`. If the base word has no
  expansions line, only the bare word is searched. Give the expansions lines
  in their own code block: the learner adds them to the expansions category,
  separately from the entries. If the learner's vocabulary already has that
  category spelled differently, such as `Expansions`, use their spelling: the
  app reads only one of them.
- **Spanish:** always list the verb forms yourself. Do not use `<*` for
  Spanish: clip playlists would search only the infinitive.

### Bring it into the app

1. Open **Add to Vocabulary** (in the header; on a phone, **Tools → Study**).
   **Settings → Tools → Add To Vocab** opens the same dialog.
2. In **Or add to a category**, type the category name. For a new category,
   choose **Create “name”**.
3. Make sure the box that says **New words, one per line** is empty, then
   paste the lines into it. Do not paste `#Category` lines here: the category
   comes from step 2.
4. Press **Save & Close**. This saves to the learner's data repository.
   To fill several categories first, press **Add another**, change the
   category, paste the next lines, and finish with **Save & Close**.

From **Ask AI to write vocabulary**: press **Import file…** and choose the
AI's file, or paste the AI's whole reply and press **Import pasted reply**.
Here the lines may be grouped under `# Category` lines: each line goes to the
category named above it, which is created if it is new. A name matches the
learner's category whatever its capitals, so `# expansions` fills
`Expansions`. Lines above any such line go to the category chosen in
**Or add to a category**, and expansions lines always go to the expansions
category. When the reply has code blocks, only lines inside them are read; a
`# Category` line just above a block still names it. Only lines that start
with a `(cue)` and expansions lines are imported, and lines already in that
category are left out. Then press **Save & Close**. When the learner
uses Ask AI, give the lines as a `.txt` file if you can create files,
otherwise in one code block.

Expansions lines go in the same way: choose the expansions category and paste
only the `base=…` lines.

### Another learner's vocabulary

Under **Account → Also load data from**, a signed-in learner can choose
another learner with a public library, keep **Vocabulary and hints** ticked,
and press **Apply library selection**. Their lines then show in each category
after the learner's own, dimmer, as "From <name>'s vocabulary". They are only
shown: they are never saved to the learner's repository.

The other choices are **Subtitle examples**, **Playlists and cards** and
**Word maps**. With **Word maps** ticked, their maps are listed in **Word
maps** under "From <name>" and in word map search results ("from <name>").
They open read only and are never saved to the learner's repository; **Copy
to my maps** opens an editable, unsaved copy, and **Save map** keeps it.

- **Add to Vocabulary** can use one of their lines as the reference word, with
  **Above** or **Below** (not inline). The new line is the learner's own, but
  their file cannot say "next to the other learner's line", so after a reload
  it moves to the end of the learner's own lines in that category.
- **Account → Copy <name>'s vocabulary to mine** asks first, then makes all
  of their lines the learner's own (hidden categories such as expansions
  included), where they are shown now. Their hints come too, in every hint
  language they have: each line's hints, the meanings those hints use, and
  their translations of the English cues on those lines. Where the learner
  already has their own, the learner's are kept. Like any vocabulary change,
  it waits on the device until **Sync**. The button shows only for a learner
  with their own repository.

### Update vocabulary with AI

The app can ask an AI to improve lines the learner already has. In **Add to
Vocabulary**, the learner presses **Ask AI to write vocabulary**, then
**Update** at the top of the dialog. **New** is the prompt for new lines
described above. Update needs the learner's own data repository, and it has
four steps.

1. **What should the AI do?** Choose a category in **Lines from**, then tick
   what the AI may do:
   - **Fix spelling and English hints**;
   - **Add missing forms**;
   - **Merge repeats**;
   - **Split lines with two meanings**;
   - **Move lines to a better category**.

   The AI gets the category's lines in parts of up to 100. With each part
   come the lines elsewhere that repeat one of its forms, from other
   categories or from the category's other parts, so the AI can merge them.
   Every line in the file says which category it is in. **Anything else?**
   passes the learner's own request to the AI. **More options** has **Lines
   in each part** (50, 100 or 150) and **Start from the beginning**.
2. **Give it to your AI.** The step reads **Give part 1 of 3 to your AI**.
   Step 2 has two numbered parts. **Give the AI this part** has **Download
   file** or **Copy the text instead**. **Send it with this message** has
   the message and **Copy message**; send that message with the file
   attached. After **Copy the text instead** copies, the copied text already
   starts with the message, so part 2 gives way to a line saying so. Where
   the device can't save files, the only button is **Copy the text** and
   part 2 is not shown. Downloading again gives the same part until its
   answer is saved. **Skip to the next part** (shown when there is more
   than one part) moves on without this one.
3. **Bring back the AI's answer.** Press **Import file…** for the AI's file,
   or paste its whole reply, then press **Check the answer**.
4. **Check and save.** The changes are in groups: **Changed lines**, **Moved
   lines**, **Merged lines**, **Split lines**, **Please check** and
   **Couldn't use**. Each merge and each split is one row holding every line
   it touches. **Please check** starts unticked. It holds:
   - merges across categories;
   - changes the learner didn't ask for;
   - changes to related lines outside a merge;
   - moves or splits into a new category;
   - anything the learner changed after downloading.

   Untick anything you do not want, then press **Save N changes**. The
   changes are kept on this device, and **Sync** sends them to
   GitHub.

A line keeps its hints in other languages while its English hint stays the
same. When the AI changes a line's English hint, the line's hints wait until
they are checked. After saving, press **Check their hints with AI**. Step 1
then shows **Hints of N lines with a new English hint**, with those lines and
their languages ticked. The AI gets each line's old and new line and its
hints, for every language in one file, up to 50 lines at a time. Its answer
comes back in **Changed hints** and **Hints that still fit**. **Save N
hints** makes them the line's own hints, and the line counts as checked in
those languages.

For the AI: the learner gives you the file. Its first lines hold these
rules. If you are given the file, follow the rules in it. They are the same
as these:

- Reply with `"cupitor": "vocabulary"` and `"version": 1`, and copy
  `language`, `scope` and `exportId` from the file's header into your answer
  exactly. Put the changes in `"changes"`.
- List only changes. Lines you leave out stay as they are.
- "lines" are the lines to work on. "related" are lines elsewhere that repeat one of their forms: use them only in merges.
- Each line is "(English hint)|form|form|" as section 1 of the Cupitor guide says: no spaces next to |, no =, never a # at the start, balanced brackets, and at least two letters in each form.
- Some forms contain "<*", for example "för<*se". Keep it exactly where it is.
- A changed line: {"id":"…","line":"…"}, with the whole new line.
- A moved line: {"id":"…","category":"…"}, with "line" too if it also changes. "category" is one of "categories".
- A merge: {"id":"…","mergeInto":"…"} removes the first line and keeps the second. If the kept line gains forms, list it as a changed line too.
- A split: list the line as a changed line holding its first meaning, and add each other meaning as {"splitFrom":"…","line":"…"}, with "category" if it belongs elsewhere.
- Never remove a line except by merging it, and never add new words.

An answer looks like this. It adds forms to `vakna` and merges a repeat into
it, splits `snäll` from `sort`, adds forms to `laga mat`, and moves `steka`
to Food:

<!-- validated: vocabulary-update-answer swedish -->
```json
{"cupitor":"vocabulary","version":1,"language":"swedish","scope":{"category":"Everyday Life","jobs":["spelling","forms","merge","split","move"],"part":1,"parts":2},"exportId":"k2m8x1","changes":[
  {"id":"b71e44d0","line":"(wake up)|vakna|vaknar|vaknade|vaknat|"},
  {"id":"0c5d9e3a","mergeInto":"b71e44d0"},
  {"id":"3f9a01c2","line":"(kind)|snäll|snällt|snälla|"},
  {"splitFrom":"3f9a01c2","line":"(type, sort)|sort|sorten|sorter|"},
  {"id":"5d0f22a1","line":"(cook)|laga mat|lagar mat|lagade mat|lagat mat|"},
  {"id":"9e21b4c7","category":"Food"}
]}
```

For the hint check, reply with `"cupitor": "vocabulary-hint-check"`, copy
the header from the file in the same way, and put the items in `"checks"`:

- Give every line in every language, also when its hints stay the same. A line or language you leave out stays waiting.
- Each item: {"id":"…","hints":{"<language code>":["…","…"]}}.

### Editing the file on GitHub instead

For a large batch across many categories, the learner can edit
`db/language/<language>/vocabulary.txt` in their data repository on GitHub,
where `<language>` is the language's English name in lowercase, such as
`swedish` or `french`. If a `#Category` header appears more than once, the
app joins the lines under every copy into one category and writes a single
header the next time it saves.

Lines saved by the app end with a tab and an entry tag, for example
`(stove)|spis|spisen|` followed by `[entry:entry-3f9a…]`. The tag ties the
line to its hints. Leave existing tags exactly as they are, never copy a tag
onto another line (two lines with the same tag stop the file from loading),
and write new lines without a tag: the app adds one.

**You produce**, when the learner will edit the file: one code block per
category, starting with its `#Category` line. The learner can paste the
blocks at the end of the file, even for categories it already has:

<!-- validated: vocabulary-file swedish -->
```text
#cooking
(cook, make food)|laga mat|lagar mat|lagade mat|lagat mat|
(consist of)|<*bestå av|
(look after)|ta hand om (ngn)|tar hand om (ngn)|tog hand om (ngn)|tagit hand om (ngn)|
#expansions
bestå=bestå,består,bestod,bestått
```

**The learner follows these rules:**

- First, on every device where they use the app, look for a
  **Sync (N)** button (on a phone: **Tools → Study**). If it shows a
  number, press it, press **Sync** next to vocabulary and wait until the row
  says Synced. Otherwise that device's
  unsaved copy can later replace the GitHub edit.
- Paste new entries without entry tags, either under the category's existing
  header or as a new block at the end of the file.
- Never put lines above the first header: the app drops them.
- After committing, reload the app. GitHub can take a few minutes to serve
  the new file, so reload again if the change does not show.

### Checklist

- [ ] Every line starts with `(` and has at least one form after the cue.
- [ ] No line starts with `#`. No line contains `=`, except lines meant for
      the `expansions` category.
- [ ] No spaces next to `|`, and no punctuation or symbols inside forms.
- [ ] Brackets are balanced, with no `|` inside them.
- [ ] Forms are real, correctly spelled words in the learner's language.
- [ ] No duplicate lines.

## 2. Playlists

A playlist is a list of study cards that the learner plays and practises.
The app fills a playlist with video clips found from a vocabulary category
(A), or with cards an AI writes (B). The same Ask AI dialog also edits a
playlist the learner already has (C). Open it from **Playlists** with
**Ask AI to create or edit a playlist**. It has two sides: **Create** for a
new playlist and **Edit** for one that exists.

### A. Playlist of video clips (bulk)

The app searches the subtitles it has loaded for every form in one
vocabulary category and saves the matching video clips as a playlist. It only
finds clips in subtitles already loaded in the app: the learner's own library,
plus another library chosen under **Account → Also load data from** with
**Subtitle examples** ticked and **Apply library selection** pressed. With no
subtitles loaded it reports "No subtitle matches found".

**You produce** vocabulary lines (section 1) for a **new** category named
after the playlist, for example `restaurant`. Prefer everyday words and short
phrases that people actually say. Rare words often have no clip. Every form
on a line is searched separately, so list only the forms worth a clip.

**Bring it into the app:**

1. Add the lines to the new category (section 1, "Bring it into the app").
2. Open **Playlists** (header, or Settings → Tools → Playlists).
3. Press **From Category**.
4. Choose the **Vocabulary category** and fill in:
   - **Playlist name**;
   - **Matches per word** (1 to 10, default 1): clips for each form;
   - **Sentences around word** (0 to 10, default 2): context around each clip.
5. Press **Build**. A message reports how many clips it found. Words with no
   subtitle match get no clip.
6. Press **Sync** to save the playlist to GitHub. (It reads `Sync*` while
   there is something to save.)

If a playlist with that name exists, the app asks before replacing it.

### B. Playlist of flashcards

Each card has a **Source** side (the prompt) and a **Target** side (the
answer). Both sides accept simple HTML such as `<b>`, `<i>` and `<br>`.

Each side also has a language: the one the app reads that side aloud in.
Set it on every card with `"sourceLanguage"` and `"targetLanguage"`, as a
language tag such as `"es-ES"`, `"sv-SE"` or `"en-GB"` (a language name such
as `"spanish"` works too). Name the language that side is actually written
in: a Spanish prompt with an English answer is `"es-ES"` and `"en-GB"`. The
app lists a language it doesn't know under **Not usable**. An empty `""`
means **Automatic**.

To show an image, add `<img src="https://…" alt="…">` to either side.
Images must be links to image files online (https://…), never image data.
Use only links you are sure work, or links the learner gives you. A Google
Drive link to a file shared with anyone works too. If a card already holds a
picture as image data (the learner's own photo), keep it exactly as it is.
The app lists any other image data (`data:…`) under **Not usable**.

**You produce** one JSON block shaped like this: as a `.json` file to
download if you can create files, otherwise in one code block.

- `"cupitor": "playlist"` and `"version": 1`, exactly;
- `"language"`: the study language's English name in lower case, such as
  `"spanish"` or `"swedish"`. The app refuses a block for another language;
- `"scope": { "playlist": "…" }`: the playlist name the learner wants;
- `"cards"`: the cards. Each card has `"type": "card"`, a `"source"` and a
  `"target"`, a `"sourceLanguage"` and a `"targetLanguage"`, and **no**
  `"id"` (the app gives new cards their ids).

<!-- validated: playlist-exchange -->
```json
{
  "cupitor": "playlist",
  "version": 1,
  "language": "spanish",
  "scope": { "playlist": "Restaurant" },
  "cards": [
    { "type": "card", "source": "¿Me trae la carta, por favor?", "target": "Could you bring me the menu, please?", "sourceLanguage": "es-ES", "targetLanguage": "en-GB" },
    { "type": "card", "source": "Quisiera <b>la sopa</b> del día.", "target": "I would like the <b>soup</b> of the day.", "sourceLanguage": "es-ES", "targetLanguage": "en-GB" },
    { "type": "card", "source": "La cuenta, por favor.", "target": "The bill, please.", "sourceLanguage": "es-ES", "targetLanguage": "en-GB" }
  ]
}
```

**Bring it into the app:** in **Ask AI to create or edit a playlist**, on
the **Create** side, choose the **Folder** the playlist goes into (it starts
on the folder open in **Playlists**), then press **Import file…** and choose
the AI's file, or paste the AI's whole reply and press **Import pasted
reply**. The app creates a new playlist in that folder with the block's
name, adding a number if that name is taken, and
says how many cards came in and why any could not. Then press **Sync** in
**Playlists** to save it to GitHub.

To add the cards to a playlist you already have, use the **Edit** side
instead:

1. Under **Playlist**, choose the playlist, or choose **＋ New playlist…** and
   enter a name.
2. Press **Import file…** and choose the AI's file, or paste the AI's whole
   reply into **Paste the AI's reply** (text around the JSON block is fine)
   and press **Review changes**.
3. The new cards are listed under **Added**, ticked.
4. Press **Apply N changes**, then **Sync** in **Playlists** to save the
   playlist to GitHub.

If the block names a different playlist from the one chosen, the review says
so before anything is applied.

### C. Editing an existing playlist

The learner starts in the app:

1. Open **Ask AI to create or edit a playlist**, switch to **Edit**, choose
   the playlist and press **Download file**.
   The app saves a file named like `Restaurant - Cupitor playlist.json`.
   **Copy the text instead** copies the same text. Where the device can't
   save files, the only button is **Copy the text**. If copying is
   blocked, the text appears in a box: press **Select all** and copy it.
2. Attach the file in the chat (or paste the copied text) and say what to
   change.

**You receive** one JSON object. Its `"instructions"` list repeats the rules
below, and its `"cards"` list holds every item of the playlist. Cards look
like the ones in B, plus an `"id"` and `"enabled"`. Clips (`"type": "clip"`)
are captured video lines:

| Field | Cards | Clips |
| --- | --- | --- |
| `id` | Keep exactly | Keep exactly |
| `source`, `target` | May change | Not present |
| `sourceLanguage`, `targetLanguage` | May change; always present, `""` means Automatic: set the real language | Not allowed: a clip's language comes from its video |
| `translation` | Not present | May change; an empty one removes it |
| `phrase`, `line`, `video`, `start`, `end` | Not present | Context only; changes are ignored |
| `enabled` | May change | May change |

`"enabled": false` leaves the item out of **Play All**.

**Rules for your reply:**

- Reply with one JSON block in one code block. Copy `cupitor`, `version`,
  `language`, `scope` and `exportId` from the file. The `exportId` lets the
  app tell your changes from edits the learner made in the app after
  downloading.
- In `"cards"`, list only the cards you add, change or remove.
  Cards you leave out stay as they are.
- To change a card, give its `"id"` and only the fields you change.
  Keep every "id" exactly as it is. A changed id is treated as a new item.
- To remove a card, list it as `{"id":"…","remove":true}`.
- Write new cards as in B, with no `"id"` and with both languages.
- When you change a card's text into another language, change that side's
  language too. Give a card that has no language yet both languages.
- Never add clips: a clip can only come from a video. Add a card instead.
- Never change an item's `type`.
- Keep any HTML in card text, such as images, unless you are asked to change
  it.

This reply changes one card's answer, removes a card, retranslates a clip and
adds a card. Every other item stays as it is:

<!-- validated: playlist-edit -->
```json
{
  "cupitor": "playlist",
  "version": 1,
  "language": "spanish",
  "scope": { "playlist": "Restaurant" },
  "exportId": "k2v9q1x7m3ab",
  "cards": [
    { "id": "mc-restaurant-1", "target": "Could you bring me the menu, please?" },
    { "id": "mc-restaurant-2", "remove": true },
    { "id": "clip:abc123:12", "translation": "the bill" },
    { "type": "card", "source": "¿Tienen mesa para dos?", "target": "Do you have a table for two?", "sourceLanguage": "es-ES", "targetLanguage": "en-GB" }
  ]
}
```

**Bring it back into the app:** on the **Edit** side, with the same playlist
chosen, press **Import file…** and choose the AI's file, or paste the AI's
reply into **Paste the AI's reply** and press **Review changes**. The review lists **Added**, **Changed**, **Removed** and
**Not usable** items. Everything starts ticked except a change or removal of
an item that was also edited in the app after downloading, and a card whose
id the app doesn't know. Untick what you don't want, press
**Apply N changes**, then **Sync** in **Playlists**.

### Checklist

- [ ] Clip playlist: the output is vocabulary lines that pass the section 1
      checklist, and the learner knows to create a new category.
- [ ] Flashcards and edits: one JSON block in one code block, with
      `"cupitor": "playlist"`, `"version": 1` and the study language in
      lower case.
- [ ] Every new card has `"type": "card"`, Source or Target text, a
      `"sourceLanguage"` and a `"targetLanguage"` that match its text, and
      no `"id"`.
- [ ] Edits: only the cards you add, change or remove are in the block,
      every `id` is copied exactly, removals are `{"id":"…","remove":true}`,
      and no clip was added.
- [ ] Any HTML tags are closed.

## 3. Word maps

A word map is a picture of words (boxes) joined by labelled connections
(lines), for seeing how words relate.

### Format

Produce **one JSON object** and nothing else: not an array, not a list of maps.

| Field | Required | What to put |
| --- | --- | --- |
| `version` | yes | Always `1` |
| `name` | yes | Map title, up to 200 characters |
| `folder` | no | Folder path such as `Swedish/Cooking`; no empty parts, `.` or `..` |
| `nodes` | yes | The words, up to 500 |
| `edges` | yes | The connections, up to 2,000; may be `[]` |

**Each node (word):**

| Field | Required | What to put |
| --- | --- | --- |
| `id` | yes | Unique text, for example `n1`, `n2`, … |
| `word` | yes | The word or phrase shown in the box. Up to 500 characters and 24 lines (`\n` starts a new line) |
| `x`, `y` | yes | Numbers: the centre of the box. The canvas is 2400 wide and 1600 high |
| `note` | no | A note shown in the word's details, such as the English meaning |
| `lookup` | no | What the app's main search looks up (subtitles and vocabulary) when the word is opened. Defaults to the word (see below the table) |
| `shape` | no | `text`, `rectangle` (default), `ellipse`, `hexagon` or `parallelogram` |
| `color` | no | Box colour as hex, for example `#2e86c1` (default red `#dc3636`) |
| `textColor` | no | Text colour as hex (default white; dark for `text`) |
| `images` | no | Up to 12 `https://` image links |

In `lookup`, separate several search words with `|`, for example
`"lookup": "koka|kokar"`.

**Each edge (connection):**

| Field | Required | What to put |
| --- | --- | --- |
| `id` | yes | Unique text, for example `e1`, `e2`, … |
| `from`, `to` | yes | Two **different** node ids that exist in `nodes` |
| `relation` | no | `association` (default), `made from`, `means`, `opposite of`, `related origin` or `not related`. Other text is kept as a custom relation, but prefer this list |
| `label` | no | Short text shown on the line |
| `note` | no | Longer explanation |
| `source` | no | Where the information comes from |
| `arrows` | no | `none` (default), `start`, `end` or `both` |
| `lineStyle` | no | `solid`, `dashed`, `dotted` or `dash-dot` |
| `uncertain` | no | `true` shows a "?" on the line and draws it dashed unless `lineStyle` is set |

### Layout

Every node needs `x` and `y`; the app does not lay words out on import.

- Put the main word in the middle, at `x: 1200, y: 800`.
- Words in the same row need about 400 between their centres; rows need at
  least 140 between them. Keep `x` between 200 and 2200 and `y` between 100
  and 1500.
- For a plain grid, use `x = 180 + (i % 5) * 420` and
  `y = 120 + floor(i / 5) * 140` for word number `i` (starting at 0). This is
  what the app's **Arrange** button does.
- Keep a map to about 40 words. The canvas fits roughly 55 words in that
  grid; beyond that, words pile up at the bottom edge. Split a bigger topic
  into several maps.

### Example

<!-- validated: word-map -->
```json
{
  "version": 1,
  "name": "Cooking",
  "folder": "Swedish/Cooking",
  "nodes": [
    {"id": "n1", "word": "laga mat", "x": 1200, "y": 800, "shape": "ellipse", "color": "#2e86c1", "note": "to cook"},
    {"id": "n2", "word": "steka", "x": 760, "y": 560, "note": "to fry"},
    {"id": "n3", "word": "koka", "x": 1640, "y": 560, "note": "to boil"},
    {"id": "n4", "word": "spis", "x": 760, "y": 1040, "note": "stove"},
    {"id": "n5", "word": "skärbräda", "x": 1640, "y": 1040, "note": "cutting board"},
    {"id": "n6", "word": "to cook", "x": 1200, "y": 400, "shape": "text"}
  ],
  "edges": [
    {"id": "e1", "from": "n1", "to": "n2", "relation": "association", "label": "fry"},
    {"id": "e2", "from": "n1", "to": "n3", "relation": "association", "label": "boil"},
    {"id": "e3", "from": "n2", "to": "n4", "relation": "association", "note": "steka på spisen: fry on the stove"},
    {"id": "e4", "from": "n1", "to": "n5", "relation": "association", "lineStyle": "dotted"},
    {"id": "e5", "from": "n1", "to": "n6", "relation": "means", "arrows": "end"}
  ]
}
```

### Bring it into the app

From **Ask AI to create a word map**: press **Import file…** and choose the
AI's file, or paste the AI's whole reply and press **Import pasted reply**.
The map opens in **Word maps** as a new map. Close the Ask AI window, press
**Save map**, then **Sync** to save it to GitHub.

Or by hand:

1. Open **Word maps** and turn the **Read / Edit** switch to **Edit**.
2. Open **More** and press **JSON**. A text box opens.
3. Replace everything in the box with the JSON and press **Import as new map**.
   (**Apply JSON** would overwrite the map that is open now.)
   The app asks "Discard unsaved changes to this word map?" because the text
   box has changed. Press **OK**: this discards the text box and any unsaved
   edits to the map that was open, then opens the new map. **Cancel** imports
   nothing.
4. Press **Save map**, then **Sync** to save it to GitHub.

To let an AI change a map you already have, use **Edit with AI** (below).

### Edit with AI

The app can ask an AI to change a map the learner already has. The learner
opens the map in **Word maps** and presses **More → Edit with AI**, in Read
or Edit mode. The window has four steps.

1. **What should the AI do?** Tick one or more:
   - **Grow it with words from** a category, with **At most** 10, 20 or 40
     **new words**. The AI gets the category's words that the map doesn't
     have yet, in parts of up to 150.
   - **Fix notes and connections**.
   - **Add images and lookups**.
   - **Tidy the layout**.

   **Anything else?** passes the learner's own request to the AI. **More
   options** has **Start from the beginning**.
2. **Give it to your AI.** When growing, the step reads **Give part 1 of 3
   to your AI**. The step has two numbered parts. **Give the AI this part**
   (**Give the AI this file** without growing) has **Download file** or **Copy the text instead**. **Send it with this message** has
   the message and **Copy message**; send that message with the file
   attached. After **Copy the text instead** copies, the copied text already
   starts with the message, so part 2 gives way to a line saying so. Where
   the device can't save files, the only button is **Copy the text** and
   part 2 is not shown. Downloading again gives the same part until its
   answer is applied. **Skip to the next part** (shown when there is more
   than one part) moves on without this one.
3. **Bring back the AI's answer.** Press **Import file…** for the AI's file,
   or paste its whole reply, then press **Check the answer**.
4. **Check and apply.** The changes are in groups: **New words**, **Changed
   words**, **Words to remove**, **New connections**, **Changed
   connections**, **Connections to remove**, **Layout**, **Please check** and
   **Couldn't use**. **Please check** holds what the learner didn't ask for,
   new words past the limit or not from the category, and anything the
   learner changed after downloading; it starts unticked. Untick anything
   you do not want, then press **Apply N changes**. The changes go into the
   open map as one step, so **Undo** takes them back. Press **Save map** to
   keep them, then **Sync**.

For the AI: the learner gives you the file. Its first lines hold these
rules. If you are given the file, follow the rules in it. They are the same
as these:

- Reply with `"cupitor": "word-map"` and `"version": 1`, and copy
  `language`, `scope` and `exportId` from the file's header into your answer
  exactly. Put the words in `"nodes"` and the connections in `"edges"`.
- List only changes. Words and connections you leave out stay as they are.
- A new word: {"id":"new1","word":"…","x":…,"y":…}, with an id that isn't in the map. Add "note", "lookup", "shape", "color" or "images" when it needs them.
- A changed word: its "id" plus only the fields that change. A removed word: {"id":"…","remove":true}; its connections go with it.
- A new connection: {"from":"…","to":"…","relation":"…"}, with no "id". It may use a new word's id.
- A changed connection: its "id" plus only the fields that change, never "from" or "to". A removed connection: {"id":"…","remove":true}.
- A new connection's "relation" is one of: association, made from, means, opposite of, related origin, not related. Keep a connection's existing relation unless it is wrong.
- "images" are https:// links to image files, never image data.
- Keep "x" between 200 and 2200 and "y" between 100 and 1500, with about 400 between words in a row and 140 between rows. Don't change the map's name or folder.

An answer for the example map above looks like this. It adds `baka`,
connected to `laga mat`, changes the note on `steka`, and removes the
dotted connection:

<!-- validated: word-map-answer swedish -->
```json
{
  "cupitor": "word-map",
  "version": 1,
  "language": "swedish",
  "scope": { "map": "Cooking", "jobs": ["grow", "fix"], "category": "Food", "part": 1, "parts": 1, "maxNewWords": 20 },
  "exportId": "k2m8q4",
  "nodes": [
    { "id": "new1", "word": "baka", "x": 1200, "y": 1200, "note": "to bake", "lookup": "baka|bakade" },
    { "id": "n2", "note": "to fry (in a pan)" }
  ],
  "edges": [
    { "from": "new1", "to": "n1", "relation": "association", "label": "bake" },
    { "id": "e4", "remove": true }
  ]
}
```

Or by hand: to let an AI change an existing map, open it, then **More → Copy
JSON**, and paste that JSON into the chat. To bring the result back, open the
same map, switch to **Edit**, then **More → JSON**, replace the text, and
press **Apply JSON** to update that map (or **Import as new map** to keep
both). Either way, press **Save map**, then **Sync**.

### Checklist for a new map

- [ ] The output is one JSON object with `version: 1`, a `name`, `nodes`
      and `edges`. No comments, no trailing commas.
- [ ] Every node has a unique `id`, a non-empty `word`, and numeric `x`, `y`.
- [ ] Every edge has a unique `id`, and its `from` and `to` are two different
      node ids that exist. One bad edge makes the whole import fail.
- [ ] Values for `shape`, `arrows` and `lineStyle` come from the lists above.
      Other values are silently replaced by defaults.
- [ ] Each `relation` is one of the six listed values, unless the learner
      asked for a custom one.
- [ ] No two words sit on top of each other, and the map has about 40 words
      or fewer.

## 4. Hint mappings

Hint mappings let the learner search their vocabulary by typing a word from a
language they already know well, such as Hindi.

Given a vocabulary line `(drink)|dricka|dricker|drack|druckit|` and a hint
line `drink = पीना | peena`, when the learner chooses **I know well → Hindi**
and searches `peena`, then the app finds the *dricka* line.

### Format

One line per English cue:

```text
english cue = hint | hint | hint
```

- **Get the cues from the learner's vocabulary lines.** Take the text inside
  the round brackets at the start of each line and split it at every comma
  or semicolon (but not inside an inner pair of brackets). Each piece is one
  cue. `(cook, make food)|laga mat|…` has two cues, `cook` and `make food`,
  so it gets two hint lines. Never put a comma-separated
  list of cues before `=`: `cook, make food = …` matches nothing.
- **Copy each cue exactly** (upper or lower case does not matter). Write
  `cook`, not `cooking` or `to cook`. Ask for the learner's vocabulary lines
  if you do not have them, and only use cues that appear in them. Lines
  copied from `vocabulary.txt` may end with an `[entry:…]` tag; ignore it.
- **Separate hints with `|`.** Give the word in its own script and a common
  Latin-letter spelling, so both can be typed: `खाना बनाना | khana banana`.
- A comma does not separate hints; only `|` does. `pakana, khana banana`
  would be one hint that matches only when typed in full.
- A line without `=` is ignored.
- A line starting with `#` is a comment.
- Repeating a cue on another line adds more hints to it.

<!-- validated: hint-file hi -->
```text
# Hindi hints for my cooking vocabulary
cook = खाना बनाना | khana banana
make food = खाना बनाना | khana banana
fry = तलना | talna
boil = उबालना | ubalna
cutting board = चॉपिंग बोर्ड | chopping board
stove = चूल्हा | chulha
taste good = स्वादिष्ट लगना | swadisht lagna
```

### Ask AI to write hints

The app can ask an AI to fill in, fix or start the hints for a language. The
learner presses **Ask AI to write hints** in **Add to Vocabulary**. The
window has four steps.

1. **What should the AI do?** Choose the language in **Hints in** and the
   category in **Words from**, or **All categories**. Choose **Fill in
   missing hints** for words with no hints yet, or **Check and fix all
   hints** to have the AI look at every word. **More options** sets how many
   words go in each part and has **Start from the beginning**.
2. **Give part 1 of 3 to your AI.** Part 1 of the step, **Give the AI this
   part**, has **Download file** or **Copy the text instead**. Part 2, **Send
   it with this message**, has the message and **Copy message**. After a
   copy the copied text already starts with the message, so part 2 gives way
   to a line saying so. Where the device can't save files, the only button
   is **Copy the text** and part 2 is not shown. Downloading again gives the
   same words. **Skip to the next part** (shown when there is more than one
   part) moves on without this one. When every
   part is done, the step shows a **Done** line, with **Try those N again**
   for words that were not saved.
3. **Bring back the AI's answer.** Press **Import file…** for the AI's file,
   or paste its whole reply, then press **Check the answer**.
4. **Check and save.** The words are in groups: **New hints**, **Changed
   hints**, **Hints to remove**, **Please check** and **Couldn't use**.
   Untick anything you do not want. **Save N hints** keeps them on this
   device. **Sync** sends them to GitHub.

For the AI: the learner gives you a part file. Its first lines hold these
rules. If you are given the file, follow the rules in it. They are the same
as these:

- In the file's header, copy `language`, `hintLanguage`, `scope` and
  `exportId` into your answer exactly.
- In "cues", list only the cues you add hints to or change, as {"cue":"…","hints":["…"]}. "hints" is the cue's complete new list, so keep the hints that are right. Cues you leave out keep their hints.
- To clear a cue's wrong hints without new ones, write "hints": [].
- Copy each cue exactly as it is in the file, and don't add cues that aren't in the file.
- A hint can't contain | or =.

An answer looks like this. `cook` gets new hints, `stove` has its hints
changed, and `pan` has its wrong hints cleared:

<!-- validated: hints-answer swedish -->
```json
{
  "cupitor": "hints",
  "version": 1,
  "language": "swedish",
  "hintLanguage": "hi",
  "scope": { "category": "Kitchen", "cues": "all", "part": 1, "parts": 1 },
  "exportId": "x7k2p9",
  "cues": [
    { "cue": "cook", "hints": ["खाना बनाना", "khana banana"] },
    { "cue": "stove", "hints": ["चूल्हा", "chulha", "स्टोव", "stove"] },
    { "cue": "pan", "hints": [] }
  ]
}
```

### Bring it into the app

**Ask AI to write hints** is the easiest way to fill, fix or start the hints
for a language. To write a hint file by hand instead, edit it on GitHub; the
app only reads it.

1. In the learner's data repository, open or create
   `db/language/shared/vocabulary-hints/<code>.txt`, where `<code>` is the
   language code of the familiar language, such as `hi` for Hindi, `fr` for
   French or `bn` for Bengali. Add the lines and commit.
2. **For any language except Hindi**, also add the code on its own line to
   `db/language/shared/vocabulary-hints/languages.txt` (create it if needed).
   Without this the app never loads the file. Write codes in lowercase, the
   same as in the file name.

   <!-- validated: hint-languages -->
   ```text
   fr
   bn
   ```

3. Reload the app and choose the language in **I know well** (on a phone,
   inside the search **Options** menu). Search with a hint word. GitHub can
   take a few minutes to serve a new file, so reload again if the hints do
   not show yet.

To change the hints of just one vocabulary line, the learner can also use the
app. First set **I know well** to the hint language (with English chosen,
the editor changes the English cue in the vocabulary itself). Then turn on
Search options → **Show Edit Vocabulary Hints** and press **Edit vocabulary** on a
search match. **Save changes** keeps the edit on the device; press
**Sync (N)** to open the Sync changes window and send it to GitHub; it sends
vocabulary lines and hints together. **Discard…** on the vocabulary row drops
what is waiting on the device and loads the GitHub version again. Hints saved this way take
priority over the hint file.

### Checklist

- [ ] Every cue is one comma-separated piece copied from the brackets of the
      learner's vocabulary lines; no cue contains a comma or semicolon.
- [ ] Every cue in the learner's lines has a hint line.
- [ ] Every line has exactly one `=`, with hints after it separated by `|`.
- [ ] Hints are in the familiar language, in its script plus a Latin spelling
      where that language is not written in Latin letters.
- [ ] The learner knows the file path and, for languages other than Hindi,
      the `languages.txt` step.

## 5. Subtitle corrections

### Refine with AI

Clip cards get their lines from YouTube subtitles, and most of those are
automatic captions, so some words are misheard. The app can ask an AI to
correct the lines in the language the learner is studying. Only those lines
are corrected. Translation lines are not part of it.

The learner starts it in one of two places:

- **Refine with AI** (the wand button) in a Practice card's row of line
  buttons, next to ↑＋ ↓＋ ↺. It is only on clip cards that come from a
  subtitle file, not on cards the learner wrote.
- **Refine subtitles with AI** (the window **Playlists** → **✨ AI** → **Refine subtitles** opens). It takes every clip of one playlist: the open one at
  first, and the learner can choose another of their own in the first step.

The window has four steps: what the AI will fix, **Download file** (or
**Copy the text instead**; where the device can't save files, the button is
**Copy the text**), **Import file…** or paste the AI's reply and press **Check
the answer**, then a list of each line as "before → after" with a tick box.
**Keep N ticked lines** saves them on this device, and **Sync** sends them
under "Subtitle edits". Videos from another user's library are read-only and
are left out.

A clip in a playlist is saved for a word on one line. When a correction takes
that word off its line, the clip is removed from the learner's playlists, and
a notice names the word. It stays if the line still has the word or another
form the original search found. This happens for every correction: Refine
with AI, the ✎ button on a line, or a line edited in the search results.

For the AI: the file lists stretches of neighbouring lines from the videos,
each clip's line with up to 3 lines before and after it. The learner can keep
your fix to any of them. The first lines of the file hold these rules. If you are given
the file, follow the rules in it. They are the same as these:

- You cannot hear the audio. Fix a word only when the lines around it make the right word clear.
- Fix only misheard words, spelling and punctuation. Keep the meaning and the wording otherwise.
- Never merge, split, add or remove lines, and never change timestamps. Each line keeps its own text, so don't move words from one line to another.
- Each entry in "videos" is one stretch of neighbouring lines from a video, with an "id" and a "text" for each line. Different stretches are unrelated, even when they share a video. Lines marked "context": true are only there to help you read the lines around them, but you may fix any line in the file.
- In "lines", list only the lines you change, as {"id":"…","text":"…"}. Copy each "id" exactly as it is in the file. "text" is the whole corrected line, with no blank lines. Lines you leave out stay as they are.
- Reply with Swedish lines only. Do not translate.

Copy `language` and `exportId` from the file into your answer exactly. An
answer looks like this. It corrects one line:

<!-- validated: subtitle-refine-answer swedish -->
```json
{
  "cupitor": "subtitle-refine",
  "version": 1,
  "language": "swedish",
  "exportId": "x7k2p9",
  "lines": [
    { "id": "abc123:42", "text": "Jag vill gärna ha en kopp kaffe." }
  ]
}
```

### Checklist

- [ ] One JSON code block, with `cupitor` set to `subtitle-refine`.
- [ ] Every `id` is copied exactly from the file.
- [ ] Only lines that change are listed, each with its whole new text and no blank line.
- [ ] No line is merged, split, added, removed or translated.

## 6. Study calls

In the installed Cupitor app, a study call rings the learner like a phone
call at a time they choose. The app reads one question aloud, and the learner
answers by voice or by typing: one of the alternatives, or the answer in their
own words. A wrong answer can be tried again.

### Format

One JSON object with `version` 1, optional `defaults` that every call takes
unless it sets its own value, and `calls`:

| Field | Meaning |
| --- | --- |
| `title` | A short name for the call, up to 120 characters |
| `question` | What the app reads aloud, up to 4000 characters |
| `response_type` | `"choice"`: the learner says one of `choices`. `"text"`: the learner says the answer |
| `choices` | For `"choice"`: 2–9 alternatives, one line each, none empty, up to 200 characters |
| `correct_choice_index` | For `"choice"`: which alternative is right, counting from 0 |
| `accepted_answers` | For `"text"`: 1–20 answers that count as right |
| `language` | The language tag the question is read in: a language code, optionally with a region, such as `"sv"` or `"sv-SE"` (not `"es-419"` or `"zh-Hant-TW"`). Put it in `defaults` |
| `max_retries` | Tries after the first one, 0–10 (default 3) |
| `when` | Only if the learner asks for set times: a date with a time zone, such as `"2026-12-01T09:00:00+01:00"`, in the future and within a year. One time outside that makes the whole import fail |

Everything is heard, not read, so:

- Write the question as it should sound: plain text, no markdown, emoji,
  brackets or lists. Spell out what a voice should say.
- Keep alternatives short and clearly different when spoken.
- For `"text"` questions, ask for a short answer (a word or a short phrase)
  and list the forms a learner may say in `accepted_answers`: with and
  without the article, singular and plural if both are right.
- Write questions and answers in the language the learner is studying unless
  they ask otherwise.

### Example

```json
{
  "version": 1,
  "defaults": { "language": "sv-SE", "max_retries": 3 },
  "calls": [
    { "title": "försynt", "question": "Vad betyder försynt?", "response_type": "choice",
      "choices": ["Stillsam och försiktig", "Hård och rättfram", "Mycket högljudd"], "correct_choice_index": 0 },
    { "title": "Huvudstad", "question": "Vad heter Sveriges huvudstad?", "response_type": "text",
      "accepted_answers": ["Stockholm"] }
  ]
}
```

### Bring it into the app

**Study calls → Ask AI to write study calls** gives the learner a prompt for the AI
chat. Under **Questions about**, the learner can pick a category of their
vocabulary; its lines then go into the prompt, and the questions should test
those words. The learner brings the reply back with **Import file…** or by
pasting it and pressing **Import pasted reply**. The calls open in **Import
calls**, where the learner checks and edits them, chooses when the first call
rings and the minutes between calls, and adds them to the pending list.

### Checklist

- [ ] One JSON code block with `version` 1 and a `calls` list.
- [ ] Every question reads well aloud, with no markup.
- [ ] Choice questions have 2–9 short alternatives and the right `correct_choice_index`.
- [ ] Text questions ask for a short answer and list its accepted forms.
- [ ] `language` is set in `defaults`.

## Common mistakes

| Mistake | What happens | Fix |
| --- | --- | --- |
| Vocabulary line starting with `#` | Becomes a category name after reload | Start every entry with `(cue)` |
| A pipe character inside brackets | The whole paste is rejected | Keep pipes outside `( )` |
| Pasting `#Category` lines into the **Add to Vocabulary** box | They become category headers later | Choose the category in the dialog, or bring the lines in through **Ask AI to write vocabulary**, which reads `# Category` lines |
| Lines above the first `#Category` header in `vocabulary.txt` | Dropped the next time the app saves | Put every line under a header |
| Spaces next to a pipe, or punctuation in forms | Searches miss or over-match | Letters only, with no spaces next to pipes |
| Word map without `x`/`y` | Import fails | Give every node numbers for `x` and `y` |
| Edge pointing at a missing node | Import fails | Check every `from`/`to` against node ids |
| Several maps in one JSON array | Import fails | Send one map per import |
| Forgetting **Save map** after import | Closing asks to discard it; confirming loses the map | Press **Save map**, then **Sync** |
| Hint cue worded differently from the vocabulary cue | The hint never matches | Copy cues exactly |
| Several cues before one `=`, like `travel, go = …` | The hint never matches | One hint line per cue |
| New hint language not in `languages.txt` | The hint file is never loaded | Add the code to `languages.txt` |
| Hand-editing playlist or word map files on GitHub | The library can fail to load | Change them only through the app |
| Changing an `id` | The item is listed under **Not usable**, or offered as a new one, unticked | Copy every id exactly |
| Leaving a card out to remove it | The card stays | List it as `{"id":"…","remove":true}` |
| Adding a clip, or a card without `"type": "card"` | Listed under **Not usable** | Add cards with `"type": "card"` |
| Sending back every card | A long reply can be cut off, and a cut-off reply can't be read | Send only the cards you add, change or remove |
