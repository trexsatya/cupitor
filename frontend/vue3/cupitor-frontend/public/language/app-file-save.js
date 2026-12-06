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
