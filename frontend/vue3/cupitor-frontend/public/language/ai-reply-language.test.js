import { aiReplyLanguageLine, resolveAiReplyLanguage, resolveAiReplyCode } from './ai-reply-language.js'

const names = { hi: 'Hindi', sv: 'Swedish', de: 'German', en: 'English', fr: 'French' }
const nameOf = code => names[code] || code
const real = new Intl.DisplayNames(['en'], { type: 'language' })

describe('resolveAiReplyLanguage', () => {
  test('given a chosen I-know-well language, when the browser differs, then the choice wins', () => {
    expect(resolveAiReplyLanguage({ setting: 'hi', browserLanguages: ['de-DE'], nameOf })).toEqual({ name: 'Hindi', source: 'setting' })
  })

  test('given the default English setting, when the browser is German, then the browser language is used', () => {
    expect(resolveAiReplyLanguage({ setting: 'en', browserLanguages: ['de-DE', 'en'], nameOf })).toEqual({ name: 'German', source: 'browser' })
  })

  test('given no setting, when the browser has a region, then the region is dropped', () => {
    expect(resolveAiReplyLanguage({ setting: undefined, browserLanguages: ['fr-CA'], nameOf })).toEqual({ name: 'French', source: 'browser' })
  })

  test('given an unusable setting and blank browser entries, when resolved, then the first valid browser language is used', () => {
    expect(resolveAiReplyLanguage({ setting: 'not a code', browserLanguages: [undefined, '', 'sv'], nameOf })).toEqual({ name: 'Swedish', source: 'browser' })
  })

  test('given neither setting nor browser language, when resolved, then it is English from no source', () => {
    expect(resolveAiReplyLanguage({ setting: '', browserLanguages: [], nameOf })).toEqual({ name: 'English', source: 'none' })
    expect(resolveAiReplyLanguage({ nameOf })).toEqual({ name: 'English', source: 'none' })
  })

  test('given a code the name lookup does not know, when resolved, then it counts as unknown', () => {
    expect(resolveAiReplyLanguage({ setting: 'xx', browserLanguages: [], nameOf: () => undefined })).toEqual({ name: 'English', source: 'none' })
    expect(resolveAiReplyLanguage({ setting: 'xx', browserLanguages: ['de'], nameOf })).toEqual({ name: 'German', source: 'browser' })
  })

  test('given a browser language of und, when resolved, then it counts as no browser language', () => {
    expect(resolveAiReplyLanguage({ browserLanguages: ['und'], nameOf: code => real.of(code) })).toEqual({ name: 'English', source: 'none' })
    expect(resolveAiReplyLanguage({ browserLanguages: ['und', 'fr'], nameOf })).toEqual({ name: 'French', source: 'browser' })
  })

  test('given names like root or Unknown language, when resolved, then they count as unknown', () => {
    for (const bad of ['root', 'Unknown language']) {
      expect(resolveAiReplyLanguage({ setting: 'zz', browserLanguages: ['yy'], nameOf: () => bad })).toEqual({ name: 'English', source: 'none' })
    }
  })

  test('given a code the name lookup throws on, when resolved, then the primary subtag is tried and it never throws', () => {
    const strict = code => real.of(code)
    for (const code of ['hi-12', 'en-a1']) expect(() => strict(code)).toThrow(RangeError)
    expect(resolveAiReplyLanguage({ setting: 'hi-12', browserLanguages: [], nameOf: strict })).toEqual({ name: 'Hindi', source: 'setting' })
    expect(resolveAiReplyLanguage({ setting: 'en-a1', browserLanguages: ['de'], nameOf: strict })).toEqual({ name: 'German', source: 'browser' })
    const broken = () => { throw new RangeError('bad') }
    expect(resolveAiReplyLanguage({ setting: 'hi', browserLanguages: ['de'], nameOf: broken })).toEqual({ name: 'English', source: 'none' })
  })
})

describe('aiReplyLanguageLine', () => {
  test('given a known language, when written, then it says to talk in it and to ask if unsure', () => {
    expect(aiReplyLanguageLine({ name: 'Hindi', source: 'setting' }))
      .toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first.")
  })

  test('given content the AI writes, when written, then it is not translated and only the messages are in the language', () => {
    expect(aiReplyLanguageLine({ name: 'Hindi', source: 'browser' }, 'the hints'))
      .toBe("Talk to me in Hindi. If you're not sure that's the language I prefer, ask me first. The language we talk in doesn't change the language or form of the hints; follow the rules for those. Only your messages to me are in Hindi.")
  })

  test('given no language, when written, then the AI asks first and uses English meanwhile', () => {
    expect(aiReplyLanguageLine({ name: 'English', source: 'none' }))
      .toBe('Ask me first which language I prefer you to talk in. Until I answer, use English.')
    expect(aiReplyLanguageLine(undefined, 'the hints'))
      .toBe('Ask me first which language I prefer you to talk in. Until I answer, use English. The language we talk in doesn\'t change the language or form of the hints; follow the rules for those. Only your messages to me are in the language I choose.')
  })
})

describe('resolveAiReplyCode', () => {
  const nameOf = code => ({ hi: 'Hindi', de: 'German', en: 'English' })[code] || ''
  test('is the chosen language, else the first browser language that has a name, else English', () => {
    expect(resolveAiReplyCode({ setting: 'hi', browserLanguages: ['de-DE'], nameOf })).toBe('hi')
    expect(resolveAiReplyCode({ setting: 'en', browserLanguages: ['xx', 'de-DE'], nameOf })).toBe('de')
    expect(resolveAiReplyCode({ setting: '', browserLanguages: [], nameOf })).toBe('en')
  })
})
