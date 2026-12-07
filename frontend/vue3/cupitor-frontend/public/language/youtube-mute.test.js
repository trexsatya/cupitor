import { createYoutubeMuteHolds } from './youtube-mute.js'

// isMuted() answers from the last state the iframe reported, so it lags.
function laggingPlayer(muted = false) {
  const player = { reported: muted, actual: muted }
  player.isMuted = () => player.reported
  player.mute = jest.fn(() => { player.actual = true })
  player.unMute = jest.fn(() => { player.actual = false })
  player.report = () => { player.reported = player.actual }
  return player
}

test('given one hold, when it is released, then sound comes back', () => {
  const holds = createYoutubeMuteHolds()
  const player = laggingPlayer()
  const release = holds.hold(player)
  expect(player.actual).toBe(true)
  release(); release()
  expect(player.actual).toBe(false)
  expect(player.unMute).toHaveBeenCalledTimes(1)
})

test('given a user-muted player, when a hold ends, then it stays muted', () => {
  const holds = createYoutubeMuteHolds()
  const player = laggingPlayer(true)
  holds.hold(player)()
  expect(player.unMute).not.toHaveBeenCalled()
})

test('given Practice holds the player, when Player also holds it and Practice lets go first, then sound comes back only after Player lets go', () => {
  const holds = createYoutubeMuteHolds()
  const player = laggingPlayer()
  const practice = holds.hold(player)
  player.report()
  const clip = holds.hold(player)
  practice()
  expect(player.actual).toBe(true)
  clip()
  expect(player.actual).toBe(false)
})

test('given the player has not yet reported an unmute, when a new hold starts, then it still restores sound', () => {
  let time = 0
  const holds = createYoutubeMuteHolds({ now: () => time })
  const player = laggingPlayer()
  const first = holds.hold(player)
  player.report()
  first()
  // Released, but isMuted() still says true until the iframe reports.
  time = 100
  holds.hold(player)()
  expect(player.actual).toBe(false)
})

test('given time has passed, when the user muted the player themselves, then a later hold keeps it muted', () => {
  let time = 0
  const holds = createYoutubeMuteHolds({ now: () => time })
  const player = laggingPlayer()
  holds.hold(player)()
  time = 5000
  player.actual = true; player.report()
  holds.hold(player)()
  expect(player.actual).toBe(true)
})

test('given the player reports the unmute at once, when the user mutes right after, then the next hold keeps their mute', () => {
  const holds = createYoutubeMuteHolds({ now: () => 0 })
  const player = laggingPlayer()
  player.unMute = jest.fn(() => { player.actual = false; player.report() })
  holds.hold(player)()
  player.actual = true; player.report()
  holds.hold(player)()
  expect(player.actual).toBe(true)
})
