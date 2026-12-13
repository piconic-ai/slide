export const WORKERS = [
  { mode: 'production', name: 'slide' },
  { mode: 'service-assets', name: 'slide-service-assets' },
]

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

export function checkWorkerOutput({ expectedName, config, assetCount }) {
  const problems = []
  if (!isPlainObject(config)) {
    problems.push('Worker config must be a plain object')
  } else if (config.name !== expectedName) {
    problems.push(
      `Expected Worker name ${expectedName}, got ${JSON.stringify(config.name)}`,
    )
  }
  if (!Number.isInteger(assetCount) || assetCount <= 0) {
    problems.push(`Expected a positive integer asset count, got ${assetCount}`)
  }
  return problems
}
