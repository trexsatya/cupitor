// The language an AI should talk to the learner in. Only what the AI says to
// the learner changes: the app's own screens, the guides, data formats and the
// study-language content stay as they are.

const LANGUAGE_CODE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i
const NOT_A_NAME = /^(root|unknown language)$/i

const primary = code => String(code || '').trim().split(/[-_]/)[0].toLowerCase()

// The name of a language code, or '' when it has none: the lookup throws, gives
// the code back, or says "root" or "Unknown language" (as for "und"). A code
// the lookup refuses, such as "hi-12", falls back to its primary subtag.
function languageName(code, nameOf) {
  const tidy = (value, asked) => {
    const text = typeof value === 'string' ? value.trim() : ''
    return text && !NOT_A_NAME.test(text) && text.toLowerCase() !== String(asked).toLowerCase() ? text : ''
  }
  const tryName = asked => {
    try { return tidy(nameOf(asked), asked) } catch (_) { return '' }
  }
  const base = primary(code)
  return tryName(code) || (base !== String(code).toLowerCase() ? tryName(base) : '')
}

// The "I know well" setting counts as chosen when it is a language other than
// English. The setting is also 'en' by default, and switching the study
// language carries it over as 'en' even when nobody chose it, so 'en' cannot
// be told from a choice.
const chosenLanguage = setting => {
  const code = String(setting || '').trim()
  return LANGUAGE_CODE.test(code) && primary(code) !== 'en' ? code : ''
}

// `nameOf(code)`: the English name of a language code.
// Returns { name, source }: source is 'setting', 'browser' or 'none' (then the
// name is English and the AI asks first).
export function resolveAiReplyLanguage({ setting, browserLanguages, nameOf }) {
  const chosen = chosenLanguage(setting)
  const chosenName = chosen && languageName(chosen, nameOf)
  if (chosenName) return { name: chosenName, source: 'setting' }
  for (const raw of browserLanguages || []) {
    const code = String(raw || '').trim()
    if (!LANGUAGE_CODE.test(code) || primary(code) === 'und') continue
    const name = languageName(primary(code), nameOf)
    if (name) return { name, source: 'browser' }
  }
  return { name: 'English', source: 'none' }
}

// One line for an AI prompt or a file handed to an AI. `content` (optional)
// names what the AI writes for the app, such as "the hints": it stays in the
// language and form the rules give, and is not translated.
export function aiReplyLanguageLine(reply, content = '') {
  const { name, source } = reply || { name: 'English', source: 'none' }
  if (source === 'none') {
    return 'Ask me first which language I prefer you to talk in. Until I answer, use English.' +
      (content ? ` The language we talk in doesn't change the language or form of ${content}; follow the rules for those. Only your messages to me are in the language I choose.` : '')
  }
  return `Talk to me in ${name}. If you're not sure that's the language I prefer, ask me first.` +
    (content ? ` The language we talk in doesn't change the language or form of ${content}; follow the rules for those. Only your messages to me are in ${name}.` : '')
}

// The language code behind resolveAiReplyLanguage's choice ("hi", "de"), or ''
// when there is none: the language the AI is asked to write in.
export function resolveAiReplyCode({ setting, browserLanguages, nameOf }) {
  const chosen = chosenLanguage(setting)
  if (chosen && languageName(chosen, nameOf)) return chosen
  for (const raw of browserLanguages || []) {
    const code = String(raw || '').trim()
    if (!LANGUAGE_CODE.test(code) || primary(code) === 'und') continue
    if (languageName(primary(code), nameOf)) return primary(code)
  }
  return 'en'
}
