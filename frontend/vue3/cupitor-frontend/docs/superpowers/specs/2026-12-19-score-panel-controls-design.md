# Score panel controls: practise by default, sync in its own bar

## Intent

The score panel under a clip or song (`public/language/notation-panel.js`) puts
about 20 controls in one flat row that wraps: syncing tools, playback, view
options and score management, side by side. On a narrow panel, **More…** hides
about half of them. People can't tell which controls they need now, and the
syncing tools (used for a while, once per song) crowd out the everyday ones.

The controls are grouped by job. Practising is the default view. Syncing opens
its own bar, with the steps in order. Managing the score goes in a menu.

## Goals

- The default view shows only what is used while practising.
- Syncing is one place, in the order it is done: start, mark bars, fix.
- Rare score actions (change, remove, fill chords, open in score) are one click
  away, not in the row.
- The same layout works on a phone without hiding controls behind More….
- Every control keeps what it does today. This is a layout change.

## Non-goals

- No change to how timing works (points, taps, Sync here, Keep tempo up to
  here, the tempo, the order rules).
- No change to the score drawing, the cursor or the markers above bars.
- No new features.

## Anti-goals

- A control that is hard to find while syncing: the sync bar must hold all of
  them.
- A different panel for each place it is used. The clip player, Practice and
  song panels stay one component.
- Hiding state: if the score is not synced (Bar 1 not set), that must still be
  visible in the default view.

## The design

### Default view (practising)

One row:

`[▶ Play notation] [☐ Metronome ▭ volume] [☐ Mute video] [☐ Note names]   [Sync score] [⋯]`

- **Sync score** opens the sync bar. When Bar 1 is not set, it reads
  **Sync score: not synced** and is highlighted, so a new score says what to do.
- **⋯** opens a small menu: Change notation…, Remove notation, Fill chords
  from score, Open in score. A menu item that is hidden today stays hidden.
- The click volume shows next to Metronome only while Metronome is ticked.

### Sync bar

Opens right after the default row. Each panel keeps its controls where they
are today: above the score in the song and Practice panels, below it in the
clip player. *(My call.)* Three labelled groups, in the
order they are used, then **Done**:

1. **Start**: `Bar 1 starts here` `player at 0:01.12`
2. **Mark bars**:
   - `Tap bar (B)` `Undo tap`
   - `Bar [ ] beat [ ] (time through)` `Sync here` `player at 0:32.44` `Keep tempo up to here`
   - `☐ Sync on note click`
3. **Fix**:
   - the chosen point: `−0.05 s` `Bar 13 at 0:32.44` `+0.05 s` `Remove`
   - `Tempo [ ]`
   - `Clear marks`

**player at m:ss.cc** next to Bar 1 starts here and next to Sync here is the
player's position now, the time those buttons use. It updates while the song
plays and when it is moved while paused, and reads **player at —** before the
song has a time.

`Done` closes the bar. The status line ("Bar 13 is now at 0:32.44.") sits at the
bottom of the sync bar while it is open. Sync on note click and the B and
Backspace keys only work while the sync bar is open.

The sync bar stays open while the same clip or song is shown, and closes when
another one is shown, as More… does today. It is not remembered across songs.
It never opens where the panel can't edit. *(My call.)*

Clicking a marker above a bar opens the sync bar with that point chosen, so
the nudge buttons and Remove act on it and the status line says which it is.
*(My call.)*

### Who can sync

Where the panel can't edit (another user's song, read-only), **Sync score**
and the edit items of **⋯** are not shown, as these controls are hidden today.
They see no "not synced" sign either, as today. *(My call.)*

### Narrow panel and phones

- The default row wraps to two lines when needed. Nothing goes behind More….
- The sync bar stacks its three groups one above the other. While it is open
  the controls area scrolls inside its height and the score keeps at least the
  room it keeps today with More… open (60px). *(My call.)*
- **More…** is removed.

## Constraints

- The three panels built with `createNotationPanel` (clip player, Practice,
  song in `public/language/language.js`) all get the new layout.
- Class names of existing controls stay (`.notation-sync-here`,
  `.notation-tap`, `.notation-bar1`, `.notation-nudge-back`, …). Unit and
  browser tests find controls by them. New containers get new class names.
- `canEdit` keeps its meaning.
- The guide in `public/language.html` and `docs/music-subject.md` describe the
  new layout, including the phone line that lists what More… hides today.

## Approaches

1. **Default view plus a sync bar and a ⋯ menu** (chosen). Clear split by
   job, and the sync steps are in order. A user has to open the sync bar to
   sync, which is one more click than today.
2. **Tabs (Practise / Sync / Score).** Same grouping, but a tab hides playback
   while syncing. Syncing needs Play and Mute video at hand, so this works
   against the main use.
3. **Keep one row, regroup and add separators.** The smallest change, but the
   row stays long and the phone still needs More….

## Left to the builder

- Exact styling, spacing and icons, matching the panel's current dark style.
- Whether the ⋯ menu is a `<details>` or a small popover.
- Keyboard focus order inside the sync bar and the menu.
