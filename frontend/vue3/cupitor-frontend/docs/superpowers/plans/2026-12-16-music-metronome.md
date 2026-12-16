# Metronome in the Score panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A metronome with a volume control in the language app's Score panel (following the song or Play notation), the same volume control on the music page, and a "More" button that hides rarely used Score panel controls when the panel is narrow.

**Architecture:** `public/music-metronome.js` gains a volume, a one-off `scheduleClick`, and a shared stored volume. A pure helper in `public/language/clip-notation.js` turns the bar start times the cursor already uses into the clicks due in a song-time window. The notation panel owns a checkbox, a slider and a small lookahead scheduler that maps song time onto the audio clock; for Play notation it starts the existing steady metronome aligned with `downbeatAlignment`.

**Tech Stack:** Plain ES modules, Tone.js (vendored, lazily loaded), Jest (jsdom), Playwright browser scripts in `tests/browser/*.cjs`.

**Spec:** `docs/superpowers/specs/2026-12-16-music-metronome-design.md`

## Global Constraints

- Volume is a 0–100 slider, default 70, stored under one localStorage key used by both pages: `musicMetronomeVolume`.
- The accented click stays louder than the other beats at every volume; volume 0 is silent (no click scheduled).
- Accent/normal velocity ratio stays as today: accent `1`, other beats `0.5`, each multiplied by volume/100.
- Copy: checkbox label `Metronome`; slider label `Click volume`; Bar 1 missing message `Set bar 1 first.` (the existing `FILL_NO_ANCHOR` constant); More button text `More…` / `Less`.
- The checkbox starts off each time a different card is shown (`show()` with `!sameCard`).
- No sound when the checkbox is off; no free-running click in the Score panel when nothing plays.
- The music page's existing click timing (`ticksInWindow`, `downbeatAlignment`, `rephase`) does not change.
- Browser tests run one at a time: `CUPITOR_PLAYWRIGHT="$PWD/node_modules/playwright/index.mjs" CUPITOR_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/browser/<file>.cjs` (exit code is the result; sandbox off). Jest: `npx jest --no-watchman --forceExit <path>`.
- Docs (`docs/music-subject.md`) describe the current behaviour only, no history.

## Review Focus

1. Seeking the song while the metronome is on: no burst of stale clicks, the next click lands on the new position's beat grid. → Task 3 test `song clicks restart after a seek`.
2. Pausing the song: clicks already scheduled past the pause are at most one lookahead window; none are scheduled while paused. → Task 3 test `no clicks while the song is paused`.
3. Switching card/song with the metronome on: it turns off and stops. → Task 3 test `metronome turns off for a new card`.
4. Play notation stopped (button or end): the steady metronome stops too. → Task 3 test `play notation stops its metronome`.
5. Song time past the last bar or before Bar 1: no clicks outside the score. → Task 2 tests.

---

### Task 1: Metronome volume (shared module and music page)

**Files:**
- Modify: `public/music-metronome.js`, `public/music.html`
- Test: `public/music-metronome.test.js`

**Interfaces:**
- Produces (from `public/music-metronome.js`):
  - `METRONOME_VOLUME_KEY = 'musicMetronomeVolume'`, `DEFAULT_METRONOME_VOLUME = 70`
  - `loadMetronomeVolume(storage = globalThis.localStorage): number` — stored integer clamped to 0–100; default 70 when missing, unparsable or storage throws.
  - `saveMetronomeVolume(v: number, storage = globalThis.localStorage): number` — clamps, stores, returns the stored value; never throws.
  - `clickVelocity(accent: boolean, volume: number): number` — `(accent ? 1 : 0.5) * clamp(volume,0,100) / 100`.
  - `createMetronome()` object gains `setVolume(v0to100)` and `scheduleClick(time: number, accent: boolean)` (one click on the audio clock at `time`; nothing when volume is 0). Its steady `pump()` uses `clickVelocity` and skips clicks at volume 0. New metronomes start at `loadMetronomeVolume()`.

- [ ] **Step 1: Write failing tests** in `public/music-metronome.test.js`:
  - `clickVelocity(true, 100) === 1`, `clickVelocity(false, 100) === 0.5`, `clickVelocity(true, 70) === 0.7`, `clickVelocity(false, 0) === 0`, `clickVelocity(true, 150) === 1`.
  - `loadMetronomeVolume(fakeStorage({}))` → 70; stored `'35'` → 35; `'abc'` → 70; `'250'` → 100; storage whose `getItem` throws → 70.
  - `saveMetronomeVolume(-5, s)` returns 0 and stores `'0'` under `musicMetronomeVolume`.
  - With a fake Tone (`{ now: () => 10, start(){}, Synth: class { toDestination(){return this} triggerAttackRelease(...a){ calls.push(a) } } }`): `m.setVolume(50); m.scheduleClick(11, true)` → one call `[1760, 0.03, 11, 0.5]`; `m.setVolume(0); m.scheduleClick(12, false)` → no new call.
- [ ] **Step 2:** Run `npx jest --no-watchman --forceExit public/music-metronome.test.js` → FAIL (exports missing).
- [ ] **Step 3:** Implement the interfaces above in `public/music-metronome.js`.
- [ ] **Step 4:** In `public/music.html`, after the `metroPlayChk` input (line ~757), add `<label class="metro-vol" title="Metronome click volume">Click volume <input type="range" id="metroVol" min="0" max="100" step="1"></label>`. On load set its value from `loadMetronomeVolume()`; on `input`, `saveMetronomeVolume(value)` and `if (metro) metro.setVolume(value)`. `ensureMetro()` applies the stored volume. Style it compactly in `public/music.css` (fits the transport row; width ~80px).
- [ ] **Step 5:** Run the jest file → PASS; run `node tests/browser/music-page.cjs` → exit 0. In that suite (or a new `tests/browser/music-metronome-volume.cjs` modelled on it) assert: `#metroVol` exists with value `70` on a fresh profile; after setting 30 and reloading, value is `30`.
- [ ] **Step 6:** Commit (`public/music-metronome.js`, its test, `public/music.html`, `public/music.css`, the browser test).

### Task 2: Song-time beat clicks (pure)

**Files:**
- Modify: `public/language/clip-notation.js`
- Test: `public/language/clip-notation.test.js`

**Interfaces:**
- Consumes: `barStartTimes(timing, bars)`, `playedBars(xml)` (existing).
- Produces: `beatClicks(timing, bars, from, to): Array<{ time: number, accent: boolean }>` — every beat with `from <= time < to`, sorted. Beat k (k = 0 … ceil(bars[p].beats)−1) of played bar p is at `times[p] + k * (times[p+1] − times[p]) / bars[p].beats`; `accent` is `k === 0`. Returns `[]` when the anchor is not set, when `bars` is empty, or outside `[times[0], times[bars.length])`.

- [ ] **Step 1: Write failing tests** (`describe('beatClicks')`), with `bars = [{beats:4},{beats:4}]` (plus `written`/`startBeat` as `playedBars` gives) and `timing = { anchor: 2, bpm: 60, marks: [] }`:
  - `beatClicks(timing, bars, 2, 4)` → times `[2, 3]`, accents `[true, false]`.
  - `beatClicks(timing, bars, 5.5, 6.5)` → `[{ time: 6, accent: true }]`.
  - `beatClicks(timing, bars, 9, 20)` → `[{ time: 9, accent: false }]` (the last beat; the score ends at 10).
  - `beatClicks(timing, bars, 10, 20)` → `[]` (after the last bar).
  - `beatClicks(timing, bars, 0, 2)` → `[]` (before Bar 1).
  - `beatClicks({ anchor: null, bpm: 60, marks: [] }, bars, 0, 100)` → `[]`.
  - A tapped mark that stretches bar 2: timing with a mark putting bar 2's start at 7 (use the marks format `addMark` writes) → bar 1 beats at 2, 3.25, 4.5, 5.75; first click of bar 2 at 7, accent.
  - A 3/8 bar (`beats: 1.5`) from 0 to 1.5 s at 60 bpm → clicks at 0 (accent) and 1 only.
- [ ] **Step 2:** Run `npx jest --no-watchman --forceExit public/language/clip-notation.test.js` → FAIL.
- [ ] **Step 3:** Implement `beatClicks` in `public/language/clip-notation.js` using `barStartTimes` once per call.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit.

### Task 3: Metronome in the Score panel

**Files:**
- Modify: `public/language/notation-panel.js`, `public/language/song-media.js`, `public/language/language.js` (the three `createNotationPanel` hosts, ~lines 26327, 26359, 26455), `public/language.css`, `docs/music-subject.md`
- Test: `public/language/notation-panel.test.js`, `public/language/song-media.test.js`, new `tests/browser/music-notation-metronome.cjs`

**Interfaces:**
- Consumes: Task 1 (`createMetronome`, `loadMetronomeVolume`, `saveMetronomeVolume`, `setVolume`, `scheduleClick`, `downbeatAlignment`), Task 2 (`beatClicks`).
- Produces:
  - `createSongMedia(...)` objects gain `playing(): boolean` — local: element exists, `!paused && !ended`; YouTube: `getPlayerState() === 1`, false if it throws.
  - `createNotationPanel` options gain `isVideoPlaying?: () => boolean` (default `() => false`), `makeMetronome = (opts) => createMetronome(opts)` (test seam), `now = () => win.Tone.now()` (audio clock seam), `setTimer = setInterval`, `clearTimer = clearInterval`. All three hosts pass `isVideoPlaying: () => <same media>.playing()`.
  - New controls after `namesLabel`: `label.notation-metro-label` with `input[type=checkbox].notation-metro` + ` Metronome`, and `label.notation-metro-vol-label` with `Click volume ` + `input[type=range].notation-metro-vol` (0–100, value from `loadMetronomeVolume()`), visible whenever the controls row is (not hidden by `canEdit`).

Behaviour (the panel's own scheduler, only while the checkbox is on and the panel visible):
- A timer every 25 ms. **Play notation playing:** nothing here — on Play notation start (after `player.play()` resolves, like music.html line ~1826) the panel calls `metro.setTempo(timing.bpm)`, `metro.setBeatsPerMeasure(first <beats> of the xml, default 4)` and `metro.restart(phase, beatOffset)` from `downbeatAlignment(schedule[0].beat, renderer.anacrusisBeats ? renderer.anacrusisBeats() : N, N)`; `finishPlayback()` calls `metro.stop()`. Ticking the box during Play notation starts it the same way; unticking stops it.
- **Song following** (`!playing` and `isVideoPlaying()`): read `t = getVideoTime()`. If the anchor is not set, show `FILL_NO_ANCHOR` once and schedule nothing. Keep `scheduledUntil` (song time). If `scheduledUntil` is null, or `t < lastT − 0.05`, or `t > scheduledUntil + 0.5` (a seek), set `scheduledUntil = t`. Schedule `beatClicks(timing, bars, scheduledUntil, t + 0.15)` with `metro.scheduleClick(now() + (c.time − t), c.accent)`, then `scheduledUntil = t + 0.15`, `lastT = t`.
- **Song paused** (`!isVideoPlaying()`): schedule nothing and set `scheduledUntil = null`.
- Unticking, `hide()`, `destroy()` and a new card (`!sameCard`, which also unticks the box) stop the timer and the steady metronome.
- The slider's `input` saves with `saveMetronomeVolume` and calls `metro.setVolume`. The metronome is created lazily after `loadTone()` resolves; if Tone fails, show the existing `TONE_MSG` and untick.

- [ ] **Step 1: Write failing tests** in `public/language/notation-panel.test.js`, with a fake metronome (`{ setTempo, setBeatsPerMeasure, setVolume, restart, start, stop, scheduleClick: (t, a) => clicks.push([t, a]), isRunning }`), a fake timer whose callback the test calls, `now: () => 100`, a fake video time and `isVideoPlaying` flag, and a card with 2 bars of 4/4, `timing { anchor: 2, bpm: 60 }`:
  - `song clicks follow the bars`: box on, playing, time 1.95 → after one timer callback `clicks` deep-equals `[[100.05, true]]`.
  - `no clicks while the song is paused`: playing false, time 3 → no clicks.
  - `song clicks restart after a seek`: run at t=2.0 (clicks to 2.15), then t=6.95 → the clicks added are only `[[100.05, false]]` (beat 2 of bar 2, at 7 s), nothing for the skipped beats between 2.15 and 6.95.
  - `bar 1 not set`: anchor null, playing → no clicks and the panel message reads `Set bar 1 first.`
  - `metronome turns off for a new card`: box on, `show(otherCard)` → box unchecked and `stop` called.
  - `play notation stops its metronome`: box on, start Play notation with fake player whose `play()` resolves → `restart` called once with `downbeatAlignment` output; then click Stop → `stop` called.
  - `volume slider saves and applies`: set slider to 30, dispatch `input` → localStorage `musicMetronomeVolume` is `'30'`, `setVolume(30)` called.
  - In `song-media.test.js`: local media `playing()` is true for `{paused:false, ended:false}`, false for paused or ended; YouTube `playing()` true only for state 1, false when `getPlayerState` throws.
- [ ] **Step 2:** Run both jest files → FAIL.
- [ ] **Step 3:** Implement in `song-media.js`, `notation-panel.js`, the three hosts in `language.js`, and the row styling in `language.css` (slider ~80px wide, label inline like Note names).
- [ ] **Step 4:** Run both jest files → PASS. Run `node scripts/build-page-scripts.cjs --check` → "matches" (rebuild with `node scripts/build-page-scripts.cjs` if a source in its list changed).
- [ ] **Step 5:** Browser test `tests/browser/music-notation-metronome.cjs`, modelled on `tests/browser/music-notation-clicks.cjs` / `music-local-player.cjs` (a local WAV song via `makeWav` with a score whose timing has Bar 1 at 0.5 s, 120 bpm): stub `window.Tone` clicks by wrapping the metronome — the test reads a hook `window._notationMetronomeClicks` (array the panel pushes `{time, accent}` to only when `window._notationMetronomeClicks` is an array). Given the song plays with Metronome ticked, when 2 s pass, then at least 3 clicks were scheduled and the first is an accent; given the song is paused, when 1 s passes, then no new clicks. Run it → exit 0. Re-run `music-song-notation.cjs`, `music-notation-clicks.cjs`, `music-local-player.cjs` → exit 0.
- [ ] **Step 6:** Update `docs/music-subject.md` (the score section): the Metronome checkbox and Click volume, what it follows, the Bar 1 rule, and that the volume is shared with the music page.
- [ ] **Step 7:** Commit.

### Task 4: "More" button for a narrow Score panel

**Files:**
- Modify: `public/language/notation-panel.js`, `public/language.css`, `docs/music-subject.md`
- Test: `public/language/notation-panel.test.js`, `tests/browser/music-notation-metronome.cjs` (extend)

**Interfaces:**
- Produces: `button.notation-more` in the controls row; the panel root gets class `notation-narrow` when the score box is narrower than `NARROW_PX = 640` (measured in the existing ResizeObserver callback and in `show()`), and class `notation-more-open` while More is open.
- Always visible: Bar 1 starts here, Tap bar, Play notation, Metronome. Behind More when narrow: −0.05 s, +0.05 s, Clear marks, Tempo, Mute video, Note names, Click volume, Change notation…, Fill chords from score, Open in score. Mark each of those with class `notation-extra`. CSS: `.notation-panel.notation-narrow:not(.notation-more-open) .notation-extra { display: none }`; `.notation-more` shows only when `.notation-narrow`. The `hidden` rules from `canEdit` still win (a hidden control stays hidden when More is open).
- Button text `More…` when closed, `Less` when open; it starts closed for each new card.

- [ ] **Step 1: Write failing tests** (jest, with a fake ResizeObserver the test triggers and `score.getBoundingClientRect` / `clientWidth` stubbed): width 500 → root has `notation-narrow`, `.notation-more` text `More…`; clicking it → root has `notation-more-open`, text `Less`; width 900 → no `notation-narrow`; `.notation-tempo-label` and `.notation-metro-vol-label` carry `notation-extra`, `.notation-bar1`, `.notation-tap`, `.notation-play`, `.notation-metro-label` do not.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Extend the browser test: at viewport 600×800 the Tempo field is not visible and More is; after clicking More it is visible; at 1280×800 More is not visible and Tempo is. Run it → exit 0; re-run `music-song-notation.cjs` → exit 0.
- [ ] **Step 6:** One line in `docs/music-subject.md` on the More button. Commit.
