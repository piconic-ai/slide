// The platform proxy opens local, in-memory bindings using Miniflare alone.
// It ignores local .dev.vars files so tests get the same variables on every machine.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { ASSETS_DIRECTORY, resolvedWorker } from './test-worker-config'
import {
  OFF_IN_TESTS_VARS,
  miniflareWorker,
  unsupportedBinding,
  withoutProductionOnlyVars,
  type ResolvedWorker,
} from './worker-config'

/**
 * The bindings of a Worker, local and in memory: the Worker of a mode of
 * `cloudflare.config.ts` (`production` unless it names another), or a `worker`
 * the test gives. Nothing is written to disk and nothing leaves the machine
 * (Workers AI has no local simulator, so `env.AI.run()` rejects and a test that
 * needs an answer passes its own stand-in).
 */
export async function getPlatformProxy<Env = Record<string, unknown>>(
  options: {
    persist: false
    mode?: string
    worker?: ResolvedWorker
    assetsDirectory?: string
  } = { persist: false },
) {
  const mode = options.mode ?? 'production'
  // Any other mode would give the application Worker in silence, so it is refused.
  if (!options.worker && !Object.hasOwn(ASSETS_DIRECTORY, mode))
    throw new Error(
      `Unknown mode "${mode}": use ${Object.keys(ASSETS_DIRECTORY).join(' or ')}, or pass a worker`,
    )
  const label = options.worker ? 'the given worker' : mode
  // A worker the test gives may turn on a variable that production turns on
  // (TRANSLATION_STREAM); the Worker of a mode starts with it off.
  const worker = options.worker
    ? withoutProductionOnlyVars(options.worker)
    : withoutProductionOnlyVars(
        withoutProductionOnlyVars(await resolvedWorker(mode)),
        OFF_IN_TESTS_VARS,
      )
  const unsupported = unsupportedBinding(worker)
  if (unsupported)
    throw new Error(
      `${label}: the binding "${unsupported.name}" of type "${unsupported.type}" is not built for tests`,
    )
  // A worker the test gives has no mode to take a directory from.
  const directory =
    options.assetsDirectory ??
    (options.worker ? undefined : ASSETS_DIRECTORY[mode])
  const assetsDirectory = resolve(directory ?? '.')
  const optionsForWorker = miniflareWorker(worker, assetsDirectory)
  if (optionsForWorker.assets && directory === undefined)
    throw new Error(
      `${label}: it has an assets binding, so \`assetsDirectory\` is needed`,
    )
  if (optionsForWorker.assets && !existsSync(assetsDirectory))
    throw new Error(
      `${label}: the assets directory ${assetsDirectory} is missing`,
    )
  const miniflare = new Miniflare(
    convertV4MiniflareOptions({
      workers: [optionsForWorker],
    } as never),
  )
  try {
    return {
      env: (await miniflare.getBindings()) as Env,
      dispose: () => miniflare.dispose(),
    }
  } catch (error) {
    await miniflare.dispose()
    throw error
  }
}
