// Direct links to audio or video files, which the app plays in its own media
// element (as it plays a local song's file) rather than opening them in a tab.
export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac']
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'webm', 'mov']
export const PROBE_TIMEOUT_MS = 6000

const isWeb = url => /^https?:\/\//i.test(url)

// 'audio' or 'video' from the file extension of an http(s) link (its query and
// fragment do not count); '' when the link has no known extension.
export function mediaFileType(link) {
  const text = String(link == null ? '' : link).trim()
  if (!isWeb(text)) return ''
  let path
  try { path = new URL(text).pathname } catch (_) { return '' }
  const extension = (/\.([a-z0-9]{2,5})$/i.exec(path) || [])[1]
  const lower = extension ? extension.toLowerCase() : ''
  return AUDIO_EXTENSIONS.includes(lower) ? 'audio' : VIDEO_EXTENSIONS.includes(lower) ? 'video' : ''
}

// For a link without a known extension: loads it into a hidden element and
// waits for its length. Resolves 'video' (it has a picture), 'audio', or ''
// when it cannot be loaded as media or takes longer than `timeoutMs`.
export function probeMediaFile(link, { timeoutMs = PROBE_TIMEOUT_MS, doc = document } = {}) {
  const url = String(link || '').trim()
  if (!isWeb(url)) return Promise.resolve('')
  return new Promise(resolve => {
    const el = doc.createElement('video')
    el.preload = 'metadata'
    el.muted = true
    el.setAttribute('playsinline', '')
    el.style.display = 'none'
    let timer = null
    const done = type => {
      clearTimeout(timer)
      el.removeAttribute('src')
      try { el.load() } catch (_) { /* nothing loaded */ }
      el.remove()
      resolve(type)
    }
    el.addEventListener('loadedmetadata', () => done(el.videoWidth > 0 ? 'video' : 'audio'))
    el.addEventListener('error', () => done(''))
    timer = setTimeout(() => done(''), timeoutMs)
    doc.body.append(el)
    el.src = url
  })
}
