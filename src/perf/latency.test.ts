import { afterAll, expect, it } from 'vitest'
// @ts-expect-error -- plain ES module without type declarations
import { roundTrips } from '../../scripts/perf/trips.mjs'
import { noticeCache } from '../maintenance/notice-middleware'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { placeFiles, publish } from '../exports/test-upload'
import { serveStoredFile } from '../preview/stored-file-store'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { delayMs } from './latency-plan'
import { delaying } from './test-latency'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
await applyMigrations(database)
afterAll(() => platform.dispose())

const baseEnv = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const delays = {
  primary: { ms: 500, jitterMs: 400 },
  replica: { ms: 30, jitterMs: 10 },
  r2: { ms: 100, jitterMs: 50 },
}
const seed = 'latency'

function setup(manual = false) {
  let time = 0
  const waits: number[] = []
  const pending: (() => void)[] = []
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      waits.push(ms)
      const end = time + ms
      pending.push(() => {
        time = Math.max(time, end)
        resolve()
      })
      if (!manual) pending.shift()!()
    })
  return {
    ...delaying(baseEnv, { delays, seed, wait, now: () => time }),
    waits,
    pending,
  }
}

it('PERF-AC2: Given no session, When a bound statement runs, Then it takes one primary trip', async () => {
  const { env, trips, waits } = setup()
  const sql = 'SELECT ? AS n'
  const ms = delayMs(delays.primary, seed, 0)
  expect(await env.DB.prepare(sql).bind(42).first('n')).toBe(42)
  expect(waits).toEqual([ms])
  expect(trips).toEqual([
    {
      kind: 'd1',
      place: 'primary',
      sqls: [sql],
      delayMs: ms,
      startedAt: 0,
      endedAt: ms,
    },
  ])
})

it('PERF-AC2: Given a session without arguments, When selecting, Then the trip goes to the replica', async () => {
  const { env, trips } = setup()
  await env.DB.withSession().prepare('SELECT 1').all()
  expect(trips.map((t) => t.place)).toEqual(['replica'])
})

it('PERF-AC2: Given a session started with a bookmark, When selecting, Then the trip goes to the primary', async () => {
  const { env, trips } = setup()
  const bookmark = '00000001-00000001-00000001-' + 'a'.repeat(32)
  await env.DB.withSession(bookmark).prepare('SELECT 1').all()
  expect(trips.map((t) => t.place)).toEqual(['primary'])
})

it('PERF-AC2: Given first-unconstrained, When selecting and inserting, Then only the select goes to the replica', async () => {
  await database.prepare('CREATE TABLE latency_sample (n INTEGER)').run()
  const { env, trips } = setup()
  const session = env.DB.withSession('first-unconstrained')
  expect(await session.prepare('SELECT 1').raw()).toEqual([[1]])
  await session.prepare('INSERT INTO latency_sample VALUES (1)').run()
  expect(trips.map((t) => t.place)).toEqual(['replica', 'primary'])
})

it('PERF-AC2: Given first-primary, When selecting, Then the trip goes to the primary', async () => {
  const { env, trips } = setup()
  await env.DB.withSession('first-primary').prepare('SELECT 1').all()
  expect(trips.map((t) => t.place)).toEqual(['primary'])
})

it('PERF-AC2: Given three selects, When batched in an unconstrained session, Then they take one replica trip', async () => {
  const { env, trips, waits } = setup()
  const session = env.DB.withSession('first-unconstrained')
  const sqls = ['SELECT 1 AS n', 'SELECT ? AS n', 'SELECT 3 AS n']
  const results = await session.batch(
    sqls.map((sql, i) => {
      const statement = session.prepare(sql)
      return i === 1 ? statement.bind(2) : statement
    }),
  )
  expect(results.map((result) => result.results)).toEqual([
    [{ n: 1 }],
    [{ n: 2 }],
    [{ n: 3 }],
  ])
  expect(waits).toEqual([delayMs(delays.replica, seed, 0)])
  expect(trips).toMatchObject([{ kind: 'd1', place: 'replica', sqls }])
})

it('PERF-AC2: Given first-unconstrained, When batching a select and an insert, Then they take one primary trip', async () => {
  await database.prepare('CREATE TABLE latency_batch (n INTEGER)').run()
  const { env, trips, waits } = setup()
  const session = env.DB.withSession('first-unconstrained')
  const sqls = ['SELECT 1', 'INSERT INTO latency_batch VALUES (1)']
  await session.batch(sqls.map((sql) => session.prepare(sql)))
  expect(waits).toEqual([delayMs(delays.primary, seed, 0)])
  expect(trips).toMatchObject([{ kind: 'd1', place: 'primary', sqls }])
})

it('PERF-AC2: Given a statement prepared outside the wrapper, When batching it, Then batch throws a TypeError before any trip', () => {
  const { env, trips, waits } = setup()
  const statement = database.prepare('SELECT 1')
  expect(() => env.DB.batch([statement])).toThrow(TypeError)
  expect(trips).toHaveLength(0)
  expect(waits).toHaveLength(0)
})

it('PERF-AC2: Given three concurrent reads, When releasing all three waits, Then the reads finish after the longest delay', async () => {
  const { env, trips, waits, pending } = setup(true)
  const reads = Promise.all(
    [1, 2, 3].map((n) => env.DB.prepare(`SELECT ${n}`).all()),
  )
  expect(waits).toEqual([0, 1, 2].map((i) => delayMs(delays.primary, seed, i)))
  expect(pending).toHaveLength(3)
  for (const release of pending.splice(0).reverse()) release()
  await reads
  expect(trips.map((t) => t.sqls)).toEqual([
    ['SELECT 1'],
    ['SELECT 2'],
    ['SELECT 3'],
  ])
  expect(trips.map((t) => t.startedAt)).toEqual([0, 0, 0])
  const longest = Math.max(...waits)
  expect(trips.map((t) => t.endedAt)).toEqual([longest, longest, longest])
})

it('PERF-AC2: Given three sequential reads, When awaiting each one, Then their delays accumulate', async () => {
  const { env, trips, waits, pending } = setup(true)
  for (let i = 1; i <= 3; i++) {
    const read = env.DB.prepare('SELECT 1').all()
    expect(waits).toHaveLength(i)
    expect(pending).toHaveLength(1)
    pending.shift()!()
    await read
  }
  const [a, b, c] = waits
  expect(trips.map((t) => t.endedAt)).toEqual([a, a + b, a + b + c])
})

it('PERF-AC2: Given a missing object, When getting it, Then R2 takes one trip', async () => {
  const { env, trips, waits } = setup()
  expect(await env.UPLOADS.get('latency-missing')).toBeNull()
  expect(waits).toEqual([delayMs(delays.r2, seed, 0)])
  expect(trips).toMatchObject([{ kind: 'r2', place: 'r2' }])
})

it('PERF-AC2: Given an object key, When calling put, list and delete, Then each takes one R2 trip', async () => {
  const { env, trips, waits } = setup()
  const key = 'latency-object'
  const r2 = { kind: 'r2', place: 'r2' }
  await env.UPLOADS.put(key, 'sample')
  expect(trips).toMatchObject([r2])
  await env.UPLOADS.list({ prefix: key })
  expect(trips).toMatchObject([r2, r2])
  await env.UPLOADS.delete(key)
  expect(trips).toMatchObject([r2, r2, r2])
  expect(waits).toEqual([0, 1, 2].map((i) => delayMs(delays.r2, seed, i)))
})

it('PERF-AC2: Given a bucket, When creating and aborting a multipart upload, Then each operation takes one R2 trip', async () => {
  const { env, trips, waits } = setup()
  const r2 = { kind: 'r2', place: 'r2' }
  const upload = await env.UPLOADS.createMultipartUpload('latency-multipart')
  expect(trips).toMatchObject([r2])
  await upload.abort()
  expect(trips).toMatchObject([r2, r2])
  expect(waits).toEqual([0, 1].map((i) => delayMs(delays.r2, seed, i)))
})

it('PERF-AC2: Given the same seed, When repeating calls after reset, Then their delays repeat', async () => {
  const { env, trips, reset, waits } = setup()
  const run = async () => {
    await env.DB.prepare('SELECT 1').all()
    await env.UPLOADS.head('latency-missing')
    await env.DB.withSession('first-unconstrained').prepare('SELECT 2').raw()
    return trips.map((t) => t.delayMs)
  }
  const first = await run()
  expect(first).toEqual([
    delayMs(delays.primary, seed, 0),
    delayMs(delays.r2, seed, 1),
    delayMs(delays.replica, seed, 2),
  ])
  reset()
  expect(trips).toHaveLength(0)
  expect(await run()).toEqual(first)
  expect(waits).toEqual([...first, ...first])
})

it('PERF-AC2: Given a published slide, When an anonymous reader opens its share URL, Then the first response takes at most two serial D1 trips on the replica', async () => {
  const member = await signIn(baseEnv, 'alice')
  const { slug, deploymentId } = await placeFiles(baseEnv, member, {
    'index.html': '<!doctype html><title>Talk</title><h1>Talk</h1>',
  })
  await publish(database, slug, deploymentId)
  // Exclude the periodic maintenance notice refresh, as in the cost fixture.
  await noticeCache.get(baseEnv)
  const { env, trips } = setup()
  const context = {
    waitUntil() {},
    passThroughOnException() {},
    exports: {
      ContentFiles: {
        fetch(request: Request) {
          return serveStoredFile(env.UPLOADS, request)
        },
      },
      CoverShots: {
        async fetch() {
          return new Response('jpeg', { headers: { 'Cf-Cache-Status': 'HIT' } })
        },
      },
    },
  } as unknown as ExecutionContext
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/@alice/${slug}`),
    env,
    context,
  )
  expect(roundTrips(trips).d1.serial).toBeLessThanOrEqual(2)
  await response.text()
  expect(response.status).toBe(200)
  expect(trips.some((t) => t.place === 'replica')).toBe(true)
  // An anonymous reader of a public slide reads nothing from the primary.
  expect(trips.filter((t) => t.place === 'primary')).toEqual([])
}, 120_000)
