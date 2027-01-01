#!/usr/bin/env node
// Puts this checkout on https://preview.slide.community, where work is looked at before it
// is released (docs/dev/preview-site.md): `pnpm deploy:preview-site`, at the root. It
// deploys the Worker `slide-preview` and no other, and then looks at it from outside.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { loadWorkerConfig } from '../scripts/release-config.mjs'
import { checkWorkerOutput } from '../scripts/worker-output.mjs'
import { previewSiteProblems } from './checks.mjs'

const DIRECTORY = 'preview-site'
const OUTPUT = `${DIRECTORY}/.cloudflare/output/v1/workers/default`
/** Written here as well, so that no change of the settings can deploy another Worker. */
const NAME = 'slide-preview'

function run(command, args, options = {}) {
  const { error, status, stdout } = spawnSync(command, args, {
    stdio: 'inherit',
    ...options,
  })
  if (error) throw error
  if (status !== 0) process.exit(status ?? 1)
  return stdout?.toString().trim()
}

function fail(problems) {
  for (const problem of problems) console.error(problem)
  process.exit(1)
}

const { worker } = await loadWorkerConfig('production', DIRECTORY)
run('pnpm', ['build'])
run('pnpm', ['build:preview-site'])

const built = JSON.parse(readFileSync(`${OUTPUT}/worker.config.json`, 'utf8'))
const files = (directory) =>
  readdirSync(`${OUTPUT}/${directory}`, { recursive: true })
const problems = [
  ...checkWorkerOutput({
    expectedName: NAME,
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
]
if (problems.length > 0) fail(problems)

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
    },
  )
// A new host takes a while to get its certificate.
let left = await look()
for (let tries = 1; left.length > 0 && tries < 20; tries += 1) {
  await wait(6_000)
  left = await look()
}
if (left.length > 0) fail(left)
console.log(`ok ${PUBLIC_ORIGIN.value} ${commit}`)
