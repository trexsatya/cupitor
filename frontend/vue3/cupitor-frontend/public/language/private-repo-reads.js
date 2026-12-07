// Reads from a private data repo.
//
// The page reads repo files from raw.githubusercontent.com, and checks repos
// on api.github.com, without signing in. That is fast and works for public
// repos. A private repo answers 404 to those reads. When the user is signed
// in (the app's GitHub proxy, or a token in a browser), a read that answers
// 404 asks GitHub, signed in, whether the repo is private. That check runs
// once per repo. If the repo is private, this read and every later read of
// that repo go through the signed-in GitHub API instead.
//
// install() wraps fetch once. Every other request goes through unchanged.

const RAW_HOST = 'raw.githubusercontent.com'
const API_HOST = 'api.github.com'

// One request header, from a Headers object, an array of pairs or a plain
// object, matched without regard to case.
function headerOf(input, init, name) {
  const headers = init?.headers || (typeof input === 'object' && input?.headers) || null
  if (!headers) return null
  if (typeof headers.get === 'function') return headers.get(name)
  const pairs = Array.isArray(headers) ? headers : Object.entries(headers)
  const found = pairs.find(([key]) => String(key).toLowerCase() === name.toLowerCase())
  return found ? String(found[1]) : null
}

// GET only, with no Authorization header of its own.
function plainRead(input, init) {
  const method = String(init?.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase()
  return method === 'GET' && headerOf(input, init, 'Authorization') == null
}

// { owner, repo, branch, path } for a raw URL. A branch may contain '/', so
// the known branches for that repo are tried first, longest first.
export function parseRawUrl(url, branchesFor = () => []) {
  if (url.hostname !== RAW_HOST) return null
  const parts = url.pathname.split('/').slice(1)
  if (parts.length < 4) return null
  const [owner, repo] = parts
  const rest = parts.slice(2)
  const known = branchesFor(owner, repo).filter(Boolean).sort((a, b) => b.length - a.length)
  for (const branch of known) {
    const segments = branch.split('/')
    if (segments.every((s, i) => rest[i] === s) && rest.length > segments.length) {
      return { owner, repo, branch, path: rest.slice(segments.length).join('/') }
    }
  }
  return { owner, repo, branch: decodeURIComponent(rest[0]), path: rest.slice(1).join('/') }
}

// { owner, repo, rest } for an api.github.com/repos/<owner>/<repo>... URL.
export function parseApiUrl(url) {
  if (url.hostname !== API_HOST) return null
  const match = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/)
  return match ? { owner: match[1], repo: match[2], rest: match[3] || '' } : null
}


/**
 * @param github  { request(method, path), readFile(owner, repo, path, branch) → {content}, isNotFound(err) }
 * @param signedIn  () => whether a signed-in request is possible now
 * @param branchesFor  (owner, repo) => branches the page reads from
 */
export function createPrivateRepoReads({ fetchFn, github, signedIn, branchesFor = () => [], log = () => {},
  Response: ResponseClass = globalThis.Response }) {
  const textResponse = (text, status = 200, type = 'text/plain; charset=utf-8') =>
    new ResponseClass(status === 404 ? '' : text, { status, headers: { 'Content-Type': type } })
  const privacy = new Map() // 'owner/repo' → Promise<boolean>: true when private and readable signed in

  function isPrivate(owner, repo) {
    const key = `${owner}/${repo}`.toLowerCase()
    if (!privacy.has(key)) {
      privacy.set(key, github.request('GET', `/repos/${owner}/${repo}`)
        .then(info => {
          const value = info?.private === true
          if (value) log(`${owner}/${repo} is private: reading it through the signed-in GitHub API`)
          return value
        }, () => false))
    }
    return privacy.get(key)
  }

  async function readRaw(target) {
    try {
      const file = await github.readFile(target.owner, target.repo, target.path, target.branch)
      return textResponse(file.content)
    } catch (error) {
      if (github.isNotFound(error)) return textResponse('', 404)
      throw new TypeError(`Failed to read ${target.owner}/${target.repo}/${decodeURIComponent(target.path)}: ${error?.message || error}`)
    }
  }

  async function readApi(target, url, accept) {
    const contents = target.rest.match(/^\/contents\/(.+)$/)
    if (contents && /vnd\.github\.raw/.test(accept)) {
      return readRaw({ owner: target.owner, repo: target.repo, path: contents[1], branch: url.searchParams.get('ref') || undefined })
    }
    try {
      const body = await github.request('GET', url.pathname + url.search)
      return textResponse(JSON.stringify(body), 200, 'application/json; charset=utf-8')
    } catch (error) {
      if (github.isNotFound(error)) return textResponse('', 404)
      throw new TypeError(`Failed to read ${url.pathname}: ${error?.message || error}`)
    }
  }

  return async function privateRepoFetch(input, init) {
    let url
    try { url = new URL(typeof input === 'string' ? input : input?.url || String(input)) } catch (_) { return fetchFn(input, init) }
    if (url.hostname !== RAW_HOST && url.hostname !== API_HOST) return fetchFn(input, init)
    if (!plainRead(input, init)) return fetchFn(input, init)
    const target = url.hostname === RAW_HOST ? parseRawUrl(url, branchesFor) : parseApiUrl(url)
    if (!target) return fetchFn(input, init)
    const read = () => url.hostname === RAW_HOST ? readRaw(target) : readApi(target, url, headerOf(input, init, 'Accept') || '')
    const key = `${target.owner}/${target.repo}`.toLowerCase()
    if (privacy.has(key) && await privacy.get(key) && signedIn()) return read()
    const response = await fetchFn(input, init)
    if (response.status !== 404 || !signedIn()) return response
    return await isPrivate(target.owner, target.repo) ? read() : response
  }
}

export function installPrivateRepoReads(w, options) {
  if (!w || w.__cupitorPrivateRepoReads) return
  const fetchFn = w.fetch.bind(w)
  w.fetch = createPrivateRepoReads({ fetchFn, ...options })
  w.__cupitorPrivateRepoReads = true
}
