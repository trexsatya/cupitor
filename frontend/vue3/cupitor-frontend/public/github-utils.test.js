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

  // GitHub's secondary rate limit blocks bursts of write calls, so a push of
  // many files must not send one write per file, nor writes back to back.
  const writeRoutes = (log) => ({ ...head,
    [`POST ${R}/git/blobs`]: o => { log.push({ at: Date.now(), kind: 'blob', body: JSON.parse(o.body) }); return reply(201, { sha: 'B' + log.length }) },
    [`POST ${R}/git/trees`]: o => { log.push({ at: Date.now(), kind: 'tree', body: JSON.parse(o.body) }); return reply(201, { sha: 'T' + log.length }) },
    [`POST ${R}/git/commits`]: o => { log.push({ at: Date.now(), kind: 'commit', body: JSON.parse(o.body) }); return reply(201, { sha: 'C2' }) },
    [`PATCH ${R}/git/refs/heads/gh-pages`]: () => { log.push({ at: Date.now(), kind: 'ref' }); return reply(200, {}) },
    [`GET ${R}/git/ref/heads/gh-pages`]: () => reply(200, { object: { sha: log.some(w => w.kind === 'ref') ? 'C2' : 'H' } }),
  })

  test('40 small files go out in one tree call, and writes are 1 s apart', async () => {
    const log = []
    fakeGitHub(writeRoutes(log))
    const files = Array.from({ length: 40 }, (_, i) => ({ path: `d/${i}.json`, getContent: () => `{"n":${i}}` }))
    const res = await window.GitHubUtils.commitMultipleFiles({ owner: 'o', repo: 'r', branch: 'gh-pages', commitMessage: 'm', maxAttempts: 1, files })
    expect(res.committed).toBe(true)
    expect(log.map(w => w.kind)).toEqual(['tree', 'commit', 'ref'])
    expect(log[0].body.tree).toHaveLength(40)
    expect(log[0].body.tree[7]).toEqual({ path: 'd/7.json', mode: '100644', type: 'blob', content: '{"n":7}' })
    expect(log[1].at - log[0].at).toBeGreaterThanOrEqual(990)
    expect(log[2].at - log[1].at).toBeGreaterThanOrEqual(990)
  })

  test('a push of real-sized pieces is a few chained tree calls of at most 2 MB; only a file over 2 MB is uploaded alone', async () => {
    const log = []
    const piece = 'x'.repeat(368 * 1024)   // the median music details file
    const files = [
      { path: 'index.json', getContent: () => 'i'.repeat(1300 * 1024) },
      { path: 'huge.json', getContent: () => 'h'.repeat(3 * 1024 * 1024) },
      { path: 'gone.json', delete: true },
      ...Array.from({ length: 40 }, (_, i) => ({ path: `d/${i}.json`, getContent: () => piece + i })),
    ]
    fakeGitHub({ ...writeRoutes(log), [`GET ${R}/contents/gone.json`]: reply(200, { content: b64('old'), sha: 'G', size: 3 }) })
    const res = await window.GitHubUtils.commitMultipleFiles({ owner: 'o', repo: 'r', branch: 'gh-pages', commitMessage: 'm', maxAttempts: 1, files, writeGapMs: 20 })
    expect(res.committed).toBe(true)
    const kinds = log.map(w => w.kind)
    expect(kinds.filter(k => k === 'blob')).toHaveLength(1)
    const trees = log.filter(w => w.kind === 'tree')
    expect(trees.length).toBeLessThanOrEqual(10)
    trees.forEach(t => expect(t.body.tree.reduce((n, e) => n + (e.content ? e.content.length : 0), 0)).toBeLessThanOrEqual(2 * 1024 * 1024))
    // Each tree extends the one before; the commit uses the last.
    expect(trees[0].body.base_tree).toBe('T')
    trees.slice(1).forEach((t, i) => expect(t.body.base_tree).toBe('T' + (log.indexOf(trees[i]) + 1)))
    expect(log.find(w => w.kind === 'commit').body.tree).toBe('T' + (log.indexOf(trees[trees.length - 1]) + 1))
    const entries = trees.flatMap(t => t.body.tree)
    expect(entries.map(e => e.path).sort()).toEqual(['gone.json', 'huge.json', 'index.json', ...files.slice(3).map(f => f.path)].sort())
    expect(entries.find(e => e.path === 'gone.json')).toEqual({ path: 'gone.json', mode: '100644', type: 'blob', sha: null })
    expect(entries.find(e => e.path === 'huge.json').sha).toBe('B1')
    log.slice(1).forEach((w, i) => expect(w.at - log[i].at).toBeGreaterThanOrEqual(15))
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
