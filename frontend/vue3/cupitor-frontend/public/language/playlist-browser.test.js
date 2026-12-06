import { mountPlaylistBrowser } from './playlist-browser.js'

const mount = extra => {
  document.body.innerHTML = '<div id="host"></div>'
  const host = document.getElementById('host')
  mountPlaylistBrowser(host, { playlists: {}, catalog: {}, currentName: '', count: () => 0, onSelect() {}, onNew() {},
    onCreate() {}, onEdit() {}, onDelete() {}, scope: 'test', ...extra })
  return host
}

test('Ask AI sits beside New playlist with a magic wand icon and a label phones can hide', () => {
  const onAskAi = jest.fn()
  const host = mount({ onAskAi })
  const ask = host.querySelector('#playlistAskAi')
  expect(ask.previousElementSibling.id).toBe('playlistCreate')
  expect([ask.type, ask.getAttribute('aria-label'), ask.title]).toEqual(['button', 'Ask AI to create or edit a playlist', 'Ask AI to create or edit a playlist'])
  expect(ask.classList.contains('ask-ai-btn')).toBe(true)
  expect(ask.querySelector('i.fas.fa-magic').getAttribute('aria-hidden')).toBe('true')
  expect(ask.querySelector('.ask-ai-btn-label').textContent).toBe('Ask AI to create or edit a playlist')
  ask.click()
  expect(onAskAi).toHaveBeenCalledTimes(1)
  expect(mount({}).querySelector('#playlistAskAi')).toBe(null)
})
