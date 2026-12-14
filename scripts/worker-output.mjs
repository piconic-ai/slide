import { isDeepStrictEqual } from 'node:util'

export const WORKERS = [
  { mode: 'production', name: 'slide' },
  { mode: 'service-assets', name: 'slide-service-assets' },
]

/** The modes in the order the release deploys them: the assets first. */
export const DEPLOY_ORDER = ['service-assets', 'production']

export function workerOf(mode) {
  return WORKERS.find((worker) => worker.mode === mode)
}

export function viteBuildArgs(mode) {
  const args = ['exec', 'vite', 'build', '-c', 'vite.worker.config.ts']
  if (mode !== 'production') args.push('--mode', mode)
  return args
}

export const DRY_RUN_ARGS = ['exec', 'cf', 'deploy', '--prebuilt', '--dry-run']

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * What differs between the `env` of cloudflare.config.ts and the `env` the
 * build wrote: a build made with a local override must not reach production.
 * Problems name the binding and never its value.
 */
export function builtEnvProblems(expectedEnv, builtEnv) {
  if (!isPlainObject(expectedEnv) || !isPlainObject(builtEnv))
    return ['built env is missing']
  const names = new Set([...Object.keys(expectedEnv), ...Object.keys(builtEnv)])
  const problems = []
  for (const name of [...names].sort()) {
    if (!Object.hasOwn(builtEnv, name)) problems.push(`built env lacks ${name}`)
    else if (!Object.hasOwn(expectedEnv, name))
      problems.push(
        `built env has ${name}, which cloudflare.config.ts does not`,
      )
    else if (!isDeepStrictEqual(expectedEnv[name], builtEnv[name]))
      problems.push(`built env ${name} differs from cloudflare.config.ts`)
  }
  return problems
}

export function checkWorkerOutput({
  expectedName,
  config,
  assetCount,
  expectedEnv,
}) {
  const problems = []
  if (!isPlainObject(config)) {
    problems.push('Worker config must be a plain object')
  } else {
    if (config.name !== expectedName) {
      problems.push(
        `Expected Worker name ${expectedName}, got ${JSON.stringify(config.name)}`,
      )
    }
    problems.push(...builtEnvProblems(expectedEnv, config.env))
  }
  if (!Number.isInteger(assetCount) || assetCount <= 0) {
    problems.push(`Expected a positive integer asset count, got ${assetCount}`)
  }
  return problems
}
