/**
 * github-utils.js
 * Browser-compatible utility for reading and updating files in a GitHub repository
 * via the GitHub REST API, using the browser's native fetch.
 *
 * Exposes window.GitHubUtils with:
 *   getGHToken()             - The in-memory GitHub token (prompts for one when absent, unless suppressed)
 *   setGHToken / clearGHToken / hasGHToken - set, drop or check it without prompting
 *   getFile(...)             - Fetch file content + current blob SHA
 *   putFile(...)             - Create or update a file (raw)
 *   putFileWithContent(...)  - Write specific content without a prior read
 *   updateFile(...)          - High-level: read → transform → commit
 */
(function (global) {
  const GITHUB_API = "https://api.github.com";

  // This module keeps the token in memory only. Whether a token pasted in a
  // browser is also kept (sessionStorage, or localStorage when remembered)
  // is the account module's choice (language/account.js); it hands the
  // token over with setGHToken.
  let _cachedToken = null;

  function getGHToken() {
    if (!_cachedToken) {
      // Skip the prompt when auth is provided out-of-band (e.g. Flutter
      // GitHubProxy injects the token server-side, or a captured-subtitle
      // event flagged that we should not prompt in-page).
      if (typeof GitHubProxy !== 'undefined' || global._suppressGHTokenPrompt) {
        return null;
      }
      const token = prompt("Enter your GitHub personal access token (PAT) with repo scope:");
      if (token) _cachedToken = token.trim();
    }
    return _cachedToken;
  }

  function clearGHToken() {
    _cachedToken = null;
  }

  /** Whether a token is in memory. Never prompts. */
  function hasGHToken() {
    return !!_cachedToken;
  }

  /** Set the token programmatically (e.g. injected by a native webview). */
  function setGHToken(token) {
    _cachedToken = token ? token.trim() : null;
  }

  function _b64encode(str) {
    // Handles UTF-8 characters (e.g. Swedish ä, ö, å)
    return btoa(unescape(encodeURIComponent(str)));
  }

  function _b64decode(b64) {
    return decodeURIComponent(escape(atob(b64.replace(/\n/g, ""))));
  }

  // Told once per failed call; the account module signs the user out on it.
  function _notifyUnauthorized() {
    try { global.dispatchEvent(new CustomEvent('cupitorGithubUnauthorized')); } catch (_) {}
  }

  async function _githubRequest(method, path, body, token) {
    // If running inside the Flutter webview, route through the GitHubProxy
    // JavaScriptChannel. The token is held in Flutter and injected server-side
    // so it is never present in the JS context.
    if (typeof GitHubProxy !== 'undefined') {
      return _githubRequestViaProxy(method, path, body);
    }

    // Fallback: direct fetch (browser / dev environment). Most callers in
    // language.js pass an empty string for `token` (the Flutter-first
    // convention) and rely on this fallback to pull the cached PAT — which
    // is set via the auto-prompt or GitHubUtils.setGHToken() from DevTools.
    const effectiveToken = token || getGHToken();
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    // Public repos answer without a token; a header of "Bearer null" turns
    // those reads into 401s.
    if (effectiveToken) headers.Authorization = `Bearer ${effectiveToken}`;
    if (body) headers['Content-Type'] = 'application/json';

    // GitHub answers GETs with Cache-Control max-age=60. Without no-store the
    // browser hands back an answer from before the last write: a PR that was
    // just opened looks absent, and a stale sha or file is the base of the
    // next write.
    const res = await fetch(`${GITHUB_API}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    // Read as text: a 204 has no body, and an error page may not be JSON.
    const text = await res.text();
    let parsed;
    try { parsed = text ? JSON.parse(text) : {}; } catch (_) { parsed = {}; }
    if (!res.ok) {
      // Only a token that was sent can have been refused: a tokenless 401
      // (e.g. GET /user with no token) says nothing about anyone's sign-in.
      if (res.status === 401 && headers.Authorization) _notifyUnauthorized();
      throw new Error(`GitHub API error ${res.status}: ${parsed.message || text}`);
    }
    return parsed;
  }

  /** Send a GitHub API request through the Flutter JavaScriptChannel proxy. */
  function _githubRequestViaProxy(method, path, body) {
    return new Promise((resolve, reject) => {
      const id = 'gh_' + Math.random().toString(36).slice(2);
      window._ghProxyHandlers = window._ghProxyHandlers || {};
      let settled = false;
      const settle = (fn) => { if (settled) return; settled = true; clearTimeout(t); delete window._ghProxyHandlers[id]; fn(); };
      // Surface the outbound call so a silent-hang can be diagnosed from the
      // in-app Log Viewer (mobile has no DevTools).
      console.log(`[GitHubProxy] → ${id} ${method} ${path}${body ? ' (with body)' : ''}`);
      window._ghProxyHandlers[id] = (statusCode, responseText) => {
        // For write operations (POST/PATCH/PUT/DELETE), include a snippet of
        // the response body so we can diagnose proxies that fake success.
        const isWrite = method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE';
        const bodyHint = isWrite ? ` body=${(responseText || '').slice(0, 200)}` : '';
        console.log(`[GitHubProxy] ← ${id} status=${statusCode} len=${(responseText || '').length}${bodyHint}`);
        let parsed;
        try { parsed = JSON.parse(responseText); } catch (_) { parsed = {}; }
        if (statusCode === 0 || statusCode >= 400) {
          if (statusCode === 401) _notifyUnauthorized();
          settle(() => reject(new Error(`GitHub API error ${statusCode}: ${parsed.message || responseText}`)));
        } else {
          settle(() => resolve(parsed));
        }
      };
      // Timeout — without this, a proxy that never calls back (e.g. the
      // Flutter side doesn't implement POST/PATCH or drops the message)
      // leaves the Promise pending forever and Push All silently hangs
      // after `[pushCapturedSubtitlesBatched] preparing commit ...`.
      const TIMEOUT_MS = 30000;
      const t = setTimeout(() => {
        console.error(`[GitHubProxy] ✗ ${id} ${method} ${path} timed out after ${TIMEOUT_MS}ms — Flutter side likely doesn't handle this method/path`);
        settle(() => reject(new Error(`GitHubProxy timeout (${TIMEOUT_MS}ms) for ${method} ${path}`)));
      }, TIMEOUT_MS);
      try {
        GitHubProxy.postMessage(JSON.stringify({
          id,
          method,
          path,
          body: body ? JSON.stringify(body) : undefined,
        }));
      } catch (e) {
        console.error(`[GitHubProxy] ✗ ${id} postMessage threw`, e);
        settle(() => reject(e));
      }
    });
  }

  /**
   * Fetches a file from GitHub. Returns { content, sha }.
   */
  let subtitleAdapter = null;
  function setSubtitleAdapter(adapter) { subtitleAdapter = adapter; }
  async function getFile(owner, repo, filePath, token, branch) {
    if (subtitleAdapter && subtitleAdapter.handles(filePath)) {
      const virtual = await subtitleAdapter.read({ path: filePath,
        read: async path => { try { return await getPhysicalFile(owner, repo, path, token, branch); }
          catch (e) { if (isNotFound(e)) return null; throw e; } } });
      if (virtual !== undefined) return virtual;
    }
    return getPhysicalFile(owner, repo, filePath, token, branch);
  }
  async function getPhysicalFile(owner, repo, filePath, token, branch) {
    const query = branch ? `?ref=${encodeURIComponent(branch)}` : "";
    const path = `/repos/${owner}/${repo}/contents/${filePath}${query}`;
    const response = await _githubRequest("GET", path, null, token);
    let b64 = response.content || "";
    // Over 1 MB the contents API leaves `content` empty (encoding "none").
    // Taken as written, a non-empty file reads as empty and the next write
    // replaces it with whatever was added to "nothing". The blob API serves
    // the same bytes up to 100 MB.
    if (!b64 && response.size > 0) {
      // Its errors are reworded so a 404 here can't pass for "no such file".
      let blob;
      try {
        blob = await _githubRequest("GET", `/repos/${owner}/${repo}/git/blobs/${response.sha}`, null, token);
      } catch (e) {
        throw new Error(`getFile: ${filePath} blob read failed (${String(e && e.message).replace(/^GitHub API error /, 'status ')})`);
      }
      b64 = blob.content || "";
      if (!b64) throw new Error(`getFile: ${filePath} is ${response.size} bytes but came back empty`);
    }
    return { content: _b64decode(b64), sha: response.sha };
  }

  /**
   * One GitHub REST call: `request('GET', '/user')`. Returns the parsed JSON
   * body; rejects with `GitHub API error <status>: <message>`. Goes through
   * GitHubProxy inside the app, direct fetch in a browser.
   */
  function request(method, path, body) {
    return _githubRequest(method, path, body || null, "");
  }

  // A read that failed because the file is not there — as opposed to one that
  // failed for any other reason (network, rate limit, proxy timeout), after
  // which the file must not be treated as empty.
  function isNotFound(err) {
    return /GitHub API error 404\b/.test(String(err && err.message));
  }

  /**
   * Creates or updates a file in a GitHub repository.
   */
  async function putFile(owner, repo, filePath, newContent, message, sha, token, branch) {
    if (subtitleAdapter && subtitleAdapter.handles(filePath)) {
      return commitMultipleFiles({ owner, repo, branch, commitMessage: message,
        files: [{ path: filePath, expectedSha: sha, getContent: () => newContent }] });
    }
    const path = `/repos/${owner}/${repo}/contents/${filePath}`;
    const body = {
      message,
      content: _b64encode(newContent),
      ...(sha && { sha }),
      ...(branch && { branch }),
    };
    return _githubRequest("PUT", path, body, token);
  }

  /**
   * Write specific content directly, fetching the current SHA automatically.
   * @param {object} options
   * @param {string} options.owner
   * @param {string} options.repo
   * @param {string} options.filePath
   * @param {string} options.content      - New UTF-8 content to write
   * @param {string} options.commitMessage
   * @param {string} [options.branch]
   */
  async function putFileWithContent({ owner, repo, filePath, content, commitMessage, branch }) {
    const token = "";getGHToken();
    //if (!token) throw new Error("No GitHub token provided.");

    let sha;
    try {
      const existing = await getFile(owner, repo, filePath, token, branch);
      sha = existing.sha;
    } catch (e) {
      // File does not exist yet — omit sha to create it
      if (!isNotFound(e)) throw e;
    }

    return putFile(owner, repo, filePath, content, commitMessage, sha, token, branch);
  }

  /**
   * Delete a file from a GitHub repository. Needs the file's current sha.
   * Resolves with the API response on success; rejects on error.
   */
  async function deleteFile(owner, repo, filePath, message, sha, token, branch) {
    if (subtitleAdapter && subtitleAdapter.handles(filePath)) {
      return commitMultipleFiles({ owner, repo, branch, commitMessage: message,
        files: [{ path: filePath, delete: true }] });
    }
    const path = `/repos/${owner}/${repo}/contents/${filePath}`;
    const body = {
      message,
      ...(sha && { sha }),
      ...(branch && { branch }),
    };
    return _githubRequest("DELETE", path, body, token);
  }

  /**
   * Fetch the file's current sha and DELETE it. Returns null if the file
   * doesn't exist (treated as already-deleted).
   */
  async function deleteFileWithLookup({ owner, repo, filePath, commitMessage, branch }) {
    let sha;
    try {
      const existing = await getFile(owner, repo, filePath, "", branch);
      sha = existing.sha;
    } catch (e) {
      if (isNotFound(e)) return null; // already gone
      throw e;
    }
    return deleteFile(owner, repo, filePath, commitMessage, sha, "", branch);
  }

  /**
   * Read → transform → commit. No-op if the content is unchanged.
   * @param {object} options
   * @param {string} options.owner
   * @param {string} options.repo
   * @param {string} options.filePath
   * @param {string} options.token
   * @param {string} options.commitMessage
   * @param {(content: string) => string} options.transform
   * @param {string} [options.branch]
   */
  async function updateFile({ owner, repo, filePath, token, commitMessage, transform, branch }) {
    if (!owner || !repo || !filePath || !token || !commitMessage || typeof transform !== "function") {
      throw new Error("Missing required options.");
    }
    const { content, sha } = await getFile(owner, repo, filePath, token, branch);
    const updatedContent = transform(content);
    if (updatedContent === content) return null;
    return putFile(owner, repo, filePath, updatedContent, commitMessage, sha, token, branch);
  }

  // GitHub's secondary rate limit blocks bursts of write calls, and it ends
  // any request that takes it more than 10 s. So file text goes inline in
  // tree calls of at most this many bytes each; a bigger file gets its own
  // blob upload. Write calls wait WRITE_GAP_MS after the previous one, as
  // GitHub asks of clients that write.
  const INLINE_TREE_MAX_BYTES = 2 * 1024 * 1024;
  const WRITE_GAP_MS = 1000;

  /**
   * Commit multiple file changes in a single git commit using the Git Data
   * API: chained tree calls with the text inline, a blob upload only for a
   * file over INLINE_TREE_MAX_BYTES, then commit + ref. Each entry's
   * `getContent(current)` receives the file's current text (or null if it
   * doesn't yet exist) and must return the new text. On a 422 (someone
   * pushed between our ref read and ref update), the whole sequence is re-run with fresh current-content
   * so transforms re-apply cleanly. Transforms run concurrently; their optional
   * second argument supplies { headSha, read(path) } for dependent files from
   * the same commit. These reads are cached and never follow a moving branch.
   *
   * @param {object} options
   * @param {string} options.owner
   * @param {string} options.repo
   * @param {string} options.branch
   * @param {string} options.commitMessage
   * @param {Array<{path: string, getContent: (current: string|null, snapshot: {headSha: string, read: (path: string) => Promise<string|null>}) => Promise<string>|string}>} options.files
   * @param {Function} [options.prepareFiles] Build a dynamic file plan from the pinned snapshot on every retry.
   * @param {number} [options.maxAttempts]
   * @param {number} [options.writeGapMs] Pause between write calls.
   */
  async function commitMultipleFiles({ owner, repo, branch, commitMessage, files, prepareFiles, maxAttempts = 5, writeGapMs = WRITE_GAP_MS }) {
    if (!owner || !repo || !branch || !commitMessage || !Array.isArray(files) || !files.length) {
      throw new Error("commitMultipleFiles: missing required options");
    }
    const token = getGHToken();
    let lastWrite = 0;
    const write = async (method, path, body) => {
      const wait = lastWrite + writeGapMs - Date.now();
      if (lastWrite && wait > 0) await new Promise(r => setTimeout(r, wait));
      try { return await _githubRequest(method, path, body, token); }
      finally { lastWrite = Date.now(); }
    };
    let lastErr;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        // 1. Current HEAD of the branch.
        const ref = await _githubRequest("GET", `/repos/${owner}/${repo}/git/ref/heads/${branch}`, null, token);
        const headSha = ref.object.sha;
        const headCommit = await _githubRequest("GET", `/repos/${owner}/${repo}/git/commits/${headSha}`, null, token);
        const baseTreeSha = headCommit.tree.sha;
        // Plan virtual subtitle writes against this exact commit, again on
        // every retry. Several logical SRT edits become one physical bundle.
        const reads = new Map();
        const read = path => {
          if (!reads.has(path)) reads.set(path, getPhysicalFile(owner, repo, path, token, headSha)
            .catch(e => { if (isNotFound(e)) return null; throw e; }));
          return reads.get(path);
        };
        const plannedFiles = prepareFiles ? await prepareFiles({ headSha,
          read: async path => (await read(path))?.content ?? null,
        }) : files;
        if (!Array.isArray(plannedFiles) || !plannedFiles.length) throw new Error('No files in the GitHub write plan.');
        const prepared = subtitleAdapter ? await subtitleAdapter.prepare({ files: plannedFiles, read }) : { files: plannedFiles };

        // 2. For each file: read current content (in parallel batches),
        //    then run the transform.
        //    Entries with `delete: true` produce a `{ path, sha: null }` tree
        //    entry instead, which tells GitHub to drop the file from this tree.
        //    Non-existent files in a delete request are silently skipped so the
        //    tree request doesn't 422 on stale local state. An optional
        //    `check(current)` sees the file as it is now (null when missing)
        //    and throws to stop the whole commit.
        //
        //    Sequential per-file getFile was the bottleneck on Push All with
        //    many captures (50+ files × ~300ms each → multi-minute hangs).
        const CONCURRENCY = 6;
        const runInBatches = async (arr, fn) => {
          const out = new Array(arr.length);
          let i = 0;
          const worker = async () => {
            while (true) {
              const idx = i++;
              if (idx >= arr.length) return;
              out[idx] = await fn(arr[idx], idx);
            }
          };
          await Promise.all(Array.from({ length: Math.min(CONCURRENCY, arr.length || 1) }, worker));
          return out;
        };

        const fileFetches = await runInBatches(prepared.files, async (f) => {
          if (f.delete) {
            try {
              const existing = await read(f.path);
              if (f.check) await f.check(existing?.content ?? null);
              if (!existing) return { f, action: 'skip' };
              return { f, action: 'delete' };
            } catch (e) {
              if (isNotFound(e)) return { f, action: 'skip' };  // already gone
              throw e;
            }
          }
          let currentText = null;
          try {
            const existing = await read(f.path);
            currentText = existing?.content ?? null;
            if (f.expectedSha && existing?.sha !== f.expectedSha) {
              const error = new Error('GitHub API error 409: file changed');
              error.conditionalWrite = true;
              throw error;
            }
          } catch (e) {
            // File doesn't exist yet — getContent will receive null. Any other
            // failure aborts: building on "nothing" would overwrite the file.
            if (!isNotFound(e)) throw e;
          }
          const newText = await f.getContent(currentText, {
            headSha,
            read: async path => (await read(path))?.content ?? null,
          });
          if (newText === null || newText === undefined) {
            console.log(`[commitMultipleFiles] skip ${f.path}: getContent returned null/undefined`);
            return { f, action: 'skip' };
          }
          if (newText === currentText) {
            console.log(`[commitMultipleFiles] skip ${f.path}: unchanged`);
            return { f, action: 'skip' };
          }
          return { f, action: 'upsert', newText };
        });

        // 3. Group the tree entries: deletes and uploaded blobs go in the
        //    first group; inline text fills groups of at most
        //    INLINE_TREE_MAX_BYTES each.
        const groups = [[]];
        let groupBytes = 0;
        fileFetches.forEach(x => {
          if (x.action === 'delete') {
            groups[0].push({ path: x.f.path, mode: "100644", type: "blob", sha: null });
          }
        });
        for (const x of fileFetches) {
          if (x.action !== 'upsert') continue;
          const size = new Blob([x.newText]).size;
          if (size > INLINE_TREE_MAX_BYTES) {
            const blob = await write("POST", `/repos/${owner}/${repo}/git/blobs`, {
              content: x.newText,
              encoding: "utf-8"
            });
            groups[0].push({ path: x.f.path, mode: "100644", type: "blob", sha: blob.sha });
            continue;
          }
          if (groupBytes + size > INLINE_TREE_MAX_BYTES && groups[groups.length - 1].length) {
            groups.push([]);
            groupBytes = 0;
          }
          groups[groups.length - 1].push({ path: x.f.path, mode: "100644", type: "blob", content: x.newText });
          groupBytes += size;
        }
        const treeEntries = groups.flat();

        if (!treeEntries.length) {
          prepared.afterCommit?.();
          console.warn(`[commitMultipleFiles] no tree entries — nothing to commit (all files unchanged or skipped)`);
          return { committed: false, reason: "no-changes" };
        }

        // 4. Build the tree one group per call, each extending the last.
        let treeSha = baseTreeSha;
        for (const group of groups) {
          if (!group.length) continue;
          treeSha = (await write("POST", `/repos/${owner}/${repo}/git/trees`, {
            base_tree: treeSha,
            tree: group
          })).sha;
        }

        // 5. Create the commit.
        const newCommit = await write("POST", `/repos/${owner}/${repo}/git/commits`, {
          message: commitMessage,
          tree: treeSha,
          parents: [headSha]
        });

        // 6. Advance the branch ref. Force is OFF — if someone pushed between
        // step 1 and this PATCH, GitHub returns 422 and we retry the whole
        // sequence so the transforms re-apply on the new content.
        await write("PATCH", `/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
          sha: newCommit.sha,
          force: false
        });

        // 7. VERIFY the ref actually advanced on GitHub. The Flutter
        //    GitHubProxy was observed returning HTTP 200 / 201 for every
        //    POST/PATCH while the remote ref didn't move — so we can't
        //    trust the proxy's success response alone.
        //
        //    We *bypass* the proxy for this check by calling `fetch` directly
        //    (the proxy is only consulted via `_githubRequest`). The repo is
        //    public, so no auth is needed for a GET on /git/ref. If the
        //    direct fetch also fails (CORS / network), we fall back to the
        //    proxy GET — better than no verification.
        //
        //    Retry with backoff: GitHub's REST replicas can lag the PATCH
        //    by a couple of seconds, and a chunked push hammers the API
        //    fast enough that the first GET often hits a stale replica.
        //    A cache-buster query param sidesteps any intermediate cache.
        const verifyDelays = [0, 600, 1200, 2000, 3000, 4000]
        let actualSha;
        let verifySource = 'direct';
        for (let v = 0; v < verifyDelays.length; v++) {
          if (verifyDelays[v]) await new Promise(r => setTimeout(r, verifyDelays[v]))
          try {
            const url = `${GITHUB_API}/repos/${owner}/${repo}/git/ref/heads/${branch}?_=${Date.now()}`;
            const res = await fetch(url, {
              cache: 'no-store',
              headers: { Accept: 'application/vnd.github+json' }
            });
            const json = await res.json();
            if (!res.ok) throw new Error(`direct verify GET status=${res.status}`);
            actualSha = json && json.object && json.object.sha;
            verifySource = 'direct';
          } catch (e) {
            try {
              verifySource = 'proxy';
              const verifyRef = await _githubRequest("GET", `/repos/${owner}/${repo}/git/ref/heads/${branch}`, null, token);
              actualSha = verifyRef && verifyRef.object && verifyRef.object.sha;
            } catch (e2) {
              console.warn(`[commitMultipleFiles] verify attempt ${v + 1} failed: ${e2.message || e.message}`)
              actualSha = null
            }
          }
          if (actualSha === newCommit.sha) break;
          // Anything other than "still on old parent" is a hard fail — if
          // the ref advanced to a DIFFERENT sha, someone else pushed and
          // retrying our verify won't change that.
          if (actualSha && actualSha !== headSha && actualSha !== newCommit.sha) {
            console.warn(`[commitMultipleFiles] verify saw foreign sha ${actualSha.slice(0, 8)} — another writer landed in between, not retrying`)
            break
          }
        }
        if (actualSha !== newCommit.sha) {
          console.error(
            `[commitMultipleFiles] verification FAILED (via ${verifySource}) after retries: expected ref to advance to ${newCommit.sha}, ` +
            `but origin/${branch} is at ${actualSha}.`
          );
          throw new Error(
            `Commit not persisted on GitHub: ref didn't advance ` +
            `(expected ${newCommit.sha && newCommit.sha.slice(0, 8)}, got ${(actualSha || 'unknown').slice(0, 8)}). ` +
            `If the commit IS visible on github.com, this is a stale-replica verify — increase the retry budget.`
          );
        }
        console.log(`[commitMultipleFiles] verified (${verifySource}): ${branch} → ${newCommit.sha.slice(0, 8)}`);
        prepared.afterCommit?.();
        return { committed: true, commitSha: newCommit.sha, files: treeEntries.map(t => t.path) };
      } catch (e) {
        lastErr = e;
        if (!e.conditionalWrite && attempt < maxAttempts - 1 && /GitHub API error (409|422)\b/.test(String(e && e.message))) {
          console.warn(`commitMultipleFiles: conflict, retrying (${attempt + 2}/${maxAttempts})`);
          continue;
        }
        throw e;
      }
    }
    throw lastErr || new Error("commitMultipleFiles: exhausted retries");
  }

  global.GitHubUtils = { getGHToken, setGHToken, clearGHToken, hasGHToken, request, isNotFound, readFile: getPhysicalFile, getFile, putFile, putFileWithContent, updateFile, deleteFile, deleteFileWithLookup, commitMultipleFiles, setSubtitleAdapter };

})(window);
