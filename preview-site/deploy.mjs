#!/usr/bin/env node
// Puts this checkout on https://preview.slide.community, where work is looked at before it
// is released (docs/dev/preview-site.md): `pnpm deploy:preview-site`, at the root. It
// deploys the Worker `slide-preview` and no other, and then looks at it from outside.
// With --dry-run it stops before anything leaves this machine.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { loadWorkerConfig } from '../scripts/release-config.mjs'
import { childEnvironment } from '../scripts/release-options.mjs'
import { checkWorkerOutput, DRY_RUN_ARGS } from '../scripts/worker-output.mjs'
import { notApart } from './apart.mjs'
import { modeOf, previewSiteProblems } from './checks.mjs'

const DIRECTORY = 'preview-site'
const OUTPUT = `${DIRECTORY}/.cloudflare/output/v1/workers/default`

// The sample is made with this time, and the answers of the build name it.
const madeAt = Date.now()
const env = {
  // Without the variables by which Workers Builds gives a deploy to another Worker.
  ...childEnvironment(process.env, { assets: true }),
  SLIDE_PREVIEW_MADE_AT: String(madeAt),
}

function run(command, args, options = {}) {
  const { error, status, stdout } = spawnSync(command, args, {
    stdio: 'inherit',
    env,
    ...options,
  })
  if (error) throw error
  if (status !== 0) process.exit(status ?? 1)
  return stdout?.toString().trim()
}

function stopFor(problems) {
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) process.exit(1)
}

const mode = modeOf(process.argv.slice(2))
if (!mode) stopFor(['Nothing may follow but --dry-run.'])

const { worker: production } = await loadWorkerConfig('production')
const { worker } = await loadWorkerConfig('production', DIRECTORY)
stopFor(notApart(production, worker))

run('pnpm', ['build:preview-site'])
const built = JSON.parse(readFileSync(`${OUTPUT}/worker.config.json`, 'utf8'))
const files = (directory) =>
  readdirSync(`${OUTPUT}/${directory}`, { recursive: true })
stopFor([
  ...checkWorkerOutput({
    expectedName: worker.name,
    expectedEnv: worker.env,
    config: built,
    assetCount: files('assets').length,
    bundleFiles: files('bundle'),
  }),
  ...['domains', 'triggers', 'workersDev', 'previewUrls']
    .filter((key) => !isDeepStrictEqual(worker[key], built[key]))
    .map(
      (key) => `built ${key} differs from ${DIRECTORY}/cloudflare.config.ts`,
    ),
])

// Inside the directory: the Build Output at the root is that of another Worker.
if (mode === 'rehearse') {
  run('pnpm', DRY_RUN_ARGS, { cwd: DIRECTORY })
  process.exit(0)
}
const commit = run('git', ['log', '-1', '--format=%h %s'], { stdio: 'pipe' })
run('pnpm', ['exec', 'cf', 'deploy', '--prebuilt', '--message', commit], {
  cwd: DIRECTORY,
})

const { PUBLIC_ORIGIN, CONTENT_ORIGIN, ACCESS_TEAM_DOMAIN } = worker.env
const look = () =>
  previewSiteProblems(
    (url) =>
      fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }),
    {
      site: PUBLIC_ORIGIN.value,
      content: CONTENT_ORIGIN.value,
      team: ACCESS_TEAM_DOMAIN.value,
      madeAt,
    },
  )
// A new host takes a while to get its certificate.
let left = await look()
for (let tries = 1; left.length > 0 && tries < 20; tries += 1) {
  await wait(6_000)
  left = await look()
}
stopFor(left)
console.log(`ok ${PUBLIC_ORIGIN.value} ${commit}`)
