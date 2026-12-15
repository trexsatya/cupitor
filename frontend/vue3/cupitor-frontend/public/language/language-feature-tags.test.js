/**
 * @jest-environment jsdom
 */
import fs from 'fs'
import path from 'path'
import { SUBJECT_FEATURES } from './subject-features.js'

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
const doc = new DOMParser().parseFromString(read('language.html'), 'text/html')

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
    ['vocabularyLanguages', 'translation'],
    ['vocabAskAiBtn', 'ai'],
    ['hintsAskAiBtn', 'ai'],
    ['rareWordsDialog', 'rareWords'],
    ['ttsReplacements', 'speech'],
    ['ttsNewlinePauseMs', 'speech'],
    ['recPlayTtsFallback', 'speech'],
  ])('#%s carries %s', (id, feature) => {
    expect(featureOf(id)).toBe(feature)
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
