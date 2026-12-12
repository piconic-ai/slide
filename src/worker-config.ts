// A Worker configuration (wrangler.jsonc) as plain data: how its file is read,
// which of its keys tests understand, and the Miniflare options its bindings
// become. Pure: the file system and Miniflare are in test-platform.ts.

export type WorkerConfig = {
  name?: string
  compatibility_date?: string
  compatibility_flags?: string[]
  d1_databases?: { binding: string; database_id: string }[]
  r2_buckets?: { binding: string; bucket_name: string }[]
  analytics_engine_datasets?: { binding: string; dataset: string }[]
  ratelimits?: {
    name: string
    namespace_id: string
    simple: { limit: number; period?: 10 | 60 }
  }[]
  assets?: {
    directory: string
    binding?: string
    run_worker_first?: boolean | string[]
    not_found_handling?: string
    html_handling?: string
  }
  browser?: { binding: string }
  ai?: { binding: string }
  version_metadata?: { binding: string }
  vars?: Record<string, unknown>
  routes?: unknown[]
  triggers?: { crons?: string[] }
  workers_dev?: boolean
  preview_urls?: boolean
  main?: string
  durable_objects?: { bindings: { name: string; class_name: string }[] }
}

/**
 * The top-level keys a configuration may hold for the tests to open it: the
 * bindings that are built below, and the keys that only matter to a deploy.
 * Any other key with a value may be a binding that would be missing from `env`.
 */
const KNOWN_KEYS = new Set([
  '$schema',
  'name',
  'account_id',
  'main',
  'cache',
  'exports',
  'compatibility_date',
  'compatibility_flags',
  'routes',
  'triggers',
  'observability',
  'workers_dev',
  'preview_urls',
  'limits',
  'placement',
  'd1_databases',
  'r2_buckets',
  'analytics_engine_datasets',
  'ratelimits',
  'assets',
  'browser',
  'ai',
  'version_metadata',
  'vars',
])

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' && Object.values(value).every(isEmpty))

/** The first key with a value that the tests do not build, or null. */
export function unsupportedKey(config: object): string | null {
  const found = Object.entries(config).find(
    ([key, value]) => !KNOWN_KEYS.has(key) && !isEmpty(value),
  )
  return found ? found[0] : null
}

/** The text of a JSONC file as JSON: comments and trailing commas removed, strings left alone. */
export function jsoncToJson(text: string): string {
  let out = ''
  let i = text.startsWith('﻿') ? 1 : 0
  while (i < text.length) {
    const rest = text.slice(i)
    if (text[i] === '"') {
      const string = /^"(?:[^"\\]|\\.)*"/.exec(rest)?.[0] ?? text[i]
      out += string
      i += string.length
    } else if (rest.startsWith('//')) {
      i += /^[^\n]*/.exec(rest)![0].length
    } else if (rest.startsWith('/*')) {
      const end = text.indexOf('*/', i + 2)
      out += ' '
      i = end === -1 ? text.length : end + 2
    } else if (/^,(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*[}\]]/.test(rest)) {
      i += 1
    } else {
      out += text[i++]
    }
  }
  return out
}

const byName = <T>(
  items: T[] | undefined,
  key: (item: T) => string,
  value: (item: T) => unknown,
) =>
  items?.length
    ? Object.fromEntries(items.map((item) => [key(item), value(item)]))
    : undefined

/**
 * The Miniflare options (in the shape `convertV4MiniflareOptions` takes) of a
 * configuration's bindings. `assetsDirectory` is where `assets.directory`
 * points; the bindings are opened for their handles, no code runs.
 */
export function miniflareWorker(config: WorkerConfig, assetsDirectory: string) {
  return {
    script: '',
    modules: true,
    name: config.name,
    compatibilityDate: config.compatibility_date ?? '2026-11-05',
    compatibilityFlags: config.compatibility_flags,
    d1Databases: byName(
      config.d1_databases,
      (d1) => d1.binding,
      (d1) => d1.database_id,
    ),
    r2Buckets: byName(
      config.r2_buckets,
      (r2) => r2.binding,
      (r2) => r2.bucket_name,
    ),
    analyticsEngineDatasets: byName(
      config.analytics_engine_datasets,
      (dataset) => dataset.binding,
      (dataset) => ({ dataset: dataset.dataset }),
    ),
    ratelimits: byName(
      config.ratelimits,
      (limiter) => limiter.name,
      (limiter) => ({
        namespace_id: limiter.namespace_id,
        simple: limiter.simple,
      }),
    ),
    assets: config.assets?.binding
      ? { directory: assetsDirectory, binding: config.assets.binding }
      : undefined,
    browserRendering: config.browser && { binding: config.browser.binding },
    ai: config.ai && { binding: config.ai.binding },
    versionMetadata: config.version_metadata?.binding,
    bindings: config.vars,
  }
}
