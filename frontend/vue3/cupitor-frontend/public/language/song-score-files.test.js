// A song's score file: read from next to the chord file, written like it.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
const begin = source.indexOf("// Music: a song's score")
const slice = source.slice(begin, source.indexOf('// Music: tap along to write', begin))

async function fixture({ srts = [{ link: 'vid', name: 'Song', src: 'self' }], status = 200, body = '', readOnly = false, self = true, commit = { committed: true } } = {}) {
  const { songScoreFromText, songScoreToText, createSongScoreStore } = await import('./song-score.js')
  const commits = [], fetches = []
  const context = {
    window: { srts, GitHubUtils: { commitMultipleFiles: jest.fn(async (o) => { commits.push({ ...o, text: o.files[0].getContent('') }); return commit }) } },
    songScoreFromText, songScoreToText, createSongScoreStore,
    fetch: jest.fn(async (url) => { fetches.push(url); return { status, ok: status < 400, text: async () => body } }),
    _dsReadUrl: (who, dir) => `https://raw.test/${who}/${dir}`, _dsLangFromLocation: () => 'music', _nfc: s => s,
    _requireSelf: () => self, _isReadOnlyLink: () => readOnly,
    _dsCaptureSourceContext: () => ({ assertCurrent() {} }), _dsWriteTarget: () => ({ owner: 'o', repo: 'r', branch: 'b' }),
    _langRepoDir: () => 'db/language/music', encodeURIComponent,
  }
  vm.createContext(context)
  vm.runInContext(slice, context)
  return { context, commits, fetches }
}
const score = { source: { kind: 'file' }, xml: '<score-partwise/>', timing: { anchor: 3, bpm: 80, marks: [] } }

test('given a song with a score file, when it is read, then the score comes from next to its chord file', async () => {
  const { songScoreToText } = await import('./song-score.js')
  const h = await fixture({ body: songScoreToText(score) })
  expect(await h.context._readSongScore('vid')).toEqual(score)
  expect(h.fetches).toEqual(['https://raw.test/self/srts/Song.notation.json'])
})
test('given no file, a song not on GitHub yet, or a file that is not a score, then there is no score', async () => {
  expect(await (await fixture({ status: 404 })).context._readSongScore('vid')).toBe(null)
  expect(await (await fixture({ srts: [] })).context._readSongScore('vid')).toBe(null)
  expect(await (await fixture({ body: 'nope' })).context._readSongScore('vid')).toBe(null)
  await expect((await fixture({ status: 500 })).context._readSongScore('vid')).rejects.toThrow(/Couldn't load/)
})
test('given a song on GitHub, when its score is written, then one commit puts the file next to the chord file', async () => {
  const h = await fixture()
  expect(await h.context._writeSongScore('vid', score)).toBe(true)
  expect(h.commits).toHaveLength(1)
  expect(h.commits[0].files[0].path).toBe('db/language/music/srts/Song.notation.json')
  expect(JSON.parse(h.commits[0].text)).toEqual(score)
})
test('given no chord saved yet, another user\'s song, or no sign-in, then nothing is written', async () => {
  await expect((await fixture({ srts: [] })).context._writeSongScore('vid', score)).rejects.toThrow('Save a chord first.')
  await expect((await fixture({ readOnly: true })).context._writeSongScore('vid', score)).rejects.toThrow(/read-only/)
  const h = await fixture({ self: false })
  expect(await h.context._writeSongScore('vid', score)).toBe(false)
  expect(h.commits).toHaveLength(0)
  expect(await (await fixture({ commit: { committed: false } })).context._writeSongScore('vid', score)).toBe(false)
})
