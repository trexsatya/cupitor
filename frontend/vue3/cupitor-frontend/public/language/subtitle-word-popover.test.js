// The subtitle word popover: each action shows only when the subject has its
// feature. In music, the playing chord opens it with Star / Unstar only.
const fs = require('fs')
const path = require('path')
const $ = require('jquery')

const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
const slice = (from, to) => {
  const begin = source.indexOf(from)
  const end = source.indexOf(to, begin + 1)
  if (begin < 0 || end < begin) throw new Error('Missing code: ' + from)
  return source.slice(begin, end)
}

function load({ music }) {
  const can = feature => !music || !['dictionary', 'translation'].includes(feature)
  const calls = { add: [], remove: [] }
  window.starredLines = []
  const fns = new Function('$', '_can', 'isMusicSubject', 'getLangFromUrl', 'getSwedishDictionaryUrl', 'addStarredLine', 'removeStarredLine',
    'chordLinesFrom', 'chordsHtml', 'chordDisplayModel',
    'let _chordLinesFor = null, _chordLines = [];\n' +
    slice('// Each action shows only when the subject has its feature.', 'function getWikiLinkSpecial(') +
    slice('function _renderPlayerChords(', 'const renderSubtitles =') +
    '; return { _showSubtitleWordPopover, _renderPlayerChords }')(
    $, can, () => !!music, () => ({ code: music ? 'music' : 'sv', definition: {} }),
    () => (music ? '' : 'https://so.example/'), i => calls.add.push(i), i => calls.remove.push(i),
    () => [], () => ({ now: '<span class="chord">Am</span>', next: '' }), () => ({}))
  return { ...fns, calls }
}
const shown = sel => $(sel).length === 1 && $(sel)[0].style.display !== 'none'
const pop = '#subtitleWordPopoverSpecial'

beforeEach(() => { document.body.innerHTML = '<div id="chordTrack"></div><div id="sv-sub"></div><div id="chordNow"></div><div id="chordNext"></div>' })

describe('Language subject', () => {
  test('given a word in a line, then all actions show, with Mark', () => {
    const h = load({ music: false })
    h._showSubtitleWordPopover(0, 0, 'hej', 'https://wiki', '4', 'sv')
    for (const action of ['search-here', 'search-wiki', 'search-so', 'google-translate']) expect(shown(`${pop} [data-action="${action}"]`)).toBe(true)
    expect($(`${pop}-add-favorite`).text()).toBe('Mark (hej)')
  })
  test('given a word with no line, then the lookup popover still opens', () => {
    const h = load({ music: false })
    h._showSubtitleWordPopover(0, 0, 'hej', 'https://wiki', null, 'sv')
    expect($('#subtitleWordPopover').attr('hidden')).toBeUndefined()
  })
})

describe('Music subject', () => {
  test('given the playing chord, when it is clicked, then only Star shows and it stars the line', () => {
    const h = load({ music: true })
    h._renderPlayerChords({ index: '7', ts: 1 })
    const chord = $('#chordNow .chord')
    expect(chord.hasClass('link-special')).toBe(true)
    expect(chord.attr('data-index')).toBe('7')
    h._showSubtitleWordPopover(0, 0, 'Am', '', chord.attr('data-index'), 'sv')
    for (const action of ['search-here', 'search-wiki', 'search-so', 'google-translate']) expect(shown(`${pop} [data-action="${action}"]`)).toBe(false)
    expect($(`${pop}-add-favorite`).text()).toBe('Star (Am)')
    $(`${pop}-add-favorite`).trigger('click')
    expect(h.calls.add).toEqual(['7'])
  })
  test('given a starred line, then the popover offers Unstar', () => {
    const h = load({ music: true })
    window.starredLines = ['7']
    h._showSubtitleWordPopover(0, 0, 'Am', '', '7', 'sv')
    expect($(`${pop}-add-favorite`).text()).toBe('Unstar (Am)')
    $(`${pop}-add-favorite`).trigger('click')
    expect(h.calls.remove).toEqual(['7'])
  })
  test('given a word with no line, then no popover opens', () => {
    const h = load({ music: true })
    h._showSubtitleWordPopover(0, 0, 'Am', '', null, 'sv')
    expect($('#subtitleWordPopover').length).toBe(0)
  })
})
