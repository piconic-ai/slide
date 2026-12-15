// Checks that the watcher Worker builds and passes a prebuilt deploy dry run,
// in both modes. The owner deploys it by hand and rarely, so this keeps its
// settings and its Durable Object export from rotting between deploys.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { loadWorkerConfig } from './release-config.mjs'
import { DRY_RUN_ARGS, builtEnvProblems } from './worker-output.mjs'

const MODES = [
  { mode: 'production', name: 'slide-watcher' },
  { mode: 'check', name: 'slide-watcher-check' },
]
const OUTPUT = 'watcher/.cloudflare/output/v1/workers/default'

function runPnpm(args, cwd) {
  const { error, status } = spawnSync('pnpm', args, { stdio: 'inherit', cwd })
  if (error) throw error
  if (status !== 0) process.exit(status ?? 1)
}

for (const { mode, name } of MODES) {
  const loaded = await loadWorkerConfig(mode, 'watcher')
  runPnpm(['exec', 'vite', 'build', 'watcher', '--mode', mode])
  const built = JSON.parse(readFileSync(`${OUTPUT}/worker.config.json`, 'utf8'))
  runPnpm(DRY_RUN_ARGS, 'watcher')
  const problems = [
    ...(built.name === name
      ? []
      : [`Expected Worker name ${name}, got ${JSON.stringify(built.name)}`]),
    ...(Object.hasOwn(built.exports ?? {}, 'WatchState')
      ? []
      : ['built Worker does not export the Durable Object WatchState']),
    ...builtEnvProblems(loaded.worker?.env, built.env),
  ]
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) process.exit(1)
  console.log(`ok ${name}`)
}
