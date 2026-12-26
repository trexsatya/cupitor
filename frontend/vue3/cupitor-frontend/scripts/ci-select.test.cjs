const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { loadConfig, buildGraph, classify, select, appFiles } = require('./ci-select.cjs')

const root = path.resolve(__dirname, '..')
const config = loadConfig(root)
const all = ['music', 'language', 'play']
const groups = file => select([file], config, root).groups

// Every command the tests must keep running; browser ones are marked with the site they run against.
const COMMANDS = [
  "node --check public/language/language.js",
  "node scripts/build-page-scripts.cjs --check",
  "npx jest public/music-beats.test.js public/music-render.test.js public/music-suppression.test.js public/music-chord-what-if.test.js public/music-chords.test.js public/music-reference-data.test.js public/music-piece-key.test.js public/music-local-store.test.js public/fingering-*.test.js public/fretboard-*.test.js public/music-menu.test.js public/music-drawer.test.js public/music-modal.test.js --runInBand --silent",
  "npx jest public/language public/github-utils.test.js --runInBand --silent",
  "node --test public/page-scripts/*.test.mjs",
  "node --test scripts/deploy-site.test.cjs scripts/cache-bust.test.cjs scripts/build-language-catalog.test.cjs",
  "node --test tests/whiteboard/composites.unit.test.cjs",
  "node --test public/language/data-source-loading.test.mjs",
  "node --test public/language/user-data*.test.mjs",
  "node --test public/language/subtitle-search*.test.mjs public/language/subtitle-index-store.test.mjs",
  "node --test public/language/word-map-library.test.mjs",
  "node --test public/language/spotify-*.test.mjs public/language/card-selection-search.test.mjs public/language/recordings-sync-state.test.mjs",
  "node --test public/language/word-map-search.test.mjs public/language/word-map-model.test.mjs public/language/word-maps.test.mjs public/language/word-maps-sync.test.mjs public/language/word-maps-store.test.mjs public/language/word-maps-github.test.mjs public/language/other-word-maps.test.mjs",
  "node --test public/language/study-calls.test.mjs",
  "node --test public/language/subtitle-bundles.test.mjs public/language/subtitle-pack-loading.test.mjs tools/language/subtitle-bundles.test.mjs tools/language/srt-import.test.mjs tools/language/bundle-repair.test.mjs tools/language/data-freshness.test.mjs",
  "npx jest tools/language --runInBand --silent",
  "source: node tests/browser/practice-timeout.cjs",
  "source: node tests/browser/practice-timer-pause.cjs",
  "source: node tests/browser/practice-timer-carry.cjs",
  "source: node tests/browser/startup-steps.cjs",
  "source: node tests/browser/private-repo.cjs",
  "source: node tests/browser/sync-reminder.cjs",
  "node --test tests/browser/subtitle-video-height.cjs public/page-scripts/*.browser.cjs",
  "source: node tests/browser/music-beat-counts.cjs",
  "source: node tests/browser/music-fingering.cjs",
  "source: node tests/browser/music-fingering-tab.cjs",
  "source: node tests/browser/music-layout.cjs",
  "source: node tests/browser/music-dark-tab.cjs",
  "source: node tests/browser/music-suppression.cjs",
  "source: node tests/browser/music-chord-what-if.cjs",
  "source: node tests/browser/music-piece-key.cjs",
  "source: node tests/browser/music-note-names.cjs",
  "source: node tests/browser/music-chord-line-click.cjs",
  "source: node tests/browser/music-phone-score.cjs",
  "source: node tests/browser/music-phone-sources.cjs",
  "source: node tests/browser/music-phone-picker.cjs",
  "source: node tests/browser/music-songs.cjs",
  "source: node tests/browser/music-no-starring.cjs",
  "source: node tests/browser/music-clip-score.cjs",
  "source: node tests/browser/music-song-notation.cjs",
  "source: node tests/browser/music-practice-split.cjs",
  "source: node tests/browser/music-hidden-controls.cjs",
  "source: node tests/browser/music-play-along.cjs",
  "source: node tests/browser/music-add-song.cjs",
  "source: node tests/browser/music-player-lines.cjs",
  "source: node tests/browser/music-practice-layout.cjs",
  "source: node tests/browser/music-player-chords.cjs",
  "source: node tests/browser/music-notation-clicks.cjs",
  "source: node tests/browser/music-help-guide.cjs",
  "source: node tests/browser/music-play-delays.cjs",
  "source: node tests/browser/music-dependent-controls.cjs",
  "source: node tests/browser/music-theme.cjs",
  "source: node tests/browser/music-practice-overview.cjs",
  "source: node tests/browser/user-data-storage.cjs",
  "source: node tests/browser/subtitle-worker.cjs",
  "source: node tests/browser/subtitle-busy-host.cjs",
  "source: node tests/browser/subtitle-memory.cjs",
  "source: node tests/browser/subtitle-index.cjs",
  "source: node tests/browser/subtitle-scaling.cjs",
  "source: node tests/browser/subtitle-completeness.cjs",
  "source: node tests/browser/subtitle-bundles.cjs",
  "source: node tests/browser/subtitle-pack-loading.cjs",
  "source: node tests/browser/caption-capture-merge.cjs",
  "source: node tests/browser/page-find.cjs",
  "source: node tests/browser/card-tts.cjs",
  "source: node tests/browser/rich-card-scroll.cjs",
  "source: node tests/browser/practice-rich-card-controls.cjs",
  "source: node tests/browser/study-page-scroll.cjs",
  "source: node tests/browser/spotify-practice.cjs",
  "source: node tests/browser/notification-practice.cjs",
  "source: node tests/browser/practice-log.cjs",
  "source: node tests/browser/practice-overview-language.cjs",
  "source: node tests/browser/practice-show-both.cjs",
  "source: node tests/browser/study-calls.cjs",
  "source: node tests/browser/language-dialogs.cjs",
  "source: node tests/browser/local-file-picker.cjs",
  "source: node tests/browser/local-speakover.cjs",
  "source: node tests/browser/web-speakover.cjs",
  "source: node tests/browser/local-media-subtitles.cjs",
  "source: node tests/browser/youtube-media-subtitles.cjs",
  "source: node tests/browser/youtube-return.cjs",
  "source: node tests/browser/search-result-counts.cjs",
  "source: node tests/browser/search-sources.cjs",
  "source: node tests/browser/dictionary-lookup.cjs",
  "source: node tests/browser/word-map-search.cjs",
  "source: node tests/browser/search-playlist.cjs",
  "source: node tests/browser/card-playback.cjs",
  "source: node tests/browser/manual-card-duplicate-edit.cjs",
  "source: node tests/browser/practice-repeated-clip.cjs",
  "source: node tests/browser/card-insertion-settings.cjs",
  "source: node tests/browser/playlist-folders.cjs",
  "source: node tests/browser/ai-exchange.cjs",
  "source: node tests/browser/ask-ai.cjs",
  "source: node tests/browser/ai-media-playlist.cjs",
  "source: node tests/browser/ai-media-playlist-youtube.cjs",
  "source: node tests/browser/searchable-select-dialogs.cjs",
  "source: node tests/browser/narrow-menus.cjs",
  "source: node tests/browser/copy-other-vocabulary.cjs",
  "source: node tests/browser/leave-prompt.cjs",
  "source: node tests/browser/empty-playlist-help.cjs",
  "source: node tests/browser/ai-hints.cjs",
  "source: node tests/browser/ai-hints-review.cjs",
  "source: node tests/browser/ai-refine-subtitles.cjs",
  "source: node tests/browser/sync-center.cjs",
  "source: node tests/browser/ai-word-map.cjs",
  "source: node tests/browser/ai-vocabulary-update.cjs",
  "source: node tests/browser/full-srt-dialog.cjs",
  "source: node tests/browser/results-scrolling.cjs",
  "source: node tests/browser/compound-vocabulary-groups.cjs",
  "source: node tests/browser/local-vocabulary-service.cjs",
  "source: node tests/browser/regex-search.cjs",
  "source: node tests/browser/practice-manual-video.cjs",
  "source: node tests/browser/practice-panels.cjs",
  "source: node tests/browser/practice-player-button.cjs",
  "source: node tests/browser/subtitle-edit-playlist-items.cjs",
  "source: node tests/browser/app-file-save.cjs",
  "source: node tests/browser/other-word-maps.cjs",
  "source: node tests/browser/owner-sharing.cjs",
  "source: node tests/browser/practice-swipe.cjs",
  "source: node tests/browser/context-buttons.cjs",
  "source: node tests/browser/playlist-dialog-height.cjs",
  "source: node tests/browser/rich-card-colors.cjs",
  "source: node tests/browser/rich-card-paragraph.cjs",
  "source: node tests/browser/recorded-searches-scroll.cjs --huge",
  "source: node tests/browser/recorded-playlist-pages.cjs",
  "source: node tests/browser/recorded-scroll-momentum.cjs",
  "source: (cd public && node ../tests/browser/dialog-scrolling.mjs)",
  "dist: node tests/browser/music-suppression.cjs",
  "dist: node tests/browser/music-chord-what-if.cjs",
  "dist: node tests/browser/music-piece-key.cjs",
  "dist: node tests/browser/music-note-names.cjs",
  "dist: node tests/browser/music-chord-line-click.cjs",
  "dist: node tests/browser/music-phone-score.cjs",
  "dist: node tests/browser/music-phone-sources.cjs",
  "dist: node tests/browser/music-phone-picker.cjs",
  "dist: node tests/browser/music-songs.cjs",
  "dist: node tests/browser/music-no-starring.cjs",
  "dist: node tests/browser/music-clip-score.cjs",
  "dist: node tests/browser/music-song-notation.cjs",
  "dist: node tests/browser/music-practice-split.cjs",
  "dist: node tests/browser/music-hidden-controls.cjs",
  "dist: node tests/browser/music-play-along.cjs",
  "dist: node tests/browser/music-add-song.cjs",
  "dist: node tests/browser/music-player-lines.cjs",
  "dist: node tests/browser/music-practice-layout.cjs",
  "dist: node tests/browser/music-practice-overview.cjs",
  "dist: node tests/browser/music-player-chords.cjs",
  "dist: node tests/browser/music-notation-clicks.cjs",
  "dist: node tests/browser/language-routing.cjs",
  "dist: node tests/browser/search-sources.cjs",
  "dist: node tests/browser/user-data-storage.cjs",
  "dist: node tests/browser/subtitle-worker.cjs",
  "dist: node tests/browser/subtitle-busy-host.cjs",
  "dist: node tests/browser/subtitle-memory.cjs",
  "dist: node tests/browser/subtitle-index.cjs",
  "dist: node tests/browser/subtitle-scaling.cjs",
  "dist: node tests/browser/compound-vocabulary-groups.cjs",
  "dist: node tests/browser/regex-search.cjs",
  "dist: node tests/browser/caption-capture-merge.cjs",
  "dist: node tests/browser/dictionary-lookup.cjs",
  "dist: node tests/browser/word-map-search.cjs",
  "dist: node tests/browser/results-scrolling.cjs",
  "dist: node tests/browser/full-srt-dialog.cjs",
  "dist: node tests/browser/subtitle-bundles.cjs",
  "dist: node tests/browser/subtitle-pack-loading.cjs",
  "dist: node tests/browser/recorded-searches-scroll.cjs --huge",
  "dist: node tests/browser/recorded-playlist-pages.cjs",
  "dist: node tests/browser/recorded-scroll-momentum.cjs",
  "dist: node tests/browser/player-replay.cjs",
  "dist: node tests/browser/card-playback.cjs",
  "dist: node tests/browser/manual-card-duplicate-edit.cjs",
  "dist: node tests/browser/practice-repeated-clip.cjs",
  "dist: node tests/browser/card-insertion-settings.cjs",
  "dist: node tests/browser/playlist-folders.cjs",
  "dist: node tests/browser/ai-exchange.cjs",
  "dist: node tests/browser/ask-ai.cjs",
  "dist: node tests/browser/ai-media-playlist.cjs",
  "dist: node tests/browser/ai-media-playlist-youtube.cjs",
  "dist: node tests/browser/searchable-select-dialogs.cjs",
  "dist: node tests/browser/narrow-menus.cjs",
  "dist: node tests/browser/copy-other-vocabulary.cjs",
  "dist: node tests/browser/leave-prompt.cjs",
  "dist: node tests/browser/empty-playlist-help.cjs",
  "dist: node tests/browser/ai-hints.cjs",
  "dist: node tests/browser/ai-hints-review.cjs",
  "dist: node tests/browser/sync-center.cjs",
  "dist: node tests/browser/ai-word-map.cjs",
  "dist: node tests/browser/ai-vocabulary-update.cjs",
  "dist: node tests/browser/search-playlist.cjs",
  "dist: node tests/browser/view-switching.cjs",
  "dist: node tests/browser/spotify-practice.cjs",
  "dist: node tests/browser/notification-practice.cjs",
  "dist: node tests/browser/practice-log.cjs",
  "dist: node tests/browser/practice-overview-language.cjs",
  "dist: node tests/browser/practice-show-both.cjs",
  "dist: node tests/browser/practice-timeout.cjs",
  "dist: node tests/browser/practice-timer-pause.cjs",
  "dist: node tests/browser/practice-timer-carry.cjs",
  "dist: node tests/browser/study-calls.cjs",
  "dist: node tests/browser/practice-controls.cjs",
  "dist: node tests/browser/practice-manual-video.cjs",
  "dist: node tests/browser/practice-panels.cjs",
  "dist: node tests/browser/practice-player-button.cjs",
  "dist: node tests/browser/subtitle-edit-playlist-items.cjs",
  "dist: node tests/browser/practice-swipe.cjs",
  "dist: node tests/browser/study-controls.cjs",
  "dist: node tests/browser/study-chrome.cjs",
  "dist: node tests/browser/local-file-picker.cjs",
  "dist: node tests/browser/local-speakover.cjs",
  "dist: node tests/browser/web-speakover.cjs",
  "dist: node tests/browser/local-media-subtitles.cjs",
  "dist: node tests/browser/youtube-media-subtitles.cjs",
  "dist: node tests/browser/youtube-return.cjs",
  "dist: node tests/browser/unavailable-videos.cjs",
  "dist: node tests/browser/player-seek.cjs",
  "dist: (cd dist && node ../tests/browser/dialog-scrolling.mjs)",
  // Added with the selection.
  "node --test scripts/ci-select.test.cjs",
  "npx jest public/play-*.test.js --runInBand --silent",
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

test('--all selects what a core change selects', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, 'ci-select.cjs'), '--all'],
    { env: { ...process.env, GITHUB_OUTPUT: '' }, encoding: 'utf8' })
  const expected = select(['package.json'], config, root)
  assert.equal(out, Object.entries(expected).map(([k, v]) => `${k}=${JSON.stringify(v)}\n`).join(''))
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

test('the config runs every command', () => {
  const configured = [...config.unit.flatMap(u => u.run),
    ...config.browser.flatMap(s => s.tests.map(c => `${s.assets === 'dist' ? 'dist' : 'source'}: ${c}`))]
  assert.deepEqual([...new Set(configured)].sort(), [...COMMANDS].sort())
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
