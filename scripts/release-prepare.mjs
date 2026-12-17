import { execFile } from 'node:child_process'
import { cp, readdir, readFile, rm } from 'node:fs/promises'
import { DEPLOY_ARGS, childEnvironment, redacted } from './release-options.mjs'
import { loadWorkerConfig } from './release-config.mjs'
import {
  checkWorkerOutput,
  DEPLOY_ORDER,
  viteBuildArgs,
  workerOf,
} from './worker-output.mjs'

/**
 * Runs a release tool; a failure is a non-zero code. `echo` is false for output
 * that only the script reads or that its caller reports in its own words; the
 * output of a call that failed is printed anyway, because it may say why.
 */
export function runTool(binary, args, env, secrets, echo = true) {
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      { env, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        // A signal or a missing binary has no numeric code: it is a failure.
        const code = error
          ? typeof error.code === 'number'
            ? error.code
            : 1
          : 0
        if (echo || code !== 0) process.stdout.write(redacted(stdout, secrets))
        process.stderr.write(redacted(stderr, secrets))
        resolve({ code, stdout })
      },
    )
  })
}

const OUTPUT_DIR = '.cloudflare/output/v1'
const KEPT_DIR = '.cloudflare/prepared'

async function outputProblems(name, expectedEnv) {
  const output = `${OUTPUT_DIR}/workers/default`
  try {
    const config = JSON.parse(
      await readFile(`${output}/worker.config.json`, 'utf8'),
    )
    const entries = await readdir(`${output}/assets`, {
      recursive: true,
      withFileTypes: true,
    })
    const assetCount = entries.filter((entry) => entry.isFile()).length
    // Relative paths of everything under the bundle; directories never end in .js.
    const bundleFiles = await readdir(`${output}/bundle`, { recursive: true })
    return checkWorkerOutput({
      expectedName: name,
      expectedEnv,
      config,
      assetCount,
      bundleFiles,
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
 * Checks the Build Output now in place against what the Worker of `mode`
 * should be: its name, its files, and that its bindings are those of
 * cloudflare.config.ts, so a build whose bindings were changed never reaches
 * production. Logs every problem; resolves to whether there is none.
 */
async function checkOutput(mode, log) {
  const { name } = workerOf(mode)
  let config
  try {
    config = await loadWorkerConfig(mode)
  } catch (error) {
    log(`prepare: could not read cloudflare.config.ts: ${error.message}`)
    return false
  }
  const problems = await outputProblems(name, config.worker?.env)
  for (const problem of problems) log(problem)
  return problems.length === 0
}

/** Builds one Worker into the Build Output and checks what came out. */
export async function buildWorker({ vite, env, mode, log }) {
  const build = await runTool(
    vite,
    viteBuildArgs(mode).slice(2),
    workerEnvironment(env, mode),
    [env.DISCORD_WEBHOOK_URL, env.CLOUDFLARE_API_TOKEN],
  )
  if (build.code !== 0) {
    log(`prepare: the vite build of the ${workerOf(mode).name} Worker failed`)
    return false
  }
  return checkOutput(mode, log)
}

/**
 * The Build Output has one place, so each Worker's verified output is kept
 * apart and put back right before its deploy: what is deployed is what was
 * checked and dry-run, and nothing is built after the database is touched.
 */
async function keepOutput(mode) {
  const kept = `${KEPT_DIR}/${mode}`
  await rm(kept, { recursive: true, force: true })
  await cp(OUTPUT_DIR, kept, { recursive: true })
}

async function restoreOutput(mode) {
  await rm(OUTPUT_DIR, { recursive: true, force: true })
  await cp(`${KEPT_DIR}/${mode}`, OUTPUT_DIR, { recursive: true })
}

/**
 * Builds both Workers and dry-runs their deploys, one after the other (the
 * Build Output has one place): nothing reaches production, so a build or
 * configuration mistake stops the release before the database is touched.
 * Each verified output is kept for its deploy. Resolves to whether everything
 * went through.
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
    try {
      await keepOutput(mode)
    } catch (error) {
      log(`prepare: could not keep the ${mode} Worker output: ${error.message}`)
      return false
    }
  }
  return true
}

/**
 * Puts back the output that `prepareWorkers` verified for `mode`, checks it
 * once more, and deploys it. Resolves to whether the deploy succeeded.
 */
export async function deployWorker(mode, { cf, env, secrets, log }) {
  try {
    await restoreOutput(mode)
  } catch (error) {
    log(`deploy: could not restore the ${mode} Worker output: ${error.message}`)
    return false
  }
  if (!(await checkOutput(mode, log))) return false
  const result = await runTool(
    cf,
    DEPLOY_ARGS,
    workerEnvironment(env, mode),
    secrets,
  )
  return result.code === 0
}
