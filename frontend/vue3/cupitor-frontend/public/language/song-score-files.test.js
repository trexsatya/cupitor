// A song's score file: read the way the data is read, written only when the
// file on GitHub is still the text the state was built from.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
const begin = source.indexOf("// Music: a song's score")
const slice = source.slice(begin, source.indexOf('// Music: tap along to write', begin))

async function fixture({ srts = [{ link: 'vid', name: 'Song', src: 'self' }], files = {}, readOnly = false, self = true, rawStatus = 200, rawBody = '', apiError = null } = {}) {
  const { songScoreFromText, songScoreToText, createSongScoreStore } = await import('./song-score.js')
  const { findLocalSongByLink } = await import('./local-song.js')
  const commits = [], urls = [], apiReads = []
  const P = 'db/language/music/srts/Song.notation.json'
  const context = {
    window: { srts, GitHubUtils: { commitMultipleFiles: jest.fn(async (o) => {
      const f = o.files[0], current = P in files ? files[P] : null
      const text = await f.getContent(current)
      commits.push({ path: f.path, text })
      if (text == null || text === current) return { committed: false, reason: 'no-changes' }
      files[f.path] = text
      return { committed: true }
    }) } },
    songScoreFromText, songScoreToText, createSongScoreStore,
    fetch: jest.fn(async (url) => { urls.push(url); return { status: rawStatus, ok: rawStatus < 400, text: async () => rawBody } }),
    _selfGetFile: jest.fn(async (p) => { apiReads.push(p); if (apiError) throw apiError; if (!(p in files)) throw new Error('GitHub API error 404: Not Found'); return { content: files[p] } }),
    _dsHasSelf: () => self,
    _dsReadUrl: (who, dir) => `https://raw.test/${who}/${dir}`, _dsLangFromLocation: () => 'music', _nfc: s => s,
    _requireSelf: () => self, _isReadOnlyLink: () => readOnly,
    _dsCaptureSourceContext: () => ({ assertCurrent() {} }), _dsWriteTarget: () => ({ owner: 'o', repo: 'r', branch: 'b' }),
    _langRepoDir: () => 'db/language/music', encodeURIComponent, localStorage: { getItem: () => null, setItem() {} },
    isLocalSongLink: l => String(l).startsWith('local:'), _isLocalSongHere: l => String(l).startsWith('local:'), songFromLocalFile: () => ({}), fetchSrtIndexEntry: async () => null,
    _tapMessage() {}, _songLink: () => 'vid', _songCard: null,
    _indexEntryFor: (list, link) => String(link).startsWith('local:') ? findLocalSongByLink(list, link) : (list || []).find(it => it && it.link === link) || null,
  }
  vm.createContext(context)
  vm.runInContext(slice, context)
  return { context, commits, urls, apiReads, files, P, songScoreToText }
}
const score = { source: { kind: 'file' }, xml: '<score-partwise/>', timing: { anchor: 3, bpm: 80, marks: [] } }

test('given the user\'s own song, when its score is read, then the authenticated API gives the file text, not the CDN', async () => {
  const { songScoreToText } = await import('./song-score.js')
  const h = await fixture({ files: { 'db/language/music/srts/Song.notation.json': songScoreToText(score) } })
  expect((await h.context._readSongScore('vid')).text).toBe(songScoreToText(score))
  expect(h.apiReads).toEqual([h.P]); expect(h.urls).toEqual([])
})
test('given another user\'s song, then the raw file is read; no file or a song not on GitHub is no text', async () => {
  const other = await fixture({ srts: [{ link: 'vid', name: 'Song', src: 'other', readOnly: true }], rawBody: 'body' })
  expect(await other.context._readSongScore('vid')).toEqual({ text: 'body' })
  expect(other.urls).toEqual(['https://raw.test/other/srts/Song.notation.json'])
  expect(await (await fixture()).context._readSongScore('vid')).toEqual({ text: null })
  expect(await (await fixture({ srts: [] })).context._readSongScore('vid')).toEqual({ text: null })
  await expect((await fixture({ apiError: new Error('GitHub API error 500') })).context._readSongScore('vid')).rejects.toThrow(/Couldn't load/)
})
test('given the file is the base, when the score is written, then one commit writes it', async () => {
  const h = await fixture()
  expect(await h.context._writeSongScore('vid', score, null)).toEqual({ status: 'saved', text: h.songScoreToText(score) })
  expect(h.files[h.P]).toBe(h.songScoreToText(score))
})
test('given the file changed since the base, then nothing is written and the conflict is reported', async () => {
  const h = await fixture({ files: { 'db/language/music/srts/Song.notation.json': 'newer on GitHub' } })
  expect(await h.context._writeSongScore('vid', score, null)).toEqual({ status: 'conflict', text: 'newer on GitHub' })
  expect(h.files[h.P]).toBe('newer on GitHub')
  const again = await fixture({ files: { 'db/language/music/srts/Song.notation.json': 'newer' } })
  expect((await again.context._writeSongScore('vid', score, 'older')).status).toBe('conflict')
})
test('given the file already holds the new text, then it is a success with nothing to commit', async () => {
  const { songScoreToText } = await import('./song-score.js')
  const h = await fixture({ files: { 'db/language/music/srts/Song.notation.json': songScoreToText(score) } })
  expect(await h.context._writeSongScore('vid', score, 'whatever')).toEqual({ status: 'same', text: songScoreToText(score) })
})
test('given no chord saved yet, another user\'s song, or no sign-in, then nothing is written', async () => {
  await expect((await fixture({ srts: [] })).context._writeSongScore('vid', score, null)).rejects.toThrow('Save a chord first.')
  await expect((await fixture({ readOnly: true })).context._writeSongScore('vid', score, null)).rejects.toThrow(/read-only/)
  const h = await fixture({ self: false })
  await expect(h.context._writeSongScore('vid', score, null)).rejects.toThrow(/Sign in/)
  expect(h.commits).toHaveLength(0)
})
