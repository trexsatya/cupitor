import {
  syncButtonLabel, countText, diffKeyed, changeSummary, namesText, statusText, remoteText, buildModel, syncKinds, isCancelled,
} from './sync-center.js'

test('given nothing waits, when the button label is made, then it is just Sync', () => {
  expect(syncButtonLabel(0)).toBe('Sync')
})

test('given 3 kinds wait, when the button label is made, then it shows the count', () => {
  expect(syncButtonLabel(3)).toBe('Sync (3)')
})

test('given counts, when they are written, then one is singular', () => {
  expect(countText(1, 'line')).toBe('1 line')
  expect(countText(2, 'line')).toBe('2 lines')
  expect(countText(2, 'category', 'categories')).toBe('2 categories')
})

test('given a base and a current set, when they are compared, then new, changed and removed names are found', () => {
  const base = { a: { n: 1 }, b: { n: 1 }, c: { n: 1 } }
  const current = { a: { n: 1 }, b: { n: 2 }, d: { n: 1 } }
  expect(diffKeyed(base, current)).toEqual({ added: ['d'], changed: ['b'], removed: ['c'] })
})

test('given no base, when sets are compared, then everything is new', () => {
  expect(diffKeyed(null, { a: 1 })).toEqual({ added: ['a'], changed: [], removed: [] })
})

test('given a label function, when sets are compared, then names come from it', () => {
  expect(diffKeyed({}, { x1: { name: 'Fruit' } }, value => value.name).added).toEqual(['Fruit'])
})

test('given differences, when summarised, then counts and a few names are shown', () => {
  const diff = { added: ['A', 'B'], changed: ['C', 'D'], removed: ['E'] }
  expect(changeSummary(diff)).toBe('2 new, 2 changed, 1 removed: A, B, C and 2 more')
})

test('given no differences, when summarised, then the text is empty', () => {
  expect(changeSummary({ added: [], changed: [], removed: [] })).toBe('')
})

test('given many names, when listed, then the first few are shown', () => {
  expect(namesText(['a', 'b'])).toBe('a, b')
  expect(namesText(['a', 'b', 'c', 'd'])).toBe('a, b, c and 1 more')
})

test('given each state, when its status is written, then the words are plain', () => {
  expect(statusText({ state: 'syncing' })).toBe('Syncing…')
  expect(statusText({ state: 'synced' })).toBe('Synced')
  expect(statusText({ state: 'cancelled' })).toBe('Cancelled')
  expect(statusText({ state: 'failed', message: 'No network' })).toBe('Could not sync: No network')
  expect(statusText({ state: 'discard-failed', message: 'No copy' })).toBe('Could not discard: No copy')
  expect(statusText()).toBe('')
})

test('given kinds with and without changes, when the model is built, then only waiting kinds get rows, in the usual order', () => {
  const model = buildModel([
    { kind: 'captures', pending: true, summary: '2 captured subtitles' },
    { kind: 'vocabulary', pending: true, summary: '3 changes' },
    { kind: 'playlists', pending: false, summary: 'x' },
  ])
  expect(model.rows.map(row => [row.kind, row.label, row.summary])).toEqual([
    ['vocabulary', 'vocabulary', '3 changes'],
    ['captures', 'captured subtitles', '2 captured subtitles'],
  ])
  expect(model.waiting).toEqual(['vocabulary', 'captures'])
  expect(model.allSynced).toBe(false)
})

test('given nothing waits, when the model is built, then it says everything is synced', () => {
  const model = buildModel([{ kind: 'vocabulary', pending: false }])
  expect(model.rows).toEqual([])
  expect(model.allSynced).toBe(true)
})

test('given a kind was just synced, when the model is built, then its row stays with the result', () => {
  const model = buildModel([{ kind: 'vocabulary', pending: false }], { vocabulary: { state: 'synced' } })
  expect(model.rows).toEqual([
    { kind: 'vocabulary', label: 'vocabulary', summary: '', pending: false, busy: false, status: 'Synced', remote: '', behind: false, blocked: '' },
  ])
  expect(model.allSynced).toBe(true)
})

test('given a kind is syncing, when the model is built, then its row is busy', () => {
  const model = buildModel([{ kind: 'playlists', pending: true, summary: 's' }], { playlists: { state: 'syncing' } })
  expect(model.rows[0]).toMatchObject({ busy: true, status: 'Syncing…', pending: true })
})

test('given one kind fails, when all are synced, then the others still run and each is reported', async () => {
  const reports = []
  const outcome = await syncKinds(['vocabulary', 'playlists', 'captures'], async kind => {
    if (kind === 'playlists') throw new Error('Offline')
  }, (kind, result) => reports.push([kind, result.state, result.message]))
  expect(outcome).toEqual({ vocabulary: 'synced', playlists: 'failed', captures: 'synced' })
  expect(reports).toEqual([
    ['vocabulary', 'syncing', undefined], ['vocabulary', 'synced', undefined],
    ['playlists', 'syncing', undefined], ['playlists', 'failed', 'Offline'],
    ['captures', 'syncing', undefined], ['captures', 'synced', undefined],
  ])
})

test('given kinds, when all are synced, then they run one after another', async () => {
  const log = []
  await syncKinds(['vocabulary', 'captures'], async kind => {
    log.push('start ' + kind)
    await Promise.resolve()
    log.push('end ' + kind)
  }, () => {})
  expect(log).toEqual(['start vocabulary', 'end vocabulary', 'start captures', 'end captures'])
})

test('given a cancelled word maps sync, when it is reported, then it reads Cancelled', async () => {
  const error = Object.assign(new Error('Sync cancelled; local changes are kept.'), { code: 'word-maps-sync-cancelled' })
  const outcome = await syncKinds(['wordMaps'], async () => { throw error }, () => {})
  expect(outcome).toEqual({ wordMaps: 'cancelled' })
  expect(isCancelled(new Error('boom'))).toBe(false)
})

test('given each GitHub check result, when its line is written, then the words are plain', () => {
  expect(remoteText({ state: 'checking' })).toBe('Checking GitHub…')
  expect(remoteText({ state: 'current' })).toBe('Up to date with GitHub')
  expect(remoteText({ state: 'behind', summary: '1 new: Rock' })).toBe('Newer on GitHub: 1 new: Rock')
  expect(remoteText({ state: 'behind', summary: '' })).toBe('Newer on GitHub')
  expect(remoteText({ state: 'behind' }, 'Sync first')).toBe('Newer on GitHub (Sync first)')
  expect(remoteText({ state: 'unknown', message: 'Offline' })).toBe("Couldn't check GitHub: Offline")
  expect(remoteText(null)).toBe('')
  expect(remoteText(undefined)).toBe('')
})

test('given the Get latest steps, when their status is written, then the words are plain', () => {
  expect(statusText({ state: 'updating' })).toBe('Getting latest…')
  expect(statusText({ state: 'updated' })).toBe('Updated from GitHub')
  expect(statusText({ state: 'update-failed', message: 'Offline' })).toBe('Could not get the latest: Offline')
})

test('given a kind is behind GitHub with nothing waiting here, when the model is built, then it gets a row', () => {
  const model = buildModel([{ kind: 'playlists', pending: false }, { kind: 'wordMaps', pending: false }], {}, {
    playlists: { state: 'behind', summary: '1 new: Rock' }, wordMaps: { state: 'current' },
  })
  expect(model.rows.map(row => [row.kind, row.behind, row.remote, row.pending])).toEqual([
    ['playlists', true, 'Newer on GitHub: 1 new: Rock', false],
  ])
  expect(model.anyBehind).toBe(true)
  expect(model.checking).toBe(false)
  expect(model.allSynced).toBe(true)
})

test('given a kind is up to date and has local changes, when the model is built, then its row says so', () => {
  const model = buildModel([{ kind: 'playlists', pending: true, summary: 's' }], {}, { playlists: { state: 'current' } })
  expect(model.rows[0]).toMatchObject({ remote: 'Up to date with GitHub', behind: false })
})

test('given a kind could not be checked, when the model is built, then its row shows why', () => {
  const model = buildModel([{ kind: 'vocabulary', pending: false }], {}, { vocabulary: { state: 'unknown', message: 'Offline' } })
  expect(model.rows.map(row => row.remote)).toEqual(["Couldn't check GitHub: Offline"])
  expect(model.anyBehind).toBe(false)
})

test('given checks are running, when the model is built, then it is checking and a checking kind has no row of its own', () => {
  const model = buildModel([{ kind: 'playlists', pending: false }], {}, { playlists: { state: 'checking' } })
  expect(model.checking).toBe(true)
  expect(model.rows).toEqual([])
})

test('given Get latest is blocked, when the model is built, then the row carries the reason', () => {
  const model = buildModel([{ kind: 'vocabulary', pending: true, summary: 's', blocked: 'Sync first' }], {}, { vocabulary: { state: 'behind' } })
  expect(model.rows[0]).toMatchObject({ behind: true, blocked: 'Sync first', remote: 'Newer on GitHub (Sync first)' })
})

test('given a kind is getting the latest, when the model is built, then its row is busy', () => {
  const model = buildModel([{ kind: 'playlists', pending: false }], { playlists: { state: 'updating' } }, { playlists: { state: 'behind' } })
  expect(model.rows[0]).toMatchObject({ busy: true, status: 'Getting latest…' })
})

test('given a kind has no check, when the model is built, then it is not checking and not behind', () => {
  const model = buildModel([{ kind: 'captures', pending: true, summary: 's' }], {}, { captures: null })
  expect(model).toMatchObject({ checking: false, anyBehind: false })
  expect(model.rows[0].remote).toBe('')
})
