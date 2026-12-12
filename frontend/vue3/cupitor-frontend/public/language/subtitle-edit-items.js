// Playlist items that a subtitle correction leaves without their word.
//
// A playlist item is a clip saved from a search: a video (`id`), the line the
// search matched (`lineIndex`, plus the clip's time window), the search it
// came from (`searchText`, word forms already expanded) and the word shown
// for it (`word`). A line "matches" an item when it has the item's word, or
// one of the forms its search looked for, as a whole word. When a correction
// turns a matching line into one that does not, the clip no longer shows
// what it was saved for.
//
// Only that change counts. A line that did not match before (an item saved
// from the English track, whose line number names a different line here; a
// Starred clip; a line renumbered since) is not the item's line to judge.
//
// Pure: given recordings and parsed subtitle lines, it only reports.
import { isManualItem } from './recordings-merge.js'
import { locateItemCue, phraseFoundInTexts } from './renderer/playing-ui-vm.js'
import { withWordBoundaries, relaxSpaces, isRegExp } from './search-text.js'
import { compileRegex, hasPhraseWhitespace } from './regex-pattern.js'

const plain = text => String(text == null ? '' : text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

function searchMatches(pattern, text) {
  try {
    if (compileRegex(relaxSpaces(withWordBoundaries(pattern)), 'i').test(text)) return true
  } catch (_) {}
  // A search typed as a regex was not bounded to whole words. Word forms
  // joined with | are an ordinary search, not a regex.
  if (isRegExp(pattern.replace(/\|/g, ''))) {
    try { return compileRegex(relaxSpaces(pattern), 'i').test(text) } catch (_) {}
  }
  return false
}

// Whether `line` (the corrected text) still matches `item`. `nextLine` is the
// line after it: a phrase the search found across two lines is saved on the
// first of them. An item with nothing to match by is kept.
export function lineStillMatchesItem(item, line, nextLine = '') {
  const word = String(item?.word || '').trim()
  const search = String(item?.searchText || '').trim()
  if (!word && !search) return true
  const text = plain(line)
  const both = plain(text + ' ' + plain(nextLine))
  if (word) {
    if (phraseFoundInTexts([text], word)) return true
    if (hasPhraseWhitespace(word) && phraseFoundInTexts([both], word)) return true
  }
  if (search) {
    if (searchMatches(search, text)) return true
    if (hasPhraseWhitespace(search) && searchMatches(search, both)) return true
  }
  return false
}

// Every item in the user's own playlists whose line was the corrected one,
// matched it before the correction, and does not match it now. `before` and
// `after` are the video's parsed subtitle lines ({index, text, start, end})
// before and after the edit.
// Returns [{name, st, w, item}]. Virtual playlists hold no items of their
// own, and the other user's playlists are not ours to change.
export function itemsBrokenByLineEdit(recordings, { link, lineIndex, before, after }) {
  const out = []
  if (!recordings || !link || !Array.isArray(before) || !Array.isArray(after)) return out
  const edited = String(lineIndex)
  const at = after.findIndex(l => l && String(l.index) === edited)
  const was = before.findIndex(l => l && String(l.index) === edited)
  if (at < 0 || was < 0) return out
  const line = after[at].text, next = after[at + 1] ? after[at + 1].text : ''
  const oldLine = before[was].text, oldNext = before[was + 1] ? before[was + 1].text : ''
  for (const [name, pl] of Object.entries(recordings)) {
    if (!pl || pl.virtual || pl.readOnly || pl.external || !pl.items) continue
    for (const [st, words] of Object.entries(pl.items)) {
      for (const [w, list] of Object.entries(words || {})) {
        for (const item of Array.isArray(list) ? list : []) {
          if (!item || isManualItem(item) || item.id !== link) continue
          // The line the item was saved on, found as playback finds it (its
          // number can have shifted when captures were stitched in).
          const pos = locateItemCue(before, item)
          if (pos < 0 || String(before[pos].index) !== edited) continue
          if (lineStillMatchesItem(item, oldLine, oldNext) && !lineStillMatchesItem(item, line, next)) {
            out.push({ name, st, w, item })
          }
        }
      }
    }
  }
  return out
}
