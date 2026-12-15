import { expect, test } from 'vitest'
import {
  ARCHIVE_BUCKET,
  archiveFiles,
  inPool,
  isArchiveCall,
  LIST_PAGE_SIZE,
  listArchive,
  parseListing,
  putWithRetry,
  selectMissing,
  UPLOAD_ATTEMPTS,
  UPLOAD_CONCURRENCY,
} from './archive-upload.mjs'

const file = (key, size = 10) => ({ key, size, path: 'dir/' + key })
const entries = (...pairs) =>
  JSON.stringify(pairs.map(([key, size]) => ({ key, size, etag: 'x' })))
const noSleep = async () => {}

/**
 * A fake `cf` with a bucket in it. `listing` is what it holds at the start
 * (key to size, ordered); a put stores the file under its key at size 10 unless
 * `misnames` says the API files it under another name. `failures` makes a put
 * fail that many times. Every call is recorded, with how many puts ran at once.
 */
function fakeCf({
  listing = [],
  failures = {},
  listFails = false,
  misnames = false,
} = {}) {
  const calls = []
  const left = { ...failures }
  const live = { now: 0, most: 0 }
  const bucket = new Map(listing)
  const run = async (args) => {
    calls.push(args.join(' '))
    if (args[2] === 'list') {
      if (listFails) return { code: 1, stdout: '' }
      const after = args.includes('--start-after')
        ? args[args.indexOf('--start-after') + 1]
        : ''
      const page = [...bucket]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .filter(([key]) => key > after)
        .slice(0, LIST_PAGE_SIZE)
      return { code: 0, stdout: entries(...page) }
    }
    live.now++
    live.most = Math.max(live.most, live.now)
    await Promise.resolve()
    await Promise.resolve()
    live.now--
    const key = args[3]
    if (left[key] > 0) {
      left[key]--
      return { code: 1, stdout: '' }
    }
    bucket.set(misnames ? key.replace('/', '%2F') : key, 10)
    return { code: 0, stdout: '{}' }
  }
  return { run, calls, live, bucket }
}

test('Given a cf listing page, When it is parsed, Then keys and sizes come out and anything else is null', () => {
  expect(parseListing(entries(['a-12345678.js', 5]))).toEqual([
    { key: 'a-12345678.js', size: 5 },
  ])
  expect(parseListing('[]')).toEqual([])
  expect(parseListing('')).toBeNull()
  expect(parseListing('{"key":"a"}')).toBeNull()
  expect(parseListing('[null]')).toBeNull()
  expect(parseListing('[{"key":"a"}]')).toBeNull()
  expect(parseListing('[{"key":1,"size":2}]')).toBeNull()
})

test('Given archived names, When choosing, Then only a name that is absent or has another size is missing, and no listing means all', () => {
  const files = [file('a', 1), file('b', 2), file('c', 3)]
  const archived = new Map([
    ['a', 1],
    ['b', 99],
  ])
  expect(selectMissing(files, archived).map((f) => f.key)).toEqual(['b', 'c'])
  expect(selectMissing(files, new Map())).toEqual(files)
  expect(selectMissing(files, null)).toEqual(files)
  expect(selectMissing([], archived)).toEqual([])
})

test('Given a bucket of more than one page, When listing, Then every page is read through --start-after', async () => {
  const listing = Array.from({ length: LIST_PAGE_SIZE + 5 }, (_, i) => [
    'k' + String(i).padStart(5, '0'),
    i,
  ])
  const { run, calls } = fakeCf({ listing })
  const archived = await listArchive(run)
  expect(archived.size).toBe(LIST_PAGE_SIZE + 5)
  expect(archived.get('k00004')).toBe(4)
  expect(calls).toHaveLength(2)
  expect(calls[0]).toBe(
    `r2 objects list --bucket-name ${ARCHIVE_BUCKET} --per-page ${LIST_PAGE_SIZE}`,
  )
  expect(calls[1]).toBe(
    `${calls[0]} --start-after k${String(LIST_PAGE_SIZE - 1).padStart(5, '0')}`,
  )
})

test('Given an exactly full last page, When listing, Then one more empty page ends it', async () => {
  const listing = Array.from({ length: LIST_PAGE_SIZE }, (_, i) => [
    'k' + String(i).padStart(5, '0'),
    i,
  ])
  const { run, calls } = fakeCf({ listing })
  expect((await listArchive(run)).size).toBe(LIST_PAGE_SIZE)
  expect(calls).toHaveLength(2)
})

test.each([
  ['a failing list', { listFails: true }],
  ['an unreadable list', {}, async () => ({ code: 0, stdout: 'not json' })],
])('Given %s, When listing, Then it is null', async (_name, options, run) => {
  expect(await listArchive(run ?? fakeCf(options).run)).toBeNull()
})

test('Given an empty bucket, When listing, Then the map is empty', async () => {
  expect((await listArchive(fakeCf().run)).size).toBe(0)
})

test('Given a put that fails twice, When uploading, Then it is tried again after growing pauses and then succeeds', async () => {
  const { run, calls } = fakeCf({ failures: { a: 2 } })
  const pauses = []
  const ok = await putWithRetry(run, file('a'), async (ms) => pauses.push(ms))
  expect(ok).toBe(true)
  expect(calls).toHaveLength(3)
  expect(pauses).toHaveLength(2)
  expect(pauses[1]).toBeGreaterThan(pauses[0])
  expect(calls[0]).toBe(
    `r2 objects put a --bucket-name ${ARCHIVE_BUCKET} --file dir/a`,
  )
})

test('Given a put that keeps failing, When uploading, Then it gives up after the attempts and does not pause after the last', async () => {
  const { run, calls } = fakeCf({ failures: { a: 99 } })
  const pauses = []
  const ok = await putWithRetry(run, file('a'), async (ms) => pauses.push(ms))
  expect(ok).toBe(false)
  expect(calls).toHaveLength(UPLOAD_ATTEMPTS)
  expect(pauses).toHaveLength(UPLOAD_ATTEMPTS - 1)
})

test('Given more items than the limit, When running a pool, Then no more than the limit run at once and all of them run', async () => {
  let now = 0
  let most = 0
  const seen = []
  const ok = await inPool([1, 2, 3, 4, 5, 6, 7], 2, async (item) => {
    now++
    most = Math.max(most, now)
    await Promise.resolve()
    seen.push(item)
    now--
    return true
  })
  expect(ok).toBe(true)
  expect(most).toBe(2)
  expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
})

test('Given a failing task, When running a pool, Then no new item starts and the result is false', async () => {
  const started = []
  const ok = await inPool([1, 2, 3, 4, 5, 6], 2, async (item) => {
    started.push(item)
    await Promise.resolve()
    return item !== 1
  })
  expect(ok).toBe(false)
  expect(started.length).toBeLessThan(6)
  expect(await inPool([], 2, async () => false)).toBe(true)
})

test('Given an archive that holds most files, When archiving, Then only the missing ones are put, two at a time', async () => {
  const files = ['a', 'b', 'c', 'd', 'e'].map((key) => file(key))
  const { run, calls, live } = fakeCf({
    listing: [
      ['a', 10],
      ['b', 10],
      ['d', 10],
    ],
  })
  const logs = []
  const ok = await archiveFiles(run, files, {
    sleep: noSleep,
    log: (line) => logs.push(line),
  })
  expect(ok).toBe(true)
  const puts = calls.filter((call) => call.startsWith('r2 objects put'))
  expect(puts.map((call) => call.split(' ')[3]).sort()).toEqual(['c', 'e'])
  expect(live.most).toBeLessThanOrEqual(UPLOAD_CONCURRENCY)
  expect(logs[0]).toBe('archive: 2 of 5 files to upload')
  expect(logs.slice(1).sort()).toEqual([
    'archive: uploaded c',
    'archive: uploaded e',
  ])
  expect(calls.filter((call) => call.includes(' list '))).toHaveLength(2)
})

test('Given a fully archived release, When archiving, Then nothing is put', async () => {
  const files = [file('a'), file('b')]
  const { run, calls } = fakeCf({
    listing: [
      ['a', 10],
      ['b', 10],
    ],
  })
  expect(await archiveFiles(run, files, { sleep: noSleep, log() {} })).toBe(
    true,
  )
  expect(calls).toHaveLength(1)
})

test('Given a put that exits 0 but files the object under another name, When archiving, Then the check after the upload names it and the archive fails', async () => {
  const files = [file('components/a-12345678.js'), file('b-12345678.js')]
  const { run, bucket } = fakeCf({ misnames: true })
  const logs = []
  const ok = await archiveFiles(run, files, {
    sleep: noSleep,
    log: (line) => logs.push(line),
  })
  expect(ok).toBe(false)
  expect(bucket.has('components%2Fa-12345678.js')).toBe(true)
  expect(logs).toContain(
    'archive: not found after upload: components/a-12345678.js',
  )
  expect(logs).not.toContain('archive: not found after upload: b-12345678.js')
})

test('Given the bucket cannot be listed, When archiving, Then every file is put and the log says so', async () => {
  const files = [file('a'), file('b'), file('c')]
  const { run, calls } = fakeCf({ listFails: true })
  const logs = []
  const ok = await archiveFiles(run, files, {
    sleep: noSleep,
    log: (line) => logs.push(line),
  })
  expect(ok).toBe(true)
  expect(
    calls.filter((call) => call.startsWith('r2 objects put')),
  ).toHaveLength(3)
  expect(logs.filter((line) => !line.startsWith('archive: uploaded'))).toEqual([
    'archive: the bucket could not be listed, uploading all',
    'archive: 3 of 3 files to upload',
    'archive: the bucket could not be read back, trusting the uploads',
  ])
})

test('Given a transient failure and a permanent one, When archiving, Then the transient one is retried and the permanent one fails the archive', async () => {
  const files = [file('a'), file('b')]
  const transient = fakeCf({ failures: { a: 1 } })
  expect(
    await archiveFiles(transient.run, files, { sleep: noSleep, log() {} }),
  ).toBe(true)
  const permanent = fakeCf({ failures: { b: 99 } })
  expect(
    await archiveFiles(permanent.run, files, { sleep: noSleep, log() {} }),
  ).toBe(false)
})

test('Given files put one at a time, When archiving, Then the log holds one line per file, naming it, and the answers of cf are not needed', async () => {
  const files = [file('a'), file('b'), file('c')]
  const { run } = fakeCf({ failures: { b: 99 } })
  const logs = []
  const ok = await archiveFiles(run, files, {
    sleep: noSleep,
    log: (line) => logs.push(line),
  })
  expect(ok).toBe(false)
  expect(logs).toContain('archive: uploaded a')
  expect(logs).toContain('archive: could not upload b')
  expect(logs).not.toContain('archive: uploaded b')
})

test.each([
  [['r2', 'objects', 'put', 'a.js', '--bucket-name', 'b'], true],
  [['r2', 'objects', 'list', '--bucket-name', 'b'], true],
  [['r2', 'buckets', 'list'], false],
  [['d1', 'migrations', 'apply', 'id'], false],
  [['d1', 'time-travel', 'get-bookmark', 'id'], false],
  [[], false],
])(
  'Given the cf arguments %j, When asking whether it is an archive call, Then %s',
  (args, expected) => {
    expect(isArchiveCall(args)).toBe(expected)
  },
)

test('Given a put that succeeds only on its second try, When archiving, Then the log names the file once, as uploaded', async () => {
  const { run } = fakeCf({ failures: { a: 1 } })
  const logs = []
  const ok = await archiveFiles(run, [file('a')], {
    sleep: noSleep,
    log: (line) => logs.push(line),
  })
  expect(ok).toBe(true)
  expect(logs.filter((line) => line.includes(' a'))).toEqual([
    'archive: uploaded a',
  ])
})
