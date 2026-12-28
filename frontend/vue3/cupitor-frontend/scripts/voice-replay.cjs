// Plays a recording of spoken commands into the music page's fretboard voice control, in the installed
// Google Chrome with its real speech recognition, and prints the page's voice log and the commands that acted.
// Chrome's recognition does not listen to a fake microphone, so the page's recognition is started with the
// fake microphone's audio track, which Chrome plays the recording into.
//
//   node scripts/voice-replay.cjs <recording> [--query voicebias=1&voicelocal=1] [--expect "next next back"]
//                                [--profile <folder>]
//
// --profile keeps Chrome's profile in that folder between runs, so the language pack for on-device
// recognition is fetched once.
//
// The recording is any audio file macOS can read (m4a, wav, aiff). Needs macOS, Google Chrome and a network.
// A Chrome window opens while it runs.
const { chromium } = require('playwright')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { serveMusicApp } = require('../tests/browser/music-page.cjs')

const STEPS_BEFORE = 8        // the panel starts this many steps in, so "back" has room
const TAIL_MS = 8000          // listening goes on this long after the recording ends
const RATE = 48000

const note = s => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`
const measure = (n, attrs = '') => `<measure number="${n}">${attrs}${['C', 'D', 'E', 'F'].map(note).join('')}</measure>`
const piece = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
  + measure(1, '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>')
  + Array.from({ length: 11 }, (_, i) => measure(i + 2)).join('') + `</part></score-partwise>`

function args(argv) {
  const out = { file: '', query: '', expect: null, profile: '' }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--query') out.query = argv[++i] || ''
    else if (argv[i] === '--profile') out.profile = argv[++i] || ''
    else if (argv[i] === '--expect') out.expect = (argv[++i] || '').split(/\s+/).filter(Boolean)
    else out.file = argv[i]
  }
  return out
}

// The recording as a mono 16-bit WAV with only the two chunks Chrome's fake microphone reads; returns its
// path and length in ms.
function toWav(file, dir) {
  const raw = path.join(dir, 'raw.wav'), out = path.join(dir, 'recording.wav')
  execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${RATE}`, '-c', '1', file, raw])
  const b = fs.readFileSync(raw)
  let data = null
  for (let at = 12; at + 8 <= b.length;) {
    const size = b.readUInt32LE(at + 4)
    if (b.toString('latin1', at, at + 4) === 'data') { data = b.subarray(at + 8, at + 8 + size); break }
    at += 8 + size + (size % 2)
  }
  if (!data) throw new Error(`no audio data in ${file}`)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28)
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40)
  fs.writeFileSync(out, Buffer.concat([head, data]))
  return { wav: out, ms: Math.round(data.length / (RATE * 2) * 1000) }
}

// In the page: recognition takes its sound from the fake microphone, opened once, when listening first
// starts, so the recording plays on across sessions as a real microphone would. Every line of the page's
// voice log is kept in window.__voiceLines.
function replayRecognition() {
  const Native = window.SpeechRecognition || window.webkitSpeechRecognition
  let track = null
  const microphone = () => {
    if (!track) {
      window.__micAt = Date.now()
      track = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
        .then(stream => stream.getAudioTracks()[0])
    }
    return track
  }
  class Replay extends Native {
    start() {
      this.__gone = false
      microphone().then(t => { if (!this.__gone) super.start(t) })
    }
    abort() { this.__gone = true; super.abort() }
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = Replay
  window.__voiceLines = []
  new MutationObserver(() => {
    const pre = document.getElementById('voiceLog')
    if (!pre) return
    // Several lines can land between two looks, and the page keeps only its last 40.
    const shown = pre.textContent.split('\n').filter(Boolean)
    window.__voiceLines.push(...shown.slice(shown.lastIndexOf(window.__voiceLines.at(-1)) + 1))
  }).observe(document, { subtree: true, childList: true, characterData: true })
}

async function main() {
  const { file, query, expect, profile } = args(process.argv.slice(2))
  if (!file) { console.error('usage: node scripts/voice-replay.cjs <recording> [--query voicebias=1] [--expect "next back"]'); process.exitCode = 2; return }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-replay-'))
  const { wav, ms } = toWav(path.resolve(file), dir)
  // Chrome fetches the on-device language pack as a component, which Playwright's defaults switch off.
  const ctx = await chromium.launchPersistentContext(profile ? path.resolve(profile) : path.join(dir, 'profile'), {
    channel: 'chrome', headless: false, viewport: { width: 390, height: 844 },
    ignoreDefaultArgs: ['--disable-component-update', '--disable-background-networking'],
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
  })
  try {
    await ctx.grantPermissions(['microphone'], { origin: 'http://127.0.0.1:3000' })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(20000)
    await page.route('**/*', serveMusicApp(piece))
    await page.addInitScript(replayRecognition)
    await page.goto('http://127.0.0.1:3000/music.html?piece=moon-eighths&voicelog=1' + (query ? '&' + query : ''))
    await page.locator('#osmdPreview svg .vf-notehead').first().waitFor()
    await page.locator('#toolsBtn').click()
    await page.locator('#fbTabBtn').click()
    await page.locator('#fbSrcFingering').click()
    await page.waitForFunction(() => /^1 \/ /.test(document.getElementById('fbStepLabel').textContent))
    for (let i = 0; i < STEPS_BEFORE; i++) await page.locator('#fbNext').click()
    const label = () => page.locator('#fbStepLabel').textContent()
    const startLabel = await label()

    await page.locator('#fbVoiceBtn').click()
    // On-device recognition fetches its language pack first; the recording starts once listening does.
    const listening = await page.waitForFunction(() => window.__micAt, null, { timeout: 300000 }).then(() => true, () => false)
    if (listening) await page.waitForTimeout(ms + TAIL_MS)
    else { console.log('listening did not start within 5 minutes'); process.exitCode = 1 }
    const lines = await page.evaluate(() => window.__voiceLines)
    const status = await page.locator('#fbVoiceStatus').textContent()

    console.log(`recording ${path.basename(file)}, ${(ms / 1000).toFixed(1)} s; address ?voicelog=1${query ? '&' + query : ''}`)
    console.log(lines.join('\n'))
    const acted = lines.map(l => / page: (\w+) → /.exec(l)).filter(Boolean).map(m => m[1])
    console.log(`\nstep label: "${startLabel}" → "${await label()}"; status "${status}"`)
    console.log(`acted (${acted.length}): ${acted.join(' ')}`)
    if (expect) {
      const same = expect.length === acted.length && expect.every((w, i) => w === acted[i])
      console.log(`expected (${expect.length}): ${expect.join(' ')}\n${same ? 'MATCH' : 'DIFFERENT'}`)
      if (!same) process.exitCode = 1
    }
    if (errors.length) { console.log('page errors:\n' + errors.join('\n')); process.exitCode = 1 }
  } finally {
    await ctx.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

main().catch(e => { console.error(e); process.exitCode = 1 })
