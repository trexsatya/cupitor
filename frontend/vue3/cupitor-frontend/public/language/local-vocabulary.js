// The local vocabulary service (localhost:5000) that a developer can run
// next to the app on localhost.

// Asks the service for the vocabulary. The answer is one of:
// - { status: 'ok', text }: the vocabulary file's text.
// - { status: 'gone' }: there is no service: it answered 404 or could not be
//   reached (refused connection, network error).
// - { status: 'error', reason }: the service is there but this answer is
//   unusable (another error status, or no vocabulary text in the answer).
export async function readLocalVocabulary(url, fetchImpl = fetch) {
  let response
  try {
    response = await fetchImpl(url)
  } catch (_) {
    return { status: 'gone' }
  }
  if (response.status === 404) return { status: 'gone' }
  if (!response.ok) return { status: 'error', reason: `HTTP ${response.status}` }
  try {
    const body = await response.json()
    if (body && typeof body.text === 'string') return { status: 'ok', text: body.text }
  } catch (_) {}
  return { status: 'error', reason: 'the answer has no vocabulary text' }
}

// Reads the service every `every` ms. A good answer goes to onText. When the
// service is gone the polling stops for good and onGone runs once. Other
// failures change nothing and the next read tries again.
export function pollLocalVocabulary({ read, onText, onGone, every = 5000 }) {
  let stopped = false
  const timer = setInterval(async () => {
    const result = await read()
    // A slow answer can come back after a later one found the service gone.
    if (stopped) return
    if (result.status === 'ok') onText(result.text)
    else if (result.status === 'gone') {
      stopped = true
      clearInterval(timer)
      onGone()
    }
  }, every)
}
