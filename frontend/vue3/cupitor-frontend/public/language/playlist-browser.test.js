import { mountPlaylistBrowser } from './playlist-browser.js'

const mount = extra => {
  document.body.innerHTML = '<div id="host"></div>'
  const host = document.getElementById('host')
  mountPlaylistBrowser(host, { playlists: {}, catalog: {}, currentName: '', count: () => 0, onSelect() {}, onNew() {},
    onCreate() {}, onEdit() {}, onDelete() {}, scope: 'test', ...extra })
  return host
}

test('one AI button sits beside New playlist and lists what AI can do in its menu', () => {
  const onAskAi = jest.fn(), onAskMedia = jest.fn(), onRefine = jest.fn()
  const host = mount({ onAskAi, onAskMedia, onRefine })
  const menu = host.querySelector('#playlistAiMenu')
  expect(menu.closest('.ai-menu').previousElementSibling.id).toBe('playlistCreate')
  expect(menu.textContent.trim()).toBe('✨ AI')
  expect(host.querySelectorAll('.ai-menu-btn')).toHaveLength(1)
  const items = [...host.querySelectorAll('[role=menuitem]')]
  expect(items.map(item => [item.id, item.querySelector('.ai-menu-title').textContent, item.querySelector('.ai-menu-desc').textContent])).toEqual([
    ['playlistAskAi', 'Create or edit a playlist', 'Write a playlist with any AI chat'],
    ['playlistAskMedia', 'Playlist from a video or audio', 'Cards at three levels from its subtitles'],
    ['playlistRefineAi', 'Refine subtitles', 'Fix a subtitle file with AI']])
  menu.click()
  host.querySelector('#playlistAskMedia').click()
  expect([onAskAi, onAskMedia, onRefine].map(fn => fn.mock.calls.length)).toEqual([0, 1, 0])
  expect(mount({}).querySelector('#playlistAiMenu')).toBe(null)
  expect(mount({ onRefine }).querySelectorAll('[role=menuitem]')).toHaveLength(1)
})

test('a Random button sits beside New playlist and opens the random playlist builder', () => {
  const onRandom = jest.fn()
  const host = mount({ onRandom, onAskAi() {} })
  const random = host.querySelector('#playlistRandom')
  expect(random.previousElementSibling.id).toBe('playlistCreate')
  expect(random.textContent).toBe('🎲 Random')
  expect(random.getAttribute('aria-label')).toBe('Random playlist')
  random.click()
  expect(onRandom).toHaveBeenCalledTimes(1)
  expect(mount({}).querySelector('#playlistRandom')).toBeNull()
})
