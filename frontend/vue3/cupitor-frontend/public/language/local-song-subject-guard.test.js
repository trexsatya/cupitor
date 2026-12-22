// The subject decides once whether a `local:` link is a song. In language.js
// only two predicates may ask: _isLocalSongHere (a link) and _isMusicLocalCard
// (a card). _isClipCard adds web file clips to _isMusicLocalCard. Every other decision goes through them.
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')

function body(name) {
  const begin = source.indexOf(`function ${name}(`)
  if (begin < 0) throw new Error('Missing ' + name)
  return source.slice(begin, source.indexOf('\n}\n', begin) + 3)
}

function callsOutside(call, allowed) {
  let rest = source
  for (const name of allowed) rest = rest.replace(body(name), '')
  return rest.split('\n').filter(line => line.includes(call) && !/^\s*(\/\/|import )/.test(line))
}

test('isLocalClip is called only by _isMusicLocalCard', () => {
  expect(callsOutside('isLocalClip(', ['_isMusicLocalCard'])).toEqual([])
})

test('isLocalSongLink is called only by the link predicates', () => {
  expect(callsOutside('isLocalSongLink(', ['_isLocalSongHere', '_isYoutubeSongLink'])).toEqual([])
})

test('every local songs flag in language.js comes from the music subject', () => {
  const flags = source.split('\n').filter(line => /localSongs:|localClip:/.test(line))
  expect(flags.length).toBeGreaterThan(0)
  for (const line of flags) expect(line).toMatch(/localSongs: *_localSongsHere\b|localClip: *(_isMusicLocalCard|_isClipCard)\(/)
})
