// The Learning picker names each subject. Music is a subject, not a language.
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, 'language.js'), 'utf8')

async function nameFn() {
  const { languageDefinition } = await import('./language-config.js')
  const begin = source.indexOf('const _vocabularyLanguageNames =')
  const end = source.indexOf('function _vocabularyLookupLanguage()', begin)
  return new Function('languageDefinition', source.slice(begin, end) + '; return _vocabularyLanguageName')(languageDefinition)
}

test('given the music subject, then the picker shows "Music"', async () => {
  expect((await nameFn())('music')).toBe('Music')
})
test('given a language, then the picker shows its usual name', async () => {
  const name = await nameFn()
  expect(name('sv')).toBe('Swedish')
  expect(name('es')).toBe('Spanish')
})
