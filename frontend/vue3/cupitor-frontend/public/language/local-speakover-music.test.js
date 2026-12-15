// Main-page local speak-over: in the music subject the browser recorder is
// asked for music mode (no speech processing), as Practice takes are.
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')

function options(music) {
  const begin = source.indexOf('const _localSpeakOver = createLocalSpeakOver({')
  const end = source.indexOf('\n});\n', begin) + 4
  if (begin < 0 || end < begin) throw new Error('Missing code')
  const rpc = []
  let captured
  new Function('createLocalSpeakOver', '_speakOverAudioRpc', '_musicRecording', 'ensureMicPermissionViaBridge', '_renderLocalSpeakOver', source.slice(begin, end))(
    o => { captured = o; return {} }, (op, payload) => { rpc.push([op, payload]); return Promise.resolve('url') }, () => music, () => true, () => {})
  return { captured, rpc }
}

test('given the music subject, when a local take starts, then music mode is asked for', () => {
  const h = options(true)
  h.captured.startRecording('take1')
  expect(h.rpc).toEqual([['recordStart', { id: 'take1', music: true }]])
})
test('given a language subject, when a local take starts, then the payload is as before', () => {
  const h = options(false)
  h.captured.startRecording('take1')
  expect(h.rpc).toEqual([['recordStart', { id: 'take1' }]])
})
