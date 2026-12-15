// The music app's score and sound modules load only when a music clip card is
// shown, so other subjects never download them.
const fs = require('node:fs')
const path = require('node:path')

const HEAVY = ['notation-panel.js', 'music-render.js', 'music-player.js', 'music-index.js', 'music-embellish-xml.js']

// Every module language.js loads before it runs: static imports and
// re-exports, followed through each file. Dynamic import() is left out.
function staticGraph(entry) {
  const seen = new Set()
  const walk = file => {
    if (seen.has(file) || !fs.existsSync(file)) return
    seen.add(file)
    const code = fs.readFileSync(file, 'utf8')
    const re = /(?:^|[;\n])\s*(?:import|export)\s+(?:[^'"()]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g
    let m
    while ((m = re.exec(code))) walk(path.resolve(path.dirname(file), m[1].split('?')[0]))
  }
  walk(entry)
  return [...seen].map(f => path.relative(path.join(__dirname, '..'), f))
}

describe('language.js keeps the music modules out of its start-up', () => {
  const graph = staticGraph(path.join(__dirname, 'language.js'))

  test('the walk finds the usual modules', () => {
    expect(graph).toContain(path.join('language', 'chord-track.js'))
    expect(graph).toContain(path.join('language', 'srt-parser.js'))
  })

  test.each(HEAVY)('%s is not loaded at start-up', name => {
    expect(graph.filter(f => path.basename(f) === name)).toEqual([])
  })

  test('the notation panel is loaded on demand', () => {
    const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
    expect(source).toMatch(/import\('\.\/notation-panel\.js'\)/)
  })
})

describe('Showing the notation panel while its module loads', () => {
  const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
  const begin = source.indexOf('// The notation panel pulls in')
  const end = source.indexOf('function _notationTick()', begin)
  const code = source.slice(begin, end).replace("import('./notation-panel.js')", '__importPanel()')
  const vm = require('node:vm')
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

  function fixture() {
    let release, fail
    const shown = []
    const el = { hidden: true, isConnected: true, textContent: '', insertBefore() {} }
    const panel = { show: it => shown.push(it), hide: jest.fn() }
    const createNotationPanel = jest.fn(() => panel)
    const imports = jest.fn(() => new Promise((res, rej) => { release = () => res({ createNotationPanel }); fail = rej }))
    const context = {
      window: { _playingRecording: true, _practiceActive: false, _recPlayCurrentItem: null },
      document: { getElementById: () => el, querySelector: () => el, body: { classList: { contains: () => false, toggle() {} } } },
      _studyDivider: { refresh() {} },
      _isMusicClipCard: it => !!(it && it.music),
      __importPanel: imports,
      _notationPlayer: null, _notationPlayerCard: null, _notationPractice: null, _notationPracticeCard: null,
      getCurrentTime: () => 0, youtubeMuteHolds: {}, _notationSaver: () => () => {}, _notationReplacer: () => () => {},
      _notationChordDeps: {}, _pracRecFreshListen() {}, console: { warn() {} },
    }
    vm.createContext(context)
    vm.runInContext(code, context)
    return { context, el, shown, imports, createNotationPanel, release: () => release(), fail: e => fail(e) }
  }

  test('given a music card, when the module loads, then the panel shows that card', async () => {
    const h = fixture()
    h.context.window._recPlayCurrentItem = { music: 1 }
    h.context._syncPlayerNotation()
    expect(h.shown).toEqual([])
    h.release(); await flush()
    expect(h.shown).toEqual([{ music: 1 }])
  })

  test('given the card changes to a non-music card while loading, then nothing is shown for the old card', async () => {
    const h = fixture()
    h.context.window._recPlayCurrentItem = { music: 1 }
    h.context._syncPlayerNotation()
    h.context.window._recPlayCurrentItem = { music: 0 }
    h.context._syncPlayerNotation()
    h.release(); await flush()
    expect(h.shown).toEqual([])
    expect(h.createNotationPanel).not.toHaveBeenCalled()
    expect(h.el.hidden).toBe(true)
  })

  test('given another music card while loading, then only the newest card shows', async () => {
    const h = fixture()
    h.context._syncPracticeNotation({ music: 1, n: 1 })
    h.context._syncPracticeNotation({ music: 1, n: 2 })
    h.release(); await flush()
    expect(h.shown).toEqual([{ music: 1, n: 2 }])
    expect(h.createNotationPanel).toHaveBeenCalledTimes(1)
    expect(h.imports).toHaveBeenCalledTimes(1)
  })

  test('given the module fails to load, then the panel says so and the next show tries again', async () => {
    const h = fixture()
    h.context._syncPracticeNotation({ music: 1 })
    h.fail(new Error('offline')); await flush()
    expect(h.el.hidden).toBe(false)
    expect(h.el.textContent).toMatch(/Couldn't load the sheet music viewer/)
    h.context._syncPracticeNotation({ music: 1 })
    expect(h.imports).toHaveBeenCalledTimes(2)
  })
})

describe('Practice chords on each tick', () => {
  const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')
  const begin = source.indexOf('// The subject comes from the page URL')
  const end = source.indexOf('\n}\n', source.indexOf('function _updatePracticeChords(', begin)) + 3
  const vm = require('node:vm')
  test('given a language subject, when the clip ticks, then no DOM lookup or URL parse runs after the first', () => {
    const context = {
      $: jest.fn(() => ({ length: 0 })), getLangFromUrl: jest.fn(() => ({ definition: {} })),
      isMusicSubject: jest.fn(() => false),
      _practiceChordVideo: null, _practiceChordLines: [], _practiceChordKey: null,
    }
    vm.createContext(context)
    vm.runInContext(source.slice(begin, end), context)
    for (let i = 0; i < 5; i++) context._updatePracticeChords(i, 'vid')
    expect(context.$).not.toHaveBeenCalled()
    expect(context.getLangFromUrl).toHaveBeenCalledTimes(1)
  })
})
