import { LANGUAGES, languageDefinition } from './language-config.js'
import { SUBJECT_FEATURES, subjectCan, isMusicSubject, disabledFeatures } from './subject-features.js'

test('a language subject allows every feature', () => {
  for (const f of SUBJECT_FEATURES) expect(subjectCan(LANGUAGES.swedish, f)).toBe(true)
  expect(disabledFeatures(LANGUAGES.swedish)).toEqual([])
})
test('the music subject turns every language feature off', () => {
  for (const f of SUBJECT_FEATURES) expect(subjectCan(LANGUAGES.music, f)).toBe(false)
  expect(disabledFeatures(LANGUAGES.music)).toEqual(SUBJECT_FEATURES)
})
test('unknown feature names throw', () => {
  expect(() => subjectCan(LANGUAGES.music, 'nope')).toThrow()
})
test('a missing definition allows features', () => {
  expect(subjectCan(null, 'ai')).toBe(true)
  expect(isMusicSubject(null)).toBe(false)
})
test('only the music subject is music', () => {
  expect(isMusicSubject(languageDefinition('music'))).toBe(true)
  expect(isMusicSubject(LANGUAGES.swedish)).toBe(false)
})
