// Music: saving chord lines adds them after the last line of the chord file
// as it is on GitHub at commit time. GitHub is never called: the commit is a mock.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')

function slice(from, to) {
  const begin = source.indexOf(from)
  const end = source.indexOf(to, begin + 1)
  if (begin < 0 || end < begin) throw new Error('Missing code: ' + from)
  return source.slice(begin, end)
}

const LOCAL = '1\n00:00:00,000 --> 00:00:05,000\nAm\n'
const REMOTE = LOCAL + '\n2\n00:00:05,000 --> 00:00:10,000\nF\n'

let songFromLocalFile, songFromLocalLink, findLocalSongByLink
async function fixture({ srts = [{ link: 'vid', name: 'Song' }], remote = REMOTE, commitResult, indexEntry = null, pushResult = { pushedIds: ['x'] }, doc } = {}) {
  const { appendChordBlocks } = await import('./chord-track.js')
  ;({ songFromLocalFile, songFromLocalLink, findLocalSongByLink } = await import('./local-song.js'))
  const commits = [], pushes = [], cacheWrites = []
  const commitMultipleFiles = jest.fn(async ({ files }) => {
    const texts = []
    for (const f of files) texts.push(await f.getContent(remote))
    commits.push({ files: files.map((f, i) => ({ path: f.path, text: texts[i] })) })
    return commitResult || { committed: true }
  })
  const context = {
    window: {
      srts, allSubtitles: { vid: doc || { sv: LOCAL, fileName: 'Song' } },
      GitHubUtils: { commitMultipleFiles }, mediaBeingPlayed: null,
    },
    _newSongs: new Map([['vid', { videoId: 'vid', videoTitle: 'T', channel: 'C' }]]),
    _requireSelf: () => true,
    _isReadOnlyLink: link => !!srts.find(s => s.link === link && s.readOnly),
    fetchSrtIndexEntry: jest.fn(async () => indexEntry),
    _sourceOwner: () => 'me',
    songFromOembed: id => ({ videoId: id, videoTitle: id, channel: id }),
    chordCaptureDetail: (song, lines) => ({ videoId: song.videoId, sourceLang: 'music', lines }),
    uuid: () => 'id',
    isLocalSongLink: l => String(l).startsWith('local:'), _isLocalSongHere: l => String(l).startsWith('local:'),
    songFromLocalFile, songFromLocalLink,
    _indexEntryFor: (list, link) => String(link).startsWith('local:') ? findLocalSongByLink(list, link) : (list || []).find(it => it && it.link === link) || null,
    pushCapturedSubtitlesBatched: jest.fn(async items => { pushes.push(items); return pushResult }),
    _dsCaptureSourceContext: () => ({ assertCurrent() {} }),
    _nfc: s => s,
    _langRepoDir: () => 'db/language/music',
    _dsWriteTarget: () => ({ owner: 'o', repo: 'r', branch: 'b' }),
    appendChordBlocks,
    _restoreSubtitleDocument: async link => context.window.allSubtitles[link],
    _applySubtitleSnapshot: (link, snap) => { context.window.allSubtitles[link] = { ...snap, _remoteComplete: true, _partial: false } },
    _cacheWriteSubtitleFromMemory: async link => { cacheWrites.push(link) },
    loadSubtitlesForLink: () => {},
    _refreshMediaSubtitleLanguage: jest.fn(async () => {}),
    _showSongNotationPanel: () => {}, createSongScoreStore: () => ({}), songScoreFromText: () => null, songScoreToText: () => '',
    console: { warn: jest.fn() },
    _chordLinesFor: 'x', _practiceChordVideo: 'x',
  }
  vm.createContext(context)
  vm.runInContext(slice('// Music: save chord lines', '// Music: tap along to write'), context)
  return { context, commits, pushes, cacheWrites, commitMultipleFiles }
}

describe('Saving chord lines to an existing song', () => {
  test('given a stale local copy and a longer remote file, when lines are saved, then they go after the remote last line and no remote line changes', async () => {
    const h = await fixture()
    // The local copy ends at 0:05; the remote already runs to 0:10.
    await expect(h.context._saveChordLines('vid', [{ index: 2, start: 5, end: 7, text: 'G' }])).rejects.toThrow(/0:10/)
    expect(h.context.window.allSubtitles.vid.sv).toBe(LOCAL)
    const ok = await h.context._saveChordLines('vid', [{ index: 2, start: 10, end: 12, text: 'G' }])
    expect(ok).toBe(true)
    const text = h.commits[0].files[0].text
    expect(h.commits[0].files[0].path).toBe('db/language/music/srts/Song.music.srt')
    expect(text.startsWith(REMOTE)).toBe(true)
    expect(text.slice(REMOTE.length)).toBe('\n3\n00:00:10,000 --> 00:00:12,000\nG\n')
    expect(h.context.window.allSubtitles.vid.sv).toBe(text)
    expect(h.cacheWrites).toEqual(['vid'])
    expect(h.pushes).toEqual([])
  })

  test('given GitHub makes no commit, when lines are saved, then it reports not saved and memory is unchanged', async () => {
    const h = await fixture({ commitResult: { committed: false, reason: 'no-changes' } })
    expect(await h.context._saveChordLines('vid', [{ start: 10, end: 12, text: 'G' }])).toBe(false)
    expect(h.context.window.allSubtitles.vid.sv).toBe(LOCAL)
    expect(h.cacheWrites).toEqual([])
  })

  test('given a song from the other library, when lines are saved, then nothing is written', async () => {
    const h = await fixture({ srts: [{ link: 'vid', name: 'Song', readOnly: true }] })
    await expect(h.context._saveChordLines('vid', [{ start: 10, end: 12, text: 'G' }])).rejects.toThrow(/read-only/)
    expect(h.commitMultipleFiles).not.toHaveBeenCalled()
  })
})

describe('The YouTube view lists the chords after a save', () => {
  test('given the saved song is on screen, when lines are saved, then the caption panel reloads once', async () => {
    const h = await fixture()
    h.context.window.mediaBeingPlayed = { link: 'vid', source: 'link' }
    expect(await h.context._saveChordLines('vid', [{ index: 3, start: 10, end: 12, text: 'G' }])).toBe(true)
    expect(h.context._refreshMediaSubtitleLanguage).toHaveBeenCalledTimes(1)
  })
  test('given a new song is on screen, when its first lines are saved, then the caption panel reloads', async () => {
    const h = await fixture({ srts: [] })
    h.context.window.mediaBeingPlayed = { link: 'vid', source: 'link' }
    expect(await h.context._saveChordLines('vid', [{ start: 0, end: 2, text: 'G' }])).toBe(true)
    expect(h.context._refreshMediaSubtitleLanguage).toHaveBeenCalledTimes(1)
  })
  test('given another song is on screen or the save fails, then the caption panel is left alone', async () => {
    const other = await fixture()
    other.context.window.mediaBeingPlayed = { link: 'else', source: 'link' }
    await other.context._saveChordLines('vid', [{ index: 3, start: 10, end: 12, text: 'G' }])
    expect(other.context._refreshMediaSubtitleLanguage).not.toHaveBeenCalled()
    const failed = await fixture({ commitResult: { committed: false } })
    failed.context.window.mediaBeingPlayed = { link: 'vid', source: 'link' }
    expect(await failed.context._saveChordLines('vid', [{ start: 10, end: 12, text: 'G' }])).toBe(false)
    expect(failed.context._refreshMediaSubtitleLanguage).not.toHaveBeenCalled()
  })
  test('given the reload fails, then the save still reports success', async () => {
    const h = await fixture()
    h.context.window.mediaBeingPlayed = { link: 'vid', source: 'link' }
    h.context._refreshMediaSubtitleLanguage.mockRejectedValue(new Error('offline'))
    expect(await h.context._saveChordLines('vid', [{ index: 3, start: 10, end: 12, text: 'G' }])).toBe(true)
  })
})

describe('Saving chord lines to a song not known here', () => {
  test('given GitHub already has the song, when lines are saved, then they are appended, not pushed as new', async () => {
    const h = await fixture({ srts: [], indexEntry: { link: 'vid', name: 'Remote Song', source: 'youtube' } })
    expect(await h.context._saveChordLines('vid', [{ start: 10, end: 12, text: 'G' }])).toBe(true)
    expect(h.pushes).toEqual([])
    expect(h.commits[0].files[0].path).toBe('db/language/music/srts/Remote Song.music.srt')
    expect(h.commits[0].files[0].text.startsWith(REMOTE)).toBe(true)
    expect(h.context.window.srts.map(s => s.link)).toEqual(['vid'])
  })

  test('given a new song, when the push makes no commit, then it is not saved and the song details are kept', async () => {
    const h = await fixture({ srts: [], pushResult: { pushedIds: ['id'], committed: false, reason: 'no-changes' } })
    expect(await h.context._saveChordLines('vid', [{ start: 0, end: 2, text: 'G' }])).toBe(false)
    expect(h.context._newSongs.has('vid')).toBe(true)
    expect(h.commitMultipleFiles).not.toHaveBeenCalled()
  })

  test('given a new song, when the push commits, then it is saved', async () => {
    const h = await fixture({ srts: [] })
    expect(await h.context._saveChordLines('vid', [{ start: 0, end: 2, text: 'G' }])).toBe(true)
    expect(h.pushes[0][0].detail.lines).toEqual([{ start: 0, end: 2, text: 'G' }])
    expect(h.context._newSongs.has('vid')).toBe(false)
  })
})

describe('A local song whose stem ends in an extension', () => {
  test('given the link local:Intro.wav, when its first chords are saved, then the entry is made under that link', async () => {
    const h = await fixture({ srts: [] })
    expect(await h.context._saveChordLines('local:Intro.wav', [{ start: 0, end: 2, text: 'G' }])).toBe(true)
    expect(h.pushes[0][0].detail.videoId).toBe('local:Intro.wav')
  })
})

describe('The chord track floor reads the whole file', () => {
  function rawFixture({ doc, srts = [{ link: 'vid' }], load }) {
    const context = {
      window: { srts, allSubtitles: { vid: doc } },
      _restoreSubtitleDocument: async link => context.window.allSubtitles[link],
      getSubtitlesForLink: jest.fn(load || (async () => ({ sv: REMOTE }))),
      _tapMessage() {}, console: { warn() {} },
    }
    vm.createContext(context)
    vm.runInContext(slice("// The song's whole chord file", 'function _tapStop('), context)
    return context
  }
  test('a fully loaded file is used as it is', async () => {
    const c = rawFixture({ doc: { sv: LOCAL } })
    expect(await c._chordRawText('vid')).toBe(LOCAL)
    expect(c.getSubtitlesForLink).not.toHaveBeenCalled()
  })
  test('a partial copy is loaded in full first', async () => {
    const c = rawFixture({ doc: { sv: LOCAL, _partial: true } })
    expect(await c._chordRawText('vid')).toBe(REMOTE)
  })
  test('a known song with nothing loaded is loaded first', async () => {
    const c = rawFixture({ doc: undefined })
    expect(await c._chordRawText('vid')).toBe(REMOTE)
  })
  test('a song that is not known anywhere has an empty track', async () => {
    const c = rawFixture({ doc: undefined, srts: [] })
    expect(await c._chordRawText('vid')).toBe('')
  })
  test('a load that fails is reported, not treated as empty', async () => {
    const c = rawFixture({ doc: { sv: LOCAL, _partial: true }, load: async () => { throw new Error('offline') } })
    await expect(c._chordRawText('vid')).rejects.toThrow(/Couldn't load this song's chord track/)
  })
  test('a load that is still partial is reported', async () => {
    const c = rawFixture({ doc: undefined, load: async () => ({ sv: LOCAL, _partial: true }) })
    await expect(c._chordRawText('vid')).rejects.toThrow(/Couldn't load/)
  })
})

describe('The old queue-based chord save is gone', () => {
  test('saving chords does not queue subtitle edits', () => {
    const code = slice('// Music: save chord lines', '// Music: tap along to write')
    expect(code).not.toMatch(/_saveSubtitleEdit|flushPendingSrtEdits|_queueSubtitleEdit/)
  })
})
