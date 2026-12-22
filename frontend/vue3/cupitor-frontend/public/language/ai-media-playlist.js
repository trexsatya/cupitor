// Ask AI to make a playlist from a media file's subtitles. Pure functions: the
// media link and its kind, the subtitles as compact timed lines, the prompt
// for any AI chat, checking the AI's reply, the folder with its three
// playlists, and the draft this device keeps while the learner is away in the
// AI app. The dialog and the app build on these.
import { ExchangeError, readExchanges } from './ai-exchange.js'
import { isLocalSongLink } from './local-song.js'
import { parseMediaUrl } from './recordings-merge.js'
import { insertRecordingItem } from './recordings-order.js'
import { spotifyEpisode } from './spotify-clips.js'
import { changeSize, diffWords, storedLines } from './clip-lines.js'
import { mediaFileType } from './media-file.js'
import { parseSrtEntries, srtTimeToSeconds } from './srt-parser.js'

export const EXCHANGE_TYPE = 'media-playlist'
export const DIALOG_TITLE = 'Make a playlist from media with AI'
// What one prompt may hold, so any AI chat can take it. A longer set of
// subtitles is split into parts by time.
export const PART_CHARS = 60000
export const MAX_CLIP_SECONDS = 600
// Cards one level keeps; more are left out and counted.
export const MAX_LEVEL_CARDS = 50

export const LEVELS = [
  {
    key: 'practical', suffix: '1 Practical', title: 'Practical',
    rule: 'Practical: useful things I can remember without any technical detail, such as tips, rules of thumb, what to do or avoid, and plain facts.',
  },
  {
    key: 'concepts', suffix: '2 Concepts', title: 'Concepts',
    rule: 'Related concepts: the ideas behind the practical points, with a bit more technical detail, such as terms, how things relate and why they work.',
  },
  {
    key: 'deep', suffix: '3 Deep dive', title: 'Deep dive',
    rule: 'Deep dive: goes deep into the subject, with the full detail, reasoning, numbers, exceptions and nuance the media gives.',
  },
]

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`
const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places

// ---- Media -----------------------------------------------------------------

// What a link is and how its cards will play. `localSongs`: the subject
// keeps songs on this device, whose `local:` links are accepted.
export function detectMedia(raw, { localSongs = false } = {}) {
  const text = String(raw == null ? '' : raw).trim()
  if (!text) return { ok: false, reason: 'Paste a link to the media.' }
  if (localSongs && isLocalSongLink(text)) return { ok: true, kind: 'local', id: text, url: text, label: 'A song on this device' }
  const episode = spotifyEpisode(text)
  if (episode) return { ok: true, kind: 'spotify', id: episode.id, url: episode.url, label: 'Spotify episode: the cards play its clips' }
  let url
  try { url = new URL(text) } catch (_) { url = null }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return { ok: false, reason: 'Use a link that starts with https:// (a YouTube or Spotify link, or any web link).' }
  }
  const fileType = mediaFileType(text)
  if (fileType) return fileMedia(text, fileType)
  const media = parseMediaUrl(text)
  if (media && media.kind === 'youtube') {
    return { ok: true, kind: 'youtube', id: media.id, url: 'https://www.youtube.com/watch?v=' + media.id, label: 'YouTube video: the cards play its clips' }
  }
  return {
    ok: true, kind: 'link', id: text, url: text,
    label: 'Web page — opens in a browser tab',
  }
}

const FILE_LABELS = { audio: 'Audio file — plays inside Cupitor', video: 'Video file — plays inside Cupitor' }
export const fileMedia = (url, fileType) => ({ ok: true, kind: 'file', fileType, id: url, url, label: FILE_LABELS[fileType] })

// A web link that turned out to be a media file when it was loaded (see probeMediaFile).
export const upgradeMedia = (media, fileType) => media && media.ok && media.kind === 'link' && fileType ? fileMedia(media.url, fileType) : media

// The title to start with: the file's name or the link's last part.
export function defaultTitle({ fileName, media } = {}) {
  const stem = String(fileName || '').replace(/\.srt$/i, '').replace(/\.[a-z]{2,3}$/i, '').trim()
  if (stem) return stem
  if (!media || !media.ok) return ''
  if (media.kind === 'youtube') return 'YouTube ' + media.id
  if (media.kind === 'spotify') return 'Spotify episode ' + media.id
  if (media.kind === 'local') return media.url.replace(/^local:/, '').split('||')[0].trim()
  try {
    const url = new URL(media.url)
    const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '').replace(/\.[a-z0-9]{2,4}$/i, '')
    return last || url.hostname
  } catch (_) { return '' }
}

// ---- Subtitles ---------------------------------------------------------------

const tidy = text => String(text == null ? '' : text).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()

// Cues are {start, end, text} in seconds, in time order. Lines without text
// or without a positive length are left out.
function cleanCues(list) {
  return list.filter(cue => cue.text && Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start && cue.start >= 0)
    .sort((a, b) => a.start - b.start || a.end - b.end)
}

export function parseCues(srtText) {
  return cleanCues(parseSrtEntries(String(srtText || '').replace(/^﻿/, '')).map(entry => ({
    start: srtTimeToSeconds(entry.start), end: srtTimeToSeconds(entry.end), text: tidy(entry.text),
  })))
}

// The subtitles the app already holds for the media on screen:
// [{ts, te, text}] with times in seconds.
export function cuesFromLoaded(lines) {
  return cleanCues((Array.isArray(lines) ? lines : []).map(line => ({
    start: Number(line && line.ts), end: Number(line && line.te), text: tidy(line && line.text),
  })))
}

const seconds = value => String(round(value, 1))
const compactLine = cue => `[${seconds(cue.start)}-${seconds(cue.end)}] ${cue.text.replace(/```/g, "'''")}`
export const compactCues = cues => cues.map(compactLine).join('\n')

// Back from compact lines: what a draft keeps.
export function parseCompact(text) {
  return cleanCues(String(text || '').split('\n').map(line => {
    const match = /^\[(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\] (.*)$/.exec(line)
    return match ? { start: Number(match[1]), end: Number(match[2]), text: match[3] } : { text: '' }
  }))
}

export const cuesDuration = cues => cues.reduce((max, cue) => Math.max(max, cue.end), 0)

export function timeLabel(value) {
  const total = Math.max(0, Math.round(Number(value) || 0))
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  const pad = n => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

// How many cards each level may hold, by how long the media (or part) is.
const SIZE_TIERS = [
  [300, { practical: [3, 6], concepts: [2, 5], deep: [1, 3] }],
  [900, { practical: [5, 9], concepts: [4, 7], deep: [2, 5] }],
  [1800, { practical: [5, 12], concepts: [5, 9], deep: [3, 7] }],
  [Infinity, { practical: [5, 15], concepts: [5, 12], deep: [3, 10] }],
]
export function sizeLimits(durationSeconds) {
  const duration = Number(durationSeconds) || 0
  return SIZE_TIERS.find(([upTo]) => duration <= upTo)[1]
}

// Parts of at most `maxChars` of compact lines, cut between cues so the
// parts are about equally long. One part when everything fits.
export function splitCues(cues, maxChars = PART_CHARS) {
  const lines = cues.map(compactLine)
  const total = lines.reduce((sum, line) => sum + line.length + 1, 0)
  const count = Math.max(1, Math.ceil(total / maxChars))
  const target = Math.ceil(total / count)
  const groups = []
  let current = [], size = 0
  cues.forEach((cue, i) => {
    const length = lines[i].length + 1
    if (current.length && size + length > target && groups.length < count - 1) {
      groups.push(current)
      current = []
      size = 0
    }
    current.push(cue)
    size += length
  })
  if (current.length) groups.push(current)
  return groups.map((part, i) => ({ index: i, total: groups.length, from: part[0].start, to: part[part.length - 1].end, cues: part }))
}

// ---- Prompt ------------------------------------------------------------------

const LANGUAGE_NAME = value => {
  const name = String(value || '').trim()
  return name ? name[0].toUpperCase() + name.slice(1) : 'a language'
}

// The reply the importer reads. The "…" placeholders make it invalid JSON,
// so an AI that quotes it back is never taken for the answer.
export function replyShape(language) {
  return [
    JSON.stringify({ cupitor: EXCHANGE_TYPE, version: 2, language, mediaLanguages: ['…'], cardLanguages: ['…'], title: '…' }).slice(0, -1) +
      ',"levels":{"practical":[…],"concepts":[…],"deep":[…]}}',
    'With two card languages add "front":"…","back":"…" next to "cardLanguages": the language of the front (the question or the title) and of the back (the answer or the point).',
    'A question card: {"kind":"qa","question":"…","answer":"…","start":12.3,"end":24.8,"lines":[{"start":12.3,"end":15.8,"text":"…"}]}',
    'A key-point card: {"kind":"point","title":"a few words","point":"the idea in one or two sentences","start":12.3,"end":24.8,"lines":[{"start":12.3,"end":15.8,"text":"…"}]}',
  ]
}

// `part`: one of splitCues' parts when the subtitles are split. `chosen`: the
// card languages of the first part's reply ({cardLanguages, front, back}); the
// later parts state them instead of asking again.
export function buildPrompt({ media, title, language, replyLanguage, part, durationSeconds, chosen }) {
  const limits = sizeLimits(durationSeconds)
  const replyName = replyLanguage && replyLanguage.source !== 'none' ? replyLanguage.name : 'English'
  const mediaName = LANGUAGE_NAME(language)
  const range = (from, to) => `${timeLabel(from)}–${timeLabel(to)}`
  const split = part && part.total > 1
  const later = split && part.index > 0
  const chosenText = chosen && chosen.cardLanguages && chosen.cardLanguages.length
    ? (chosen.cardLanguages.length > 1 ? `the front in ${capital(chosen.front)} and the back in ${capital(chosen.back)}` : `in ${capital(chosen.cardLanguages[0])}`)
    : ''
  const askLine = later
    ? `I already chose the card languages for the first part${chosenText ? `: write the cards ${chosenText}` : ': use the same card languages as in your reply to the first part'}. Do not ask me again. Reply with the JSON block.`
    : `Before you write any cards, ask me in one message which language or languages the cards should be in. Offer these choices: (1) ${replyName}, my reply language; (2) ${mediaName}, the media's language; (3) both: the front (the question or the title) in one language and the back (the answer or the point) in the other, for example the front in ${mediaName} and the back in ${replyName}. Wait for my answer. Only after I answer, reply with the JSON block.`
  const lines = [
    `I'm learning ${LANGUAGE_NAME(language)} with the Cupitor language app. Please turn the media below into study cards that point at the right moments.`,
    `Talk to me in ${replyName}.`,
    askLine,
    '',
    `Media: ${title ? `"${title}" ` : ''}${media.url}`,
    'Use only the subtitles at the end of this message. Do not use anything else you know or can find about the media, and do not invent facts: every card must be said in the subtitles.',
    ...(split ? [`These are the subtitles of part ${part.index + 1} of ${part.total}, from ${range(part.from, part.to)}. Cover only this part; I will send the other parts separately.`] : []),
    '',
    'Pick the useful information and sort it into three levels:',
    ...LEVELS.map(level => `- ${level.rule}`),
    '',
    'Cards:',
    '- For each point choose the kind that fits. A question card ("qa") fits a fact: the question on the front, the answer on the back. A key-point card ("point") fits an idea: a short title and the point itself.',
    '- Write the cards in the language or languages I choose.',
    '- Every card has "start" and "end": seconds from the start of the media, taken from the timestamps of the subtitle lines where the point is said. Never guess a time.',
    '- "start" is the start of the first line that says the point and "end" the end of the last one, so the clip plays just that part. Clips are usually 5 to 40 seconds.',
    '- Every card (key points too) has "lines": the subtitle lines of its clip, each {"start","end","text"} copied from the subtitles, in the media\'s own language (do not translate them). Keep each line\'s start and end as in the subtitles. You may correct only words that were clearly misheard (names, numbers, homophones). Do not paraphrase, translate, merge or drop lines. Keep "lines" to the clip only, because they add length to your reply.',
    `- In the JSON, "mediaLanguages" lists the language or languages actually spoken in the subtitles (for example ["${String(language).toLowerCase()}"], or two languages for mixed media), and "cardLanguages" lists the language or languages I chose for the cards (one or two). If the subtitles are not in ${mediaName}, say so in "mediaLanguages" rather than guessing. For mixed media, give each line a "language".`,
    `- Aim for ${LEVELS.map(level => `${limits[level.key][0]} to ${limits[level.key][1]} ${level.title} cards`).join(', ')}${split ? ' in this part' : ''}. Use fewer when the media holds fewer useful points, and never pad.`,
    '',
    'Reply with one JSON code block in exactly this shape:',
    ...replyShape(language),
    `Put every card under its level. Use "title" for the playlist's name: a short name for the media${title ? `, "${title}" if it fits` : ''}.`,
    '',
    `Subtitles (each line is [start-end in seconds] text${split ? ', times from the start of the whole media' : ''}):`,
    '```',
    compactCues(part ? part.cues : []),
    '```',
  ]
  return lines.join('\n')
}

// ---- The AI's reply ----------------------------------------------------------

const REASONS = {
  shape: 'not a usable card',
  text: 'no text',
  times: 'start and end must be numbers',
  order: 'the end is not after the start',
  outside: 'time outside the media',
  tooMany: `more than ${MAX_LEVEL_CARDS} cards in one level`,
}

// A start and end inside the cues: a start in a gap moves to the next cue's
// start, an end in a gap to the previous cue's end. null when none is left.
export function snapToCues(cues, start, end) {
  let first = -1, last = -1
  for (let i = 0; i < cues.length; i++) {
    if (first < 0 && cues[i].end > start) first = i
    if (cues[i].start < end) last = i
  }
  if (first < 0 || last < first) return null
  const from = Math.max(start, cues[first].start), to = Math.min(end, cues[last].end)
  return to > from ? { start: round(from, 2), end: round(to, 2) } : null
}

const numberOf = value => {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(value)) return Number(value)
  return NaN
}

// The subtitle lines of a clip. The reply's own lines are used when every one is
// a line of the clip (times within a second of it, with text); otherwise, or
// without any, the subtitles that lie mostly (half or more) inside the clip are
// used. A line of the reply that sits on a subtitle line and differs from it in a
// few words keeps the subtitle's text as `original`, so the correction can be seen
// and undone. A line that changes most of its subtitle line is a rewrite, and a
// line that sits on no subtitle line is made up: both are replaced by the
// subtitles. A card keeps at most MAX_CARD_LINES lines, those nearest the clip start.
export const MAX_CARD_LINES = 60
const MOSTLY_INSIDE = 0.5
// A correction may change at most this share of a line's words (and more than one word).
const MAX_CHANGE_SHARE = 0.4
const cuesIn = (cues, from, to) => cues.filter(cue => {
  const inside = Math.min(cue.end, to) - Math.max(cue.start, from)
  return cue.end > cue.start && inside / (cue.end - cue.start) >= MOSTLY_INSIDE
}).map(cue => ({ start: cue.start, end: cue.end, text: cue.text }))
// { lines, shortened: some lines were left out, kept: lines replaced by the subtitles }
function readLines(raw, clip, cues) {
  const cap = lines => lines.length > MAX_CARD_LINES ? { lines: lines.slice(0, MAX_CARD_LINES), shortened: true } : { lines, shortened: false }
  const fill = () => ({ ...cap(cuesIn(cues, clip.start, clip.end)), kept: 0 })
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_CARD_LINES) return fill()
  const lines = []
  let kept = 0
  for (const item of raw) {
    if (!plainObject(item)) return fill()
    const text = tidy(item.text), start = numberOf(item.start), end = numberOf(item.end)
    if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < clip.start - 1 || end > clip.end + 1) return fill()
    const language = tidy(item.language)
    const source = cues.find(cue => Math.abs(cue.start - start) <= 0.6 && Math.abs(cue.end - end) <= 0.6)
    if (!source) {
      // Made up: the subtitles of that time stand in for it.
      kept++
      for (const cue of cuesIn(cues, start, end)) lines.push(language ? { ...cue, language } : cue)
      continue
    }
    const line = { start, end, text }
    if (language) line.language = language
    const { changed, share } = changeSize(source.text, text)
    if (changed > 1 && share > MAX_CHANGE_SHARE) { kept++; line.text = source.text; line.start = source.start; line.end = source.end }
    else if (diffWords(source.text, text).corrected) line.original = source.text
    else line.text = source.text
    lines.push(line)
  }
  const seen = new Set()
  const unique = lines.filter(line => !seen.has(line.start + ':' + line.end + ':' + line.text) && seen.add(line.start + ':' + line.end + ':' + line.text))
    .sort((a, b) => a.start - b.start)
  // Nothing of the reply's lines is left: the subtitles of the clip stand in.
  if (!unique.length) return { ...fill(), kept }
  return { ...cap(unique), kept }
}

function readCard(raw, cues) {
  if (!plainObject(raw)) return { reason: REASONS.shape }
  const isQuestion = raw.kind === 'qa' || (raw.kind !== 'point' && (raw.question != null || raw.answer != null))
  let source, target
  if (isQuestion) {
    source = tidy(raw.question)
    target = tidy(raw.answer)
    if (!source || !target) return { reason: REASONS.text }
  } else {
    const point = tidy(raw.point != null ? raw.point : raw.text), title = tidy(raw.title)
    if (!point) return { reason: REASONS.text }
    source = title || point
    target = title ? point : ''
  }
  const start = numberOf(raw.start), end = numberOf(raw.end)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { reason: REASONS.times }
  if (end <= start) return { reason: REASONS.order }
  const clip = snapToCues(cues, start, Math.min(end, start + MAX_CLIP_SECONDS))
  if (!clip) return { reason: REASONS.outside }
  const { lines, shortened, kept } = readLines(raw.lines, clip, cues)
  return { card: { kind: isQuestion ? 'qa' : 'point', source, target, ...clip, lines }, lineNotes: { shortened: shortened ? 1 : 0, kept } }
}

// The card languages of a review: one language, or a front and a back.
const sameCardLanguages = (a, b) => a.cardLanguages.length === b.cardLanguages.length && a.front === b.front && a.back === b.back
  && a.cardLanguages.every(name => b.cardLanguages.includes(name))
const describeCards = (review, short = false) => review.cardLanguages.length > 1
  ? `${capital(review.front)} fronts and ${capital(review.back)} backs`
  : `${capital(review.cardLanguages[0])}${short ? '' : ' cards'}`

const emptyLevels = () => Object.fromEntries(LEVELS.map(level => [level.key, []]))

// A short fingerprint of text (FNV-1a), for ids that follow a card's content.
function fingerprint(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
  return hash.toString(36)
}

// A card's id follows its level, clip and text, so it stays the same when the
// reply is pasted again or other cards come and go.
export const cardId = (level, card) => `${level}-${fingerprint([card.start, card.end, card.source, card.target].join('|'))}`

function finish(levels, dropped, title, languages) {
  const out = emptyLevels()
  const left = { ...dropped }
  for (const level of LEVELS) {
    levels[level.key].sort((a, b) => a.start - b.start || a.end - b.end)
    const seen = new Set()
    for (const card of levels[level.key]) {
      const id = cardId(level.key, card)
      if (seen.has(id)) continue
      seen.add(id)
      if (out[level.key].length >= MAX_LEVEL_CARDS) left[REASONS.tooMany] = (left[REASONS.tooMany] || 0) + 1
      else out[level.key].push({ ...card, level: level.key, id })
    }
  }
  return { title, levels: out, dropped: left, ...languages }
}

const MISSING_LANGUAGES = "The reply doesn't say which languages it used — ask the AI to follow the prompt's JSON shape."
const languageName = value => tidy(typeof value === 'string' ? value : '').toLowerCase()
const languageNames = value => [...new Set((Array.isArray(value) ? value : []).map(languageName).filter(Boolean))]

// The cards of one reply, in time order within each level. Cards that can't
// be used are counted by reason. Throws an ExchangeError for a reply that is
// not usable at all.
export function reviewMediaReply(text, { language, cues }) {
  const blocks = readExchanges(text, { type: EXCHANGE_TYPE, language })
  const levels = emptyLevels(), dropped = {}
  const lineNotes = { shortened: 0, kept: 0 }
  let title = ''
  const languages = { mediaLanguages: [], cardLanguages: [], front: '', back: '' }
  for (const block of blocks) {
    if (!plainObject(block.levels)) throw new ExchangeError('The block has no "levels".')
    title = title || tidy(block.title)
    // The languages the AI says it saw and used are part of the reply.
    const media = languageNames(block.mediaLanguages), cards = languageNames(block.cardLanguages).slice(0, 2)
    if (!media.length || !cards.length) throw new ExchangeError(MISSING_LANGUAGES)
    const front = languageName(block.front), back = languageName(block.back)
    if (cards.length > 1 && !(cards.includes(front) && cards.includes(back))) {
      throw new ExchangeError('The reply has two card languages but does not say which one the front and the back use — ask the AI to follow the prompt\'s JSON shape.')
    }
    for (const name of media) if (!languages.mediaLanguages.includes(name)) languages.mediaLanguages.push(name)
    if (!languages.cardLanguages.length) Object.assign(languages, { cardLanguages: cards, front: cards.length > 1 ? front : cards[0], back: cards.length > 1 ? back : cards[0] })
    for (const level of LEVELS) {
      const list = block.levels[level.key]
      if (list == null) continue
      if (!Array.isArray(list)) throw new ExchangeError(`"${level.key}" must be a list of cards.`)
      for (const raw of list) {
        const { card, reason, lineNotes: notes } = readCard(raw, cues)
        if (card) {
          levels[level.key].push(card)
          lineNotes.shortened += notes.shortened
          lineNotes.kept += notes.kept
        }
        else dropped[reason] = (dropped[reason] || 0) + 1
      }
    }
  }
  const review = finish(levels, dropped, title, { ...languages, lineNotes })
  if (!countCards(review)) {
    const reasons = Object.keys(dropped).join('; ')
    throw new ExchangeError(`None of the cards can be used${reasons ? `: ${reasons}` : '.'}`)
  }
  return review
}

export const countCards = review => LEVELS.reduce((sum, level) => sum + review.levels[level.key].length, 0)
export const countDropped = review => Object.values(review.dropped).reduce((sum, n) => sum + n, 0)

// "3 cards skipped: time outside the media"
export const droppedProblems = review => Object.entries(review.dropped)
  .map(([reason, n]) => `${plural(n, 'card', 'cards')} skipped: ${reason}`)

// What was done to the subtitle lines of the cards: lines cut to the first
// MAX_CARD_LINES of a clip, and lines the AI changed too much, which were
// replaced by the subtitles.
export function lineProblems(review) {
  const { shortened = 0, kept = 0 } = review.lineNotes || {}
  return [
    ...(shortened ? [`${plural(shortened, 'card', 'cards')}: lines shortened to the ${MAX_CARD_LINES} nearest the clip start`] : []),
    ...(kept ? [`${plural(kept, 'line', 'lines')} changed too much — kept the subtitles`] : []),
  ]
}

// A reply with no JSON whose first lines ask something: the AI's question about the card languages. Question marks of other scripts count (? ？ ; U+037E ؟).
const isQuestion = text => String(text).split('\n').map(line => line.trim()).filter(Boolean).slice(0, 5).some(line => /[?？;\u037E\u061F]/.test(line))

// The replies of all parts as one review. `replies[i]` is the pasted text of
// part i. Each part is checked on its own: `parts[i]` says whether its reply
// is usable (`ok`), why not (`error`), or that nothing is pasted yet. All parts
// must use the card languages of the first usable part.
export function reviewParts(replies, { language, cues, total }) {
  const reviews = []
  let first = null
  const parts = Array.from({ length: total }, (_, i) => {
    const text = replies[i]
    if (!text || !String(text).trim()) return { ok: false, empty: true }
    const who = total > 1 ? `Reply part ${i + 1}` : 'The reply'
    try {
      const review = reviewMediaReply(text, { language, cues })
      if (first && !sameCardLanguages(first.review, review)) {
        return { ok: false, error: `Part ${i + 1} used ${describeCards(review)}, part ${first.part + 1} used ${describeCards(first.review)} — paste it again or ask the AI to use ${describeCards(first.review, true)}.` }
      }
      if (!first) first = { review, part: i }
      reviews.push(review)
      return { ok: true, cards: countCards(review) }
    } catch (error) {
      if (!(error instanceof ExchangeError)) throw error
      const noBlock = /^No Cupitor block found/.test(error.message)
      // The AI first asks which languages the cards should be in; its question is not a reply.
      if (noBlock && !String(text).includes('{') && isQuestion(text)) {
        return { ok: false, question: true, error: "That's the AI's question — answer it in the chat, then paste the reply with the cards." }
      }
      return { ok: false, error: noBlock ? `${who} isn't valid JSON — paste it again.` : `${who} can't be used: ${error.message} Paste it again.` }
    }
  })
  return { parts, merged: reviews.length ? mergeReviews(reviews) : null }
}

export function mergeReviews(reviews) {
  const levels = emptyLevels(), dropped = {}
  for (const review of reviews) {
    for (const level of LEVELS) levels[level.key].push(...review.levels[level.key])
    for (const [reason, n] of Object.entries(review.dropped)) dropped[reason] = (dropped[reason] || 0) + n
  }
  const { cardLanguages, front, back } = reviews[0]
  const sum = key => reviews.reduce((total, review) => total + ((review.lineNotes || {})[key] || 0), 0)
  return finish(levels, dropped, reviews.map(review => review.title).find(Boolean) || '',
    { mediaLanguages: [...new Set(reviews.flatMap(review => review.mediaLanguages))], cardLanguages, front, back,
      lineNotes: { shortened: sum('shortened'), kept: sum('kept') } })
}

// ---- Languages ----------------------------------------------------------------

const capital = name => { const text = String(name || '').trim(); return text ? text[0].toUpperCase() + text.slice(1) : '' }
// A language the AI named (a name or a code, any case) against one the app expects.
const isLanguage = (value, { name, code }) => {
  const text = String(value || '').trim().toLowerCase()
  return !!text && (text === String(name || '').toLowerCase() || (!!code && (text === code.toLowerCase() || text.startsWith(code.toLowerCase() + '-'))))
}
const listOf = names => names.map(capital).join(' and ')

// What the AI says about the languages, set against what the app expects:
// `learning` {name, code} the language being learned, `reply` {name, code} the
// language the cards are usually written in. `mismatches` need a choice before
// Create. Cards the learner chose to have in the media's language only are
// just noted; cards in neither language are a mismatch.
export function languageCheck({ review, learning, reply }) {
  const mismatches = [], notes = []
  const media = review.mediaLanguages, cards = review.cardLanguages
  if (!media.some(value => isLanguage(value, learning))) {
    mismatches.push(`The AI says this media is in ${listOf(media)}, but you're learning ${capital(learning.name)}.`)
  }
  if (!cards.some(value => isLanguage(value, reply))) {
    const text = `Cards are in ${listOf(cards)}, not your reply language (${capital(reply.name)}).`
    ;(cards.some(value => isLanguage(value, learning)) ? notes : mismatches).push(text)
  }
  return { mismatches, notes }
}

// The read-aloud languages: the front and the back of the cards in the languages
// the AI wrote them in, the lines in the media's language. `localeOf(name)`
// gives a locale for a language name, or ''.
export function languageLocales({ review, localeOf }) {
  return { front: localeOf(review.front), back: localeOf(review.back), lines: localeOf(review.mediaLanguages[0]) }
}

// ---- Folder and playlists ----------------------------------------------------

// A folder name has no slashes.
export function folderNameFor(title) {
  const name = String(title || '').normalize('NFC').replace(/[\u0000-\u001f\u007f\\/]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80).trim()
  return !name || name === '.' || name === '..' ? 'Media playlist' : name
}

// The card as the playlists keep it: a manual card that links the media and
// the clip, the way the player and Practice read it. `frontLocale` and
// `backLocale` (optional) are the languages the two sides are written in,
// which the app reads them aloud in.
export function cardItem(media, card, id, { frontLocale = '', backLocale = '', lines = [], linesLocale = '' } = {}) {
  const item = { manual: true, id, source: card.source, target: card.target, enabled: true, mediaUrl: media.url }
  if (frontLocale) item.sourceTtsLocale = frontLocale
  if (backLocale) item.targetTtsLocale = backLocale
  // The clip's subtitle lines, in the media's language, shown with the card.
  if (lines.length) item.clipLines = lines
  if (lines.length && linesLocale) item.clipLinesLanguage = linesLocale
  if (media.kind === 'youtube') Object.assign(item, { mediaKind: 'youtube', mediaVideoId: media.id, startTimestamp: card.start, endTimestamp: card.end })
  else if (media.kind === 'spotify') Object.assign(item, { mediaKind: 'spotify', spotifyClipRanges: [{ url: media.url, start: card.start, end: card.end }] })
  else if (media.kind === 'local') Object.assign(item, { mediaKind: 'local', mediaVideoId: media.url, startTimestamp: card.start, endTimestamp: card.end })
  else if (media.kind === 'file') Object.assign(item, { mediaKind: 'file', mediaFileType: media.fileType, startTimestamp: card.start, endTimestamp: card.end })
  else Object.assign(item, { mediaKind: 'link', startTimestamp: card.start, endTimestamp: card.end })
  return item
}

// One folder named after the media, one playlist per level that has ticked
// cards. Playlist names are unique across the app, so each starts with the
// title.
// `frontLocale`, `backLocale`: read-aloud languages of the two sides; `linesLocale`: of the lines;
// `localeOf(name)`: a language name's locale (for lines that name their own);
// `useOriginal`: ids of cards that keep the subtitles' own text.
export function buildPlan({ media, title, review, unticked = new Set(), useOriginal = new Set(), newId, frontLocale = '', backLocale = '', linesLocale = '', localeOf = () => '' }) {
  const folder = folderNameFor(title)
  const playlists = LEVELS.map(level => ({
    level: level.key, name: `${folder} - ${level.suffix}`,
    cards: review.levels[level.key].filter(card => !unticked.has(card.id)),
  })).filter(playlist => playlist.cards.length)
    .map(playlist => ({ ...playlist, items: playlist.cards.map(card => cardItem(media, card, newId(), { frontLocale, backLocale, linesLocale,
      lines: storedLines((card.lines || []).map(line => ({ ...line, lang: line.language ? localeOf(line.language) : '' })), { useOriginal: useOriginal.has(card.id) }) })) }))
  return { folder, link: media.url, mediaLanguages: review.mediaLanguages, playlists }
}

// The names an import of this folder would use, whether or not it fills them.
const planNames = plan => LEVELS.map(level => `${plan.folder} - ${level.suffix}`)

// Where the plan's names are already taken. A playlist this importer made for
// the same media, in the same folder, can be replaced (`replace`); any other
// playlist with such a name is not ours to touch (`blocked`).
export function planConflicts(playlists, plan) {
  const replace = [], blocked = []
  for (const name of planNames(plan)) {
    if (!Object.prototype.hasOwnProperty.call(playlists || {}, name)) continue
    const rec = playlists[name]
    const ours = rec && rec.folder === plan.folder && rec.aiMedia && rec.aiMedia.link === plan.link && !rec.readOnly && !rec.external
    ;(ours ? replace : blocked).push(name)
  }
  return { replace, blocked }
}

const MANUAL_ST = 'Manual'
const MANUAL_W = 'Card'

// `app`: { playlists(), ensureFolder(path), createPlaylist(name, {folder}) → boolean,
// removePlaylist(name) → boolean, renamePlaylist(from, to) → boolean, save(name, {added}) }.
// The new playlists are made under temporary names first. Only when all of
// them exist are the earlier ones (with `replace`) removed and the new ones
// renamed, so a failure leaves what was there.
export function importPlan(app, plan, { replace = false } = {}) {
  const { replace: old, blocked } = planConflicts(app.playlists(), plan)
  if (blocked.length) throw new ExchangeError(`"${blocked[0]}" already exists and was not made by this import. Choose another folder name.`)
  if (old.length && !replace) throw new ExchangeError(`"${old[0]}" already exists.`)
  app.ensureFolder(plan.folder)
  const made = []
  const undo = () => { for (const item of made.reverse()) app.removePlaylist(item.temp) }
  const tempName = name => {
    let temp = `${name} (importing)`
    for (let n = 2; Object.prototype.hasOwnProperty.call(app.playlists(), temp); n++) temp = `${name} (importing ${n})`
    return temp
  }
  for (const playlist of plan.playlists) {
    const temp = tempName(playlist.name)
    if (!app.createPlaylist(temp, { folder: plan.folder })) { undo(); throw new ExchangeError(`Could not create the playlist "${playlist.name}". Nothing was changed.`) }
    made.push({ temp, playlist })
    const rec = app.playlists()[temp]
    if (!rec.items) rec.items = {}
    rec.aiMedia = { link: plan.link, mediaLanguages: plan.mediaLanguages }
    playlist.added = 0
    for (const item of playlist.items) if (insertRecordingItem(rec.items, MANUAL_ST, MANUAL_W, item)) playlist.added++
    rec.updatedAt = Date.now()
  }
  for (const name of old) {
    if (!app.removePlaylist(name)) { undo(); throw new ExchangeError(`Could not replace "${name}". Nothing was changed.`) }
  }
  const created = []
  for (const { temp, playlist } of made) {
    if (!app.renamePlaylist(temp, playlist.name)) throw new ExchangeError(`Could not name the playlist "${playlist.name}"; it is saved as "${temp}".`)
    app.save(playlist.name, { added: playlist.added })
    created.push({ name: playlist.name, level: playlist.level, count: playlist.added })
  }
  return { folder: plan.folder, created, replaced: old }
}

export function summaryText(summary, dropped = 0) {
  const parts = summary.created.map(item => `${item.name.slice(summary.folder.length + 3)} (${plural(item.count, 'card', 'cards')})`)
  return `Created the folder "${summary.folder}" with ${parts.join(', ')}.` +
    (dropped ? ` ${plural(dropped, 'card was', 'cards were')} skipped.` : '') + ' Press Sync to save them to GitHub.'
}

// ---- Draft -------------------------------------------------------------------

export const DRAFT_VERSION = 2
// One record holds the drafts: the one in use and a few recent ones, with a
// size limit, so drafts never crowd out what else this device keeps.
export const MAX_DRAFTS = 3
export const MAX_DRAFT_CHARS = 1500000
const stepOf = value => Number.isInteger(value) && value >= 1 && value <= 4 ? value : 1

function normalizeDraft(value) {
  if (!plainObject(value) || typeof value.id !== 'string' || !value.id) return null
  return { id: value.id, link: String(value.link || ''), title: String(value.title || ''), step: stepOf(value.step),
    part: Math.max(0, value.part | 0), source: String(value.source || ''), fileName: String(value.fileName || ''),
    cues: String(value.cues || ''), needsSubtitles: !!value.needsSubtitles,
    replies: Array.isArray(value.replies) ? value.replies.map(text => String(text || '')) : [],
    unticked: Array.isArray(value.unticked) ? value.unticked.map(String) : [],
    originals: Array.isArray(value.originals) ? value.originals.map(String) : [], savedAt: Number(value.savedAt) || 0 }
}

function readStore(store, key) {
  try {
    const value = JSON.parse(store.getItem(key) || 'null')
    if (!plainObject(value) || value.v !== DRAFT_VERSION || !Array.isArray(value.drafts)) return []
    return value.drafts.map(normalizeDraft).filter(Boolean)
  } catch (_) { return [] }
}

// Keep `draft` (found by `draft.id`: the media's link, or an id for a local
// file that has none) as the newest. Returns { ok, dropped, withoutSubtitles }:
// `ok` false when the device refused to store it (full).
export function saveDraft(store, key, draft) {
  const next = normalizeDraft(draft && { ...draft, savedAt: Date.now() })
  if (!next) return { ok: false, dropped: 0, withoutSubtitles: false }
  let drafts = [...readStore(store, key).filter(item => item.id !== next.id), next].slice(-MAX_DRAFTS)
  const write = list => { store.setItem(key, JSON.stringify({ v: DRAFT_VERSION, drafts: list })); return true }
  const size = list => JSON.stringify(list).length
  let dropped = 0
  while (drafts.length > 1 && size(drafts) > MAX_DRAFT_CHARS) { drafts = drafts.slice(1); dropped++ }
  let withoutSubtitles = false
  if (size(drafts) > MAX_DRAFT_CHARS && next.cues) {
    drafts = [{ ...next, cues: '', needsSubtitles: true }]
    withoutSubtitles = true
  }
  try { return { ok: write(drafts), dropped: Math.max(0, dropped), withoutSubtitles } } catch (_) { /* full: try a smaller record */ }
  try {
    return { ok: write([{ ...next, cues: '', needsSubtitles: !!next.cues || next.needsSubtitles }]), dropped: drafts.length - 1, withoutSubtitles: !!next.cues }
  } catch (_) { return { ok: false, dropped: 0, withoutSubtitles: false } }
}

export function loadDraft(store, key, id) {
  return readStore(store, key).find(item => item.id === id) || null
}

// The draft saved last.
export function loadLastDraft(store, key) {
  const drafts = readStore(store, key)
  return drafts.length ? drafts[drafts.length - 1] : null
}

export function clearDraft(store, key, id) {
  try {
    const left = readStore(store, key).filter(item => item.id !== id)
    if (left.length) store.setItem(key, JSON.stringify({ v: DRAFT_VERSION, drafts: left }))
    else store.removeItem(key)
  } catch (_) { /* nothing to clear */ }
}

// Earlier versions kept one record per link; those are removed.
export function pruneLegacyDrafts(store, legacyStart) {
  try {
    const names = []
    for (let i = 0; i < store.length; i++) names.push(store.key(i))
    for (const name of names) if (name && name.startsWith(legacyStart)) store.removeItem(name)
  } catch (_) { /* nothing to prune */ }
}
