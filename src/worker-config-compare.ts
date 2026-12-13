type Settings = Record<string, unknown>
type FetchTrigger = { pattern: string; zone: string }

export type Canonical = {
  accountId?: string
  name?: string
  entrypoint?: string
  compatibilityDate?: string
  compatibilityFlags: string[]
  cache?: { enabled?: boolean; crossVersionCache?: boolean }
  exports: Record<string, unknown>
  assets?: {
    runWorkerFirst?: boolean | string[]
    htmlHandling?: string
    notFoundHandling?: string
  }
  domains: string[]
  fetchTriggers: FetchTrigger[]
  crons: string[]
  observability?: unknown
  workersDev?: boolean
  previewUrls?: boolean
  bindings: Record<string, unknown>
  unhandled: string[]
}

const isRecord = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const record = (value: unknown): Settings => (isRecord(value) ? value : {})
const records = (value: unknown): Settings[] =>
  Array.isArray(value) ? value.filter(isRecord) : []
const isString = (value: unknown): value is string => typeof value === 'string'
const string = (value: unknown) => (isString(value) ? value : undefined)
const boolean = (value: unknown) =>
  typeof value === 'boolean' ? value : undefined
const sortedStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter(isString).sort() : []

function unhandledKeys(...remaining: Settings[]) {
  return remaining.flatMap(Object.keys).sort()
}

function assetOptions(
  runWorkerFirst: unknown,
  htmlHandling: unknown,
  notFoundHandling: unknown,
) {
  return {
    runWorkerFirst:
      Array.isArray(runWorkerFirst) && runWorkerFirst.every(isString)
        ? runWorkerFirst
        : boolean(runWorkerFirst),
    htmlHandling: string(htmlHandling),
    notFoundHandling: string(notFoundHandling),
  }
}

function fetchRoute(pattern: unknown, zone: unknown): FetchTrigger[] {
  return isString(pattern) && isString(zone) ? [{ pattern, zone }] : []
}

function compareText(left: string, right: string) {
  if (left === right) return 0
  return left < right ? -1 : 1
}

const byPattern = (left: FetchTrigger, right: FetchTrigger) =>
  compareText(left.pattern, right.pattern) || compareText(left.zone, right.zone)

function wranglerRoutes(value: unknown) {
  const routes = records(value)
  return {
    domains: routes
      .filter((route) => route.custom_domain === true)
      .map((route) => route.pattern)
      .filter(isString)
      .sort(),
    fetchTriggers: routes
      .flatMap((route) => fetchRoute(route.pattern, route.zone_name))
      .sort(byPattern),
  }
}

function cloudflareTriggers(value: unknown) {
  const triggers = records(value)
  return {
    fetchTriggers: triggers
      .filter((trigger) => trigger.type === 'fetch')
      .flatMap((trigger) => fetchRoute(trigger.pattern, trigger.zone))
      .sort(byPattern),
    crons: triggers
      .filter((trigger) => trigger.type === 'scheduled')
      .map((trigger) => trigger.schedule)
      .filter(isString)
      .sort(),
  }
}

function binding(name: unknown, value: Settings): [string, Settings][] {
  return isString(name) ? [[name, value]] : []
}
const d1 = (item: Settings) =>
  binding(item.binding, {
    type: 'd1',
    name: item.database_name,
    id: item.database_id,
  })
const r2 = (item: Settings) =>
  binding(item.binding, { type: 'r2', name: item.bucket_name })
const analytics = (item: Settings) =>
  binding(item.binding, {
    type: 'analytics-engine-dataset',
    name: item.dataset,
  })
const rateLimit = (item: Settings) =>
  binding(item.name, {
    type: 'rate-limit',
    namespace: item.namespace_id,
    simple: item.simple,
  })
const aiBinding = (item: Settings) =>
  binding(
    item.binding,
    item.remote === true
      ? { type: 'ai', dev: { remote: true } }
      : { type: 'ai' },
  )
const variable = ([name, value]: [string, unknown]) => [
  name,
  { type: isString(value) ? 'text' : 'json', value },
]

export function canonicalFromWrangler(config: Settings): Canonical {
  const {
    $schema,
    name,
    account_id,
    main,
    compatibility_date,
    compatibility_flags,
    cache,
    exports,
    assets,
    routes,
    triggers,
    observability,
    workers_dev,
    preview_urls,
    d1_databases,
    r2_buckets,
    analytics_engine_datasets,
    ratelimits,
    ai,
    browser,
    version_metadata,
    vars,
    ...remaining
  } = config
  return {
    name: string(name),
    accountId: string(account_id),
    entrypoint: string(main),
    compatibilityDate: string(compatibility_date),
    compatibilityFlags: sortedStrings(compatibility_flags),
    cache: isRecord(cache)
      ? {
          enabled: boolean(cache.enabled),
          crossVersionCache: boolean(cache.cross_version_cache),
        }
      : undefined,
    exports: record(exports),
    assets: isRecord(assets)
      ? assetOptions(
          assets.run_worker_first,
          assets.html_handling,
          assets.not_found_handling,
        )
      : undefined,
    ...wranglerRoutes(routes),
    crons: sortedStrings(record(triggers).crons),
    observability,
    workersDev: boolean(workers_dev),
    previewUrls: boolean(preview_urls),
    bindings: Object.fromEntries([
      ...records(d1_databases).flatMap(d1),
      ...records(r2_buckets).flatMap(r2),
      ...records(analytics_engine_datasets).flatMap(analytics),
      ...records(ratelimits).flatMap(rateLimit),
      ...aiBinding(record(ai)),
      ...binding(record(browser).binding, { type: 'browser' }),
      ...binding(record(version_metadata).binding, {
        type: 'version-metadata',
      }),
      ...binding(record(assets).binding, { type: 'assets' }),
      ...Object.entries(record(vars)).map(variable),
    ]),
    unhandled: unhandledKeys(remaining),
  }
}

export function canonicalFromCloudflare(config: Settings): Canonical {
  const { accountId, worker, ...remaining } = config
  const {
    name,
    entrypoint,
    compatibilityDate,
    compatibilityFlags,
    cache,
    exports,
    assets,
    domains,
    triggers,
    observability,
    workersDev,
    previewUrls,
    env,
    ...remainingWorker
  } = record(worker)
  return {
    accountId: string(accountId),
    name: string(name),
    entrypoint: string(entrypoint),
    compatibilityDate: string(compatibilityDate),
    compatibilityFlags: sortedStrings(compatibilityFlags),
    cache: isRecord(cache) ? cache : undefined,
    exports: record(exports),
    assets: isRecord(assets)
      ? assetOptions(
          assets.runWorkerFirst,
          assets.htmlHandling,
          assets.notFoundHandling,
        )
      : undefined,
    domains: sortedStrings(domains),
    ...cloudflareTriggers(triggers),
    observability,
    workersDev: boolean(workersDev),
    previewUrls: boolean(previewUrls),
    bindings: record(env),
    unhandled: unhandledKeys(remaining, remainingWorker),
  }
}
