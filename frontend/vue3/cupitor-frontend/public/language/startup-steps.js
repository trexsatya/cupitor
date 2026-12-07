// Page start-up runs as named steps. A step that throws is logged with its
// name and reported, and the steps after it still run, so one failure does
// not leave the rest of the page unwired.

export function runStartupStep(name, fn, report = () => {}) {
  try {
    fn()
    return true
  } catch (error) {
    try { console.error(`[startup] ${name} failed:`, error) } catch (_) {}
    try { report(name, error) } catch (_) {}
    return false
  }
}

// Collects failed step names for one notice. Calls show(names) on each new
// failure so the notice stays current.
export function createStartupFailureReport(show) {
  const failed = []
  return function report(name) {
    if (!failed.includes(name)) failed.push(name)
    show(failed.slice())
  }
}

export function startupFailureMessage(names) {
  const list = names.join(', ')
  return `Part of the page didn't start (${list}). Some buttons may not work. Reload the page, and open Logs for details if it happens again.`
}
