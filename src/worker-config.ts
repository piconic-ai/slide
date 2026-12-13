// A Worker's settings as plain data: the bindings of a resolved
// `cloudflare.config.ts` and the Miniflare options they become, which the tests
// open. The old JSONC form (`WorkerConfig`, `jsoncToJson`) is kept only for the
// tests that still read it. Pure: the file system and Miniflare are in
// test-platform.ts.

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

// The builders of `cf/config` return an interface per kind of binding (which
// fits the first form), and a test may write a plain object with its fields
// (the second). Each kind's own fields are read through `fields` below.
export type ResolvedBinding =
  | { type: string }
  | { type: string; [key: string]: unknown }

const fields = (binding: ResolvedBinding) =>
  binding as unknown as Record<string, unknown>
export type ResolvedTrigger = {
  type: string
  pattern?: string
  zone?: string
  schedule?: string
}

export type ResolvedWorker = {
  name?: string
  entrypoint?: string
  compatibilityDate?: string
  compatibilityFlags?: string[]
  workersDev?: boolean
  previewUrls?: boolean
  assets?: {
    runWorkerFirst?: boolean | string[]
    htmlHandling?: string
    notFoundHandling?: string
  }
  domains?: string[]
  triggers?: ResolvedTrigger[]
  env: Record<string, ResolvedBinding>
}

export const PRODUCTION_ONLY_VARS = [
  'TRANSLATION_LIMITS',
  'TRANSLATION_AI_GATEWAY',
]

export function withoutProductionOnlyVars(
  worker: ResolvedWorker,
): ResolvedWorker {
  if (!PRODUCTION_ONLY_VARS.some((name) => Object.hasOwn(worker.env, name)))
    return worker
  const env = { ...worker.env }
  for (const name of PRODUCTION_ONLY_VARS) delete env[name]
  return { ...worker, env }
}

const supportedTypes = new Set([
  'd1',
  'r2',
  'analytics-engine-dataset',
  'rate-limit',
  'assets',
  'browser',
  'ai',
  'version-metadata',
  'text',
  'json',
])

export function unsupportedBinding(
  worker: ResolvedWorker,
): { name: string; type: string } | null {
  for (const [name, binding] of Object.entries(worker.env)) {
    const type =
      binding && typeof binding === 'object' && typeof binding.type === 'string'
        ? binding.type
        : 'unknown'
    if (!supportedTypes.has(type)) return { name, type }
  }
  return null
}

/** A field a kind of binding cannot be opened without; a missing one is named. */
function required(name: string, binding: ResolvedBinding, field: string) {
  const value = fields(binding)[field]
  // `null` is a value: a JSON binding may hold it.
  if (value === undefined)
    throw new Error(
      `The binding "${name}" of type "${binding.type}" has no ${field}`,
    )
  return value
}

export function miniflareWorker(
  worker: ResolvedWorker,
  assetsDirectory: string,
) {
  const entries = Object.entries(worker.env)
  function group(
    types: string[],
    value: (binding: ResolvedBinding, name: string) => unknown,
  ) {
    const matches = entries.filter(([, binding]) =>
      types.includes(binding.type),
    )
    return matches.length
      ? Object.fromEntries(
          matches.map(([name, binding]) => [name, value(binding, name)]),
        )
      : undefined
  }
  function single<T>(type: string, option: (name: string) => T) {
    const [first, second] = entries.filter(
      ([, binding]) => binding.type === type,
    )
    if (second)
      throw new Error(
        `Both "${first[0]}" and "${second[0]}" use the single ${type} slot`,
      )
    return first && option(first[0])
  }
  return {
    script: '',
    modules: true,
    name: worker.name,
    compatibilityDate: worker.compatibilityDate ?? '2026-11-05',
    compatibilityFlags: worker.compatibilityFlags,
    d1Databases: group(['d1'], (binding, name) =>
      required(name, binding, 'id'),
    ),
    r2Buckets: group(['r2'], (binding, name) =>
      required(name, binding, 'name'),
    ),
    analyticsEngineDatasets: group(
      ['analytics-engine-dataset'],
      (binding, name) => ({ dataset: required(name, binding, 'name') }),
    ),
    ratelimits: group(['rate-limit'], (binding, name) => ({
      namespace_id: required(name, binding, 'namespace'),
      simple: required(name, binding, 'simple'),
    })),
    assets: single('assets', (binding) => ({
      directory: assetsDirectory,
      binding,
    })),
    browserRendering: single('browser', (binding) => ({ binding })),
    ai: single('ai', (binding) => ({ binding })),
    versionMetadata: single('version-metadata', (name) => name),
    bindings: group(['text', 'json'], (binding, name) =>
      required(name, binding, 'value'),
    ),
  }
}

/** The limit of a rate limiter binding, or undefined when the Worker has none by that name. */
export function rateLimitOf(
  worker: ResolvedWorker,
  name: string,
): { limit: number; period?: number } | undefined {
  const binding = worker.env[name]
  if (binding?.type !== 'rate-limit') return undefined
  return fields(binding).simple as { limit: number; period?: number }
}

/** The value of a text or JSON binding, or undefined when the Worker has none by that name. */
export function variableOf(worker: ResolvedWorker, name: string): unknown {
  const binding = worker.env[name]
  return binding?.type === 'text' || binding?.type === 'json'
    ? fields(binding).value
    : undefined
}

/** Every text and JSON binding of a Worker, by name: what its variables hold. */
export function variablesOf(worker: ResolvedWorker): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(worker.env)
      .filter(
        ([, binding]) => binding.type === 'text' || binding.type === 'json',
      )
      .map(([name, binding]) => [name, fields(binding).value]),
  )
}
