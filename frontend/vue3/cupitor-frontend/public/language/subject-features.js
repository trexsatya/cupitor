// Which language-study features a subject supports. A subject allows a feature
// unless its capabilities say `false`, so language subjects need no entries.
export const SUBJECT_FEATURES = ['dictionary', 'translation', 'speech', 'wordMaps', 'rareWords', 'stemming', 'studyCalls', 'ai']

export function subjectCan(definition, feature) {
  if (!SUBJECT_FEATURES.includes(feature)) throw new Error(`Unknown subject feature: ${feature}`)
  return definition?.capabilities?.[feature] !== false
}
export function isMusicSubject(definition) {
  return definition?.name === 'music'
}
export function disabledFeatures(definition) {
  return SUBJECT_FEATURES.filter(feature => !subjectCan(definition, feature))
}
