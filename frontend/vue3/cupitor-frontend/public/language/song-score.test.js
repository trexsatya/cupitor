import { songScoreToText, songScoreFromText } from './song-score'

const score = { source: { kind: 'file', name: 'a.musicxml' }, xml: '<score-partwise/>', timing: { anchor: 1, bpm: 60, marks: [] } }

test('the file text round-trips and refuses things that are not scores', () => {
  expect(songScoreFromText(songScoreToText(score))).toEqual(score)
  expect(songScoreFromText('not json')).toBe(null)
  expect(songScoreFromText('{"xml":""}')).toBe(null)
  expect(songScoreFromText('[]')).toBe(null)
})
