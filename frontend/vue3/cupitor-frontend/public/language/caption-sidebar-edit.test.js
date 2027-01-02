// Editing a line's text in the subtitle panel.
import './caption-sidebar.js'

const setup = (extra = {}) => {
  localStorage.removeItem('cupSubPrefs')
  document.body.innerHTML = '<video></video>'
  const video = document.querySelector('video')
  let paused = false
  Object.defineProperty(video, 'paused', { get: () => paused })
  video.pause = jest.fn(() => { paused = true })
  video.play = jest.fn(() => { paused = false; return Promise.resolve() })
  const onSaveSubtitles = jest.fn(), onWord = jest.fn()
  const ui = window.__cupShared.createSubtitleUI({ onSaveSubtitles, onWord, ...extra })
  ui.buildSidebar()
  ui.setVideoElement(video)
  ui.addCue({ start: 1, end: 3, text: 'Jag tror det är nagonting' })
  ui.addCue({ start: 5, end: 7, text: 'Andra raden' })
  const root = ui.element
  const rows = () => [...root.querySelectorAll('.cup-sub-cue')]
  const editButton = root.querySelector('[data-act=edit]')
  const editor = () => root.querySelector('textarea.cup-sub-edit')
  const press = label => [...root.querySelectorAll('.cup-sub-edit-actions button')].find(b => b.textContent === label).click()
  return { ui, root, rows, video, onSaveSubtitles, onWord, editButton, editor, press }
}

test('the Edit button shows only where the subtitles can be saved', () => {
  expect(setup().editButton.style.display).toBe('')
  expect(setup({ onSaveSubtitles: null }).editButton.style.display).toBe('none')
})

test('outside edit mode a tap on a word looks it up and no editor opens', () => {
  const { rows, onWord, editor } = setup()
  rows()[0].querySelector('.cup-w').click()
  expect(onWord).toHaveBeenCalledWith('Jag')
  expect(editor()).toBeNull()
})

test('in edit mode a tap on a line opens its text for editing and pauses playback; Save keeps the new text', () => {
  const { root, rows, video, onWord, onSaveSubtitles, editButton, editor, press } = setup()
  editButton.click()
  expect(editButton.classList.contains('cup-on')).toBe(true)
  expect(editButton.getAttribute('aria-pressed')).toBe('true')
  rows()[0].querySelector('.cup-w').click()
  expect(onWord).not.toHaveBeenCalled()
  expect(editor().value).toBe('Jag tror det är nagonting')
  expect(video.pause).toHaveBeenCalledTimes(1)

  editor().value = '  Jag tror det är någonting  \n som händer. '
  press('Save')
  expect(editor()).toBeNull()
  expect(rows()[0].querySelector('.cup-sub-text').textContent).toBe('Jag tror det är någonting\nsom händer.')
  expect(rows()[0].querySelectorAll('.cup-w').length).toBeGreaterThan(0)
  expect(video.play).toHaveBeenCalledTimes(1)

  // Save SRT writes the edited text.
  root.querySelector('[data-act=save-srt]').click()
  expect(onSaveSubtitles.mock.calls[0][0]).toContain('Jag tror det är någonting\nsom händer.')
  expect(onSaveSubtitles.mock.calls[0][0]).not.toContain('nagonting')

  // Leaving edit mode: a word tap looks the word up again.
  editButton.click()
  rows()[0].querySelector('.cup-w').click()
  expect(onWord).toHaveBeenCalledWith('Jag')
  expect(editor()).toBeNull()
})

test('Cancel and Escape keep the old text; an empty text is not accepted', () => {
  const { rows, editButton, editor, press } = setup()
  editButton.click()
  rows()[1].click()
  editor().value = 'Något annat'
  press('Cancel')
  expect(rows()[1].querySelector('.cup-sub-text').textContent).toBe('Andra raden')

  rows()[1].click()
  editor().value = 'Något annat'
  editor().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(editor()).toBeNull()
  expect(rows()[1].querySelector('.cup-sub-text').textContent).toBe('Andra raden')

  rows()[1].click()
  editor().value = '   \n '
  press('Save')
  expect(editor()).not.toBeNull()
  expect(editor().getAttribute('aria-invalid')).toBe('true')
  press('Cancel')
  expect(rows()[1].querySelector('.cup-sub-text').textContent).toBe('Andra raden')
})

test('a paused video stays paused after an edit, and keys typed in the editor do not reach the page', () => {
  const { rows, video, editButton, editor, press } = setup()
  video.pause()
  video.pause.mockClear()
  editButton.click()
  rows()[0].click()
  expect(video.pause).not.toHaveBeenCalled()
  const heard = jest.fn()
  document.addEventListener('keydown', heard)
  editor().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
  document.removeEventListener('keydown', heard)
  expect(heard).not.toHaveBeenCalled()
  press('Cancel')
  expect(video.play).not.toHaveBeenCalled()
})

test('an edited line keeps its edit when the site sends the same subtitle again', () => {
  const { ui, rows, editButton, editor, press } = setup()
  editButton.click()
  rows()[0].click()
  editor().value = 'Jag tror det är någonting'
  press('Save')
  ui.addCue({ start: 1, end: 3, text: 'Jag tror det är nagonting' })
  ui.addCue({ start: 1.2, end: 3, text: 'Jag tror det är nagonting som händer' })
  expect(rows()).toHaveLength(2)
  expect(rows()[0].querySelector('.cup-sub-text').textContent).toBe('Jag tror det är någonting')
})

test('an edited line is translated again, and a translation that arrives while typing does not close the editor', async () => {
  const translateText = jest.fn(text => Promise.resolve('EN: ' + text))
  const { root, rows, editButton, editor, press } = setup({ translateText })
  root.querySelector('[data-act=translate]').click()
  editButton.click()
  rows()[0].click()
  await new Promise(done => setTimeout(done, 0))
  expect(editor()).not.toBeNull()
  editor().value = 'Ny text'
  press('Save')
  await new Promise(done => setTimeout(done, 0))
  expect(translateText).toHaveBeenLastCalledWith('Ny text', expect.anything(), expect.anything())
  expect(rows()[0].querySelector('.cup-sub-tr').textContent).toBe('EN: Ny text')
})

test('edit mode and select mode are never on together', () => {
  window.CaptionCollector = { postMessage() {} }
  const { root, rows, editButton, editor } = setup()
  const pick = root.querySelector('[data-act=pick]')
  pick.click()
  editButton.click()
  expect(pick.classList.contains('cup-on')).toBe(false)
  expect(root.classList.contains('cup-picking')).toBe(false)
  rows()[0].click()
  expect(editor()).not.toBeNull()
  pick.click()
  expect(editButton.classList.contains('cup-on')).toBe(false)
  expect(editor()).toBeNull()
  delete window.CaptionCollector
})
