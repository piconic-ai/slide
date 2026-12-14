#!/usr/bin/env node
// The deploy command of Workers Builds for the production Worker: it builds the
// Worker of the service assets and dry-runs its deploy (prepare), records where
// the database is, applies the migrations, deploys, and checks the release, and
// it stops at the first step that fails (docs/dev/release-flow.md). The build
// command has already built the files; only that one Worker is built here. The
// database and the service-assets Worker go through cf; the main Worker still
// goes through wrangler.
//
//   node scripts/release-deploy.mjs [--site URL]
//     [--content-origin URL] [--admin-origin URL] [--access-team-domain URL]
//     [--wrangler PATH] [--cf PATH] [--vite PATH] [--git PATH] [--repo OWNER/NAME] [--allow-outside-ci]
//
// The origins default to PUBLIC_ORIGIN, CONTENT_ORIGIN and OPERATOR_ORIGIN of
// wrangler.jsonc. DISCORD_WEBHOOK_URL, a build variable, is where a failure is
// told; without it nothing is sent and the exit code still says it failed.
// Exit codes: 0 released, 1 a step failed, 2 refused or misused (nothing ran).
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import {
  CHECK_TIMEOUT_MS,
  limitTime,
  NOTICE_TIMEOUT_MS,
} from './release-fetch.mjs'
import { parseOrigin, runPostDeployChecks } from './post-deploy-checks.mjs'
import { tell } from './discord-notice.mjs'
import {
  ASSETS_DEPLOY_ARGS,
  accountIdOfWranglerConfig,
  childEnvironment,
  databaseIdOfWranglerConfig,
  inWorkersBuilds,
  missingSetting,
  parseArgs,
  redacted,
  refusal,
  varsOfWranglerConfig,
} from './release-options.mjs'
import { archiveServiceAssets } from './service-assets.mjs'
import { prepareServiceAssets, runTool } from './release-prepare.mjs'
import { runRelease } from './release-steps.mjs'
import { parseRepo, resolveSource } from './release-source.mjs'

const DEFAULT_WRANGLER = 'node_modules/.bin/wrangler'
const DEFAULT_CF = 'node_modules/.bin/cf'
const DEFAULT_REPOSITORY = 'piconic-ai/slide'
/** Runs git for the checks on the checkout; a failure is a non-zero code. */
function runGit(binary, args) {
  return new Promise((resolve) => {
    execFile(binary, args, { maxBuffer: 1024 * 1024 }, (error, stdout) =>
      resolve({
        code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        stdout,
      }),
    )
  })
}

function releaseRunners(options, accountId, secrets, log) {
  const wranglerBinary = options.wrangler ?? DEFAULT_WRANGLER
  const cfBinary = options.cf ?? DEFAULT_CF
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId }
  const cf = (args) =>
    runTool(
      cfBinary,
      args,
      childEnvironment(env, { assets: false }),
      secrets,
      args[2] !== 'list',
    )
  return {
    run: (args) =>
      runTool(
        wranglerBinary,
        args,
        childEnvironment(process.env, { assets: false }),
        secrets,
      ),
    cf,
    prepare: () =>
      prepareServiceAssets({
        vite: options.vite ?? 'node_modules/.bin/vite',
        cf: cfBinary,
        env,
        log,
      }),
    archive: () => archiveServiceAssets(cf, { log }),
    deployAssets: () =>
      runTool(
        cfBinary,
        ASSETS_DEPLOY_ARGS,
        childEnvironment(env, { assets: true }),
        secrets,
      ),
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed) {
    console.error(
      'usage: node scripts/release-deploy.mjs [--site URL] [--content-origin URL] [--admin-origin URL] [--wrangler PATH] [--cf PATH] [--vite PATH] [--git PATH] [--repo OWNER/NAME] [--access-team-domain URL] [--allow-outside-ci]',
    )
    return 2
  }
  const { options, flags } = parsed
  const refused = refusal(process.env, flags)
  if (refused) {
    console.error(`refused: ${refused}`)
    return 2
  }
  const config = await readFile('wrangler.jsonc', 'utf8')
  const vars = varsOfWranglerConfig(config)
  const accountId = accountIdOfWranglerConfig(config)
  const databaseId = databaseIdOfWranglerConfig(config)
  const origins = {
    site: parseOrigin(options.site ?? vars.PUBLIC_ORIGIN),
    content: parseOrigin(options['content-origin'] ?? vars.CONTENT_ORIGIN),
    admin: parseOrigin(options['admin-origin'] ?? vars.OPERATOR_ORIGIN),
    accessTeam: parseOrigin(
      options['access-team-domain'] ?? vars.ACCESS_TEAM_DOMAIN,
    ),
  }
  const missing = missingSetting(origins, accountId, databaseId)
  if (missing) {
    console.error(`refused: ${missing}`)
    return 2
  }
  const repo = parseRepo(options.repo ?? DEFAULT_REPOSITORY)
  if (!repo) {
    console.error('refused: --repo is not owner/name')
    return 2
  }
  const source = await resolveSource({
    env: process.env,
    outside: !inWorkersBuilds(process.env),
    git: (args) => runGit(options.git ?? 'git', args),
    send: limitTime(fetch, CHECK_TIMEOUT_MS),
    repo,
  })
  if (!source.ok) {
    console.error(`refused: ${source.reason}`)
    return 2
  }
  for (const note of source.notes) console.log(`note: ${note}`)
  const webhook = process.env.DISCORD_WEBHOOK_URL
  const secrets = [webhook, process.env.CLOUDFLARE_API_TOKEN]
  const log = (line) => console.log(redacted(line, secrets))
  const outcome = await runRelease({
    ...releaseRunners(options, accountId, secrets, log),
    check: () =>
      runPostDeployChecks(origins, limitTime(fetch, CHECK_TIMEOUT_MS)),
    tell: (text) =>
      tell(webhook, text, limitTime(fetch, NOTICE_TIMEOUT_MS), log),
    log,
    databaseId,
    commit: source.commit,
  })
  return outcome.ok ? 0 : 1
}

process.exitCode = await main()
