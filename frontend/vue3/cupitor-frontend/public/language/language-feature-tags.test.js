/**
 * @jest-environment jsdom
 */
import fs from 'fs'
import path from 'path'
import { SUBJECT_FEATURES } from './subject-features.js'
import { organizeSettingsPanel } from './settings-panel.js'
import { KEYBOARD_SHORTCUTS } from './keyboard-shortcuts.js'

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const doc = new DOMParser().parseFromString(read('language.html'), 'text/html')

// Rows the settings panel re-homes are checked separately below, after organizeSettingsPanel runs.
const featureOf = id => doc.getElementById(id)?.closest('[data-feature]')?.getAttribute('data-feature')

describe('language-only features are tagged in the page', () => {
  test.each([
    ['headerWordMapsBtn', 'wordMaps'],
    ['wordMapsBtn', 'wordMaps'],
    ['wordMapSearchIncludeCb', 'wordMaps'],
    ['studyCallsBtn', 'studyCalls'],
    ['toggleEnSubBtn', 'translation'],
    ['en-sub', 'translation'],
    ['translationSlot', 'translation'],
    ['searchLanguageSelect', 'translation'],
    ['toggleLangCb', 'translation'],
    ['vocabularyLookupLanguage', 'translation'],
    ['vocabAskAiBtn', 'ai'],
    ['hintsAskAiBtn', 'ai'],
    ['rareWordsDialog', 'rareWords'],
    ['ttsReplacements', 'speech'],
    ['ttsNewlinePauseMs', 'speech'],
    ['recPlayTtsFallback', 'speech'],
  ])('#%s carries %s', (id, feature) => {
    expect(featureOf(id)).toBe(feature)
  })

  test('the Learning subject picker stays visible in every subject', () => {
    expect(doc.getElementById('vocabularyLearningLanguage').closest('[data-feature]')).toBeNull()
  })

  test('Manage menu "Rare words" item', () => {
    const item = [...doc.querySelectorAll('.manage-item')].find(el => /Rare words/.test(el.textContent))
    expect(item.getAttribute('data-feature')).toBe('rareWords')
  })

  test('mobile nav word maps button', () => {
    const btn = doc.querySelector('#mobileSearchNav [data-search-action="headerWordMapsBtn"]')
    expect(btn.getAttribute('data-feature')).toBe('wordMaps')
  })
})

describe('language.css hides each feature', () => {
  const css = read('language.css')
  test.each(SUBJECT_FEATURES)('%s', feature => {
    expect(css).toContain(`body.no-${feature} [data-feature~="${feature}"]`)
  })
})

describe('keyboard shortcut help', () => {
  test('word map shortcuts and the direction key name their feature', () => {
    expect(KEYBOARD_SHORTCUTS.filter(x => x.scope === 'Word maps').every(x => x.feature === 'wordMaps')).toBe(true)
    expect(KEYBOARD_SHORTCUTS.find(x => x.scope === 'Practice' && x.keys.includes('D')).feature).toBe('translation')
    expect(KEYBOARD_SHORTCUTS.every(x => !x.feature || SUBJECT_FEATURES.includes(x.feature))).toBe(true)
  })
})

describe('settings panel re-homing keeps the speech tag', () => {
  test.each(['ttsReplacements', 'ttsNewlinePauseMs', 'recPlayTtsFallback'])('%s row', id => {
    const page = new DOMParser().parseFromString(read('language.html'), 'text/html')
    organizeSettingsPanel(page.getElementById('settingsPanel'))
    const row = page.getElementById(id).closest('.settings-row')
    expect(row.getAttribute('data-feature')).toBe('speech')
    expect(page.querySelector('.lang-panel-label #' + id)).toBeNull()
  })
})
