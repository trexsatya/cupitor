// AI exchange adapter for Edit with AI on word maps: write the open map (and,
// when growing, a part of a vocabulary category) as a file for an AI, and read
// the AI's changes-only answer. Pure functions; the window decides what to
// apply.
import { aiReplyLanguageLine } from './ai-reply-language.js'
import { ExchangeError, exchangeFileText, findJsonObjects, newExportId, safeFileName } from './ai-exchange.js'
import { RELATIONS } from './word-map-model.js'
import { stripExpansionMarkers } from './vocab-search.js'

export { JOBS } from './ai-word-map-parts.js'

const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const title = text => String(text ?? '').replace(/^./u, c => c.toLocaleUpperCase())
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
const copy = value => JSON.parse(JSON.stringify(value))

// The rules travel inside the file, so any AI chat can follow them. The
// templates' "…" and "[…]" are not valid JSON, so an AI quoting them is never
// read as its answer.
export function wordMapInstructions({ language, scope, exportId, replyLanguage }) {
  const header = JSON.stringify({ cupitor: 'word-map', version: 1, language, scope, exportId })
  return [
    'This is a word map from the Cupitor language app. Change it as the learner asks in "scope", following these rules.',
    aiReplyLanguageLine(replyLanguage, "the map's words"),
    '"scope.jobs" says what the learner asked for: "grow" adds words from "material", "fix" fixes words, notes and connections, "images" adds image links and lookups, and "tidy" moves words and changes shapes and colours. Change nothing else, unless "scope.request" asks for it. If "scope.jobs" is empty, do only what "scope.request" asks.',
    'Each "material" line is "(English hint)|form|form|". When growing, add at most "scope.maxNewWords" words, only from "material" lines that fit the map\'s topic, and connect each new word to at least one word. A new word\'s "word" is the line\'s first form, its "note" the English hint, and its "lookup" the line\'s forms joined with |.',
    `Reply with this JSON, as a .json file to download if you can create files, otherwise in one code block: ${header.slice(0, -1)},"nodes":[…],"edges":[…]}`,
    'List only changes. Words and connections you leave out stay as they are.',
    'A new word: {"id":"new1","word":"…","x":…,"y":…}, with an id that isn\'t in the map. Add "note", "lookup", "shape", "color" or "images" when it needs them.',
    'A changed word: its "id" plus only the fields that change. A removed word: {"id":"…","remove":true}; its connections go with it.',
    'A new connection: {"from":"…","to":"…","relation":"…"}, with no "id". It may use a new word\'s id.',
    'A changed connection: its "id" plus only the fields that change, never "from" or "to". A removed connection: {"id":"…","remove":true}.',
    `A new connection's "relation" is one of: ${RELATIONS.join(', ')}. Keep a connection's existing relation unless it is wrong.`,
    '"images" are https:// links to image files, never image data.',
    'Keep "x" between 200 and 2200 and "y" between 100 and 1500, with about 400 between words in a row and 140 between rows. Don\'t change the map\'s name or folder.',
  ]
}

export function wordMapMessage({ mapName, copied }) {
  return `Please edit my word map "${mapName}" by following the instructions in ${copied ? 'the text below' : 'the attached file'}. Reply with a file if you can.`
}

export function exportWordMap({ language, replyLanguage, map, jobs, category, maxNewWords, request, part, parts, material }) {
  const exportId = newExportId()
  const growing = jobs.includes('grow')
  const scope = { map: map.name, jobs: [...jobs] }
  if (growing) Object.assign(scope, { category, part, parts, maxNewWords })
  const wanted = String(request ?? '').trim()
  if (wanted) scope.request = wanted
  const envelope = { cupitor: 'word-map', version: 1, language, scope, exportId, map: { nodes: map.nodes, edges: map.edges } }
  // Expansion markers are the vocabulary file's own syntax, not words.
  if (growing) envelope.material = material.map(line => stripExpansionMarkers(line))
  const items = [...map.nodes.map(node => [`node:${node.id}`, copy(node)]), ...map.edges.map(edge => [`edge:${edge.id}`, copy(edge)])]
  return {
    exportId,
    fileName: safeFileName(`${map.name} - word map edit${growing && parts ? ` ${part} of ${parts}` : ''}`) + '.json',
    text: exchangeFileText(wordMapInstructions({ language, scope, exportId, replyLanguage }), envelope),
    items,
  }
}

const NOT_AN_ANSWER = "This doesn't look like a word map answer from the AI. Import the file it made, or paste its whole answer."

export function readWordMapAnswer(text, { language }) {
  const found = findJsonObjects(text, value => value.cupitor === 'word-map' && Number(value.version) === 1)
  // The downloaded file (alone or after the copied message) carries the rules
  // and the map; the AI's answer carries neither.
  const blocks = found.filter(block => !('instructions' in block) && !('map' in block))
  if (!found.length) throw new ExchangeError(NOT_AN_ANSWER)
  if (!blocks.length) {
    throw new ExchangeError("This is the file you gave the AI, not its answer. Paste the AI's answer, or import the file it made.")
  }
  for (const block of blocks) {
    if (typeof block.language !== 'string' || !block.language.trim()) throw new ExchangeError(NOT_AN_ANSWER)
    if (!sameText(block.language, language)) {
      throw new ExchangeError(`This answer is for your ${title(block.language.trim())} word maps, but you're learning ${title(language)}.`)
    }
  }
  if (new Set(blocks.map(block => block.exportId ?? '')).size > 1) {
    throw new ExchangeError('This answer mixes two files. Paste the answer for one file at a time.')
  }
  return {
    exportId: blocks[0].exportId,
    scope: plainObject(blocks[0].scope) ? blocks[0].scope : {},
    nodes: blocks.flatMap(block => (Array.isArray(block.nodes) ? block.nodes : [])),
    edges: blocks.flatMap(block => (Array.isArray(block.edges) ? block.edges : [])),
  }
}

// An answer is for the open map when its download was of this map; without
// the download on this device, the map's name in the answer has to match.
export function otherMapMessage({ found, scopeMap, map }) {
  const refusal = name => `This answer is for "${name}". Open that map in Word maps first.`
  if (found) return found.entry.mapId === map.id ? '' : refusal(found.entry.mapName)
  if (typeof scopeMap !== 'string' || !scopeMap.trim()) return ''
  return sameText(scopeMap, map.name) ? '' : refusal(scopeMap.trim())
}
