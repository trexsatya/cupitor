// A song's score file: the notation as JSON text, and back.
// A file that is not a score reads as null.
export function songScoreToText(notation) {
  return JSON.stringify({ source: notation.source || null, xml: notation.xml, timing: notation.timing || null }, null, 1) + '\n'
}
export function songScoreFromText(text) {
  let data
  try { data = JSON.parse(text) } catch (_) { return null }
  if (!data || typeof data !== 'object' || typeof data.xml !== 'string' || !data.xml) return null
  return { source: data.source || null, xml: data.xml, timing: data.timing || null }
}
