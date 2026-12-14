import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import {
  ASSETS_DEPLOY_ARGS,
  childEnvironment,
  redacted,
} from './release-options.mjs'
import { checkWorkerOutput, viteBuildArgs } from './worker-output.mjs'

/** Runs a release tool; a failure is a non-zero code. `echo` is false for output that only the script reads. */
export function runTool(binary, args, env, secrets, echo = true) {
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      { env, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (echo) process.stdout.write(redacted(stdout, secrets))
        process.stderr.write(redacted(stderr, secrets))
        // A signal or a missing binary has no numeric code: it is a failure.
        resolve({
          code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
          stdout,
        })
      },
    )
  })
}

async function outputProblems() {
  const output = '.cloudflare/output/v1/workers/default'
  try {
    const config = JSON.parse(
      await readFile(`${output}/worker.config.json`, 'utf8'),
    )
    const entries = await readdir(`${output}/assets`, {
      recursive: true,
      withFileTypes: true,
    })
    const assetCount = entries.filter((entry) => entry.isFile()).length
    return checkWorkerOutput({
      expectedName: 'slide-service-assets',
      config,
      assetCount,
    })
  } catch (error) {
    return [
      `prepare: could not read service-assets Worker output: ${error.message}`,
    ]
  }
}

/**
 * Builds the Worker of the service assets and dry-runs its deploy: nothing
 * reaches production, so a build or configuration mistake stops the release
 * before the database is touched. Resolves to whether both went through.
 */
export async function prepareServiceAssets({ vite, cf, env, log }) {
  const secrets = [env.DISCORD_WEBHOOK_URL, env.CLOUDFLARE_API_TOKEN]
  const build = await runTool(
    vite,
    viteBuildArgs('service-assets').slice(2),
    // The webhook is for the release script alone, and the Workers Builds
    // overrides name the main Worker, not the one built here.
    childEnvironment(env, { assets: true }),
    secrets,
  )
  if (build.code !== 0) {
    log('prepare: the vite build of the service-assets Worker failed')
    return false
  }
  const problems = await outputProblems()
  for (const problem of problems) log(problem)
  if (problems.length) return false
  const dryRun = await runTool(
    cf,
    [...ASSETS_DEPLOY_ARGS, '--dry-run'],
    childEnvironment(env, { assets: true }),
    secrets,
  )
  return dryRun.code === 0
}
