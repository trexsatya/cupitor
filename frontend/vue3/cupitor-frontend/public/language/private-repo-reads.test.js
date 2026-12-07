/**
 * @jest-environment node
 */
import { createPrivateRepoReads, parseRawUrl } from './private-repo-reads.js'

// The test environment has no fetch Response; this is the part the module uses.
class Response {
  constructor(body, { status = 200 } = {}) { this.body = body; this.status = status }
  async text() { return this.body }
  async json() { return JSON.parse(this.body) }
}

const RAW = 'https://raw.githubusercontent.com/me/data/main/db/language/swedish/vocabulary.txt'
const notFound = () => Object.assign(new Error('GitHub API error 404: Not Found'))

function setup({ isPrivate = true, signed = true, files = { 'db/language/swedish/vocabulary.txt': '#Food\n(food)|mat|' } } = {}) {
  const fetchFn = jest.fn(async () => new Response('', { status: 404 }))
  const github = {
    request: jest.fn(async (method, path) => {
      if (path === '/repos/me/data') return { private: isPrivate }
      if (path.startsWith('/repos/me/data/contents/')) return { name: 'x' }
      throw notFound()
    }),
    readFile: jest.fn(async (owner, repo, path) => {
      if (!(path in files)) throw notFound()
      return { content: files[path] }
    }),
    isNotFound: e => /404/.test(e.message),
  }
  const read = createPrivateRepoReads({ fetchFn, github, signedIn: () => signed, branchesFor: () => ['main'], Response })
  return { read, fetchFn, github }
}

test('given a private repo, when a raw read answers 404, then it is read through the signed-in API', async () => {
  const { read, github } = setup()
  const response = await read(RAW)
  expect(response.status).toBe(200)
  expect(await response.text()).toBe('#Food\n(food)|mat|')
  expect(github.readFile).toHaveBeenCalledWith('me', 'data', 'db/language/swedish/vocabulary.txt', 'main')
})

test('given a known private repo, when it is read again, then raw is skipped and privacy is checked once', async () => {
  const { read, fetchFn, github } = setup()
  await read(RAW); await read(RAW)
  expect(fetchFn).toHaveBeenCalledTimes(1)
  expect(github.request.mock.calls.filter(([, p]) => p === '/repos/me/data')).toHaveLength(1)
})

test('given a private repo, when a file is missing, then the read still answers 404', async () => {
  const { read } = setup()
  expect((await read('https://raw.githubusercontent.com/me/data/main/db/missing.json')).status).toBe(404)
})

test('given a public repo, when a file is missing, then the 404 passes through and no API read is made', async () => {
  const { read, github } = setup({ isPrivate: false })
  expect((await read(RAW)).status).toBe(404)
  expect(github.readFile).not.toHaveBeenCalled()
})

test('given no sign-in, when a raw read answers 404, then GitHub is not asked', async () => {
  const { read, github } = setup({ signed: false })
  expect((await read(RAW)).status).toBe(404)
  expect(github.request).not.toHaveBeenCalled()
})

test('given a repo check on api.github.com, when the repo is private, then the signed-in answer is returned', async () => {
  const { read } = setup()
  const response = await read('https://api.github.com/repos/me/data', { cache: 'no-store' })
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ private: true })
})

test('given a raw contents request on api.github.com, when the repo is private, then the file text is returned', async () => {
  const { read } = setup()
  const response = await read('https://api.github.com/repos/me/data/contents/db/language/swedish/vocabulary.txt?ref=main',
    { headers: { Accept: 'application/vnd.github.raw+json' } })
  expect(await response.text()).toBe('#Food\n(food)|mat|')
})

test('given writes, other hosts or a request with its own token, then nothing is changed', async () => {
  const { read, fetchFn, github } = setup()
  await read(RAW, { method: 'PUT' })
  await read('https://example.com/x')
  await read(RAW, { headers: { Authorization: 'Bearer x' } })
  expect(fetchFn).toHaveBeenCalledTimes(3)
  expect(github.request).not.toHaveBeenCalled()
})

test('given a branch with a slash, when the raw URL is parsed, then the known branch is used', () => {
  const url = new URL('https://raw.githubusercontent.com/me/data/feature/x/db/a%20b.txt')
  expect(parseRawUrl(url, () => ['feature/x'])).toEqual({ owner: 'me', repo: 'data', branch: 'feature/x', path: 'db/a%20b.txt' })
  expect(parseRawUrl(url, () => []).branch).toBe('feature')
})
