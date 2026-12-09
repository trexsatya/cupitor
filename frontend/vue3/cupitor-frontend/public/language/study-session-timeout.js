export const DEFAULT_STUDY_TIMEOUT_MINUTES = 30

export function studyTimeoutMinutes(value) {
  const minutes = value == null || value === '' ? NaN : Number(value)
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440
    ? minutes : DEFAULT_STUDY_TIMEOUT_MINUTES
}

// The words for a session's status() as shown to the user.
export function sessionTimeLeftLabel(status) {
  if (!status) return 'Session timeout is off'
  if (status.expired) return 'Session timed out'
  const total = Math.ceil(status.remainingMs / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor(total / 60) % 60
  const s = String(total % 60).padStart(2, '0')
  const time = h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s
  return 'Session time left: ' + time + (status.counting ? '' : ' (paused until you tap or type)')
}

// idleAfterMs: with it, only active time counts. Each activity() keeps the
// session active for up to idleAfterMs; any longer gap without activity is
// idle and does not count. busy() counts as activity while it is true (such
// as a recording in progress). Without idleAfterMs every minute counts.
export function createStudySessionTimeout(onExpire, { canStart = () => true, idleAfterMs, busy = () => false } = {}) {
  let budget = null
  let used = 0
  let lastActivity = 0
  let timer = null
  let expired = false

  function cancel() {
    clearTimeout(timer)
    timer = null
    budget = null
    used = 0
    expired = false
  }

  // Active time since the last activity, at most idleAfterMs.
  function counted(now) {
    if (!idleAfterMs) return now - lastActivity
    return Math.min(Math.max(0, now - lastActivity), idleAfterMs)
  }

  function activity(now = Date.now()) {
    if (budget == null) return
    used += counted(now)
    lastActivity = now
    check()
  }

  function check() {
    if (budget == null) return
    clearTimeout(timer)
    timer = null
    const now = Date.now()
    if (idleAfterMs && busy()) { used += counted(now); lastActivity = now }
    const remaining = budget - used - counted(now)
    if (remaining > 0) {
      // While idle nothing counts: the next activity checks again.
      const untilIdle = idleAfterMs ? lastActivity + idleAfterMs - now : Infinity
      if (untilIdle > 0) timer = setTimeout(check, Math.min(remaining, untilIdle))
      return
    }
    // Practice can be finishing a recording at the deadline. Wait for the
    // recorder to settle before pausing the underlying clip.
    if (onExpire() === false) {
      timer = setTimeout(check, 1000)
    } else {
      cancel()
      expired = true
    }
  }

  function start(value) {
    if (!canStart()) return false
    cancel()
    const minutes = studyTimeoutMinutes(value)
    if (!minutes) return true
    budget = minutes * 60000
    lastActivity = Date.now()
    check()
    return true
  }

  return {
    start,
    cancel,
    check,
    activity,
    // Time left, and whether it is going down right now (it is not while
    // idle). Null while no session is running, such as when the timeout is off.
    status(now = Date.now()) {
      if (expired) return { expired: true }
      if (budget == null) return null
      const recording = !!idleAfterMs && busy()
      const since = recording ? Math.max(0, now - lastActivity) : counted(now)
      return {
        remainingMs: Math.max(0, budget - used - since),
        counting: !idleAfterMs || recording || now - lastActivity < idleAfterMs,
      }
    },
    get expired() { return expired },
    get blocked() { return !canStart() },
    ensure(value) {
      if (!canStart()) return false
      if (budget == null) return start(value)
      return true
    },
  }
}
