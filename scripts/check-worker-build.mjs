// Checks each Worker's Build Output and prebuilt deploy dry run.
// Run pnpm build first to generate the assets.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { loadWorkerConfig } from './release-config.mjs'
import {
  WORKERS,
  viteBuildArgs,
  DRY_RUN_ARGS,
  checkWorkerOutput,
} from './worker-output.mjs'

const output = '.cloudflare/output/v1/workers/default'

function runPnpm(args) {
  const { error, status } = spawnSync('pnpm', args, { stdio: 'inherit' })
  if (error) throw error
  if (status !== 0) process.exit(status ?? 1)
}

for (const { mode, name } of WORKERS) {
  const loaded = await loadWorkerConfig(mode)
  runPnpm(viteBuildArgs(mode))
  const config = JSON.parse(
    readFileSync(`${output}/worker.config.json`, 'utf8'),
  )
  const assetCount = readdirSync(`${output}/assets`, {
    recursive: true,
    withFileTypes: true,
  }).filter((entry) => entry.isFile()).length
  // Relative paths of everything under the bundle; directories never end in .js.
  const bundleFiles = readdirSync(`${output}/bundle`, { recursive: true })
  runPnpm(DRY_RUN_ARGS)
  const problems = checkWorkerOutput({
    expectedName: name,
    config,
    assetCount,
    expectedEnv: loaded.worker?.env,
    bundleFiles,
  })
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) process.exit(1)
  console.log(`ok ${name}: ${assetCount} assets`)
}
