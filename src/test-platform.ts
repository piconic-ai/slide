// The platform proxy opens local, in-memory bindings using Miniflare alone.
// It ignores local .dev.vars files so tests get the same variables on every machine.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { ASSETS_DIRECTORY, resolvedWorker } from './test-worker-config'
import {
  miniflareWorker,
  unsupportedBinding,
  withoutProductionOnlyVars,
  type ResolvedWorker,
} from './worker-config'

export { readWorkerConfig } from './test-worker-config'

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
  const label = options.mode ?? 'the given worker'
  const worker = withoutProductionOnlyVars(
    options.worker ?? (await resolvedWorker(mode)),
  )
  const unsupported = unsupportedBinding(worker)
  if (unsupported)
    throw new Error(
      `${label}: the binding "${unsupported.name}" of type "${unsupported.type}" is not built for tests`,
    )
  const assetsDirectory = resolve(
    options.assetsDirectory ?? ASSETS_DIRECTORY[mode] ?? '.',
  )
  const optionsForWorker = miniflareWorker(worker, assetsDirectory)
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
