import { lineStillMatchesItem, itemsBrokenByLineEdit } from './subtitle-edit-items.js'

const t = s => ({ ordinal: s })
const lines = texts => texts.map((text, i) => ({ index: String(i + 1), text, start: t(i * 2 + 1), end: t(i * 2 + 3) }))
const clip = (over = {}) => ({ id: 'vid1', source: 'YouTube', searchText: 'hagla|haglar|haglade', word: 'hagla',
  lineIndex: 2, timeStart: 3, timeEnd: 5, enabled: true, ...over })

describe('lineStillMatchesItem', () => {
  test('the word still on the line keeps the item', () => {
    expect(lineStillMatchesItem(clip(), 'Det börjar hagla nu.')).toBe(true)
  })
  test('another form the search found keeps the item', () => {
    expect(lineStillMatchesItem(clip(), 'Det haglade hela natten.')).toBe(true)
  })
  test('a line with neither the word nor the search drops it', () => {
    expect(lineStillMatchesItem(clip(), 'Det börjar regna.')).toBe(false)
  })
  test('a word only inside a longer word does not count', () => {
    expect(lineStillMatchesItem(clip({ searchText: 'hagla', word: 'hagla' }), 'Haglaregn.')).toBe(false)
  })
  test('case and formatting tags do not matter', () => {
    expect(lineStillMatchesItem(clip(), '<i>HAGLA</i> nu')).toBe(true)
  })
  test('a phrase found across two lines is checked across both', () => {
    const item = clip({ searchText: 'ta efter', word: 'ta efter' })
    expect(lineStillMatchesItem(item, 'Du ska ta', 'efter mig.')).toBe(true)
    expect(lineStillMatchesItem(item, 'Du ska gå', 'efter mig.')).toBe(false)
  })
  test('a regex search is matched as the regex', () => {
    const item = clip({ searchText: 'hag.a', word: 'hagla' })
    expect(lineStillMatchesItem(item, 'en hagga storm')).toBe(true)
  })
  test('an item with nothing to match by is kept', () => {
    expect(lineStillMatchesItem(clip({ searchText: '', word: '' }), 'Vad som helst')).toBe(true)
  })
})

describe('itemsBrokenByLineEdit', () => {
  const before = lines(['En kväll.', 'Det börjar hagla.', 'En stor väljarkår.'])
  const after = lines(['En kväll.', 'Det börjar regna.', 'En stor väljarkår.'])
  const recs = (item, extra = {}) => ({ Mine: { items: { [item.searchText]: { [item.word]: [item] } }, ...extra } })

  test('an item on the corrected line that lost its word is reported', () => {
    const item = clip()
    expect(itemsBrokenByLineEdit(recs(item), { link: 'vid1', lineIndex: 2, before, after }))
      .toEqual([{ name: 'Mine', st: item.searchText, w: 'hagla', item }])
  })
  test('items on other lines, other videos or still matching are not', () => {
    const other = { link: 'vid1', lineIndex: 2, before, after }
    expect(itemsBrokenByLineEdit(recs(clip({ lineIndex: 3, timeStart: 5, timeEnd: 7, word: 'väljarkår', searchText: 'väljarkår' })), other)).toEqual([])
    expect(itemsBrokenByLineEdit(recs(clip({ id: 'vid2' })), other)).toEqual([])
    const kept = lines(['En kväll.', 'Det börjar hagla hårt.', 'En stor väljarkår.'])
    expect(itemsBrokenByLineEdit(recs(clip()), { ...other, after: kept })).toEqual([])
  })
  test('cards, virtual, read-only and external playlists are left alone', () => {
    const args = { link: 'vid1', lineIndex: 2, before, after }
    expect(itemsBrokenByLineEdit(recs(clip({ manual: true })), args)).toEqual([])
    for (const flag of ['virtual', 'readOnly', 'external']) {
      expect(itemsBrokenByLineEdit(recs(clip(), { [flag]: true }), args)).toEqual([])
    }
  })
  test('an item saved from the English track is not judged by the study-language line', () => {
    // Line 2's number and time, but the search was in English.
    const item = clip({ searchText: 'hail', word: 'hail' })
    expect(itemsBrokenByLineEdit(recs(item), { link: 'vid1', lineIndex: 2, before, after })).toEqual([])
  })
  test('an item that did not match its line before is left alone', () => {
    const starred = clip({ searchText: 'Starred', word: '' })
    const typo = lines(['En kväll.', 'Det börjar regna.', 'En stor väljarkår.'])
    const fixed = lines(['En kväll.', 'Det börjar regna!', 'En stor väljarkår.'])
    expect(itemsBrokenByLineEdit(recs(starred), { link: 'vid1', lineIndex: 2, before: typo, after: fixed })).toEqual([])
    expect(itemsBrokenByLineEdit(recs(clip()), { link: 'vid1', lineIndex: 2, before: typo, after: fixed })).toEqual([])
  })
  test('an item whose stored number shifted is found by its time and word', () => {
    // Saved as line 5, but the file was renumbered: its clip and word are on line 2.
    const item = clip({ lineIndex: 5 })
    expect(itemsBrokenByLineEdit(recs(item), { link: 'vid1', lineIndex: 2, before, after }).map(b => b.item)).toEqual([item])
  })
})
