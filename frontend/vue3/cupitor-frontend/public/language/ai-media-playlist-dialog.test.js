import { openMediaPlaylistDialog } from './ai-media-playlist-dialog.js'
import { compactCues, parseCues } from './ai-media-playlist.js'

const SRT = '1\n00:00:01,000 --> 00:00:04,000\nHej.\n\n2\n00:00:05,000 --> 00:00:09,000\nDet här är en mening.\n'
const URL_TEXT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
const KEY = 'cupitor:aiMediaPlaylist:store:swedish'

beforeEach(() => {
  document.body.innerHTML = ''
  jest.useFakeTimers()
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
})
afterEach(() => jest.useRealTimers())

function makeApp(over = {}) {
  const data = new Map()
  const store = { getItem: k => data.has(k) ? data.get(k) : null, setItem: jest.fn((k, v) => { data.set(k, String(v)) }), removeItem: k => { data.delete(k) },
    get length() { return data.size }, key: i => [...data.keys()][i] ?? null, data }
  return { language: () => 'swedish', replyLanguage: () => ({ name: 'English', source: 'none' }), learning: () => ({ name: 'swedish', code: 'sv' }), replyCode: () => 'en', localeOf: () => '', localSongs: () => false,
    copyText: async () => true, saveFile: null, store, draftKey: KEY, legacyDraftStart: 'cupitor:aiMediaPlaylist:draft', playlists: () => ({}), newId: () => 'id',
    ensureFolder() {}, removePlaylist: () => true, renamePlaylist: () => true, createPlaylist: () => true, save() {}, openFolder() {}, playClip() {},
    practise() {}, confirm: () => true, ...over }
}
const q = (selector) => document.querySelector('#mediaPlaylistDialog ' + selector)
const type = (input, text) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })) }

test('typing a link letter by letter writes no draft; the draft is saved when the link field is left', () => {
  const app = makeApp()
  openMediaPlaylistDialog({ app, initial: { cues: parseCues(SRT) } })
  for (let i = 1; i <= URL_TEXT.length; i++) type(q('.amp-url'), URL_TEXT.slice(0, i))
  jest.runAllTimers()
  expect(app.store.setItem).not.toHaveBeenCalled()
  q('.amp-url').dispatchEvent(new Event('change', { bubbles: true }))
  expect(app.store.setItem).toHaveBeenCalledTimes(1)
  expect(JSON.parse(app.store.getItem(KEY)).drafts).toHaveLength(1)
})

test('the reply box saves shortly after the learner stops, not on every key', () => {
  const app = makeApp()
  openMediaPlaylistDialog({ app, initial: { link: URL_TEXT, cues: parseCues(SRT) } })
  q('.amp-next').click(); q('.amp-next').click()
  app.store.setItem.mockClear()
  for (const text of ['a', 'ab', 'abc']) type(q('.amp-reply'), text)
  expect(app.store.setItem).not.toHaveBeenCalled()
  jest.advanceTimersByTime(600)
  expect(app.store.setItem).toHaveBeenCalledTimes(1)
  expect(JSON.parse(app.store.getItem(KEY)).drafts[0]).toMatchObject({ step: 3, replies: ['abc'] })
})

test('a full device gives a gentle note and nothing is thrown', () => {
  const app = makeApp()
  app.store.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
  openMediaPlaylistDialog({ app, initial: { link: URL_TEXT, cues: parseCues(SRT) } })
  expect(() => q('.amp-next').click()).not.toThrow()
  expect(q('.amp-status').textContent).toMatch(/no room to keep your place/)
})

test('opened from a media header, only that media\'s draft is continued; from the toolbar the last one is', () => {
  const app = makeApp()
  openMediaPlaylistDialog({ app, initial: { link: URL_TEXT, cues: parseCues(SRT) } })
  q('.amp-next').click()
  document.getElementById('mediaPlaylistDialog').close()
  openMediaPlaylistDialog({ app, initial: { link: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', cues: parseCues(SRT) } })
  expect(q('.amp-step[data-state="current"]').dataset.step).toBe('1')
  document.getElementById('mediaPlaylistDialog').close()
  openMediaPlaylistDialog({ app, initial: { link: URL_TEXT, cues: parseCues(SRT) } })
  expect(q('.amp-step[data-state="current"]').dataset.step).toBe('2')
  document.getElementById('mediaPlaylistDialog').close()
  openMediaPlaylistDialog({ app })
  expect(q('.amp-step[data-state="current"]').dataset.step).toBe('2')
  expect(q('.amp-url').value).toBe(URL_TEXT)
})

test('a local file without a link keeps its loaded subtitles while a link is typed, and has its own draft', () => {
  const app = makeApp()
  openMediaPlaylistDialog({ app, initial: { link: '', localId: 'file:talk.mp3', cues: parseCues(SRT) } })
  type(q('.amp-url'), URL_TEXT)
  expect(q('.amp-loaded-text').textContent).toBe('Using the subtitles already loaded (2 lines)')
  expect(q('.amp-next').disabled).toBe(false)
  q('.amp-next').click()
  expect(JSON.parse(app.store.getItem(KEY)).drafts.map(draft => draft.id)).toEqual(['file:talk.mp3'])
  document.getElementById('mediaPlaylistDialog').close()
  openMediaPlaylistDialog({ app, initial: { link: '', localId: 'file:other.mp3', cues: parseCues(SRT) } })
  expect(q('.amp-step[data-state="current"]').dataset.step).toBe('1')
})

test('a draft whose subtitles were too big to keep asks for them again', () => {
  const app = makeApp()
  app.store.data.set(KEY, JSON.stringify({ v: 2, drafts: [{ id: URL_TEXT, link: URL_TEXT, step: 3, cues: '', needsSubtitles: true, replies: ['x'] }] }))
  openMediaPlaylistDialog({ app })
  expect(q('.amp-step[data-state="current"]').dataset.step).toBe('1')
  expect(q('.amp-status').textContent).toBe('Your subtitles were too big to keep on this device. Add them again.')
})

test('the prompt box starts at the beginning of the prompt', () => {
  const app = makeApp()
  openMediaPlaylistDialog({ app, initial: { link: URL_TEXT, cues: parseCues(SRT) } })
  q('.amp-next').click()
  expect(q('.amp-prompt').scrollTop).toBe(0)
  expect(q('.amp-prompt').value.startsWith("I'm learning Swedish")).toBe(true)
  expect(compactCues(parseCues(SRT))).toBeTruthy()
})
