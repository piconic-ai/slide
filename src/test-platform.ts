import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { readWorkerConfig } from './test-worker-config'
import {
  miniflareWorker,
  unsupportedKey,
  type WorkerConfig,
} from './worker-config'

export { readWorkerConfig }

// Local bindings for tests, built on Miniflare alone: the same thing Wrangler's
// getPlatformProxy() does, without Wrangler. A test gets the bindings of a
// Worker configuration (`wrangler.jsonc` unless it names another) as `env`,
// backed by a local D1, local R2 buckets and so on that live in memory and go
// away with `dispose()`. `.dev.vars` is not read: `env` is the same on every
// machine.

/**
 * Variables that only turn a feature on in production. A test starts with them
 * unset, as it did before the configuration held them, and a test of the
 * feature sets them itself.
 */
const PRODUCTION_ONLY_VARS = ['TRANSLATION_LIMITS', 'TRANSLATION_AI_GATEWAY']

function withoutProductionOnlyVars(config: WorkerConfig): WorkerConfig {
  if (!config.vars) return config
  const vars = Object.fromEntries(
    Object.entries(config.vars).filter(
      ([name]) => !PRODUCTION_ONLY_VARS.includes(name),
    ),
  )
  return { ...config, vars }
}

/**
 * The bindings of a Worker configuration, local and in memory. Nothing is
 * written to disk and nothing leaves the machine (Workers AI has no local
 * simulator, so `env.AI.run()` rejects and a test that needs an answer passes
 * its own stand-in).
 */
export async function getPlatformProxy<Env = Record<string, unknown>>(
  options: { configPath?: string; persist: false } = { persist: false },
) {
  const path = resolve(options.configPath ?? 'wrangler.jsonc')
  const config = withoutProductionOnlyVars(readWorkerConfig(path))
  const unsupported = unsupportedKey(config)
  if (unsupported)
    throw new Error(`${path}: "${unsupported}" is not built for tests`)
  // As Wrangler does, a relative directory is read from the configuration's own folder.
  const assetsDirectory = resolve(
    dirname(path),
    config.assets?.directory ?? '.',
  )
  if (config.assets?.binding && !existsSync(assetsDirectory))
    throw new Error(
      `${path}: the assets directory ${assetsDirectory} is missing`,
    )
  const miniflare = new Miniflare(
    convertV4MiniflareOptions({
      workers: [miniflareWorker(config, assetsDirectory)],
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
