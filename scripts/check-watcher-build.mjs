// Checks that the watcher Worker builds and passes a prebuilt deploy dry run,
// in both modes. The owner deploys it by hand and rarely, so this keeps its
// settings and its Durable Object export from rotting between deploys.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { loadWorkerConfig } from './release-config.mjs'
import { DRY_RUN_ARGS, builtEnvProblems } from './worker-output.mjs'

const MODES = [
  { mode: 'production', name: 'slide-watcher' },
  { mode: 'check', name: 'slide-watcher-check' },
]
const OUTPUT = 'watcher/.cloudflare/output/v1/workers/default'
// What the build writes unchanged from cloudflare.config.ts, besides `env`.
const SETTINGS = [
  'compatibilityDate',
  'triggers',
  'observability',
  'workersDev',
  'previewUrls',
  'exports',
]

function runPnpm(args, cwd) {
  const { error, status, stdout, stderr } = spawnSync('pnpm', args, {
    cwd,
    encoding: 'utf8',
  })
  if (error) throw error
  // cf prints the dry run on standard error; keep both for the log and the check.
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  if (status !== 0) process.exit(status ?? 1)
  return stdout + stderr
}

for (const { mode, name } of MODES) {
  const loaded = await loadWorkerConfig(mode, 'watcher')
  runPnpm(['exec', 'vite', 'build', 'watcher', '--mode', mode])
  const built = JSON.parse(readFileSync(`${OUTPUT}/worker.config.json`, 'utf8'))
  // Run inside watcher/: the dry run must read the watcher's Build Output, not
  // the one the service Workers left at the root.
  const dryRun = runPnpm(DRY_RUN_ARGS, 'watcher')
  const problems = [
    ...(built.name === name
      ? []
      : [`Expected Worker name ${name}, got ${JSON.stringify(built.name)}`]),
    ...(dryRun.includes(`WatchState, defined in ${name}`)
      ? []
      : [`the dry run did not show the Durable Object WatchState of ${name}`]),
    ...SETTINGS.filter(
      (key) => !isDeepStrictEqual(loaded.worker?.[key], built[key]),
    ).map((key) => `built ${key} differs from watcher/cloudflare.config.ts`),
    ...builtEnvProblems(loaded.worker?.env, built.env),
  ]
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) process.exit(1)
  console.log(`ok ${name}`)
}
