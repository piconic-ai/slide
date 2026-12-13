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

function unhandledKeys(...groups: string[][]) {
  return [...new Set(groups.flat())].sort()
}

function unknownKeys(value: unknown, path: string, known: readonly string[]) {
  return Object.keys(record(value))
    .filter((key) => !known.includes(key))
    .map((key) => `${path}.${key}`)
}

const bindingKeys = {
  d1_databases: ['binding', 'database_name', 'database_id'],
  r2_buckets: ['binding', 'bucket_name'],
  analytics_engine_datasets: ['binding', 'dataset'],
  ratelimits: ['name', 'namespace_id', 'simple'],
}

function unknownBindingKeys(config: Settings) {
  return Object.entries(bindingKeys).flatMap(([section, known]) => {
    const entries = config[section]
    return Array.isArray(entries)
      ? entries.flatMap((entry, index) =>
          unknownKeys(entry, `${section}[${index}]`, known),
        )
      : []
  })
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
  const domains: string[] = []
  const fetchTriggers: FetchTrigger[] = []
  const unhandled: string[] = []
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      const route = record(entry)
      if (route.custom_domain === true) {
        if (isString(route.pattern)) domains.push(route.pattern)
      } else if (isString(route.zone_name)) {
        fetchTriggers.push(...fetchRoute(route.pattern, route.zone_name))
      } else {
        unhandled.push(`routes[${index}]`)
      }
    })
  }
  return {
    domains: domains.sort(),
    fetchTriggers: fetchTriggers.sort(byPattern),
    unhandled,
  }
}

function cloudflareTriggers(value: unknown) {
  const crons: string[] = []
  const fetchTriggers: FetchTrigger[] = []
  const unhandled: string[] = []
  if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      const trigger = record(entry)
      if (trigger.type === 'scheduled') {
        if (isString(trigger.schedule)) crons.push(trigger.schedule)
      } else if (trigger.type === 'fetch' && isString(trigger.zone)) {
        fetchTriggers.push(...fetchRoute(trigger.pattern, trigger.zone))
      } else {
        unhandled.push(`triggers[${index}]`)
      }
    })
  }
  return {
    crons: crons.sort(),
    fetchTriggers: fetchTriggers.sort(byPattern),
    unhandled,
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
  const routeSettings = wranglerRoutes(routes)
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
    ...routeSettings,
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
    unhandled: unhandledKeys(
      Object.keys(remaining),
      routeSettings.unhandled,
      unknownBindingKeys(config),
      unknownKeys(ai, 'ai', ['binding', 'remote']),
      unknownKeys(browser, 'browser', ['binding']),
      unknownKeys(version_metadata, 'version_metadata', ['binding']),
      unknownKeys(cache, 'cache', ['enabled', 'cross_version_cache']),
      unknownKeys(assets, 'assets', [
        'directory',
        'binding',
        'run_worker_first',
        'html_handling',
        'not_found_handling',
      ]),
    ),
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
  const triggerSettings = cloudflareTriggers(triggers)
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
    ...triggerSettings,
    observability,
    workersDev: boolean(workersDev),
    previewUrls: boolean(previewUrls),
    bindings: record(env),
    unhandled: unhandledKeys(
      Object.keys(remaining),
      Object.keys(remainingWorker),
      triggerSettings.unhandled,
      unknownKeys(cache, 'cache', ['enabled', 'crossVersionCache']),
      unknownKeys(assets, 'assets', [
        'runWorkerFirst',
        'htmlHandling',
        'notFoundHandling',
      ]),
    ),
  }
}
