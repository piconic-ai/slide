import { execFileSync } from 'node:child_process'
import {
  closeSync,
  constants,
  openSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, parse, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import server from '../app/routes'
import { LARGE_DATASET, seedDataset } from '../cost/test-dataset'
import { applyMigrations } from '../db/test-migrations'
import { placeFiles, publish, type TestFiles } from '../exports/test-upload'
import { serveStoredFile } from '../preview/stored-file-store'
import {
  resetTables,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import type { RegionDelays } from './latency-plan'
import { delaying } from './test-latency'
// @ts-expect-error -- plain ES module without type declarations
import { makeClient } from '../../scripts/load/client.mjs'
// @ts-expect-error -- plain ES module without type declarations
import { openSlide, slideFiles } from '../../scripts/load/scenarios.mjs'
// @ts-expect-error -- plain ES module without type declarations
import { summarizeCell } from '../../scripts/perf/cells.mjs'
// @ts-expect-error -- plain ES module without type declarations
import { now, realWait } from '../../scripts/perf/delay-clock.mjs'
// @ts-expect-error -- plain ES module without type declarations
import { buildReport, renderTable } from '../../scripts/perf/report.mjs'
import {
  checkVisit,
  compareSignatures,
  signatureOf,
  visitShape,
  // @ts-expect-error -- plain ES module without type declarations
} from '../../scripts/perf/signature.mjs'
import {
  REGIONS,
  SCREENS,
  TABLES_VERSION,
  // @ts-expect-error -- plain ES module without type declarations
} from '../../scripts/perf/tables.mjs'

type CacheMode = 'cold' | 'warm'
type FileCache = Map<string, Response> | null
type Screen = keyof Fixture['urls']
type Fixture = Awaited<ReturnType<typeof prepare>>

async function prepare(platformEnv: Env) {
  // Miniflare's asset binding can lose a response body that is read after a
  // long wait (the bench's D1 delays). Read each asset at once; the asset is
  // local and costs no round trip in the bench.
  const assets = platformEnv.ASSETS
  const eagerAssets = {
    async fetch(request: Request) {
      const response = await assets.fetch(request)
      return new Response(await response.arrayBuffer(), response)
    },
  }
  const baseEnv = {
    ...testEnv(platformEnv),
    ASSETS: eagerAssets,
    CONTENT_ORIGIN: 'https://content.example',
    UPLOAD_LIMITS: { activeSessions: 20, startsPerDay: 1000, files: 500 },
  } as unknown as Env
  const db = baseEnv.DB
  await applyMigrations(db)
  await resetTables(db)
  const member = await signIn(baseEnv, 'alice')
  await seedDataset(db, LARGE_DATASET)
  const files: { path: string; bytes: Uint8Array }[] = slideFiles({
    count: 30,
    bytes: 64,
    seed: 'perf',
  })
  const version: TestFiles = Object.fromEntries(
    files.map(({ path, bytes }) => [path, bytes]),
  )
  const { deploymentId, slug } = await placeFiles(baseEnv, member, version)
  await publish(db, slug, deploymentId)
  return {
    baseEnv,
    urls: {
      share: `${TEST_ORIGIN}/@alice/${slug}`,
      profile: `${TEST_ORIGIN}/@alice`,
      file: `https://d-${deploymentId}.content.example/`,
      top: `${TEST_ORIGIN}/`,
    },
  }
}

function context(env: Env, files: FileCache, pending: Promise<unknown>[]) {
  return {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise)
    },
    passThroughOnException() {},
    exports: {
      ContentFiles: {
        async fetch(request: Request) {
          const hit = files?.get(request.url)
          if (hit) return hit.clone()
          const response = await serveStoredFile(env.UPLOADS, request)
          if (response.ok) files?.set(request.url, response.clone())
          return response
        },
      },
    },
  } as unknown as ExecutionContext
}

async function visit(
  { baseEnv, urls }: Fixture,
  screen: Screen,
  delays: RegionDelays,
  seed: string,
  files: FileCache,
) {
  const { env, trips } = delaying(baseEnv, {
    delays,
    seed,
    wait: realWait,
    now,
  })
  const pending: Promise<unknown>[] = []
  const ctx = context(env, files, pending)
  const records: { name: string; status: number | null; ms: number }[] = []
  let first: { response: Response; url: string } | undefined
  let firstStartedAt: number | undefined
  const client = makeClient({
    async send(url: string, init: RequestInit) {
      const response = await server.fetch(new Request(url, init), env, ctx)
      first ??= { response: response.clone(), url }
      return response
    },
    now() {
      const time = now()
      firstStartedAt ??= time
      return time
    },
    records,
    maxRequests: 1000,
    timeoutMs: 30_000,
    timeoutSignal: AbortSignal.timeout,
    clientIp: null,
  })
  const start = now()
  if (screen === 'share')
    await openSlide({ client, base: TEST_ORIGIN, slidePath: urls.share })
  else await client.request(screen, urls[screen])
  const wholeMs = now() - start
  await Promise.allSettled(pending)
  const firstMs = records[0]?.ms
  const firstEndedAt =
    firstStartedAt === undefined || firstMs === undefined
      ? -Infinity
      : firstStartedAt + firstMs
  const firstTrips = trips.filter(({ endedAt }) => endedAt <= firstEndedAt)
  const signature = first && {
    ...signatureOf({
      status: first.response.status,
      html: await first.response.text(),
      url: first.url,
    }),
    visit: visitShape(records),
  }
  return {
    signature,
    check: checkVisit(records),
    run: { firstMs, wholeMs, trips, firstTrips },
  }
}

function outputPath(cache: CacheMode, commit: string, both: boolean) {
  const out = process.env.PERF_BENCH_OUT
  let path =
    out ?? join(tmpdir(), `perf-bench-${cache}-${commit.slice(0, 8)}.json`)
  if (out && both) {
    const { dir, name, ext } = parse(out)
    path = join(dir, `${name}-${cache}${ext}`)
  }
  const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
  const outside = (file: string) => {
    if (file === root || file.startsWith(root + sep))
      throw new RangeError('Benchmark output must be outside the repository')
  }
  outside(resolve(path))
  const target = join(realpathSync(dirname(path)), basename(path))
  outside(target)
  return target
}

function cacheModes(value: string | undefined): CacheMode[] {
  if (value === undefined) return ['cold', 'warm']
  if (value === 'cold' || value === 'warm') return [value]
  throw new RangeError('PERF_BENCH_CACHE must be cold or warm')
}

function measureCells(
  fixture: Fixture,
  seed: string,
  readers: number,
  reads: 'replica' | 'primary',
  failures: string[],
) {
  const baselines = new Map<Screen, ReturnType<typeof signatureOf>>()

  async function measureCell(
    cache: CacheMode,
    region: string,
    delays: RegionDelays,
    screen: Screen,
  ) {
    const files = cache === 'warm' ? new Map<string, Response>() : null
    const runs = []
    // Reader -1 prepares both modes without shifting the measured seeds.
    for (let i = -1; i < readers; i++) {
      const key = `${seed}:${region}:${screen}:${i}`
      const { signature, check, run } = await visit(
        fixture,
        screen,
        delays,
        key,
        files,
      )
      if (!check.ok)
        failures.push(`${cache} ${key}: ${check.differences.join(', ')}`)
      if (!signature) continue
      if (!baselines.has(screen)) baselines.set(screen, signature)
      const match = compareSignatures(baselines.get(screen), signature)
      if (!match.ok)
        failures.push(`${cache} ${key}: ${match.differences.join(', ')}`)
      if (i >= 0) runs.push(run)
    }
    return { region, screen, ...summarizeCell(runs) }
  }

  return async (cache: CacheMode) => {
    const cells = []
    for (const [region, regional] of Object.entries<RegionDelays>(REGIONS)) {
      const delays =
        reads === 'primary'
          ? { ...regional, replica: regional.primary }
          : regional
      for (const screen of Object.keys(SCREENS) as Screen[])
        cells.push(await measureCell(cache, region, delays, screen))
    }
    return { cells, signatures: Object.fromEntries(baselines) }
  }
}

function writeReport(path: string, report: ReturnType<typeof buildReport>) {
  const fd = openSync(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_TRUNC |
      constants.O_NOFOLLOW,
  )
  try {
    writeFileSync(fd, JSON.stringify(report, null, 2) + '\n')
  } finally {
    closeSync(fd)
  }
  console.log(`${report.cache} ${path}\n${renderTable(report)}`)
}

describe.skipIf(!process.env.PERF_BENCH)('local read latency', () => {
  it('PERF-AC1/4/6/7/9/11: Given regional delays, When readers visit one at a time, Then report timings only for equivalent visits', async () => {
    const readers = Number(process.env.PERF_BENCH_READERS ?? 12)
    if (!Number.isSafeInteger(readers) || readers < 1)
      throw new RangeError('PERF_BENCH_READERS must be a positive integer')
    const seed = process.env.PERF_BENCH_SEED ?? 'perf-1'
    const reads = process.env.PERF_BENCH_READS ?? 'replica'
    if (reads !== 'replica' && reads !== 'primary')
      throw new RangeError('PERF_BENCH_READS must be replica or primary')
    const commit =
      process.env.PERF_BENCH_COMMIT ??
      execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const modes = cacheModes(process.env.PERF_BENCH_CACHE)
    const outputs = modes.map((cache) => ({
      cache,
      path: outputPath(cache, commit, modes.length > 1),
    }))
    const failures: string[] = []
    const reports = []
    const platform = await getPlatformProxy<Env>({ persist: false })
    try {
      const fixture = await prepare(platform.env)
      const measure = measureCells(fixture, seed, readers, reads, failures)
      for (const { cache, path } of outputs) {
        const { cells, signatures } = await measure(cache)
        reports.push({
          path,
          report: buildReport({
            commit,
            tablesVersion: TABLES_VERSION,
            seed,
            cache,
            reads,
            signatures,
            cells,
          }),
        })
      }
    } finally {
      await platform.dispose()
    }
    expect(failures).toEqual([])
    for (const { path, report } of reports) writeReport(path, report)
  }, 1_800_000)
})
