const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { loadConfig, buildGraph, classify, select, selectAll, appFiles } = require('./ci-select.cjs')

const root = path.resolve(__dirname, '..')
const config = loadConfig(root)
const all = ['music', 'language', 'play']
const groups = file => select([file], config, root).groups

// Every command the tests must keep running, as group|assets|command. `assets` says what a
// browser command runs against, and whether it saves dialog screenshots.
const COMMANDS = [
  "core|unit|node --check public/language/language.js",
  "core|unit|node scripts/build-page-scripts.cjs --check",
  "core|unit|node --test public/page-scripts/*.test.mjs",
  "core|unit|node --test scripts/deploy-site.test.cjs scripts/cache-bust.test.cjs scripts/build-language-catalog.test.cjs",
  "core|unit|node --test scripts/ci-select.test.cjs",
  "core|unit|node --test tests/browser/subtitle-video-height.cjs public/page-scripts/*.browser.cjs",
  "music|unit|npx jest public/music-beats.test.js public/music-render.test.js public/music-suppression.test.js public/music-chord-what-if.test.js public/music-chords.test.js public/music-reference-data.test.js public/music-piece-key.test.js public/music-local-store.test.js public/music-folders.test.js public/music-index.test.js public/fingering-*.test.js public/fretboard-*.test.js public/music-menu.test.js public/music-drawer.test.js public/music-modal.test.js --runInBand --silent",
  "language|unit|npx jest public/language public/github-utils.test.js --runInBand --silent",
  "language|unit|node --test public/language/data-source-loading.test.mjs",
  "language|unit|node --test public/language/user-data*.test.mjs",
  "language|unit|node --test public/language/subtitle-search*.test.mjs public/language/subtitle-index-store.test.mjs",
  "language|unit|node --test public/language/word-map-library.test.mjs",
  "language|unit|node --test public/language/spotify-*.test.mjs public/language/card-selection-search.test.mjs public/language/recordings-sync-state.test.mjs",
  "language|unit|node --test public/language/word-map-search.test.mjs public/language/word-map-model.test.mjs public/language/word-maps.test.mjs public/language/word-maps-sync.test.mjs public/language/word-maps-store.test.mjs public/language/word-maps-github.test.mjs public/language/other-word-maps.test.mjs",
  "language|unit|node --test public/language/study-calls.test.mjs",
  "language|unit|node --test public/language/subtitle-bundles.test.mjs public/language/subtitle-pack-loading.test.mjs tools/language/subtitle-bundles.test.mjs tools/language/srt-import.test.mjs tools/language/bundle-repair.test.mjs tools/language/data-freshness.test.mjs",
  "language|unit|npx jest tools/language --runInBand --silent",
  "play|unit|node --test tests/whiteboard/composites.unit.test.cjs",
  "play|unit|npx jest public/play-*.test.js --runInBand --silent",
  "music|source|node tests/browser/music-beat-counts.cjs",
  "music|source|node tests/browser/music-fingering.cjs",
  "music|source|node tests/browser/music-fingering-tab.cjs",
  "music|source|node tests/browser/music-layout.cjs",
  "music|source|node tests/browser/music-dark-tab.cjs",
  "music|source|node tests/browser/music-suppression.cjs",
  "music|source|node tests/browser/music-chord-what-if.cjs",
  "music|source|node tests/browser/music-piece-key.cjs",
  "music|source|node tests/browser/music-published-lag.cjs",
  "music|source|node tests/browser/music-sync-reload.cjs",
  "music|source|node tests/browser/music-tuner.cjs",
  "music|source|node tests/browser/music-note-names.cjs",
  "music|source|node tests/browser/music-play-delays.cjs",
  "music|source|node tests/browser/music-dependent-controls.cjs",
  "music|source|node tests/browser/music-theme.cjs",
  "music|source|node tests/browser/music-practice-overview.cjs",
  "music|source|node tests/browser/music-library-folders.cjs",
  "music|source|node tests/browser/music-library-modes.cjs",
  "music|source|node tests/browser/music-phone-pinbar.cjs",
  "music|source|node tests/browser/music-phone-fretboard.cjs",
  "music|source|node tests/browser/music-fretboard-voice.cjs",
  "music|source|node tests/browser/music-fretboard-other-frets.cjs",
  "music|source|node tests/browser/music-fretboard-spotter.cjs",
  "music|source|node tests/browser/music-step-scroll.cjs",
  "music|source|node tests/browser/music-close-fullscreen.cjs",
  "language|source|node tests/browser/music-note-names.cjs",
  "language|source|node tests/browser/music-chord-line-click.cjs",
  "language|source|node tests/browser/music-phone-score.cjs",
  "language|source|node tests/browser/music-phone-sources.cjs",
  "language|source|node tests/browser/music-phone-picker.cjs",
  "language|source|node tests/browser/music-songs.cjs",
  "language|source|node tests/browser/music-no-starring.cjs",
  "language|source|node tests/browser/music-clip-score.cjs",
  "language|source|node tests/browser/music-song-notation.cjs",
  "language|source|node tests/browser/music-practice-split.cjs",
  "language|source|node tests/browser/music-hidden-controls.cjs",
  "language|source|node tests/browser/music-play-along.cjs",
  "language|source|node tests/browser/music-add-song.cjs",
  "language|source|node tests/browser/music-player-lines.cjs",
  "language|source|node tests/browser/music-practice-layout.cjs",
  "language|source|node tests/browser/music-player-chords.cjs",
  "language|source|node tests/browser/music-notation-clicks.cjs",
  "language|source|node tests/browser/music-help-guide.cjs",
  "language|source|node tests/browser/user-data-storage.cjs",
  "language|source|node tests/browser/subtitle-worker.cjs",
  "language|source|node tests/browser/subtitle-busy-host.cjs",
  "language|source|node tests/browser/subtitle-memory.cjs",
  "language|source|node tests/browser/subtitle-index.cjs",
  "language|source|node tests/browser/subtitle-scaling.cjs",
  "language|source|node tests/browser/subtitle-completeness.cjs",
  "language|source|node tests/browser/subtitle-bundles.cjs",
  "language|source|node tests/browser/subtitle-pack-loading.cjs",
  "language|source|node tests/browser/caption-capture-merge.cjs",
  "language|source-dialogs|node tests/browser/page-find.cjs",
  "language|source-dialogs|node tests/browser/card-tts.cjs",
  "language|source-dialogs|node tests/browser/rich-card-scroll.cjs",
  "language|source-dialogs|node tests/browser/practice-rich-card-controls.cjs",
  "language|source-dialogs|node tests/browser/study-page-scroll.cjs",
  "language|source-dialogs|node tests/browser/spotify-practice.cjs",
  "language|source-dialogs|node tests/browser/notification-practice.cjs",
  "language|source-dialogs|node tests/browser/practice-log.cjs",
  "language|source-dialogs|node tests/browser/practice-overview-language.cjs",
  "language|source-dialogs|node tests/browser/practice-show-both.cjs",
  "language|source-dialogs|node tests/browser/study-calls.cjs",
  "language|source-dialogs|node tests/browser/language-dialogs.cjs",
  "language|source-dialogs|node tests/browser/practice-timeout.cjs",
  "language|source-dialogs|node tests/browser/practice-timer-pause.cjs",
  "language|source-dialogs|node tests/browser/practice-timer-carry.cjs",
  "language|source-dialogs|node tests/browser/startup-steps.cjs",
  "language|source-dialogs|node tests/browser/private-repo.cjs",
  "language|source-dialogs|node tests/browser/sync-reminder.cjs",
  "language|source-dialogs|node tests/browser/local-file-picker.cjs",
  "language|source-dialogs|node tests/browser/local-speakover.cjs",
  "language|source-dialogs|node tests/browser/web-speakover.cjs",
  "language|source-dialogs|node tests/browser/local-media-subtitles.cjs",
  "language|source-dialogs|node tests/browser/youtube-media-subtitles.cjs",
  "language|source-dialogs|node tests/browser/youtube-return.cjs",
  "language|source-dialogs|node tests/browser/search-result-counts.cjs",
  "language|source-dialogs|node tests/browser/search-sources.cjs",
  "language|source-dialogs|node tests/browser/dictionary-lookup.cjs",
  "language|source-dialogs|node tests/browser/word-map-search.cjs",
  "language|source-dialogs|node tests/browser/search-playlist.cjs",
  "language|source-dialogs|node tests/browser/card-playback.cjs",
  "language|source-dialogs|node tests/browser/manual-card-duplicate-edit.cjs",
  "language|source-dialogs|node tests/browser/practice-repeated-clip.cjs",
  "language|source-dialogs|node tests/browser/card-insertion-settings.cjs",
  "language|source-dialogs|node tests/browser/playlist-folders.cjs",
  "language|source-dialogs|node tests/browser/ai-exchange.cjs",
  "language|source-dialogs|node tests/browser/ask-ai.cjs",
  "language|source-dialogs|node tests/browser/ai-media-playlist.cjs",
  "language|source-dialogs|node tests/browser/ai-media-playlist-youtube.cjs",
  "language|source-dialogs|node tests/browser/searchable-select-dialogs.cjs",
  "language|source-dialogs|node tests/browser/narrow-menus.cjs",
  "language|source-dialogs|node tests/browser/copy-other-vocabulary.cjs",
  "language|source-dialogs|node tests/browser/leave-prompt.cjs",
  "language|source-dialogs|node tests/browser/empty-playlist-help.cjs",
  "language|source-dialogs|node tests/browser/ai-hints.cjs",
  "language|source-dialogs|node tests/browser/ai-hints-review.cjs",
  "language|source-dialogs|node tests/browser/ai-refine-subtitles.cjs",
  "language|source-dialogs|node tests/browser/sync-center.cjs",
  "language|source-dialogs|node tests/browser/ai-word-map.cjs",
  "language|source-dialogs|node tests/browser/ai-vocabulary-update.cjs",
  "language|source-dialogs|node tests/browser/full-srt-dialog.cjs",
  "language|source-dialogs|node tests/browser/results-scrolling.cjs",
  "language|source-dialogs|node tests/browser/compound-vocabulary-groups.cjs",
  "language|source-dialogs|node tests/browser/local-vocabulary-service.cjs",
  "language|source-dialogs|node tests/browser/regex-search.cjs",
  "language|source-dialogs|node tests/browser/practice-manual-video.cjs",
  "language|source-dialogs|node tests/browser/practice-panels.cjs",
  "language|source-dialogs|node tests/browser/practice-player-button.cjs",
  "language|source-dialogs|node tests/browser/subtitle-edit-playlist-items.cjs",
  "language|source-dialogs|node tests/browser/app-file-save.cjs",
  "language|source-dialogs|node tests/browser/other-word-maps.cjs",
  "language|source-dialogs|node tests/browser/owner-sharing.cjs",
  "language|source-dialogs|node tests/browser/practice-swipe.cjs",
  "language|source-dialogs|node tests/browser/practice-speed-per-card.cjs",
  "language|source-dialogs|node tests/browser/random-builder-words.cjs",
  "language|source-dialogs|node tests/browser/context-buttons.cjs",
  "language|source-dialogs|node tests/browser/playlist-dialog-height.cjs",
  "language|source-dialogs|node tests/browser/rich-card-colors.cjs",
  "language|source-dialogs|node tests/browser/rich-card-paragraph.cjs",
  "language|source-dialogs|node tests/browser/recorded-searches-scroll.cjs --huge",
  "language|source-dialogs|node tests/browser/recorded-playlist-pages.cjs",
  "language|source-dialogs|node tests/browser/recorded-scroll-momentum.cjs",
  "language|source-dialogs|(cd public && node ../tests/browser/dialog-scrolling.mjs)",
  "music|dist|node tests/browser/music-suppression.cjs",
  "music|dist|node tests/browser/music-chord-what-if.cjs",
  "music|dist|node tests/browser/music-piece-key.cjs",
  "music|dist|node tests/browser/music-note-names.cjs",
  "music|dist|node tests/browser/music-practice-overview.cjs",
  "language|dist|node tests/browser/music-note-names.cjs",
  "language|dist|node tests/browser/music-chord-line-click.cjs",
  "language|dist|node tests/browser/music-phone-score.cjs",
  "language|dist|node tests/browser/music-phone-sources.cjs",
  "language|dist|node tests/browser/music-phone-picker.cjs",
  "language|dist|node tests/browser/music-songs.cjs",
  "language|dist|node tests/browser/music-no-starring.cjs",
  "language|dist|node tests/browser/music-clip-score.cjs",
  "language|dist|node tests/browser/music-song-notation.cjs",
  "language|dist|node tests/browser/music-practice-split.cjs",
  "language|dist|node tests/browser/music-hidden-controls.cjs",
  "language|dist|node tests/browser/music-play-along.cjs",
  "language|dist|node tests/browser/music-add-song.cjs",
  "language|dist|node tests/browser/music-player-lines.cjs",
  "language|dist|node tests/browser/music-practice-layout.cjs",
  "language|dist|node tests/browser/music-player-chords.cjs",
  "language|dist|node tests/browser/music-notation-clicks.cjs",
  "language|dist|node tests/browser/language-routing.cjs",
  "language|dist|node tests/browser/search-sources.cjs",
  "language|dist|node tests/browser/user-data-storage.cjs",
  "language|dist|node tests/browser/subtitle-worker.cjs",
  "language|dist|node tests/browser/subtitle-busy-host.cjs",
  "language|dist|node tests/browser/subtitle-memory.cjs",
  "language|dist|node tests/browser/subtitle-index.cjs",
  "language|dist|node tests/browser/subtitle-scaling.cjs",
  "language|dist|node tests/browser/compound-vocabulary-groups.cjs",
  "language|dist|node tests/browser/regex-search.cjs",
  "language|dist|node tests/browser/caption-capture-merge.cjs",
  "language|dist|node tests/browser/dictionary-lookup.cjs",
  "language|dist|node tests/browser/word-map-search.cjs",
  "language|dist|node tests/browser/results-scrolling.cjs",
  "language|dist|node tests/browser/full-srt-dialog.cjs",
  "language|dist|node tests/browser/subtitle-bundles.cjs",
  "language|dist|node tests/browser/subtitle-pack-loading.cjs",
  "language|dist|node tests/browser/recorded-searches-scroll.cjs --huge",
  "language|dist|node tests/browser/recorded-playlist-pages.cjs",
  "language|dist|node tests/browser/recorded-scroll-momentum.cjs",
  "language|dist|node tests/browser/player-replay.cjs",
  "language|dist|node tests/browser/card-playback.cjs",
  "language|dist|node tests/browser/manual-card-duplicate-edit.cjs",
  "language|dist|node tests/browser/practice-repeated-clip.cjs",
  "language|dist|node tests/browser/card-insertion-settings.cjs",
  "language|dist|node tests/browser/playlist-folders.cjs",
  "language|dist|node tests/browser/ai-exchange.cjs",
  "language|dist|node tests/browser/ask-ai.cjs",
  "language|dist|node tests/browser/ai-media-playlist.cjs",
  "language|dist|node tests/browser/ai-media-playlist-youtube.cjs",
  "language|dist|node tests/browser/searchable-select-dialogs.cjs",
  "language|dist|node tests/browser/narrow-menus.cjs",
  "language|dist|node tests/browser/copy-other-vocabulary.cjs",
  "language|dist|node tests/browser/leave-prompt.cjs",
  "language|dist|node tests/browser/empty-playlist-help.cjs",
  "language|dist|node tests/browser/ai-hints.cjs",
  "language|dist|node tests/browser/ai-hints-review.cjs",
  "language|dist|node tests/browser/sync-center.cjs",
  "language|dist|node tests/browser/ai-word-map.cjs",
  "language|dist|node tests/browser/ai-vocabulary-update.cjs",
  "language|dist|node tests/browser/search-playlist.cjs",
  "language|dist|node tests/browser/view-switching.cjs",
  "language|dist|node tests/browser/spotify-practice.cjs",
  "language|dist|node tests/browser/notification-practice.cjs",
  "language|dist|node tests/browser/practice-log.cjs",
  "language|dist|node tests/browser/practice-overview-language.cjs",
  "language|dist|node tests/browser/practice-show-both.cjs",
  "language|dist|node tests/browser/practice-timeout.cjs",
  "language|dist|node tests/browser/practice-timer-pause.cjs",
  "language|dist|node tests/browser/practice-timer-carry.cjs",
  "language|dist|node tests/browser/study-calls.cjs",
  "language|dist|node tests/browser/practice-controls.cjs",
  "language|dist|node tests/browser/practice-manual-video.cjs",
  "language|dist|node tests/browser/practice-panels.cjs",
  "language|dist|node tests/browser/practice-player-button.cjs",
  "language|dist|node tests/browser/subtitle-edit-playlist-items.cjs",
  "language|dist|node tests/browser/practice-swipe.cjs",
  "language|dist|node tests/browser/practice-speed-per-card.cjs",
  "language|dist|node tests/browser/random-builder-words.cjs",
  "language|dist|node tests/browser/study-controls.cjs",
  "language|dist|node tests/browser/study-chrome.cjs",
  "language|dist|node tests/browser/local-file-picker.cjs",
  "language|dist|node tests/browser/local-speakover.cjs",
  "language|dist|node tests/browser/web-speakover.cjs",
  "language|dist|node tests/browser/local-media-subtitles.cjs",
  "language|dist|node tests/browser/youtube-media-subtitles.cjs",
  "language|dist|node tests/browser/youtube-return.cjs",
  "language|dist|node tests/browser/unavailable-videos.cjs",
  "language|dist|node tests/browser/player-seek.cjs",
  "language|dist|(cd dist && node ../tests/browser/dialog-scrolling.mjs)",
]

test('a music file the language page imports runs music and language', () => {
  assert.deepEqual(groups('public/music-render.js'), ['music', 'language'])
})

test('a play file runs only play', () => {
  assert.deepEqual(groups('public/play.js'), ['play'])
})

test('a language file runs only language', () => {
  assert.deepEqual(groups('public/language/language.js'), ['language'])
})

test('a music file only the music page uses runs only music', () => {
  assert.deepEqual(groups('public/music.html'), ['music'])
})

test('core and unknown files run everything', () => {
  for (const file of ['package.json', 'scripts/deploy-site.cjs', 'public/data-structures.js', 'src/main.js',
    'public/unknown-file.xyz', 'public/page-scripts/snippet.js', 'ci/test-groups.json']) {
    assert.deepEqual(groups(file), all, file)
  }
  assert.deepEqual(select(appFiles(['.github/workflows/deploy-site.yml']), config, root).groups, all)
})

test('files outside the app are ignored', () => {
  assert.deepEqual(appFiles(['README.md', 'frontend/vue3/cupitor-frontend/public/play.js']), ['public/play.js'])
})

test('the language page\'s imports outside public/language/ run the language tests', () => {
  const graph = buildGraph(config, root)
  const sources = fs.readdirSync(path.join(root, 'public/language'), { recursive: true }).filter(f => /\.m?js$/.test(f))
  const outside = sources.flatMap(f => [...fs.readFileSync(path.join(root, 'public/language', f), 'utf8')
    .matchAll(/from\s+['"](\.\.\/[^'"]+)['"]/g)].map(m => path.posix.join('public/language', path.posix.dirname(f), m[1])))
    .filter(f => f.startsWith('public/') && !f.startsWith('public/language/'))
  assert.ok(outside.length)
  for (const file of outside) {
    const modules = classify(file, config, graph)
    assert.ok(modules.has('language') || modules.has('core'), file)
  }
})

test('no changed files selects only the core tests', () => {
  const result = select([], config, root)
  assert.deepEqual(result.groups, [])
  assert.deepEqual(result.unit.map(u => u.id), ['core'])
  assert.deepEqual([result.source, result.built, result.language], [[], [], false])
})

test('--all selects every module and every test list', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, 'ci-select.cjs'), '--all'],
    { env: { ...process.env, GITHUB_OUTPUT: '' }, encoding: 'utf8' })
  const expected = selectAll(config)
  assert.equal(out, Object.entries(expected).map(([k, v]) => `${k}=${JSON.stringify(v)}\n`).join(''))
  assert.deepEqual(expected.groups, all)
  assert.deepEqual(expected.unit.map(u => u.id), config.unit.map(u => u.id))
  assert.deepEqual([...expected.source, ...expected.built].map(s => s.id).sort(), config.browser.map(s => s.id).sort())
})

test('the config names real files, known groups and unique ids', () => {
  const commands = [...config.unit.flatMap(u => u.run), ...config.browser.flatMap(s => s.tests)]
  for (const command of commands) {
    for (const file of command.match(/(?:public|tests|scripts|tools)\/[^\s)]+/g) || []) {
      if (/[*]/.test(file)) {
        const pattern = new RegExp('^' + path.basename(file).replace(/\\?\.\*|\*/g, '.*') + '$')
        assert.ok(fs.readdirSync(path.join(root, path.dirname(file))).some(f => pattern.test(f)), command)
      } else assert.ok(fs.existsSync(path.join(root, file)), command)
    }
  }
  for (const list of [config.unit, config.browser]) {
    for (const entry of list) assert.ok([...all, 'core'].includes(entry.group), entry.id)
    assert.equal(new Set(list.map(e => e.id)).size, list.length)
  }
})

test('the config runs every command, in its group and against its site', () => {
  const configured = [...config.unit.flatMap(u => u.run.map(c => `${u.group}|unit|${c}`)),
    ...config.browser.flatMap(s => s.tests.map(c => `${s.group}|${s.assets}|${c}`))]
  assert.deepEqual([...new Set(configured)].sort(), [...COMMANDS].sort())
})

test('publishing waits for every other job', () => {
  const workflow = fs.readFileSync(path.join(root, '../../../.github/workflows/deploy-site.yml'), 'utf8')
  const { jobs } = require('js-yaml').load(workflow)
  assert.deepEqual([...jobs.publish.needs].sort(), Object.keys(jobs).filter(j => j !== 'publish').sort())
  assert.match(jobs.publish.if, /!failure\(\)/, 'a failed job blocks publishing')
  assert.match(jobs.publish.if, /!contains\(needs\.\*\.result, 'cancelled'\)/, 'a cancelled job blocks publishing')
})

// A test that loads a page depends on that page's module.
test('each browser test runs when the page it loads changes', () => {
  for (const module of ['music', 'language']) {
    const listed = config.browser.filter(s => s.group === module).flatMap(s => s.tests)
    for (const shard of config.browser) {
      for (const command of shard.tests) {
        const file = command.match(/tests\/browser\/[\w.-]+/)?.[0]
        if (!file) continue
        const source = fs.readFileSync(path.join(root, file), 'utf8')
        const loads = module === 'music' ? /goto\([^\n]*\/music\.html|serveMusicApp\(/ : /goto\([^\n]*\/language\.html|openMusic(Page|ClipPractice)\(/
        // The shared harness files define these helpers as well as running tests.
        if (/\/(music-page|language-dialogs)\.cjs$/.test(file) || !loads.test(source)) continue
        const same = c => c.includes(file)
        assert.ok(listed.some(same), `${file} loads the ${module} page`)
      }
    }
  }
})
