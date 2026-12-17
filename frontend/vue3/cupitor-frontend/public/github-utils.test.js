const fs = require('fs')
const path = require('path')

// github-utils.js is a plain script that sets window.GitHubUtils.
beforeAll(() => {
  // eslint-disable-next-line no-eval
  window.eval(fs.readFileSync(path.join(__dirname, 'github-utils.js'), 'utf8'))
  window.GitHubUtils.setGHToken('t')
})

const b64 = s => Buffer.from(s, 'utf8').toString('base64')
// `body` is an object (sent as JSON), a string (sent as-is) or undefined (empty).
const reply = (status, body) => {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)
  return { ok: status < 400, status, text: async () => text, json: async () => JSON.parse(text) }
}

// A fake api.github.com: `routes` maps "METHOD /path" (no query) to a reply
// or a function returning one. Every call is recorded.
function fakeGitHub(routes) {
  const calls = []
  global.fetch = jest.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${new URL(url).pathname}`
    calls.push(key)
    const r = routes[key]
    if (!r) return reply(404, { message: 'Not Found' })
    return typeof r === 'function' ? r(opts) : r
  })
  return calls
}

const R = '/repos/o/r'
const big = JSON.stringify([{ link: 'a' }, { link: 'b' }])

describe('getFile', () => {
  test('a file the contents API sends without content is read from its blob', async () => {
    fakeGitHub({
      [`GET ${R}/contents/db/index.json`]: reply(200, { content: '', encoding: 'none', size: 1156954, sha: 'S1' }),
      [`GET ${R}/git/blobs/S1`]: reply(200, { content: b64(big), encoding: 'base64' }),
    })
    expect(await window.GitHubUtils.getFile('o', 'r', 'db/index.json', '', 'gh-pages'))
      .toEqual({ content: big, sha: 'S1' })
  })

  test('an empty file stays empty without a second request', async () => {
    const calls = fakeGitHub({ [`GET ${R}/contents/e.txt`]: reply(200, { content: '', size: 0, sha: 'S0' }) })
    expect((await window.GitHubUtils.getFile('o', 'r', 'e.txt')).content).toBe('')
    expect(calls).toHaveLength(1)
  })
})

describe('commitMultipleFiles', () => {
  const head = {
    [`GET ${R}/git/ref/heads/gh-pages`]: reply(200, { object: { sha: 'H' } }),
    [`GET ${R}/git/commits/H`]: reply(200, { tree: { sha: 'T' } }),
  }
  const run = getContent => window.GitHubUtils.commitMultipleFiles({
    owner: 'o', repo: 'r', branch: 'gh-pages', commitMessage: 'm', maxAttempts: 1,
    files: [{ path: 'db/index.json', getContent }],
  })

  test('a delete with a check sees the file as it is; a check that throws stops the whole commit', async () => {
    const remove = check => window.GitHubUtils.commitMultipleFiles({ owner: 'o', repo: 'r', branch: 'gh-pages', commitMessage: 'm', maxAttempts: 1,
      files: [{ path: 's.json', delete: true, check }, { path: 'gone.json', delete: true, check }] })
    const calls = fakeGitHub({ ...head, [`GET ${R}/contents/s.json`]: reply(200, { content: b64('now'), sha: 'S', size: 3 }) })
    const seen = []
    expect(await remove(c => { seen.push(c); if (c === 'now') throw new Error('changed') }).catch(e => e.message)).toBe('changed')
    expect(seen).toContain('now')
    expect(calls.some(c => c.startsWith('POST') || c.startsWith('PATCH'))).toBe(false)
    // A passing check goes on to build a tree without the file; the missing one is skipped.
    let tree = null
    fakeGitHub({ ...head, [`GET ${R}/contents/s.json`]: reply(200, { content: b64('now'), sha: 'S', size: 3 }),
      [`POST ${R}/git/trees`]: o => { tree = JSON.parse(o.body); return reply(500, { message: 'stop here' }) } })
    const after = []
    await remove(c => { after.push(c) }).catch(() => {})
    expect(after.sort()).toEqual(['now', null].sort())
    expect(tree.tree).toEqual([{ path: 's.json', mode: '100644', type: 'blob', sha: null }])
  })

  test('a file that cannot be read is not rewritten from nothing', async () => {
    const calls = fakeGitHub({ ...head, [`GET ${R}/contents/db/index.json`]: reply(500, { message: 'boom' }) })
    const getContent = jest.fn(() => '[]')
    await expect(run(getContent)).rejects.toThrow(/500/)
    expect(getContent).not.toHaveBeenCalled()
    expect(calls.filter(c => c.startsWith('POST'))).toEqual([])
  })

  test('a file over 1 MB reaches getContent whole', async () => {
    fakeGitHub({
      ...head,
      [`GET ${R}/contents/db/index.json`]: reply(200, { content: '', encoding: 'none', size: 2e6, sha: 'S1' }),
      [`GET ${R}/git/blobs/S1`]: reply(200, { content: b64(big), encoding: 'base64' }),
    })
    const getContent = jest.fn(() => null)   // skip the write; only the read matters here
    await run(getContent).catch(() => {})
    expect(getContent).toHaveBeenCalledWith(big, expect.objectContaining({ headSha: 'H', read: expect.any(Function) }))
  })
})

describe('reads that fail for a reason other than "not found"', () => {
  test('a 404 on the blob of a large file is not taken for a missing file', async () => {
    fakeGitHub({ [`GET ${R}/contents/big.json`]: reply(200, { content: '', size: 2e6, sha: 'S1' }) })
    const err = await window.GitHubUtils.getFile('o', 'r', 'big.json').catch(e => e)
    expect(err.message).toMatch(/blob read failed/)
    expect(err.message).not.toMatch(/GitHub API error 404\b/)
  })

  test('a delete whose lookup fails is an error, not "already gone"', async () => {
    fakeGitHub({ [`GET ${R}/contents/x.srt`]: reply(403, { message: 'rate limit' }) })
    await expect(window.GitHubUtils.deleteFileWithLookup({ owner: 'o', repo: 'r', filePath: 'x.srt', commitMessage: 'm' }))
      .rejects.toThrow(/403/)
  })
})

describe('request', () => {
  afterEach(() => { window.GitHubUtils.setGHToken('t'); delete window._suppressGHTokenPrompt })

  test('is the raw API call: parsed JSON back, GitHub API error on failure', async () => {
    fakeGitHub({ 'GET /user': reply(200, { login: 'alice' }) })
    expect(await window.GitHubUtils.request('GET', '/user')).toEqual({ login: 'alice' })
    await expect(window.GitHubUtils.request('GET', '/nope')).rejects.toThrow(/GitHub API error 404/)
  })

  test('sends no Authorization header when there is no token', async () => {
    window.GitHubUtils.clearGHToken()
    window._suppressGHTokenPrompt = true
    fakeGitHub({ 'GET /repos/o/r': reply(200, { id: 1 }) })
    await window.GitHubUtils.request('GET', '/repos/o/r')
    const headers = global.fetch.mock.calls[0][1].headers
    expect(headers.Authorization).toBeUndefined()
  })

  test('hasGHToken tells whether a token is in memory, without prompting', () => {
    const prompt = jest.spyOn(window, 'prompt').mockImplementation(() => 'typed')
    window.GitHubUtils.clearGHToken()
    expect(window.GitHubUtils.hasGHToken()).toBe(false)
    window.GitHubUtils.setGHToken(' ghp_x ')
    expect(window.GitHubUtils.hasGHToken()).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
    prompt.mockRestore()
  })

  test('a token set with setGHToken is the one requests send', async () => {
    window.GitHubUtils.setGHToken(' ghp_set ')
    fakeGitHub({ 'GET /user': reply(200, { login: 'alice' }) })
    await window.GitHubUtils.request('GET', '/user')
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer ghp_set')
  })

  test('a 401 raises cupitorGithubUnauthorized on window before throwing', async () => {
    const seen = jest.fn()
    window.addEventListener('cupitorGithubUnauthorized', seen)
    fakeGitHub({ 'GET /user': reply(401, { message: 'Bad credentials' }) })
    await expect(window.GitHubUtils.request('GET', '/user')).rejects.toThrow(/GitHub API error 401/)
    expect(seen).toHaveBeenCalledTimes(1)
    window.removeEventListener('cupitorGithubUnauthorized', seen)
  })

  test('a 401 on a request sent without a token raises no event (nobody to sign out)', async () => {
    window.GitHubUtils.clearGHToken()
    window._suppressGHTokenPrompt = true
    const seen = jest.fn()
    window.addEventListener('cupitorGithubUnauthorized', seen)
    fakeGitHub({ 'GET /user': reply(401, { message: 'Requires authentication' }) })
    await expect(window.GitHubUtils.request('GET', '/user')).rejects.toThrow(/GitHub API error 401/)
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBeUndefined()
    expect(seen).not.toHaveBeenCalled()
    window.removeEventListener('cupitorGithubUnauthorized', seen)
  })

  test('sends the token as a Bearer header when there is one', async () => {
    window.GitHubUtils.setGHToken('abc')
    fakeGitHub({ 'GET /user': reply(200, { login: 'alice' }) })
    await window.GitHubUtils.request('GET', '/user')
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer abc')
  })

  test('reads and writes skip the browser HTTP cache (GitHub sends max-age=60)', async () => {
    fakeGitHub({
      'GET /repos/o/r/pulls': reply(200, []),
      'PUT /repos/o/r/contents/f.json': reply(200, { content: { sha: 'S' } }),
      'GET /repos/o/r/contents/f.json': reply(200, { content: b64('{}'), encoding: 'base64', sha: 'S0' }),
    })
    await window.GitHubUtils.request('GET', '/repos/o/r/pulls')
    await window.GitHubUtils.request('PUT', '/repos/o/r/contents/f.json', { message: 'm', content: b64('{}') })
    await window.GitHubUtils.getFile('o', 'r', 'f.json', '')
    expect(global.fetch).toHaveBeenCalledTimes(3)
    for (const [, opts] of global.fetch.mock.calls) expect(opts.cache).toBe('no-store')
  })

  test('an empty 204 reply resolves to {}', async () => {
    fakeGitHub({ 'DELETE /repos/o/r/subscription': reply(204) })
    expect(await window.GitHubUtils.request('DELETE', '/repos/o/r/subscription')).toEqual({})
  })

  test('a 401 with a non-JSON body still raises the event and a GitHub API error', async () => {
    const seen = jest.fn()
    window.addEventListener('cupitorGithubUnauthorized', seen)
    fakeGitHub({ 'GET /user': reply(401, '<html>Unauthorized</html>') })
    await expect(window.GitHubUtils.request('GET', '/user')).rejects.toThrow(/GitHub API error 401: <html>Unauthorized/)
    expect(seen).toHaveBeenCalledTimes(1)
    window.removeEventListener('cupitorGithubUnauthorized', seen)
  })

  describe('inside the app (GitHubProxy channel)', () => {
    afterEach(() => { delete window.GitHubProxy })

    test('a 401 raises cupitorGithubUnauthorized once and rejects', async () => {
      window.GitHubProxy = {
        postMessage: msg => {
          const { id } = JSON.parse(msg)
          window._ghProxyHandlers[id](401, JSON.stringify({ message: 'Bad credentials' }))
        },
      }
      global.fetch = jest.fn()
      const seen = jest.fn()
      window.addEventListener('cupitorGithubUnauthorized', seen)
      await expect(window.GitHubUtils.request('GET', '/user')).rejects.toThrow(/GitHub API error 401: Bad credentials/)
      expect(seen).toHaveBeenCalledTimes(1)
      expect(global.fetch).not.toHaveBeenCalled()
      window.removeEventListener('cupitorGithubUnauthorized', seen)
    })
  })
})

test('dependent transforms read the same pinned commit even when their reads finish first', async () => {
  const reads = []
  fakeGitHub({
    [`GET ${R}/git/ref/heads/gh-pages`]: reply(200, { object: { sha: 'H' } }),
    [`GET ${R}/git/commits/H`]: reply(200, { tree: { sha: 'T' } }),
    [`GET ${R}/contents/a.txt`]: () => new Promise(resolve => setTimeout(() => resolve(reply(200, { content: b64('A'), sha: 'A' })), 5)),
    [`GET ${R}/contents/b.txt`]: reply(200, { content: b64('B'), sha: 'B' }),
  })
  const transform = async (current, snapshot) => {
    reads.push([current, snapshot.headSha, await snapshot.read('a.txt')])
    return null
  }
  await window.GitHubUtils.commitMultipleFiles({ owner: 'o', repo: 'r', branch: 'gh-pages', commitMessage: 'm',
    files: [{ path: 'a.txt', getContent: transform }, { path: 'b.txt', getContent: transform }], maxAttempts: 1 })
  expect(reads.sort()).toEqual([['A', 'H', 'A'], ['B', 'H', 'A']])
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('/contents/a.txt'))).toHaveLength(1)
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('/contents/')).every(([url]) => new URL(url).searchParams.get('ref') === 'H')).toBe(true)
})

test('dynamic vocabulary plans discover chunk writes from the pinned commit before transforms run', async () => {
  const calls = fakeGitHub({
    [`GET ${R}/git/ref/heads/gh-pages`]: reply(200, { object: { sha: 'H' } }),
    [`GET ${R}/git/commits/H`]: reply(200, { tree: { sha: 'T' } }),
    [`GET ${R}/contents/index.json`]: reply(200, { content: b64('index'), sha: 'I' }),
  })
  const prepareFiles = jest.fn(async snapshot => {
    expect(snapshot.headSha).toBe('H')
    expect(await snapshot.read('index.json')).toBe('index')
    return [{ path: 'new-chunk.json', getContent: () => null }]
  })
  await window.GitHubUtils.commitMultipleFiles({ owner: 'o', repo: 'r', branch: 'gh-pages', commitMessage: 'vocab: split',
    files: [{ path: 'placeholder', getContent: () => { throw new Error('unprepared') } }], prepareFiles, maxAttempts: 1 })
  expect(prepareFiles).toHaveBeenCalledTimes(1)
  expect(calls.some(call => call.includes('/contents/new-chunk.json'))).toBe(true)
  expect(calls.some(call => call.includes('/contents/placeholder'))).toBe(false)
})
