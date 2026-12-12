import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'

// Local bindings for tests, built on Miniflare alone: the same thing Wrangler's
// getPlatformProxy() does, without Wrangler. A test gets the bindings of a
// Worker configuration (`wrangler.jsonc` unless it names another) as `env`,
// backed by a local D1, local R2 buckets and so on that live in memory and go
// away with `dispose()`.

type Config = {
  name?: string
  compatibility_date?: string
  d1_databases?: { binding: string; database_id: string }[]
  r2_buckets?: { binding: string; bucket_name: string }[]
  analytics_engine_datasets?: { binding: string; dataset: string }[]
  ratelimits?: {
    name: string
    namespace_id: string
    simple: { limit: number; period?: 10 | 60 }
  }[]
  assets?: { directory: string; binding?: string }
  browser?: { binding: string }
  ai?: { binding: string }
  version_metadata?: { binding: string }
  vars?: Record<string, unknown>
}

/** A Worker configuration as the checked-in file spells it, for tests that read a value from it. */
export type WorkerConfig = Config & {
  routes?: unknown[]
  triggers?: { crons?: string[] }
  workers_dev?: boolean
  durable_objects?: { bindings: { name: string; class_name: string }[] }
  preview_urls?: boolean
  main?: string
  assets?: Config['assets'] & {
    run_worker_first?: boolean | string[]
    not_found_handling?: string
    html_handling?: string
  }
}

// Bindings this file does not build. A configuration that holds one would get
// an `env` without it, so it stops here instead of testing against less.
const UNSUPPORTED = [
  'kv_namespaces',
  'queues',
  'services',
  'durable_objects',
  'hyperdrive',
  'vectorize',
  'send_email',
  'workflows',
  'mtls_certificates',
  'dispatch_namespaces',
  'pipelines',
  'secrets_store_secrets',
  'images',
  'containers',
  'unsafe',
]

/** The text of a JSONC file as JSON: comments and trailing commas removed, strings left alone. */
export function jsoncToJson(text: string): string {
  let out = ''
  let i = 0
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
      i = end === -1 ? text.length : end + 2
    } else if (/^,(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*[}\]]/.test(rest)) {
      i += 1
    } else {
      out += text[i++]
    }
  }
  return out
}

/** Reads a Worker configuration, which is a JSONC file. */
export function readWorkerConfig(path = 'wrangler.jsonc'): WorkerConfig {
  return JSON.parse(jsoncToJson(readFileSync(resolve(path), 'utf8')))
}

const byName = <T>(
  items: T[] | undefined,
  key: (item: T) => string,
  value: (item: T) => unknown,
) =>
  items?.length
    ? Object.fromEntries(items.map((item) => [key(item), value(item)]))
    : undefined

function workerOptions(config: Config) {
  return {
    script: '',
    modules: true,
    name: config.name,
    compatibilityDate: config.compatibility_date ?? '2026-11-05',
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
      ? { directory: config.assets.directory, binding: config.assets.binding }
      : undefined,
    browserRendering: config.browser && { binding: config.browser.binding },
    ai: config.ai && { binding: config.ai.binding },
    versionMetadata: config.version_metadata?.binding,
    bindings: config.vars,
  }
}

/**
 * The bindings of a Worker configuration, local and in memory. Only the
 * options tests use are taken: nothing is written to disk and nothing leaves
 * the machine (Workers AI has no local simulator, so `env.AI.run()` rejects
 * and a test that needs an answer passes its own stand-in).
 */
export async function getPlatformProxy<Env = Record<string, unknown>>(
  options: { configPath?: string; persist: false } = { persist: false },
) {
  const path = options.configPath ?? 'wrangler.jsonc'
  const config = readWorkerConfig(path)
  for (const key of UNSUPPORTED)
    if (key in config)
      throw new Error(`${path}: the binding "${key}" is not built for tests`)
  const miniflare = new Miniflare(
    convertV4MiniflareOptions({
      workers: [workerOptions(config)],
    } as never),
  )
  return {
    env: (await miniflare.getBindings()) as Env,
    dispose: () => miniflare.dispose(),
  }
}
