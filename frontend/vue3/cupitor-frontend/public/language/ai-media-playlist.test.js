import {
  detectMedia, upgradeMedia, defaultTitle, parseCues, cuesFromLoaded, compactCues, parseCompact, sizeLimits, splitCues, buildPrompt, snapToCues,
  reviewMediaReply, reviewParts, mergeReviews, countCards, countDropped, droppedProblems, lineProblems, MAX_CARD_LINES, folderNameFor, cardItem, buildPlan,
  languageCheck, languageLocales, planConflicts, importPlan, summaryText, saveDraft, loadDraft, loadLastDraft, clearDraft, pruneLegacyDrafts, timeLabel, LEVELS, PART_CHARS, MAX_DRAFT_CHARS,
} from './ai-media-playlist.js'
import { MAX_EXCHANGE_CHARS } from './ai-exchange.js'

const SRT = '1\n00:00:01,000 --> 00:00:04,500\nHej och välkommen.\n\n2\n00:00:05,000 --> 00:00:09,000\n<i>Idag</i> pratar vi\nom sömn.\n\n' +
  '3\n00:00:12,000 --> 00:00:20,000\nSömn är viktig för minnet.\n\n4\n00:00:21,000 --> 00:00:30,000\nREM-sömn bygger långtidsminne.\n'
const cues = parseCues(SRT)
const reply = { name: 'English', source: 'setting' }
const block = levels => ({ cupitor: 'media-playlist', version: 2, language: 'swedish', mediaLanguages: ['swedish'], cardLanguages: ['english'], title: 'Sleep', levels })
const fenced = value => 'Here:\n```json\n' + JSON.stringify(value) + '\n```'
const qa = (question, answer, start, end) => ({ kind: 'qa', question, answer, start, end })
const point = (title, text, start, end) => ({ kind: 'point', title, point: text, start, end })

test('a link is a YouTube video, a Spotify episode, a local song or any web link; anything else is refused', () => {
  expect(detectMedia('https://youtu.be/abcdefghijk?t=5')).toMatchObject({ ok: true, kind: 'youtube', id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk' })
  expect(detectMedia('https://open.spotify.com/episode/317TI86OHwkAxLtwi1VnXN?si=x')).toMatchObject({ ok: true, kind: 'spotify', url: 'https://open.spotify.com/episode/317TI86OHwkAxLtwi1VnXN' })
  expect(detectMedia('spotify:episode:317TI86OHwkAxLtwi1VnXN')).toMatchObject({ ok: true, kind: 'spotify' })
  expect(detectMedia('https://example.org/talks/sleep')).toMatchObject({ ok: true, kind: 'link', url: 'https://example.org/talks/sleep', label: 'Web page — opens in a browser tab' })
  expect(detectMedia('https://example.org/talks/sleep.mp3?x=1')).toMatchObject({ ok: true, kind: 'file', fileType: 'audio', label: 'Audio file — plays inside Cupitor' })
  expect(detectMedia('https://example.org/talks/sleep.webm')).toMatchObject({ ok: true, kind: 'file', fileType: 'video', label: 'Video file — plays inside Cupitor' })
  expect(upgradeMedia(detectMedia('https://example.org/stream'), 'audio')).toMatchObject({ kind: 'file', fileType: 'audio', url: 'https://example.org/stream' })
  expect(upgradeMedia(detectMedia('https://example.org/stream'), '')).toMatchObject({ kind: 'link' })
  expect(upgradeMedia(detectMedia('https://youtu.be/abcdefghijk'), 'audio')).toMatchObject({ kind: 'youtube' })
  expect(detectMedia('https://open.spotify.com/track/abc')).toMatchObject({ ok: true, kind: 'link' })
  expect(detectMedia('local:Song||x', { localSongs: true })).toMatchObject({ ok: true, kind: 'local' })
  expect(detectMedia('local:Song||x')).toMatchObject({ ok: false })
  for (const bad of ['', 'sleep', 'javascript:alert(1)', 'file:///a.mp3', 'ftp://x.org/a']) expect(detectMedia(bad).ok).toBe(false)
})

test('the title starts from the file name or the link', () => {
  expect(defaultTitle({ fileName: 'Sleep talk.sv.srt' })).toBe('Sleep talk')
  expect(defaultTitle({ media: detectMedia('https://example.org/talks/sleep-well.mp4') })).toBe('sleep-well')
  expect(defaultTitle({ media: detectMedia('https://youtu.be/abcdefghijk') })).toBe('YouTube abcdefghijk')
  expect(defaultTitle({})).toBe('')
})

test('subtitles become timed cues without tags or line breaks, and compact lines read back', () => {
  expect(cues.map(cue => [cue.start, cue.end, cue.text])).toEqual([
    [1, 4.5, 'Hej och välkommen.'], [5, 9, 'Idag pratar vi om sömn.'], [12, 20, 'Sömn är viktig för minnet.'], [21, 30, 'REM-sömn bygger långtidsminne.'],
  ])
  const text = compactCues(cues)
  expect(text.split('\n')[0]).toBe('[1-4.5] Hej och välkommen.')
  expect(parseCompact(text)).toEqual(cues)
  expect(compactCues([{ start: 1, end: 2, text: 'a ``` b' }])).toBe("[1-2] a ''' b")
  expect(cuesFromLoaded([{ ts: 1, te: 3, text: ' Hej ' }, { ts: 3, te: 3, text: 'x' }, { ts: 4, te: 5, text: '' }, null])).toEqual([{ start: 1, end: 3, text: 'Hej' }])
  expect(timeLabel(75)).toBe('1:15')
  expect(timeLabel(3725)).toBe('1:02:05')
})

test('the size limits grow with the media length up to 5-15, 5-12 and 3-10', () => {
  expect(sizeLimits(120)).toEqual({ practical: [3, 6], concepts: [2, 5], deep: [1, 3] })
  expect(sizeLimits(600).practical).toEqual([5, 9])
  expect(sizeLimits(7200)).toEqual({ practical: [5, 15], concepts: [5, 12], deep: [3, 10] })
})

test('a long set of subtitles is split into balanced parts by time, each within the limit', () => {
  const many = Array.from({ length: 400 }, (_, i) => ({ start: i * 10, end: i * 10 + 9, text: 'word '.repeat(20).trim() }))
  expect(splitCues(many.slice(0, 5))).toHaveLength(1)
  const parts = splitCues(many, 20000)
  expect(parts.length).toBe(Math.ceil(compactCues(many).length / 20000))
  expect(parts.flatMap(part => part.cues)).toEqual(many)
  for (const part of parts) {
    expect(compactCues(part.cues).length).toBeLessThanOrEqual(20000)
    expect(part).toMatchObject({ total: parts.length, from: part.cues[0].start, to: part.cues.at(-1).end })
  }
  expect(parts.map(part => part.index)).toEqual(parts.map((_, i) => i))
  expect(PART_CHARS).toBeLessThan(MAX_EXCHANGE_CHARS)
})

const media = detectMedia('https://youtu.be/abcdefghijk')
const [onlyPart] = splitCues(cues)

test('the prompt holds the levels, the card rules, the limits, the language, the reply shape and the compact subtitles', () => {
  const prompt = buildPrompt({ media, title: 'Sleep talk', language: 'swedish', replyLanguage: { name: 'Hindi', source: 'setting' }, part: onlyPart, durationSeconds: 30 })
  for (const text of ['I\'m learning Swedish', 'Talk to me in Hindi.', 'Write the cards in the language or languages I choose.', 'https://www.youtube.com/watch?v=abcdefghijk', '"Sleep talk"',
    'Practical: useful things I can remember without any technical detail', 'Related concepts: the ideas behind', 'Deep dive: goes deep into the subject',
    'A question card ("qa")', 'A key-point card ("point")', 'do not invent facts', 'Never guess a time', 'usually 5 to 40 seconds',
    '3 to 6 Practical cards, 2 to 5 Concepts cards, 1 to 3 Deep dive cards', '"cupitor":"media-playlist","version":2,"language":"swedish"',
    '"levels":{"practical":[…],"concepts":[…],"deep":[…]}', '[1-4.5] Hej och välkommen.', '[21-30] REM-sömn bygger långtidsminne.']) {
    expect(prompt).toContain(text)
  }
  expect(prompt).not.toContain('part 1 of')
  expect(prompt.split('\n').some(line => line.startsWith('{"cupitor"') && line.endsWith('}') && (() => { try { JSON.parse(line); return true } catch (_) { return false } })())).toBe(false)
})

test('without a chosen reply language the cards are in English and the AI asks which language to talk in', () => {
  const prompt = buildPrompt({ media, title: '', language: 'swedish', replyLanguage: { name: 'English', source: 'none' }, part: onlyPart, durationSeconds: 3000 })
  expect(prompt).toContain('Talk to me in English.')
  expect(prompt).not.toContain("If you're not sure that's the language I prefer")
  expect(prompt).toContain('5 to 15 Practical cards, 5 to 12 Concepts cards, 3 to 10 Deep dive cards')
})

test('a part names its place and time range and holds only its own lines', () => {
  const [first, second] = splitCues(cues, 100)
  expect(second).toBeDefined()
  const prompt = buildPrompt({ media, title: 't', language: 'swedish', replyLanguage: reply, part: second, durationSeconds: second.to - second.from })
  expect(prompt).toContain(`part 2 of ${second.total}, from ${timeLabel(second.from)}–${timeLabel(second.to)}`)
  expect(prompt).toContain(compactCues(second.cues))
  expect(prompt).not.toContain(compactCues(first.cues))
})

test('a time inside the cues is kept, one in a gap moves to the nearest cue, one outside is refused', () => {
  expect(snapToCues(cues, 12, 20)).toEqual({ start: 12, end: 20 })
  expect(snapToCues(cues, 6, 7)).toEqual({ start: 6, end: 7 })
  expect(snapToCues(cues, 10, 25)).toEqual({ start: 12, end: 25 })
  expect(snapToCues(cues, 0, 3)).toEqual({ start: 1, end: 3 })
  expect(snapToCues(cues, 25, 99)).toEqual({ start: 25, end: 30 })
  expect(snapToCues(cues, 10, 11)).toBeNull()
  expect(snapToCues(cues, 40, 50)).toBeNull()
})

test('a reply gives cards of both kinds by level; bad cards are dropped and counted', () => {
  const text = fenced(block({
    practical: [qa('Why sleep?', 'It helps memory.', 12, 20), point('Sleep', 'Sleep matters.', 12, 18), qa('Late', 'x', 90, 99), { kind: 'qa', question: 'q', answer: 'a', start: 'x', end: 3 },
      qa('Back', 'a', 9, 5), qa('', 'a', 1, 4), 'nonsense'],
    concepts: [point('REM', 'REM builds long-term memory.', 20, 31)],
  }))
  const review = reviewMediaReply(text, { language: 'swedish', cues })
  expect(review.title).toBe('Sleep')
  expect(review.levels.practical.map(card => [card.kind, card.source, card.target, card.start, card.end, card.id])).toEqual([
    ['point', 'Sleep', 'Sleep matters.', 12, 18, review.levels.practical[0].id], ['qa', 'Why sleep?', 'It helps memory.', 12, 20, review.levels.practical[1].id]])
  expect(review.levels.concepts[0]).toMatchObject({ level: 'concepts', start: 21, end: 30, source: 'REM', target: 'REM builds long-term memory.' })
  expect(review.levels.deep).toEqual([])
  expect(countCards(review)).toBe(3)
  expect(countDropped(review)).toBe(5)
  expect(droppedProblems(review)).toEqual(expect.arrayContaining(['1 card skipped: time outside the media', '1 card skipped: start and end must be numbers',
    '1 card skipped: the end is not after the start', '1 card skipped: no text', '1 card skipped: not a usable card']))
})

test('a point without a title keeps its text on the front; tags are removed from card text', () => {
  const review = reviewMediaReply(fenced(block({ practical: [{ kind: 'point', point: 'Sleep <b>well</b>.', start: '12', end: '19.5' }] })), { language: 'swedish', cues })
  expect(review.levels.practical[0]).toMatchObject({ source: 'Sleep well.', target: '', start: 12, end: 19.5 })
})

test('a reply that is not usable says why', () => {
  const bad = (text, message) => expect(() => reviewMediaReply(text, { language: 'swedish', cues })).toThrow(message)
  bad('no json', /No Cupitor block/)
  bad(fenced({ ...block({}), levels: undefined }), /no "levels"/)
  bad(fenced(block({ practical: 'x' })), /must be a list/)
  bad(fenced(block({ practical: [qa('q', 'a', 90, 99)] })), /None of the cards can be used: time outside the media/)
  bad(fenced({ ...block({}), language: 'spanish' }), /spanish/)
  bad(fenced({ ...block({}), cupitor: 'playlist' }), /playlist/)
})

test('replies of several parts are checked one by one and merged; a bad part keeps the good ones', () => {
  const one = fenced(block({ practical: [qa('A', 'a', 12, 20)], deep: [point('D', 'd', 1, 4)] }))
  const two = fenced({ ...block({ practical: [qa('B', 'b', 5, 9), qa('A', 'a', 12, 20)], concepts: [point('C', 'c', 21, 30)] }), title: 'Other' })
  const { parts, merged } = reviewParts([one, 'oops', two], { language: 'swedish', cues, total: 3 })
  expect(parts).toEqual([{ ok: true, cards: 2 }, { ok: false, error: "Reply part 2 isn't valid JSON — paste it again." }, { ok: true, cards: 3 }])
  expect(merged.levels.practical.map(card => card.source)).toEqual(['B', 'A'])
  expect(new Set(merged.levels.practical.map(card => card.id)).size).toBe(2)
  expect(merged.levels.concepts).toHaveLength(1)
  expect(merged.levels.deep).toHaveLength(1)
  expect(merged.title).toBe('Sleep')
  const missing = reviewParts(['', two], { language: 'swedish', cues, total: 2 })
  expect(missing.parts[0]).toEqual({ ok: false, empty: true })
  expect(reviewParts([], { language: 'swedish', cues, total: 1 }).merged).toBeNull()
  const unusable = reviewParts([fenced(block({ practical: [qa('q', 'a', 90, 99)] }))], { language: 'swedish', cues, total: 1 })
  expect(unusable.parts[0].error).toBe('The reply can\'t be used: None of the cards can be used: time outside the media Paste it again.')
})

test('merging adds the dropped counts', () => {
  const a = reviewMediaReply(fenced(block({ practical: [qa('A', 'a', 12, 20), qa('x', 'y', 90, 99)] })), { language: 'swedish', cues })
  const b = reviewMediaReply(fenced(block({ deep: [point('D', 'd', 1, 4), qa('x', 'y', 90, 99)] })), { language: 'swedish', cues })
  expect(mergeReviews([a, b]).dropped).toEqual({ 'time outside the media': 2 })
})

test('folder names have no slashes', () => {
  expect(folderNameFor('Sleep / Memory')).toBe('Sleep - Memory')
  expect(folderNameFor('  ')).toBe('Media playlist')
  expect(folderNameFor('..')).toBe('Media playlist')
})

test('a card links its media and clip the way each kind of media plays', () => {
  const card = { source: 'Q', target: 'A', start: 12, end: 20 }
  expect(cardItem(media, card, 'mc-1')).toEqual({ manual: true, id: 'mc-1', source: 'Q', target: 'A', enabled: true,
    mediaUrl: 'https://www.youtube.com/watch?v=abcdefghijk', mediaKind: 'youtube', mediaVideoId: 'abcdefghijk', startTimestamp: 12, endTimestamp: 20 })
  const spotify = detectMedia('https://open.spotify.com/episode/317TI86OHwkAxLtwi1VnXN')
  expect(cardItem(spotify, card, 'mc-2')).toEqual({ manual: true, id: 'mc-2', source: 'Q', target: 'A', enabled: true, mediaUrl: spotify.url,
    mediaKind: 'spotify', spotifyClipRanges: [{ url: spotify.url, start: 12, end: 20 }] })
  const link = detectMedia('https://example.org/a')
  expect(cardItem(link, card, 'mc-3')).toMatchObject({ mediaUrl: link.url, mediaKind: 'link', startTimestamp: 12, endTimestamp: 20 })
  const file = detectMedia('https://example.org/a.wav')
  expect(cardItem(file, card, 'mc-5')).toEqual({ manual: true, id: 'mc-5', source: 'Q', target: 'A', enabled: true, mediaUrl: file.url,
    mediaKind: 'file', mediaFileType: 'audio', startTimestamp: 12, endTimestamp: 20 })
  const local = detectMedia('local:Song||x', { localSongs: true })
  expect(cardItem(local, card, 'mc-4')).toMatchObject({ mediaKind: 'local', mediaVideoId: 'local:Song||x', startTimestamp: 12 })
})

function review3() {
  return reviewMediaReply(fenced(block({ practical: [qa('A', 'a', 12, 20), qa('B', 'b', 5, 9)], concepts: [point('C', 'c', 21, 30)] })), { language: 'swedish', cues })
}
let counter = 0
const newId = () => `mc-${++counter}`

test('a card keeps its id when the reply is pasted again or other cards come and go', () => {
  const idsOf = text => Object.fromEntries(reviewMediaReply(text, { language: 'swedish', cues }).levels.practical.map(card => [card.source, card.id]))
  const first = idsOf(fenced(block({ practical: [qa('A', 'a', 12, 20), qa('B', 'b', 5, 9)] })))
  const second = idsOf(fenced(block({ practical: [qa('NEW', 'n', 1, 4), qa('A', 'a', 12, 20), qa('B', 'b', 5, 9)] })))
  expect(second.A).toBe(first.A)
  expect(second.B).toBe(first.B)
  expect(new Set(Object.values(second)).size).toBe(3)
  expect(first.A).toMatch(/^practical-/)
})

test('a level keeps at most 50 cards and counts the rest', () => {
  const many = Array.from({ length: 60 }, (_, i) => qa('Q' + i, 'a', 12, 20 - (i % 3) * 0.5 - i / 1000))
  const review = reviewMediaReply(fenced(block({ practical: many })), { language: 'swedish', cues })
  expect(review.levels.practical).toHaveLength(50)
  expect(droppedProblems(review)).toEqual(['10 cards skipped: more than 50 cards in one level'])
})

test('folder names are normalised, so a composed and a decomposed title are the same folder', () => {
  expect(folderNameFor('Café')).toBe('Café')
  expect(folderNameFor('Café')).toBe(folderNameFor('Café'))
})

test('cards carry the reply language as their read-aloud language when it is known', () => {
  const card = { source: 'Q', target: 'A', start: 1, end: 2 }
  expect(cardItem(media, card, 'x', { frontLocale: 'sv-SE', backLocale: 'hi' })).toMatchObject({ sourceTtsLocale: 'sv-SE', targetTtsLocale: 'hi' })
  expect(cardItem(media, card, 'x')).not.toHaveProperty('sourceTtsLocale')
  const plan = buildPlan({ media, title: 'Sleep', review: review3(), newId, frontLocale: 'de', backLocale: 'de' })
  expect(plan.playlists[0].items.every(item => item.targetTtsLocale === 'de')).toBe(true)
})

test('the plan is one folder with a playlist per level that has ticked cards', () => {
  const review = review3()
  const plan = buildPlan({ media, title: 'Sleep', review, unticked: new Set([review.levels.practical[0].id]), newId })
  expect(plan.folder).toBe('Sleep')
  expect(plan.link).toBe(media.url)
  expect(plan.playlists.map(p => [p.name, p.level, p.items.length])).toEqual([['Sleep - 1 Practical', 'practical', 1], ['Sleep - 2 Concepts', 'concepts', 1]])
  expect(plan.playlists[0].items[0]).toMatchObject({ source: 'A', startTimestamp: 12 })
  expect(LEVELS.map(level => level.suffix)).toEqual(['1 Practical', '2 Concepts', '3 Deep dive'])
})

function fakeApp(initial = {}, { removeFails = [], renameFails = [] } = {}) {
  const playlists = { ...initial }
  const calls = []
  return { playlists: () => playlists, calls,
    ensureFolder: path => calls.push(['folder', path]),
    removePlaylist: name => { if (removeFails.includes(name)) return false; delete playlists[name]; calls.push(['remove', name]); return true },
    renamePlaylist: (from, to) => { if (renameFails.includes(to)) return false; playlists[to] = playlists[from]; delete playlists[from]; calls.push(['rename', from, to]); return true },
    createPlaylist: (name, { folder }) => { playlists[name] = { items: {}, folder }; calls.push(['create', name, folder]); return true },
    save: (name, { added }) => calls.push(['save', name, added]) }
}
const earlier = (over = {}) => ({ items: { Manual: { Card: [{ id: 'old' }] } }, folder: 'Sleep', aiMedia: { link: media.url }, ...over })

test('importing makes the playlists under temporary names, then names them and marks them as made from the media', () => {
  const plan = buildPlan({ media, title: 'Sleep', review: review3(), newId })
  const app = fakeApp()
  const summary = importPlan(app, plan)
  expect(app.calls).toEqual([['folder', 'Sleep'], ['create', 'Sleep - 1 Practical (importing)', 'Sleep'], ['create', 'Sleep - 2 Concepts (importing)', 'Sleep'],
    ['rename', 'Sleep - 1 Practical (importing)', 'Sleep - 1 Practical'], ['save', 'Sleep - 1 Practical', 2],
    ['rename', 'Sleep - 2 Concepts (importing)', 'Sleep - 2 Concepts'], ['save', 'Sleep - 2 Concepts', 1]])
  expect(app.playlists()['Sleep - 1 Practical'].items.Manual.Card.map(item => item.source)).toEqual(['B', 'A'])
  expect(app.playlists()['Sleep - 1 Practical']).toMatchObject({ folder: 'Sleep', aiMedia: { link: media.url } })
  expect(summary.created.map(c => c.count)).toEqual([2, 1])
  expect(summaryText(summary, 2)).toBe('Created the folder "Sleep" with 1 Practical (2 cards), 2 Concepts (1 card). 2 cards were skipped. Press Sync to save them to GitHub.')
})

test('importing the same media again replaces its earlier playlists only after it is asked to', () => {
  const plan = buildPlan({ media, title: 'Sleep', review: review3(), newId })
  const app = fakeApp({ 'Sleep - 1 Practical': earlier(), 'Sleep - 3 Deep dive': earlier(), Mine: { items: {} } })
  expect(planConflicts(app.playlists(), plan)).toEqual({ replace: ['Sleep - 1 Practical', 'Sleep - 3 Deep dive'], blocked: [] })
  expect(() => importPlan(app, plan)).toThrow(/already exists/)
  expect(app.calls).toEqual([])
  const summary = importPlan(app, plan, { replace: true })
  expect(summary.replaced).toEqual(['Sleep - 1 Practical', 'Sleep - 3 Deep dive'])
  expect(app.playlists()['Sleep - 1 Practical'].items.Manual.Card.map(item => item.id)).not.toContain('old')
  expect(Object.keys(app.playlists()).sort()).toEqual(['Mine', 'Sleep - 1 Practical', 'Sleep - 2 Concepts'])
})

test('a playlist with the same name that this import did not make is never replaced', () => {
  const plan = buildPlan({ media, title: 'Sleep', review: review3(), newId })
  for (const own of [{ items: {} }, earlier({ folder: 'Other' }), earlier({ aiMedia: { link: 'https://youtu.be/zzzzzzzzzzz' } }), earlier({ readOnly: true })]) {
    const app = fakeApp({ 'Sleep - 1 Practical': own })
    expect(planConflicts(app.playlists(), plan).blocked).toEqual(['Sleep - 1 Practical'])
    expect(() => importPlan(app, plan, { replace: true })).toThrow(/was not made by this import. Choose another folder name./)
    expect(app.calls).toEqual([])
    expect(app.playlists()['Sleep - 1 Practical']).toBe(own)
  }
})

test('a failure while replacing leaves what was there', () => {
  const plan = buildPlan({ media, title: 'Sleep', review: review3(), newId })
  const app = fakeApp({ 'Sleep - 1 Practical': earlier() }, { removeFails: ['Sleep - 1 Practical'] })
  expect(() => importPlan(app, plan, { replace: true })).toThrow(/Could not replace "Sleep - 1 Practical". Nothing was changed./)
  expect(Object.keys(app.playlists())).toEqual(['Sleep - 1 Practical'])
  expect(app.playlists()['Sleep - 1 Practical'].items.Manual.Card[0].id).toBe('old')
  const failing = fakeApp()
  failing.createPlaylist = (name, { folder }) => { if (/Concepts/.test(name)) return false; failing.playlists()[name] = { items: {}, folder }; return true }
  expect(() => importPlan(failing, plan)).toThrow(/Could not create/)
  expect(Object.keys(failing.playlists())).toEqual([])
})

function memoryStore() {
  const data = new Map()
  return { getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => { data.set(key, String(value)) }, removeItem: key => { data.delete(key) }, data,
    get length() { return data.size }, key: i => [...data.keys()][i] ?? null }
}
const draft = (over = {}) => ({ id: media.url, link: media.url, title: 'Sleep', step: 3, part: 1, source: 'loaded', fileName: '', cues: compactCues(cues), replies: ['one', ''], unticked: ['practical-x'], ...over })
const totalChars = store => [...store.data.values()].reduce((sum, value) => sum + value.length, 0)

test('a draft keeps the step, part, subtitles, replies and unticked cards', () => {
  const store = memoryStore()
  expect(saveDraft(store, 'k', draft())).toEqual({ ok: true, dropped: 0, withoutSubtitles: false })
  const loaded = loadDraft(store, 'k', media.url)
  expect(loaded).toMatchObject({ id: media.url, link: media.url, title: 'Sleep', step: 3, part: 1, source: 'loaded', replies: ['one', ''], unticked: ['practical-x'], needsSubtitles: false })
  expect(parseCompact(loaded.cues)).toEqual(cues)
  expect(loadDraft(store, 'k', 'https://nothing')).toBeNull()
})

test('saving the same media again, as often as the learner acts, keeps one draft in one record', () => {
  const store = memoryStore()
  for (let i = 0; i < 40; i++) saveDraft(store, 'k', draft({ step: 1 + (i % 4) }))
  expect(store.data.size).toBe(1)
  expect(JSON.parse(store.getItem('k')).drafts).toHaveLength(1)
})

test('only the last few drafts are kept, the newest is the one to continue, and one can be cleared', () => {
  const store = memoryStore()
  for (const n of [1, 2, 3, 4]) saveDraft(store, 'k', draft({ id: 'https://example.org/' + n, link: 'https://example.org/' + n }))
  expect(JSON.parse(store.getItem('k')).drafts.map(item => item.id)).toEqual(['https://example.org/2', 'https://example.org/3', 'https://example.org/4'])
  expect(loadLastDraft(store, 'k').id).toBe('https://example.org/4')
  clearDraft(store, 'k', 'https://example.org/4')
  expect(loadLastDraft(store, 'k').id).toBe('https://example.org/3')
  clearDraft(store, 'k', 'https://example.org/3')
  clearDraft(store, 'k', 'https://example.org/2')
  expect(store.data.size).toBe(0)
  expect(loadLastDraft(store, 'k')).toBeNull()
})

test('the drafts stay under the size limit: the oldest go first, then the subtitles', () => {
  const big = Array.from({ length: 7000 }, (_, i) => ({ start: i * 4, end: i * 4 + 3.5, text: 'Det här är en ganska vanlig mening som sägs i videon nummer ' + i }))
  const bigText = compactCues(big)
  expect(bigText.length).toBeGreaterThan(MAX_DRAFT_CHARS / 3)
  const store = memoryStore()
  for (const n of [1, 2, 3]) saveDraft(store, 'k', draft({ id: 'https://example.org/' + n, link: 'https://example.org/' + n, cues: bigText }))
  expect(totalChars(store)).toBeLessThanOrEqual(MAX_DRAFT_CHARS)
  const ids = JSON.parse(store.getItem('k')).drafts.map(item => item.id)
  expect(ids.length).toBeLessThan(3)
  expect(ids.at(-1)).toBe('https://example.org/3')
  const huge = saveDraft(store, 'k', draft({ cues: 'x'.repeat(MAX_DRAFT_CHARS + 10) }))
  expect(huge).toMatchObject({ ok: true, withoutSubtitles: true })
  expect(totalChars(store)).toBeLessThanOrEqual(MAX_DRAFT_CHARS)
  expect(loadDraft(store, 'k', media.url)).toMatchObject({ cues: '', needsSubtitles: true, step: 3, replies: ['one', ''] })
})

test('a full device is handled: the draft is saved without subtitles, or not at all, and nothing is thrown', () => {
  const small = memoryStore()
  small.setItem = (key, value) => { if (value.length > 500) throw new DOMException('full', 'QuotaExceededError'); small.data.set(key, value) }
  expect(saveDraft(small, 'k', draft({ cues: 'x'.repeat(5000) }))).toMatchObject({ ok: true, withoutSubtitles: true })
  expect(loadDraft(small, 'k', media.url)).toMatchObject({ cues: '', needsSubtitles: true, step: 3 })
  const none = memoryStore()
  none.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
  expect(saveDraft(none, 'k', draft())).toEqual({ ok: false, dropped: 0, withoutSubtitles: false })
  expect(saveDraft(none, 'k', { id: '' })).toMatchObject({ ok: false })
})

test('a draft that is damaged or of another version is ignored, and fields are made safe', () => {
  const store = memoryStore()
  store.setItem('k', '{bad')
  expect(loadDraft(store, 'k', 'x')).toBeNull()
  store.setItem('k', JSON.stringify({ v: 1, drafts: [] }))
  expect(loadLastDraft(store, 'k')).toBeNull()
  store.setItem('k', JSON.stringify({ v: 2, drafts: [{ id: 'x', step: 9, part: -2, replies: 'no', unticked: 7 }, null, { step: 1 }] }))
  expect(loadDraft(store, 'k', 'x')).toMatchObject({ step: 1, part: 0, replies: [], unticked: [] })
  expect(loadDraft({ getItem: () => { throw new Error('denied') } }, 'k', 'x')).toBeNull()
})

test('records of the earlier one-per-link format are removed', () => {
  const store = memoryStore()
  store.setItem('cupitor:aiMediaPlaylist:draft:https://youtu.be/a', '{}')
  store.setItem('cupitor:aiMediaPlaylist:draft@me:last', 'x')
  store.setItem('cupitor:aiMediaPlaylist:store:swedish', '{}')
  store.setItem('other', '1')
  pruneLegacyDrafts(store, 'cupitor:aiMediaPlaylist:draft')
  expect([...store.data.keys()].sort()).toEqual(['cupitor:aiMediaPlaylist:store:swedish', 'other'])
})

describe('subtitle lines on cards', () => {
  const withLines = (lines, extra = {}) => fenced({ ...block({ practical: [{ ...point('Sleep', 'Sleep matters.', 12, 20), lines }] }), ...extra })
  const cardOf = text => reviewMediaReply(text, { language: 'swedish', cues }).levels.practical[0]
  test('the prompt asks for the clip\'s lines in the media language, with corrections only for misheard words, and shows them in the shape', () => {
    const prompt = buildPrompt({ media, title: 't', language: 'swedish', replyLanguage: reply, part: onlyPart, durationSeconds: 30 })
    for (const text of ['Every card (key points too) has "lines"', 'copied from the subtitles, in the media\'s own language (do not translate them)', 'words that were clearly misheard (names, numbers, homophones)',
      'Do not paraphrase, translate, merge or drop lines', 'Keep "lines" to the clip only, because they add length to your reply',
      '"lines":[{"start":12.3,"end":15.8,"text":"…"}]}', '"version":2', '"mediaLanguages":["…"],"cardLanguages":["…"]', 'add "front":"…","back":"…" next to "cardLanguages"',
      '"mediaLanguages" lists the language or languages actually spoken in the subtitles', 'If the subtitles are not in Swedish, say so in "mediaLanguages" rather than guessing', 'give each line a "language"']) {
      expect(prompt).toContain(text)
    }
    expect(prompt.match(/"lines":\[\{"start":12.3/g)).toHaveLength(2)
  })
  test('lines that match the clip are kept as the subtitle text; a corrected word is recorded with the original', () => {
    const card = cardOf(withLines([{ start: 12, end: 20, text: 'Sömn är viktig för minnet' }]))
    expect(card.lines).toEqual([{ start: 12, end: 20, text: 'Sömn är viktig för minnet.' }])
    const fixed = cardOf(withLines([{ start: 12, end: 20, text: 'Sömn är viktigt för minnet.' }]))
    expect(fixed.lines).toEqual([{ start: 12, end: 20, text: 'Sömn är viktigt för minnet.', original: 'Sömn är viktig för minnet.' }])
    expect(cardOf(withLines([{ start: 12.2, end: 19.8, text: '<i>Sömn</i> är viktig för minnet.' }])).lines[0].original).toBeUndefined()
  })
  test('a line that sits on no subtitle line is made up: the subtitles of that time stand in, and the card is counted', () => {
    const review = reviewMediaReply(withLines([{ start: 12, end: 20, text: 'Sömn är viktig för minnet.' }, { start: 13, end: 19, text: 'Invented sentence', language: 'swedish' }]), { language: 'swedish', cues })
    expect(review.levels.practical[0].lines).toEqual([{ start: 12, end: 20, text: 'Sömn är viktig för minnet.' }])
    expect(review.lineNotes).toEqual({ shortened: 0, kept: 1 })
    expect(lineProblems(review)).toEqual(['1 line changed too much — kept the subtitles'])
    // A made-up line alone leaves the subtitles of the clip.
    expect(cardOf(withLines([{ start: 13, end: 15, text: 'Invented' }])).lines).toEqual([{ start: 12, end: 20, text: 'Sömn är viktig för minnet.' }])
  })
  test('a correction may change a few words; a rewrite keeps the subtitles', () => {
    const rewrite = reviewMediaReply(withLines([{ start: 12, end: 20, text: 'Sleep is really important for memory' }]), { language: 'swedish', cues })
    expect(rewrite.levels.practical[0].lines).toEqual([{ start: 12, end: 20, text: 'Sömn är viktig för minnet.' }])
    expect(rewrite.lineNotes.kept).toBe(1)
    // Two of five words differ: 40% is still a correction.
    const fix = cardOf(withLines([{ start: 12, end: 20, text: 'Sömn är viktigt för minne.' }]))
    expect(fix.lines[0]).toMatchObject({ text: 'Sömn är viktigt för minne.', original: 'Sömn är viktig för minnet.' })
    // Three of five: a rewrite.
    expect(cardOf(withLines([{ start: 12, end: 20, text: 'Sömn var viktigt för minne.' }])).lines[0].original).toBeUndefined()
    // One changed word is a correction even in a two-word line.
    const two = parseCues('1\n00:00:12,000 --> 00:00:20,000\nJon Smith\n')
    const one = reviewMediaReply(withLines([{ start: 12, end: 20, text: 'John Smith' }]), { language: 'swedish', cues: two }).levels.practical[0].lines
    expect(one[0].original).toBe('Jon Smith')
  })
  test('only subtitle lines mostly inside the clip are filled in', () => {
    const edge = parseCues('1\n00:00:10,000 --> 00:00:14,000\nHalf in\n\n2\n00:00:12,000 --> 00:00:20,000\nInside\n\n3\n00:00:19,000 --> 00:00:30,000\nMostly out\n\n4\n00:00:19,500 --> 00:00:20,500\nJust in\n')
    const review = reviewMediaReply(withLines(undefined), { language: 'swedish', cues: edge })
    expect(review.levels.practical[0].lines.map(line => line.text)).toEqual(['Half in', 'Inside', 'Just in'])
  })
  test('a clip with more lines than the limit keeps the lines nearest its start, and says so', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ start: 100 + i, end: 100.9 + i, text: 'Rad ' + i }))
    const text = fenced(block({ deep: [point('Long', 'A long stretch.', 100, 220)] }))
    const review = reviewMediaReply(text, { language: 'swedish', cues: many })
    const lines = review.levels.deep[0].lines
    expect(lines).toHaveLength(MAX_CARD_LINES)
    expect(lines[0].text).toBe('Rad 0')
    expect(lines[MAX_CARD_LINES - 1].text).toBe('Rad ' + (MAX_CARD_LINES - 1))
    expect(lineProblems(review)).toEqual([`1 card: lines shortened to the ${MAX_CARD_LINES} nearest the clip start`])
    expect(lineProblems(mergeReviews([review, review]))).toEqual([`2 cards: lines shortened to the ${MAX_CARD_LINES} nearest the clip start`])
  })
  test('missing or invalid lines are filled from the subtitles that cover the clip', () => {
    const covering = [{ start: 12, end: 20, text: 'Sömn är viktig för minnet.' }]
    expect(cardOf(withLines(undefined)).lines).toEqual(covering)
    for (const bad of [[], 'x', [{ start: 12, end: 20, text: '' }], [{ start: 2, end: 4, text: 'outside the clip' }], [{ start: 20, end: 12, text: 'back' }],
      [{ start: 'x', end: 20, text: 'a' }], [null], Array.from({ length: 61 }, () => ({ start: 12, end: 20, text: 'a' }))]) {
      expect(cardOf(withLines(bad)).lines).toEqual(covering)
    }
  })
  test('a clip that no subtitle line covers gets no lines, which is fine', () => {
    expect(snapToCues(cues, 10, 11)).toBeNull()
    const card = cardOf(withLines(undefined))
    expect(Array.isArray(card.lines)).toBe(true)
  })
  test('the lines go onto the card, with the media language, and the original text comes back with the undo choice', () => {
    const review = reviewMediaReply(withLines([{ start: 12, end: 20, text: 'Sömn är viktigt för minnet.', language: 'swedish' }], { mediaLanguages: ['swedish'], cardLanguages: ['english'] }), { language: 'swedish', cues })
    const id = review.levels.practical[0].id
    const localeOf = name => ({ swedish: 'sv-SE', english: 'en-GB' })[name] || ''
    const planned = buildPlan({ media, title: 'T', review, newId, frontLocale: 'en-GB', backLocale: 'en-GB', linesLocale: 'sv-SE', localeOf })
    expect(planned.playlists[0].items[0]).toMatchObject({ clipLinesLanguage: 'sv-SE', targetTtsLocale: 'en-GB',
      clipLines: [{ start: 12, end: 20, text: 'Sömn är viktigt för minnet.', original: 'Sömn är viktig för minnet.', lang: 'sv-SE' }] })
    const undone = buildPlan({ media, title: 'T', review, useOriginal: new Set([id]), newId, localeOf })
    expect(undone.playlists[0].items[0].clipLines).toEqual([{ start: 12, end: 20, text: 'Sömn är viktig för minnet.', lang: 'sv-SE' }])
    expect(planned.mediaLanguages).toEqual(['swedish'])
    expect(cardItem(media, { source: 'a', target: 'b', start: 1, end: 2 }, 'i')).not.toHaveProperty('clipLines')
  })
  test('the id of a card does not change with its lines', () => {
    const a = cardOf(withLines(undefined)).id, b = cardOf(withLines([{ start: 12, end: 20, text: 'Sömn är viktigt för minnet.' }])).id
    expect(a).toBe(b)
  })
})

describe('the languages the AI confirms', () => {
  const learning = { name: 'swedish', code: 'sv' }, english = { name: 'English', code: 'en' }
  const review = extra => reviewMediaReply(fenced({ ...block({ practical: [qa('A', 'a', 12, 20)] }), ...extra }), { language: 'swedish', cues })
  const check = (extra, reply = english) => languageCheck({ review: review(extra), learning, reply })
  test('are read from the reply: the media languages, the card languages and, for two, the front and the back', () => {
    expect(review({})).toMatchObject({ mediaLanguages: ['swedish'], cardLanguages: ['english'], front: 'english', back: 'english' })
    expect(review({ mediaLanguages: ['Swedish', 'swedish', 'English', 3], cardLanguages: ['English'] })).toMatchObject({ mediaLanguages: ['swedish', 'english'], cardLanguages: ['english'] })
    expect(review({ cardLanguages: ['swedish', 'english'], front: 'Swedish', back: 'english' })).toMatchObject({ cardLanguages: ['swedish', 'english'], front: 'swedish', back: 'english' })
    expect(mergeReviews([review({}), review({ mediaLanguages: ['english'] })])).toMatchObject({ mediaLanguages: ['swedish', 'english'], cardLanguages: ['english'] })
  })
  test('a reply that does not say them is refused with what is missing', () => {
    const missing = "The reply doesn't say which languages it used — ask the AI to follow the prompt's JSON shape."
    for (const extra of [{ mediaLanguages: undefined }, { cardLanguages: undefined }, { mediaLanguages: [] }, { cardLanguages: 'english' }, { mediaLanguages: [3] }]) {
      expect(() => review(extra)).toThrow(missing)
    }
    expect(() => review({ cardLanguages: ['swedish', 'english'] })).toThrow(/two card languages but does not say which one the front and the back use/)
    expect(() => review({ cardLanguages: ['swedish', 'english'], front: 'swedish', back: 'german' })).toThrow(/front and the back/)
  })
  test('a reply of the old version is refused', () => {
    expect(() => reviewMediaReply(fenced({ ...block({ practical: [qa('A', 'a', 12, 20)] }), version: 1 }), { language: 'swedish', cues })).toThrow('This block uses version 1; this app reads version 2.')
    expect(() => reviewMediaReply(fenced({ ...block({ practical: [qa('A', 'a', 12, 20)] }), language: 'spanish' }), { language: 'swedish', cues })).toThrow(/spanish/)
  })
  test('match what the app expects, by name or code, without notices', () => {
    expect(check({})).toEqual({ mismatches: [], notes: [] })
    expect(check({ mediaLanguages: ['sv', 'en-GB'], cardLanguages: ['EN'] })).toEqual({ mismatches: [], notes: [] })
    expect(check({ mediaLanguages: ['english', 'swedish'] }).mismatches).toEqual([])
    expect(check({ cardLanguages: ['swedish', 'english'], front: 'swedish', back: 'english' })).toEqual({ mismatches: [], notes: [] })
  })
  test('a media language that is not the one being learned is a mismatch', () => {
    expect(check({ mediaLanguages: ['english'] }).mismatches).toEqual(["The AI says this media is in English, but you're learning Swedish."])
    expect(check({ mediaLanguages: ['english', 'german'] }).mismatches).toHaveLength(1)
  })
  test('cards only in the media language are noted, cards in neither language are a mismatch', () => {
    expect(check({ cardLanguages: ['swedish'] })).toEqual({ mismatches: [], notes: ['Cards are in Swedish, not your reply language (English).'] })
    expect(check({ cardLanguages: ['german'] }).mismatches).toEqual(['Cards are in German, not your reply language (English).'])
  })
  test('give the read-aloud language of each side, and of the lines', () => {
    const localeOf = name => ({ swedish: 'sv-SE', english: 'en-GB' })[name] || ''
    expect(languageLocales({ review: review({ cardLanguages: ['swedish', 'english'], front: 'swedish', back: 'english' }), localeOf })).toEqual({ front: 'sv-SE', back: 'en-GB', lines: 'sv-SE' })
    expect(languageLocales({ review: review({}), localeOf })).toEqual({ front: 'en-GB', back: 'en-GB', lines: 'sv-SE' })
    expect(languageLocales({ review: review({ cardLanguages: ['klingon'] }), localeOf }).front).toBe('')
  })
  test('a bilingual reply makes cards whose sides are read in their own languages', () => {
    const bi = review({ cardLanguages: ['swedish', 'english'], front: 'swedish', back: 'english' })
    const localeOf = name => ({ swedish: 'sv-SE', english: 'en-GB' })[name]
    const locales = languageLocales({ review: bi, localeOf })
    const plan = buildPlan({ media, title: 'T', review: bi, newId, frontLocale: locales.front, backLocale: locales.back, linesLocale: locales.lines, localeOf })
    expect(plan.playlists[0].items[0]).toMatchObject({ sourceTtsLocale: 'sv-SE', targetTtsLocale: 'en-GB', clipLinesLanguage: 'sv-SE' })
    expect(plan.mediaLanguages).toEqual(['swedish'])
  })
  test("the AI's question, pasted instead of a reply, gets a friendly hint", () => {
    const question = 'Which language(s) should the cards be in? (1) English (2) Swedish (3) both?'
    const { parts, merged } = reviewParts([question], { language: 'swedish', cues, total: 1 })
    expect(parts[0]).toEqual({ ok: false, question: true, error: "That's the AI's question — answer it in the chat, then paste the reply with the cards." })
    expect(merged).toBeNull()
    expect(reviewParts(['no json and no question'], { language: 'swedish', cues, total: 1 }).parts[0].error).toBe("The reply isn't valid JSON — paste it again.")
    expect(reviewParts(['{ "broken": ? '], { language: 'swedish', cues, total: 1 }).parts[0].error).toBe("The reply isn't valid JSON — paste it again.")
  })
  test('a question in other scripts, or in the first lines of a longer message, is the same hint', () => {
    for (const text of ['Τι γλώσσα θέλετε για τις κάρτες;', 'カードは何語にしますか？', 'ما لغة البطاقات؟', 'Great, I can do that.\n\nWhich language should the cards be in? English, Swedish or both?\nThen I will start.']) {
      expect(reviewParts([text], { language: 'swedish', cues, total: 1 }).parts[0].question).toBe(true)
    }
    expect(reviewParts(['I will do that now.\n\nOne\nTwo\nThree\nFour\nWhat? (too late)'], { language: 'swedish', cues, total: 1 }).parts[0].question).toBeUndefined()
  })
})

describe('the prompt asks for the card languages first', () => {
  const prompt = buildPrompt({ media, title: 't', language: 'swedish', replyLanguage: { name: 'English', source: 'setting' }, part: onlyPart, durationSeconds: 30 })
  test('with the choices, and waits for the answer before the JSON', () => {
    expect(prompt).toContain('Before you write any cards, ask me in one message which language or languages the cards should be in.')
    expect(prompt).toContain("(1) English, my reply language; (2) Swedish, the media's language; (3) both: the front (the question or the title) in one language and the back (the answer or the point) in the other, for example the front in Swedish and the back in English.")
    expect(prompt).toContain('Wait for my answer. Only after I answer, reply with the JSON block.')
    expect(prompt).toContain('"cardLanguages" lists the language or languages I chose for the cards (one or two)')
    expect(prompt).not.toContain("ask me first")
    expect(prompt.indexOf('Before you write any cards')).toBeLessThan(prompt.indexOf('Pick the useful information'))
  })
})

describe('card languages across the parts of one media', () => {
  const longCues = Array.from({ length: 4 }, (_, i) => ({ start: i * 10, end: i * 10 + 9, text: 'x'.repeat(30) + i }))
  const replyOf = (start, extra = {}) => fenced({ ...block({ practical: [qa('Q' + start + '?', 'A.', start, start + 8)] }), ...extra })
  const two = (a, b) => reviewParts([a, b], { language: 'swedish', cues: longCues, total: 2 })
  test('parts that use the same languages are merged', () => {
    const { parts, merged } = two(replyOf(0), replyOf(20))
    expect(parts.map(part => part.ok)).toEqual([true, true])
    expect(countCards(merged)).toBe(2)
  })
  test('a later part with other card languages is refused, and the first part stands', () => {
    const { parts, merged } = two(replyOf(0), replyOf(20, { cardLanguages: ['swedish'] }))
    expect(parts[1]).toEqual({ ok: false, error: 'Part 2 used Swedish cards, part 1 used English cards — paste it again or ask the AI to use English.' })
    expect(countCards(merged)).toBe(1)
  })
  test('front and back count: the same two languages the other way round differ', () => {
    const both = front => replyOf(0, { cardLanguages: ['swedish', 'english'], front, back: front === 'swedish' ? 'english' : 'swedish' })
    expect(two(both('swedish'), both('swedish')).parts[1].ok).toBe(true)
    expect(two(both('swedish'), both('english')).parts[1].error).toBe('Part 2 used English fronts and Swedish backs, part 1 used Swedish fronts and English backs — paste it again or ask the AI to use Swedish fronts and English backs.')
  })
  test('the first part asks for the languages; later parts state them and do not ask again', () => {
    const parts = splitCues(Array.from({ length: 3000 }, (_, i) => ({ start: i * 5, end: i * 5 + 4, text: 'En lång rad med text nummer ' + i })))
    expect(parts.length).toBeGreaterThan(1)
    const make = (part, chosen) => buildPrompt({ media, title: 't', language: 'swedish', replyLanguage: reply, part, durationSeconds: 100, chosen })
    expect(make(parts[0])).toContain('ask me in one message which language or languages the cards should be in')
    const chosen = { cardLanguages: ['swedish', 'english'], front: 'swedish', back: 'english' }
    for (const prompt of [make(parts[1], chosen), make(parts[1])]) {
      expect(prompt).not.toContain('ask me in one message')
      expect(prompt).toContain('Do not ask me again.')
    }
    expect(make(parts[1], chosen)).toContain('write the cards the front in Swedish and the back in English')
    expect(make(parts[1], { cardLanguages: ['english'] })).toContain('write the cards in English')
    expect(make(parts[1])).toContain('use the same card languages as in your reply to the first part')
  })
})
