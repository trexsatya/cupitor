// Saving files inside the installed Cupitor app. Its web view can't save
// downloads, so where the app offers FileSaveBridge it shows its own save
// dialog instead. An app without the bridge gets null: files are copied there.
//
// Message: {"id", "name", "text"}; the app replies with
// window.cupitorFileSaved(id, "saved" | "cancelled" | "failed").

let saver = null
let saverWindow = null

export function appFileSaver(win = window) {
  const bridge = win.FileSaveBridge
  if (!bridge || typeof bridge.postMessage !== 'function') return null
  if (saver && saverWindow === win) return saver
  const pending = new Map()
  let next = 0
  win.cupitorFileSaved = (id, status) => {
    const resolve = pending.get(id)
    pending.delete(id)
    if (resolve) resolve(status)
  }
  // Resolves with the app's answer.
  saver = (text, fileName) => new Promise(resolve => {
    const id = String(++next)
    pending.set(id, resolve)
    bridge.postMessage(JSON.stringify({ id, name: String(fileName || ''), text: String(text ?? '') }))
  })
  saverWindow = win
  return saver
}

// The most text an app accepts in one save when it can't say: apps before
// the "limits" question took 5 MB.
export const APP_SAVE_MAX_BYTES = 5 * 1000 * 1000
const LIMIT_WAIT_MS = 2000

// Asks the app how much one save may carry. An app that doesn't answer in
// time is an older one, with the old limit.
function appSaveLimit(win) {
  return new Promise(resolve => {
    const id = 'limits-' + Math.random().toString(36).slice(2)
    const previous = win.cupitorFileSaveLimit
    const done = value => {
      win.clearTimeout(timer)
      if (win.cupitorFileSaveLimit === answer) win.cupitorFileSaveLimit = previous
      resolve(value)
    }
    const answer = (replyId, bytes) => {
      if (replyId === id) done(Number.isFinite(bytes) && bytes > 0 ? bytes : APP_SAVE_MAX_BYTES)
      else if (typeof previous === 'function') previous(replyId, bytes)
    }
    const timer = win.setTimeout(() => done(APP_SAVE_MAX_BYTES), LIMIT_WAIT_MS)
    win.cupitorFileSaveLimit = answer
    try { win.FileSaveBridge.postMessage(JSON.stringify({ id, op: 'limits' })) }
    catch (_) { done(APP_SAVE_MAX_BYTES) }
  })
}

// Saves text as a file: through the app's save dialog inside the app, or as
// a browser download elsewhere. Resolves with "saved", "cancelled", "failed",
// "needs-update" (more than this older app accepts), "too-large" (more than
// any app accepts) or "downloaded" (browser).
export async function saveTextFile(text, fileName, { type = 'application/json', win = window } = {}) {
  const value = String(text ?? '')
  const save = appFileSaver(win)
  if (save) {
    const bytes = new win.TextEncoder().encode(value).length
    if (bytes > APP_SAVE_MAX_BYTES) {
      const limit = await appSaveLimit(win)
      // An app that answered already takes all it can; an older one may not.
      if (bytes > limit) return limit > APP_SAVE_MAX_BYTES ? 'too-large' : 'needs-update'
    }
    return save(value, fileName)
  }
  const url = win.URL.createObjectURL(new win.Blob([value], { type }))
  const link = win.document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  win.setTimeout(() => win.URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}

// A short sentence for a save result, or '' when there is nothing to say.
export function saveResultMessage(result, fileName) {
  if (result === 'saved') return `Saved ${fileName}.`
  if (result === 'failed') return `Could not save ${fileName}.`
  if (result === 'needs-update') return `${fileName} is too large for this version of the Cupitor app to save. Update the app, then try again.`
  if (result === 'too-large') return `${fileName} is too large to save from the app.`
  return ''
}
