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

// The most text the app accepts in one save (StudyFileSaveRequest.maxBytes).
export const APP_SAVE_MAX_BYTES = 5 * 1000 * 1000

// Saves text as a file: through the app's save dialog inside the app, or as
// a browser download elsewhere. Resolves with "saved", "cancelled", "failed",
// "too-large" (more than the app accepts) or "downloaded" (browser).
export async function saveTextFile(text, fileName, { type = 'application/json', win = window } = {}) {
  const value = String(text ?? '')
  const save = appFileSaver(win)
  if (save) {
    if (new win.TextEncoder().encode(value).length > APP_SAVE_MAX_BYTES) return 'too-large'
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
  if (result === 'too-large') return `${fileName} is too large to save in the app. Open the website in a browser to save it.`
  return ''
}
