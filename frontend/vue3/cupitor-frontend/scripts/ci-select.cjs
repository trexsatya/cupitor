#!/usr/bin/env node
// Pick the CI test groups a set of changed files needs. Modules and test lists: ci/test-groups.json.
const fs = require('node:fs')
const path = require('node:path')

const APP_DIR = 'frontend/vue3/cupitor-frontend/'
const WORKFLOW = '.github/workflows/deploy-site.yml'
const appRoot = path.resolve(__dirname, '..')

const loadConfig = (root = appRoot) => JSON.parse(fs.readFileSync(path.join(root, 'ci/test-groups.json'), 'utf8'))

const toRegex = glob => new RegExp('^' + glob.split(/(\*\*|\*)/)
  .map(p => p === '**' ? '.*' : p === '*' ? '[^/]*' : p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('') + '$')
const matches = (file, globs) => globs.some(g => toRegex(g).test(file))

function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => {
    const file = dir ? `${dir}/${e.name}` : e.name
    if (e.name === 'node_modules' || e.name.startsWith('.') || file === 'dist' || file === 'public/vendor') return []
    return e.isDirectory() ? walk(root, file) : [file]
  })
}

const JS_REFS = [
  /\b(?:import|export)\s+(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"\n]+)['"]/g,
  /\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]/g,
  /\bnew URL\(\s*['"](\.[^'"\n]+)['"]\s*,\s*import\.meta\.url/g,
]
const HTML_REFS = [/<(?:script|link)\b[^>]*?\s(?:src|href)\s*=\s*['"]([^'"]+)['"]/gi]

// The local files `file` statically refers to. A target that does not exist is kept, so a
// deleted file still counts for the module that names it.
function references(root, file) {
  if (!/\.(html|js|mjs|cjs)$/.test(file) || !fs.existsSync(path.join(root, file))) return []
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const html = file.endsWith('.html')
  const found = []
  for (const pattern of html ? [...HTML_REFS, ...JS_REFS] : JS_REFS) {
    for (const match of source.matchAll(pattern)) {
      const spec = match[1].split(/[?#]/)[0]
      // Outside HTML a bare name is a package, not a file.
      if (!spec || /^([a-z]+:|\/\/|<)/i.test(spec) || (!/^[./]/.test(spec) && !(html && pattern === HTML_REFS[0]))) continue
      const target = spec.startsWith('/') ? `public${spec}` : path.posix.join(path.posix.dirname(file), spec)
      const resolved = ['', '.js', '.cjs', '.mjs', '/index.js'].map(ext => target + ext)
        .find(t => fs.existsSync(path.join(root, t)) && fs.statSync(path.join(root, t)).isFile())
      found.push(resolved || target)
    }
  }
  return found
}

// The files named by a group's browser commands.
const listedTests = (config, group) => config.browser.filter(s => s.group === group)
  .flatMap(s => s.tests).flatMap(c => c.match(/tests\/[\w./-]+/g) || [])

// file -> modules that reach it from their entry pages, own files or listed browser tests.
function buildGraph(config, root = appRoot) {
  const files = walk(root)
  const graph = new Map()
  for (const [name, { entries, own }] of Object.entries(config.modules)) {
    const queue = [...entries, ...files.filter(f => matches(f, own)), ...listedTests(config, name)]
    const seen = new Set()
    while (queue.length) {
      const file = queue.pop()
      if (seen.has(file)) continue
      seen.add(file)
      if (!graph.has(file)) graph.set(file, new Set())
      graph.get(file).add(name)
      queue.push(...references(root, file))
    }
  }
  return graph
}

function classify(file, config, graph) {
  if (matches(file, config.core)) return new Set(['core'])
  const modules = new Set(graph.get(file))
  for (const [name, { own }] of Object.entries(config.modules)) if (matches(file, own)) modules.add(name)
  return modules.size ? modules : new Set(['core'])
}

// The test lists of the selected modules.
function testsFor(groups, config) {
  const shards = dist => config.browser.filter(s => groups.includes(s.group) && (s.assets === 'dist') === dist)
    .map(s => ({ ...s, tests: s.tests.join('\n') }))
  return {
    groups,
    unit: config.unit.filter(u => u.group === 'core' || groups.includes(u.group)).map(u => ({ ...u, run: u.run.join('\n') })),
    source: shards(false),
    built: shards(true),
    language: groups.includes('language'),
  }
}

const selectAll = config => testsFor(Object.keys(config.modules), config)

// `files` are relative to the app folder.
function select(files, config, root = appRoot) {
  const graph = buildGraph(config, root)
  const changed = new Set(files.flatMap(f => [...classify(f, config, graph)]))
  return testsFor(Object.keys(config.modules).filter(m => changed.has('core') || changed.has(m)), config)
}

// `git diff --name-only` paths -> app-relative ones. The workflow file, and any path git had
// to quote, stay as they are and so count as core.
const appFiles = lines => lines.flatMap(line =>
  line.startsWith(APP_DIR) ? [line.slice(APP_DIR.length)] : line === WORKFLOW || line.startsWith('"') ? [line] : [])

function main(args) {
  const config = loadConfig()
  const selection = args.includes('--all') ? selectAll(config)
    : select(appFiles(fs.readFileSync(0, 'utf8').split('\n').filter(Boolean)), config)
  const out = Object.entries(selection)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n') + '\n'
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, out)
  process.stdout.write(out)
}

if (require.main === module) main(process.argv.slice(2))
module.exports = { loadConfig, buildGraph, classify, select, selectAll, appFiles }
