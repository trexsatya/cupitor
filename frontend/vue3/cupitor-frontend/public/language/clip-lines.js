// The subtitle lines stored on a card that points at a clip of media: what
// the speaker says, in the media's language. A line may have been corrected
// (a misheard word fixed); `original` then holds the subtitle file's text, and
// the words that differ are marked so they can be checked.
const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
// Case and punctuation around a word are not a correction.
const normWord = word => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase()
const wordsOf = text => String(text == null ? '' : text).split(/\s+/).filter(Boolean)

// The words of `text` with, for each word that is not in `original`, the
// original words it replaces (`fix`; '' when the word was added). Words that
// belong to one correction share its `run`.
export function diffWords(original, text) {
  const before = wordsOf(original), after = wordsOf(text)
  const same = (i, j) => normWord(before[i]) === normWord(after[j])
  const table = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0))
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) table[i][j] = same(i, j) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  }
  const tokens = after.map(word => ({ word, fix: null, run: -1 }))
  let i = 0, j = 0, run = -1, open = false, dropped = []
  const close = () => { open = false; dropped = [] }
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && same(i, j)) { close(); i++; j++ }
    else if (j < after.length && (i === before.length || table[i][j + 1] >= table[i + 1][j])) {
      if (!open) { open = true; run++; dropped = [] }
      tokens[j].run = run
      tokens[j].fix = dropped
      j++
    } else {
      if (!open) { open = true; run++; dropped = [] }
      dropped.push(before[i])
      i++
    }
  }
  for (const token of tokens) if (token.fix) token.fix = token.fix.join(' ')
  // A word before its run's deletions were counted still shares the same array.
  return { tokens, corrected: new Set(tokens.filter(token => token.fix !== null).map(token => token.run)).size }
}

// How many words differ between a subtitle line and a corrected line, and their
// share of the longer of the two. A correction of a misheard word is small; a
// rewrite changes most of the line.
export function changeSize(original, text) {
  const before = wordsOf(original).length, after = wordsOf(text).length
  const changedAfter = diffWords(original, text).tokens.filter(token => token.fix !== null).length
  const common = after - changedAfter
  const changed = Math.max(changedAfter, before - common)
  const longest = Math.max(before, after)
  return { changed, share: longest ? changed / longest : 0 }
}

// The line's text as HTML, each corrected run in a mark that carries the original.
export function lineHtml(line) {
  if (!line.original) return escapeHtml(line.text)
  const { tokens } = diffWords(line.original, line.text)
  const out = []
  for (let n = 0; n < tokens.length; n++) {
    const token = tokens[n]
    if (token.fix === null) { out.push(escapeHtml(token.word)); continue }
    const words = [token.word]
    while (n + 1 < tokens.length && tokens[n + 1].run === token.run) words.push(tokens[++n].word)
    const original = tokens[n].fix || ''
    const note = original ? `Subtitles said: ${original}` : 'Not in the subtitles'
    out.push(`<span class="clip-fix" data-original="${escapeHtml(original)}" title="${escapeHtml(note)}">${escapeHtml(words.join(' '))}</span>`)
  }
  return out.join(' ')
}

export const hasCorrections = lines => Array.isArray(lines) && lines.some(line => line.original)

// The lines as stored on a card: with `useOriginal` the subtitle file's text,
// without corrections.
export function storedLines(lines, { useOriginal = false } = {}) {
  return (lines || []).map(({ start, end, text, original, lang }) => {
    const line = { start, end, text: useOriginal && original ? original : text }
    if (original && !useOriginal) line.original = original
    if (lang) line.lang = lang
    return line
  })
}

// Block of a card's lines for the Player and Practice; '' when it has none.
// `lang`: the language tag of the lines (a line's own `lang` wins).
export function clipLinesHtml(lines, lang = '') {
  if (!Array.isArray(lines) || !lines.length) return ''
  const attr = value => (value ? ` lang="${escapeHtml(value)}"` : '')
  return `<div class="clip-lines"${attr(lang)}>${lines.map(line => `<div class="clip-line"${attr(line.lang)}>${lineHtml(line)}</div>`).join('')}</div>`
}
