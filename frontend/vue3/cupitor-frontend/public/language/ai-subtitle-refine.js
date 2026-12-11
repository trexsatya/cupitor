// AI exchange adapter for "Refine with AI": the study-language subtitle lines
// of some clips go to an AI as a file, and the AI's corrections come back as a
// list of lines to review. Pure functions; the dialog decides what to save.
import { aiReplyLanguageLine } from './ai-reply-language.js'
import { ExchangeError, exchangeFileText, findJsonObjects, newExportId, safeFileName } from './ai-exchange.js'

export const CONTEXT_LINES = 3
export const PART_LINES = 200

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`
const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const title = text => String(text ?? '').replace(/^./u, c => c.toLocaleUpperCase())
const plainText = value => String(value ?? '').replace(/\r\n?/g, '\n').trim()
const sameText = (a, b) => plainText(a) === plainText(b)

// A line is named by its video link and its number in the subtitle file.
export const lineId = (link, index) => `${link}:${index}`

export function parseLineId(id) {
  const text = String(id ?? '')
  const at = text.lastIndexOf(':')
  if (at <= 0 || at === text.length - 1) return null
  return { link: text.slice(0, at), index: text.slice(at + 1) }
}

// The rules travel inside the file, so any AI chat can follow them. The
// template's "[…]" is not valid JSON, so an AI quoting it is never read as
// its reply.
export function refineInstructions({ language, languageName, scope, exportId, replyLanguage }) {
  const header = JSON.stringify({ cupitor: 'subtitle-refine', version: 1, language, exportId })
  return [
    `These are ${languageName} subtitle lines from the Cupitor language app. Most come from YouTube's automatic captions, so some words are misheard. Correct them, following these rules.`,
    aiReplyLanguageLine(replyLanguage, 'the corrected subtitle lines'),
    'You cannot hear the audio. Fix a word only when the lines around it make the right word clear.',
    'Fix only misheard words, spelling and punctuation. Keep the meaning and the wording otherwise.',
    "Never merge, split, add or remove lines, and never change timestamps. Each line keeps its own text, so don't move words from one line to another.",
    'Each entry in "videos" is one stretch of neighbouring lines from a video, with an "id" and a "text" for each line. Different stretches are unrelated, even when they share a video. Lines marked "context": true are only there to help you read the lines around them, but you may fix any line in the file.',
    `Reply with one JSON code block: ${header.slice(0, -1)},"lines":[…]}`,
    'In "lines", list only the lines you change, as {"id":"…","text":"…"}. Copy each "id" exactly as it is in the file. "text" is the whole corrected line, with no blank lines. Lines you leave out stay as they are.',
    `Reply with ${languageName} lines only. Do not translate.`,
    scope && scope.name ? `This part is from: ${scope.name}.` : '',
  ].filter(Boolean)
}

export function refineMessage({ copied }) {
  return `Please correct the misheard words in these subtitle lines by following the instructions in ${copied ? 'the text below' : 'the attached file'}. Reply with a file if you can.`
}

// Split what the clips need into parts of about `size` lines. `videos` is
// [{ link, title, cues: [{ index, text, start?, end? }], clipIndexes: [index] }]:
// the cues of the whole subtitle file, in order, and the lines the clips are
// on. A clip's line comes with `context` lines on each side, stopping at a
// pause of more than `gap` seconds between captions. Clips whose lines touch
// or overlap share a stretch. Each stretch is its own entry in a part's
// `videos`, and a stretch is never split between parts.
export function planRefineParts(videos, { size = PART_LINES, context = CONTEXT_LINES, gap = Infinity } = {}) {
  const runs = []
  for (const video of videos) {
    const { cues } = video
    const at = new Map(cues.map((cue, i) => [String(cue.index), i]))
    // Whether a pause separates cue i from the one before it.
    const paused = i => i > 0 && Number.isFinite(cues[i].start) && Number.isFinite(cues[i - 1].end) && cues[i].start - cues[i - 1].end > gap
    const wanted = new Set()
    const own = new Set()
    for (const index of video.clipIndexes) {
      const pos = at.get(String(index))
      if (pos === undefined) continue
      own.add(pos)
      wanted.add(pos)
      for (let i = pos, n = 0; n < context && i > 0 && !paused(i); n++) wanted.add(--i)
      for (let i = pos, n = 0; n < context && i < cues.length - 1 && !paused(i + 1); n++) wanted.add(++i)
    }
    let run = null
    for (const pos of [...wanted].sort((a, b) => a - b)) {
      if (!run || pos !== run.last + 1 || paused(pos)) {
        run = { video: video.link, title: video.title, last: pos, lines: [] }
        runs.push(run)
      }
      run.last = pos
      const cue = cues[pos]
      run.lines.push({ id: lineId(video.link, cue.index), text: cue.text, ...(own.has(pos) ? {} : { context: true }) })
    }
  }
  const parts = []
  let current = null
  let count = 0
  for (const { last: _last, ...run } of runs) {
    if (!current || (count > 0 && count + run.lines.length > size)) {
      current = []
      count = 0
      parts.push(current)
    }
    count += run.lines.length
    current.push(run)
  }
  return parts.map((part, i) => ({ number: i + 1, videos: part }))
}

export const partLineCount = part => part.videos.reduce((sum, video) => sum + video.lines.length, 0)
export const partClipLineCount = part => part.videos.reduce((sum, video) => sum + video.lines.filter(line => !line.context).length, 0)

export function exportRefinePart({ language, languageName, replyLanguage, scopeName, part, total }) {
  const exportId = newExportId()
  const scope = { name: scopeName, part: part.number, parts: total }
  const envelope = { cupitor: 'subtitle-refine', version: 1, language, scope, exportId, videos: part.videos }
  const instructions = refineInstructions({ language, languageName, scope, exportId, replyLanguage })
  // What each line said when it was handed out.
  const items = part.videos.flatMap(video => video.lines.map(line => [line.id, { text: line.text, context: !!line.context }]))
  return {
    exportId,
    fileName: safeFileName(`${scopeName} - ${languageName} subtitles ${part.number} of ${total}`) + '.json',
    text: exchangeFileText(instructions, envelope),
    items,
  }
}

const NOT_REFINE = "This doesn't look like corrected subtitle lines from the AI. Import the file it made, or paste its whole answer."

export function readRefineAnswer(text, { language }) {
  const found = findJsonObjects(text, v => v.cupitor === 'subtitle-refine' && Number(v.version) === 1 && Array.isArray(v.lines))
  // The downloaded file carries the rules; the AI's reply never does.
  const blocks = found.filter(block => !('instructions' in block))
  if (!found.length) throw new ExchangeError(NOT_REFINE)
  if (!blocks.length) {
    throw new ExchangeError("This is the part you gave the AI, not its answer. Paste the AI's answer, or import the file it made.")
  }
  for (const block of blocks) {
    if (typeof block.language !== 'string' || !block.language.trim()) throw new ExchangeError(NOT_REFINE)
    if (block.language.trim().toLowerCase() !== String(language).toLowerCase()) {
      throw new ExchangeError(`This answer is for ${title(block.language)} subtitles, but you're learning ${title(language)}.`)
    }
  }
  if (new Set(blocks.map(block => block.exportId ?? '')).size > 1) {
    throw new ExchangeError('This answer mixes two parts. Paste the answer for one part at a time.')
  }
  return { exportId: blocks[0].exportId, part: blocks[0].scope?.part, rows: blocks.flatMap(block => block.lines) }
}

const REASONS = {
  malformed: "This row has no line id or no text, so it couldn't be used.",
  twice: 'The AI listed this line twice. Only the first is used.',
  unknown: "This line wasn't in the file you gave the AI.",
  gone: "This line isn't in your subtitles any more.",
  unsafe: "The AI's text would break the subtitle file, so it wasn't used.",
  readOnly: "This video is from another user's library and is read-only.",
  changed: 'You changed this line after downloading the file, so it stays as it is.',
  empty: 'The AI gave no text for this line.',
  same: "The AI didn't change this line.",
}

// Compare the AI's lines with the subtitles now. `current(link, index)` is the
// line's text in the app, or null when the line is not there; `snapshot` maps
// line ids to what they said in the file given to the AI. A line that is not in
// it is skipped, and so is a line changed in the app since. Nothing here
// changes any subtitles.
// A line's text can't hold a blank line or a timestamp arrow, or have more
// lines than the line has: the subtitle file would read it as another caption.
const breaksFile = (text, now) => /\n\s*\n/.test(text) || text.includes('-->') || text.split('\n').length > now.split('\n').length
export function reviewRefine({ rows, current, snapshot, isReadOnly }) {
  const entries = []
  const skipped = []
  const seen = new Set()
  const skip = (id, after, reason) => skipped.push({ id: id ?? null, after, reason, ...(parseLineId(id) || {}) })
  for (const row of rows) {
    const id = plainObject(row) && typeof row.id === 'string' ? row.id.trim() : ''
    const target = parseLineId(id)
    if (!target || typeof row.text !== 'string') {
      skip(id, plainObject(row) ? row.text : undefined, REASONS.malformed)
      continue
    }
    if (seen.has(id)) { skip(id, row.text, REASONS.twice); continue }
    seen.add(id)
    const { link, index } = target
    const exported = snapshot.get(id)
    if (!exported) { skip(id, row.text, REASONS.unknown); continue }
    if (isReadOnly(link)) { skip(id, row.text, REASONS.readOnly); continue }
    const now = current(link, index)
    if (now == null) { skip(id, row.text, REASONS.gone); continue }
    const text = row.text.replace(/\r\n?/g, '\n').trim()
    const before = now.replace(/\r\n?/g, '\n')
    if (!text) { skip(id, row.text, REASONS.empty); continue }
    if (sameText(text, before)) { skip(id, row.text, REASONS.same); continue }
    if (!sameText(exported.text, before)) { skip(id, row.text, REASONS.changed); continue }
    if (breaksFile(text, before)) { skip(id, row.text, REASONS.unsafe); continue }
    entries.push({ id, link, index, before, after: text, ticked: true })
  }
  return { entries, skipped }
}

// The skipped lines in plain words, one sentence per reason.
export function skippedSummary(skipped) {
  const counts = new Map()
  for (const item of skipped) counts.set(item.reason, (counts.get(item.reason) || 0) + 1)
  return [...counts].map(([reason, count]) => (count === 1 ? reason : `${reason} (${count} lines)`))
}

export function keptMessage(count, failed = 0) {
  const saved = `Kept ${plural(count, 'line', 'lines')} on this device. Press Sync to send them to GitHub.`
  return failed ? `${saved} ${plural(failed, 'line', 'lines')} could not be saved.` : saved
}
