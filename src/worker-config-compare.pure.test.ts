import { expect, test } from 'vitest'
import {
  canonicalFromCloudflare,
  canonicalFromWrangler,
} from './worker-config-compare'

type Settings = Record<string, unknown>
const simple = { limit: 10, period: 60 }
const limiter = { name: 'LIMIT', namespace_id: '42', simple }

const bindings: [string, Settings, Settings][] = [
  [
    'a D1 database',
    {
      d1_databases: [
        { binding: 'DB', database_name: 'talks', database_id: '123' },
      ],
    },
    { DB: { type: 'd1', name: 'talks', id: '123' } },
  ],
  [
    'an R2 bucket',
    { r2_buckets: [{ binding: 'FILES', bucket_name: 'files' }] },
    { FILES: { type: 'r2', name: 'files' } },
  ],
  [
    'an analytics dataset',
    { analytics_engine_datasets: [{ binding: 'EVENTS', dataset: 'events' }] },
    { EVENTS: { type: 'analytics-engine-dataset', name: 'events' } },
  ],
  ['a browser', { browser: { binding: 'B' } }, { B: { type: 'browser' } }],
  [
    'remote AI',
    { ai: { binding: 'AI', remote: true } },
    { AI: { type: 'ai', dev: { remote: true } } },
  ],
  [
    'version metadata',
    { version_metadata: { binding: 'VERSION' } },
    { VERSION: { type: 'version-metadata' } },
  ],
  [
    'a rate limit',
    { ratelimits: [limiter] },
    { LIMIT: { type: 'rate-limit', namespace: '42', simple } },
  ],
  [
    'a text variable',
    { vars: { TITLE: 'talk' } },
    { TITLE: { type: 'text', value: 'talk' } },
  ],
  [
    'a JSON variable',
    { vars: { OPTIONS: { count: 0 } } },
    { OPTIONS: { type: 'json', value: { count: 0 } } },
  ],
]
test.each(bindings)(
  'CFC-AC3: Given %s, when both forms are compared, then their named bindings match',
  (_, wrangler, env) => {
    const result = canonicalFromWrangler(wrangler)
    expect(result.bindings).toEqual(env)
    expect(result.unhandled).toEqual([])
    expect(result).toEqual(canonicalFromCloudflare({ worker: { env } }))
  },
)

test.each([true, false])(
  'CFC-AC3: Given assets with binding present=%s, when compared, then options and bindings match',
  (bound) => {
    const paths = ['/private/*', '!/private/login']
    const assets = {
      runWorkerFirst: paths,
      htmlHandling: 'none',
      notFoundHandling: '404-page',
    }
    const env = bound ? { FILES: { type: 'assets' } } : {}
    const result = canonicalFromWrangler({
      assets: {
        directory: './public',
        ...(bound ? { binding: 'FILES' } : {}),
        run_worker_first: paths,
        html_handling: 'none',
        not_found_handling: '404-page',
      },
    })
    expect(result.assets).toEqual(assets)
    expect(result.bindings).toEqual(env)
    expect(result).toEqual(canonicalFromCloudflare({ worker: { assets, env } }))
  },
)

const zoneRoute = { pattern: 'a.test/*', zone_name: 'a.test' }
const fetchTrigger = { type: 'fetch', pattern: 'a.test/*', zone: 'a.test' }
const domain = { pattern: 'b.test', custom_domain: true }
test('CFC-AC3: Given domain and zone routes, when compared, then domains and fetch triggers match', () => {
  const result = canonicalFromWrangler({ routes: [domain, zoneRoute] })
  expect(result.domains).toEqual(['b.test'])
  expect(result.fetchTriggers).toEqual([
    { pattern: 'a.test/*', zone: 'a.test' },
  ])
  expect(result).toEqual(
    canonicalFromCloudflare({
      worker: { domains: ['b.test'], triggers: [fetchTrigger] },
    }),
  )
})

const daily = '0 0 * * *'
const hourly = '0 * * * *'
const scheduled = (schedule: string) => ({ type: 'scheduled', schedule })
test('CFC-AC3: Given a cron, when compared, then the schedules match', () => {
  const result = canonicalFromWrangler({ triggers: { crons: [daily] } })
  expect(result.crons).toEqual([daily])
  expect(result).toEqual(
    canonicalFromCloudflare({ worker: { triggers: [scheduled(daily)] } }),
  )
})

const differences: [string, Settings, Settings][] = [
  [
    'a changed rate limit',
    { ratelimits: [limiter] },
    {
      env: {
        LIMIT: {
          type: 'rate-limit',
          namespace: '42',
          simple: { ...simple, limit: 11 },
        },
      },
    },
  ],
  [
    'a changed variable',
    { vars: { TITLE: 'talk' } },
    { env: { TITLE: { type: 'text', value: 'slide' } } },
  ],
  ['a missing route', { routes: [zoneRoute] }, {}],
  [
    'a different zone',
    { routes: [zoneRoute] },
    { triggers: [{ ...fetchTrigger, zone: 'test' }] },
  ],
  [
    'a different cron',
    { triggers: { crons: [daily] } },
    { triggers: [scheduled(hourly)] },
  ],
  [
    'AI with different remote settings',
    { ai: { binding: 'AI' } },
    { env: { AI: { type: 'ai', dev: { remote: true } } } },
  ],
]
test.each(differences)(
  'CFC-AC3: Given %s, when compared, then the settings differ',
  (_, wrangler, worker) => {
    expect(canonicalFromWrangler(wrangler)).not.toEqual(
      canonicalFromCloudflare({ worker }),
    )
  },
)

test('CFC-AC3: Given unknown keys, when compared, then each form lists its unhandled keys in order', () => {
  expect(
    canonicalFromWrangler({ kv_namespaces: [], $schema: 'schema' }).unhandled,
  ).toEqual(['kv_namespaces'])
  expect(
    canonicalFromCloudflare({ zeta: false, worker: { alpha: null } }).unhandled,
  ).toEqual(['alpha', 'zeta'])
})

test('CFC-AC3: Given reordered flags, domains, routes and crons, when compared, then their settings match', () => {
  const flags = Object.freeze(['z', 'a'])
  const crons = Object.freeze([daily, hourly])
  const result = canonicalFromWrangler({
    compatibility_flags: flags,
    routes: [
      domain,
      { ...domain, pattern: 'a.test' },
      zoneRoute,
      { ...zoneRoute, pattern: 'b.test/*' },
    ],
    triggers: { crons },
  })
  expect(result).toEqual(
    canonicalFromCloudflare({
      worker: {
        compatibilityFlags: ['a', 'z'],
        domains: ['a.test', 'b.test'],
        triggers: [
          scheduled(hourly),
          scheduled(daily),
          { ...fetchTrigger, pattern: 'b.test/*' },
          fetchTrigger,
        ],
      },
    }),
  )
  expect(result.compatibilityFlags).toEqual(['a', 'z'])
})

test('CFC-AC3: Given Worker metadata and policies, when compared, then their values are preserved', () => {
  const shared = {
    name: 'talks',
    exports: { default: { type: 'worker' } },
    observability: { enabled: true },
  }
  const worker = {
    ...shared,
    entrypoint: 'src/main.ts',
    compatibilityDate: '2026-01-01',
    cache: { enabled: false, crossVersionCache: true },
    workersDev: false,
    previewUrls: true,
  }
  const result = canonicalFromWrangler({
    ...shared,
    $schema: 'schema',
    account_id: '123',
    main: worker.entrypoint,
    compatibility_date: worker.compatibilityDate,
    cache: { enabled: false, cross_version_cache: true },
    workers_dev: false,
    preview_urls: true,
  })
  expect(result).toMatchObject({ ...worker, accountId: '123', unhandled: [] })
  expect(result).toEqual(canonicalFromCloudflare({ accountId: '123', worker }))
})

test.each([
  ['a zone-less route', { pattern: 'x.test/*' }],
  ['a route with only a zone ID', { pattern: 'x.test/*', zone_id: '123' }],
  ['a plain-string route', 'x.test/*'],
])(
  'CFC-AC3: Given %s, when compared, then its original route index is reported',
  (_, route) => {
    expect(
      canonicalFromWrangler({ routes: [domain, route] }).unhandled,
    ).toEqual(['routes[1]'])
  },
)

test('CFC-AC3: Given a custom domain with a zone name, when compared, then it appears only in domains', () => {
  const result = canonicalFromWrangler({
    routes: [{ ...domain, zone_name: 'b.test' }],
  })
  expect(result.domains).toEqual(['b.test'])
  expect(result.fetchTriggers).toEqual([])
  expect(result.unhandled).toEqual([])
})

test.each([
  ['a fetch trigger without a zone', { type: 'fetch', pattern: 'x.test/*' }],
  ['an unknown trigger type', { type: 'queue' }],
])(
  'CFC-AC3: Given %s, when compared, then its original trigger index is reported',
  (_, trigger) => {
    expect(
      canonicalFromCloudflare({ worker: { triggers: [fetchTrigger, trigger] } })
        .unhandled,
    ).toEqual(['triggers[1]'])
  },
)

test.each([
  [
    'r2_buckets',
    { r2_buckets: [{ binding: 'A' }, { extra: true }] },
    'r2_buckets[1].extra',
  ],
  ['ai', { ai: { extra: true } }, 'ai.extra'],
])(
  'CFC-AC3: Given an unknown key in %s, when compared, then its path is reported',
  (_, config, path) => {
    expect(canonicalFromWrangler(config).unhandled).toEqual([path])
  },
)

test.each(['cache', 'assets'])(
  'CFC-AC3: Given an unknown key in %s, when both forms are compared, then each reports its path once in order',
  (section) => {
    const settings = { [section]: { extra: true }, zeta: true }
    const expected = [section + '.extra', 'zeta']
    expect(canonicalFromWrangler(settings).unhandled).toEqual(expected)
    expect(
      canonicalFromCloudflare({ worker: settings, zeta: true }).unhandled,
    ).toEqual(expected)
  },
)

test('CFC-AC3: Given known keys alone, when both forms are compared, then unhandled is empty', () => {
  expect(
    canonicalFromWrangler({
      ...Object.assign({}, ...bindings.map(([, settings]) => settings)),
      cache: { enabled: false, cross_version_cache: true },
      assets: {
        directory: '.',
        binding: 'FILES',
        run_worker_first: true,
        html_handling: 'none',
        not_found_handling: 'none',
      },
    }).unhandled,
  ).toEqual([])
  expect(
    canonicalFromCloudflare({
      worker: {
        cache: { enabled: false, crossVersionCache: true },
        assets: {
          runWorkerFirst: true,
          htmlHandling: 'none',
          notFoundHandling: 'none',
        },
      },
    }).unhandled,
  ).toEqual([])
})
