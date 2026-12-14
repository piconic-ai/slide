import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { DEPLOY_ARGS, childEnvironment, redacted } from './release-options.mjs'
import { loadWorkerConfig } from './release-config.mjs'
import {
  checkWorkerOutput,
  DEPLOY_ORDER,
  viteBuildArgs,
  workerOf,
} from './worker-output.mjs'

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

async function outputProblems(name, expectedEnv) {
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
      expectedName: name,
      expectedEnv,
      config,
      assetCount,
    })
  } catch (error) {
    return [`prepare: could not read ${name} Worker output: ${error.message}`]
  }
}

/**
 * The environment a child of the release runs in. The webhook is for the
 * release script alone, and the Workers Builds overrides name the main Worker,
 * so only the service-assets Worker has them withheld.
 */
function workerEnvironment(env, mode) {
  return childEnvironment(env, { assets: mode === 'service-assets' })
}

/**
 * Builds one Worker into the Build Output and checks what came out: its name,
 * its files, and that its bindings are those of cloudflare.config.ts, so a
 * build made with a local override never reaches production. Resolves to
 * whether the build is fit to deploy.
 */
export async function buildWorker({ vite, env, mode, log }) {
  const { name } = workerOf(mode)
  let config
  try {
    config = await loadWorkerConfig(mode)
  } catch (error) {
    log(`prepare: could not read cloudflare.config.ts: ${error.message}`)
    return false
  }
  const build = await runTool(
    vite,
    viteBuildArgs(mode).slice(2),
    workerEnvironment(env, mode),
    [env.DISCORD_WEBHOOK_URL, env.CLOUDFLARE_API_TOKEN],
  )
  if (build.code !== 0) {
    log(`prepare: the vite build of the ${name} Worker failed`)
    return false
  }
  const problems = await outputProblems(name, config.worker.env)
  for (const problem of problems) log(problem)
  return problems.length === 0
}

/**
 * Builds both Workers and dry-runs their deploys, one after the other (the
 * Build Output has one place): nothing reaches production, so a build or
 * configuration mistake stops the release before the database is touched.
 * Resolves to whether everything went through.
 */
export async function prepareWorkers({ vite, cf, env, log }) {
  const secrets = [env.DISCORD_WEBHOOK_URL, env.CLOUDFLARE_API_TOKEN]
  for (const mode of DEPLOY_ORDER) {
    if (!(await buildWorker({ vite, env, mode, log }))) return false
    const dryRun = await runTool(
      cf,
      [...DEPLOY_ARGS, '--dry-run'],
      workerEnvironment(env, mode),
      secrets,
    )
    if (dryRun.code !== 0) return false
  }
  return true
}

/**
 * Builds the Worker of `mode` again, because the Build Output holds only the
 * last build, and deploys it. Resolves to whether the deploy succeeded.
 */
export async function deployWorker(mode, { vite, cf, env, secrets, log }) {
  if (!(await buildWorker({ vite, env, mode, log }))) return false
  const result = await runTool(
    cf,
    DEPLOY_ARGS,
    workerEnvironment(env, mode),
    secrets,
  )
  return result.code === 0
}
