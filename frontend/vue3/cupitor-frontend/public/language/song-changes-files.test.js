// A song's waiting changes are written by the host in ONE commit: the chord
// file, the score file and (for a new song) its index entry, each checked
// against the text the changes were made on. GitHub is never called: the
// commit is a mock that hands every getContent the file as it is.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
const begin = source.indexOf('// Music: song changes')
if (begin < 0) throw new Error('Missing code: // Music: song changes')
const slice = source.slice(begin, source.indexOf('// Music: tap along to write', begin))

const DIR = 'db/language/music/srts/'
const CHORDS = '1\n00:00:01,000 --> 00:00:03,000\nAm\n\n2\n00:00:03,000 --> 00:00:05,000\nF\n'
const SCORE = { source: { kind: 'file' }, xml: '<score-partwise/>', timing: { anchor: 3, bpm: 80, marks: [] } }

async function fixture({ srts = [{ link: 'vid', name: 'Song', source: 'youtube', src: 'self' }], files = {}, readOnly = false, self = true,
  rawStatus = 200, rawBody = '', apiError = null, indexEntry = null, commitResult = null, storage = null } = {}) {
  const { songScoreFromText, songScoreToText } = await import('./song-score.js')
  const { chordLinesOf, chordSrtText, appendChordBlocks, lastLineEnd } = await import('./chord-track.js')
  const { createSongChangesStore, SONG_CHANGED } = await import('./song-changes.js')
  const { findLocalSongByLink } = await import('./local-song.js')
  const commits = [], urls = [], apiReads = [], shown = [], cacheWrites = []
  const commitMultipleFiles = jest.fn(async ({ files: specs, commitMessage }) => {
    const texts = []
    for (const f of specs) {
      const now = f.path in files ? files[f.path] : null
      if (f.delete) { if (f.check) await f.check(now); texts.push(undefined) } else texts.push(await f.getContent(now))
    }
    commits.push({ message: commitMessage, files: specs.map((f, i) => ({ path: f.path, text: texts[i] })) })
    if (commitResult) return commitResult
    let any = false
    specs.forEach((f, i) => { if (f.delete && f.path in files) { delete files[f.path]; any = true } else if (texts[i] != null && texts[i] !== files[f.path]) { files[f.path] = texts[i]; any = true } })
    return any ? { committed: true } : { committed: false, reason: 'no-changes' }
  })
  const context = {
    window: { srts, allSubtitles: {}, GitHubUtils: { commitMultipleFiles }, mediaBeingPlayed: null },
    createSongChangesStore, SONG_CHANGED, songScoreFromText, songScoreToText, chordLinesOf, chordSrtText, appendChordBlocks, lastLineEnd,
    fetch: jest.fn(async url => { urls.push(url); return { status: rawStatus, ok: rawStatus < 400, text: async () => rawBody } }),
    _selfGetFile: jest.fn(async p => { apiReads.push(p); if (apiError) throw apiError; if (!(p in files)) throw new Error('GitHub API error 404: Not Found'); return { content: files[p] } }),
    _dsHasSelf: () => self,
    _dsReadUrl: (who, dir) => `https://raw.test/${who}/${dir}`, _dsLangFromLocation: () => 'music', _nfc: s => s,
    _tap: null, _endTapModeForReplacedChords: jest.fn(), _requireSelf: () => self, _isReadOnlyLink: () => readOnly, SETUP_REPO_MSG: 'Set up your repo to save changes.',
    _dsCaptureSourceContext: () => ({ assertCurrent() {} }), _dsWriteTarget: () => ({ owner: 'o', repo: 'r', branch: 'b' }),
    _langRepoDir: () => 'db/language/music', encodeURIComponent,
    localStorage: storage || { getItem: () => null, setItem() {}, removeItem() {} },
    _isLocalSongHere: l => String(l).startsWith('local:'),
    _indexEntryFor: (list, link) => String(link).startsWith('local:') ? findLocalSongByLink(list, link) : (list || []).find(it => it && it.link === link) || null,
    fetchSrtIndexEntry: jest.fn(async () => indexEntry),
    _sourceOwner: () => 'me',
    parseRemoteList: text => (text ? JSON.parse(text) : []),
    _newSongs: new Map([['vid2', { videoId: 'vid2', videoTitle: 'T', channel: 'C' }]]),
    songFromOembed: id => ({ videoId: id, videoTitle: id, channel: id }),
    songFromLocalLink: link => ({ videoId: link, videoTitle: link.slice(6), channel: '' }),
    chordCaptureDetail: async song => ({ baseName: `Name of ${song.videoId}`, videoUrl: 'https://youtu.be/x', videoId: song.videoId }),
    buildCapturedSubtitleBaseName: d => d.videoId, inferSubtitleSource: d => (String(d.videoId).startsWith('local:') ? 'local' : 'youtube'),
    _markPushedLink: link => { const e = context.window.srts.find(s => s.link === link); if (e) e.pushed = true },
    _restoreSubtitleDocument: async link => context.window.allSubtitles[link],
    _applySubtitleSnapshot: (link, snap) => { context.window.allSubtitles[link] = { ...snap, _remoteComplete: true, _partial: false }; shown.push(link) },
    _cacheWriteSubtitleFromMemory: async link => { cacheWrites.push(link) },
    loadSubtitlesForLink: jest.fn(), storeSubtitles: jest.fn(), renderSubtitles: jest.fn(), _refreshMediaSubtitleLanguage: jest.fn(async () => {}), _showSongNotationPanel: () => {},
    _songLink: () => (context.window.mediaBeingPlayed ? context.window.mediaBeingPlayed.link : null), _songNotationHere: () => true,
    $: new Proxy(function () {}, { get: () => () => context.$, apply: () => context.$ }),
    console: { warn: jest.fn(), log() {} },
    _chordLinesFor: 'x', _practiceChordVideo: 'x',
  }
  vm.createContext(context)
  vm.runInContext(slice, context)
  return { context, commits, urls, apiReads, files, cacheWrites, shown, commitMultipleFiles, songScoreToText }
}
const own = (name = 'Song') => ({ chords: DIR + name + '.music.srt', score: DIR + name + '.notation.json', index: DIR + 'index.json' })

test("given the user's own song, when its files are read, then the API gives both texts, not the CDN", async () => {
  const { songScoreToText } = await import('./song-score.js')
  const h = await fixture({ files: { [own().chords]: CHORDS, [own().score]: songScoreToText(SCORE) } })
  expect(await h.context._readSongFiles('vid')).toEqual({ chords: CHORDS, score: songScoreToText(SCORE) })
  expect(h.apiReads).toEqual([own().chords, own().score]); expect(h.urls).toEqual([])
})
test("given another user's song, then the raw files are read; no index entry is no text", async () => {
  const other = await fixture({ srts: [{ link: 'vid', name: 'Song', src: 'other', readOnly: true }], rawBody: 'body' })
  expect(await other.context._readSongFiles('vid')).toEqual({ chords: 'body', score: 'body' })
  expect(other.urls).toEqual(['https://raw.test/other/srts/Song.music.srt', 'https://raw.test/other/srts/Song.notation.json'])
  const known = await fixture({ srts: [], indexEntry: { link: 'vid', name: 'Remote Song', source: 'youtube' }, files: { [DIR + 'Remote Song.music.srt']: CHORDS } })
  expect(await known.context._readSongFiles('vid')).toEqual({ chords: CHORDS, score: null })
  expect(known.context.window.srts.map(s => s.link)).toEqual(['vid'])
  expect(await (await fixture()).context._readSongFiles('vid')).toEqual({ chords: null, score: null })
  expect(await (await fixture({ srts: [] })).context._readSongFiles('vid')).toEqual({ chords: null, score: null })
  await expect((await fixture({ apiError: new Error('GitHub API error 500') })).context._readSongFiles('vid')).rejects.toThrow("Couldn't load this song. Try again.")
})
test('given both files are the base, when changes are saved, then one commit writes the renumbered chord file and the score', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  const base = { chords: CHORDS, score: null }
  const messy = '7\n00:00:01,000 --> 00:00:03,000\nAm\n\n9\n00:00:03,000 --> 00:00:06,000\nG\n'
  const r = await h.context._writeSongChanges('vid', { chords: messy, score: SCORE }, base)
  expect(h.commits).toHaveLength(1)
  expect(h.commits[0].files.map(f => f.path)).toEqual([own().chords, own().score])
  expect(h.commits[0].message).toBe('music: save changes — Song')
  expect(h.commits[0].files[0].text.startsWith('1\n00:00:01,000')).toBe(true)
  expect(h.commits[0].files[0].text).toContain('\n2\n00:00:03,000 --> 00:00:06,000\nG\n')
  expect(r.status).toBe('saved')
  expect(r.text).toEqual({ chords: h.files[own().chords], score: h.songScoreToText(SCORE) })
  expect(h.context.window.allSubtitles.vid.sv).toBe(h.files[own().chords])
  expect(h.cacheWrites).toEqual(['vid'])
})
test('given a score change only, then the chord file is checked but not written', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  const r = await h.context._writeSongChanges('vid', { score: SCORE }, { chords: CHORDS, score: null })
  expect(h.commits[0].files.map(f => f.text)).toEqual([null, h.songScoreToText(SCORE)])
  expect(r.text.chords).toBe(CHORDS)
})
test('given the base has CRLF line ends, then the chord file is written with them', async () => {
  const crlf = CHORDS.replace(/\n/g, '\r\n')
  const h = await fixture({ files: { [own().chords]: crlf } })
  await h.context._writeSongChanges('vid', { chords: CHORDS }, { chords: crlf, score: null })
  expect(h.commits[0].files[0].text).toBe(crlf)
})
test('given the chord file changed since the base, then nothing is written and it is a conflict', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS + 'more' } })
  expect(await h.context._writeSongChanges('vid', { chords: CHORDS, score: SCORE }, { chords: CHORDS, score: null })).toEqual({ status: 'conflict' })
  expect(h.files[own().chords]).toBe(CHORDS + 'more'); expect(h.files[own().score]).toBeUndefined()
})
test('given the score file changed since the base, then nothing is written and it is a conflict', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS, [own().score]: 'newer' } })
  expect(await h.context._writeSongChanges('vid', { chords: CHORDS, score: SCORE }, { chords: CHORDS, score: 'older' })).toEqual({ status: 'conflict' })
  expect(h.files[own().chords]).toBe(CHORDS); expect(h.files[own().score]).toBe('newer')
})
test('given the score was removed, then its file is deleted and the saved text has no score', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS, [own().score]: 'old' } })
  const r = await h.context._writeSongChanges('vid', { score: null }, { chords: CHORDS, score: 'old' })
  expect(r).toEqual({ status: 'saved', text: { chords: CHORDS, score: null } })
  expect(own().score in h.files).toBe(false); expect(h.files[own().chords]).toBe(CHORDS)
})
test('given the score was removed here but changed on another device, then it is a conflict and stays', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS, [own().score]: 'newer' } })
  expect(await h.context._writeSongChanges('vid', { score: null }, { chords: CHORDS, score: 'older' })).toEqual({ status: 'conflict' })
  expect(h.files[own().score]).toBe('newer')
})
test('given a new local song, then its chord file, score and index entry go in one commit', async () => {
  const h = await fixture({ srts: [], files: {} })
  const r = await h.context._writeSongChanges('local:Intro.wav', { score: SCORE, entry: { name: 'Intro', source: 'local' } }, { chords: null, score: null })
  expect(h.commits).toHaveLength(1)
  expect(h.commits[0].files.map(f => f.path)).toEqual([DIR + 'Intro.music.srt', DIR + 'Intro.notation.json', DIR + 'index.json'])
  expect(h.commits[0].files[0].text).toBe('')
  expect(JSON.parse(h.commits[0].files[2].text)).toEqual([{ link: 'local:Intro.wav', name: 'Intro', source: 'local' }])
  expect(r.text.chords).toBe('')
  expect(h.context.window.srts.map(s => s.link)).toEqual(['local:Intro.wav'])
  expect(h.context.window.srts[0].src).toBe('self')
})
test("given a new YouTube song whose entry another device made, then that entry's name is used and index.json is not written", async () => {
  const h = await fixture({ srts: [], indexEntry: { link: 'vid', name: 'Remote Song', source: 'youtube' } })
  await h.context._writeSongChanges('vid', { chords: CHORDS, entry: { name: 'Mine', source: 'youtube' } }, { chords: null, score: null })
  expect(h.commits[0].files.map(f => f.path)).toEqual([DIR + 'Remote Song.music.srt', DIR + 'Remote Song.notation.json'])
  expect(h.context.window.srts.map(s => s.link)).toEqual(['vid'])
})
test('given a new YouTube song, then the new entry is used, the song is no longer new and is marked pushed', async () => {
  const h = await fixture({ srts: [] })
  h.context._newSongs.set('vid2', {})
  await h.context._writeSongChanges('vid2', { chords: CHORDS, entry: { name: 'Mine', source: 'youtube' } }, { chords: null, score: null })
  expect(h.commits[0].files.map(f => f.path)).toEqual([DIR + 'Mine.music.srt', DIR + 'Mine.notation.json', DIR + 'index.json'])
  expect(h.context._newSongs.has('vid2')).toBe(false)
  expect(h.context.window.srts[0].pushed).toBe(true)
})
test("given signed out or another user's song, then nothing is written", async () => {
  const out = await fixture({ self: false })
  await expect(out.context._writeSongChanges('vid', { chords: CHORDS }, { chords: null, score: null })).rejects.toThrow('Sign in and set up your repo first.')
  const ro = await fixture({ readOnly: true })
  await expect(ro.context._writeSongChanges('vid', { chords: CHORDS }, { chords: null, score: null })).rejects.toThrow("This song is from the other user's library and is read-only.")
  const none = await fixture({ srts: [] })
  await expect(none.context._writeSongChanges('vid', { chords: CHORDS }, { chords: null, score: null })).rejects.toThrow('Save a chord first.')
  expect(out.commits.length + ro.commits.length + none.commits.length).toBe(0)
})
test('given GitHub makes no commit because nothing changed, then it is a success; any other no-commit is a failure', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS }, commitResult: { committed: false, reason: 'no-changes' } })
  expect((await h.context._writeSongChanges('vid', { chords: CHORDS }, { chords: CHORDS, score: null })).status).toBe('saved')
  const bad = await fixture({ files: { [own().chords]: CHORDS }, commitResult: { committed: false, reason: 'other' } })
  await expect(bad.context._writeSongChanges('vid', { chords: CHORDS }, { chords: CHORDS, score: null })).rejects.toThrow('Nothing was changed on GitHub.')
})
test('given tap mode is on for the song, then chord lines are refused', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  h.context._tap = { link: 'vid' }
  await expect(h.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])).rejects.toThrow('Finish or cancel tap mode first.')
  expect(h.context.window._songChanges.count('vid')).toBe(0)
})
test("given chord lines added, then they go after the shown track's end and lines before it are refused", async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  await expect(h.context._addChordLines('vid', [{ start: 2, end: 4, text: 'G' }])).rejects.toThrow(/already runs until/)
  expect(h.context.window._songChanges.count('vid')).toBe(0)
  expect(await h.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])).toBe(1)
  expect(h.context.window._songChanges.count('vid')).toBe(1)
  expect(h.context.window._songChanges.shown('vid').chords.endsWith('\n3\n00:00:05,000 --> 00:00:07,000\nG\n')).toBe(true)
  expect(h.context.window.allSubtitles.vid.sv).toBe(h.context.window._songChanges.shown('vid').chords)
  expect(h.commitMultipleFiles).not.toHaveBeenCalled()
  expect(h.cacheWrites).toEqual([])
})
test('given signed out or the other library, then chord lines cannot be added', async () => {
  const out = await fixture({ self: false })
  await expect(out.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])).rejects.toThrow('Set up your repo to save changes.')
  const ro = await fixture({ readOnly: true })
  await expect(ro.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])).rejects.toThrow("This song is from the other user's library and is read-only.")
})
test("given a song's changes are dropped, then the store forgets them", async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  await h.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])
  h.context._dropPendingSongChanges('vid')
  expect(h.context.window._songChanges.count('vid')).toBe(0)
  expect(h.context._endTapModeForReplacedChords).toHaveBeenCalledWith('vid', 'the song was deleted')
})
test('given another user or language, then the device copy is kept under a different key', async () => {
  const kept = {}
  const h = await fixture({ storage: { getItem: k => kept[k] || null, setItem: (k, v) => { kept[k] = v }, removeItem: k => { delete kept[k] } }, files: { [own().chords]: CHORDS } })
  await h.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])
  expect(Object.keys(kept)).toEqual(['cupitor:songChanges:o/r:music'])
  expect(vm.runInContext('_songChangesStorage', h.context).links()).toEqual(['vid'])
})

test('given a discard while the song is opening, then adding chords is refused with a plain message', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  let release
  const gate = new Promise(r => { release = r })
  const real = h.context._selfGetFile
  h.context._selfGetFile = jest.fn(async p => { await gate; return real(p) })
  const adding = h.context._addChordLines('vid', [{ start: 5, end: 7, text: 'G' }])
  h.context._dropPendingSongChanges('vid')
  release()
  await expect(adding).rejects.toThrow(/Open the song again/)
})
test('given an empty chord track is shown, then the shown lines are cleared and the cache is written', async () => {
  const h = await fixture({ files: { [own().chords]: CHORDS } })
  h.context.window.mediaBeingPlayed = { link: 'vid', source: 'link' }
  h.context.window.allSubtitles.vid = { sv: CHORDS }
  await vm.runInContext("_showSongChords('vid', '', { cache: true })", h.context)
  expect(h.context.window.allSubtitles.vid.sv).toBe('')
  expect(h.context.storeSubtitles).toHaveBeenCalledWith([])
  expect(h.context.loadSubtitlesForLink).not.toHaveBeenCalled()
  expect(h.cacheWrites).toEqual(['vid'])
})
test('given a panel edit while the song is still opening, then it is kept for that song once the open ends', async () => {
  const begin2 = source.indexOf('// The panel changed the score of the card on screen')
  const code = source.slice(begin2, source.indexOf('function _setSongScoreShown', begin2))
  let release
  const gate = new Promise(r => { release = r })
  const edits = []
  const context = {
    _songCanEdit: () => true, _songNewEntry: async () => null, console: { warn() {} },
    _renderSongChanges: jest.fn(), _songCard: null, $: () => ({ text() {} }),
    _songChanges: { open: jest.fn(async () => { await gate }), editScore: (l, n) => edits.push([l, n]) },
  }
  vm.createContext(context)
  vm.runInContext(code, context)
  const pending = context._songScoreEdited({ link: 'vid' }, { xml: 'x' })
  expect(edits).toEqual([])
  release()
  await pending
  expect(edits).toEqual([['vid', { xml: 'x' }]])
})
