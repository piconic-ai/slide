// What the release script is asked to do, and whether it may. Pure: the
// environment and the arguments are inputs. docs/dev/release-flow.md (REL-AC10).

/** cf deploy arguments shared by both prebuilt Workers. */
export const DEPLOY_ARGS = ['deploy', '--prebuilt', '--no-provision', '--force']

/** The only branch Workers Builds deploys to production from (D-100, D-105). */
export const PRODUCTION_BRANCH = 'release'

/**
 * Options of the form `--name value`, and the one flag that takes no value.
 * Returns null for an argument it does not understand, so a typo stops the run.
 */
export function parseArgs(argv) {
  const options = {}
  const flags = new Set()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--allow-outside-ci') flags.add('allow-outside-ci')
    else if (arg.startsWith('--') && arg.length > 2 && i + 1 < argv.length)
      options[arg.slice(2)] = argv[++i]
    else return null
  }
  return { options, flags }
}

/** Whether the run is a Workers Builds build. */
export const inWorkersBuilds = (env) => env.WORKERS_CI === '1'

/**
 * Why this run must not go on, or null. Production is deployed only by
 * Workers Builds building the production branch: a run from a laptop is
 * refused unless the flag asks for it (and then the checkout must be the
 * pushed release; see release-source.mjs), and a Workers Builds build of
 * another branch is refused whatever the flag says.
 */
export function refusal(env, flags) {
  if (!inWorkersBuilds(env))
    return flags.has('allow-outside-ci')
      ? null
      : 'this deploys production and runs only in Workers Builds (pass --allow-outside-ci to override)'
  const branch = env.WORKERS_CI_BRANCH
  if (branch !== PRODUCTION_BRANCH)
    return `Workers Builds deploys production from the ${PRODUCTION_BRANCH} branch only, not ${JSON.stringify(branch ?? '')}`
  return null
}

/** `text` without any of the secrets in it, for a log everyone on the build reads. */
export const redacted = (text, secrets) =>
  secrets
    .filter(Boolean)
    .reduce((out, secret) => out.split(secret).join('[redacted]'), text)

function recordOrEmpty(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {}
}

/**
 * What the release reads from the configuration `loadAndParseConfig` returns:
 * the text variables by name, the account, and the D1 database bound to DB.
 * Any shape is accepted; what is missing comes back `undefined` or empty.
 */
export function releaseSettings(config) {
  const { accountId, worker } = recordOrEmpty(config)
  const bindings = recordOrEmpty(worker?.env)
  const vars = Object.fromEntries(
    Object.entries(bindings)
      .filter(
        ([, binding]) =>
          binding?.type === 'text' && typeof binding.value === 'string',
      )
      .map(([name, binding]) => [name, binding.value]),
  )
  const db = bindings.DB
  return {
    vars,
    accountId: typeof accountId === 'string' ? accountId : undefined,
    databaseId:
      db?.type === 'd1' && typeof db.id === 'string' ? db.id : undefined,
  }
}

/** What the release cannot go on without, or null. */
export function missingSetting(origins, accountId, databaseId) {
  if (!origins.site || !origins.content || !origins.admin)
    return 'an origin to check is missing or is not an origin'
  if (!accountId) return 'cloudflare.config.ts has no account id for cf'
  if (typeof databaseId !== 'string' || databaseId === '')
    return 'cloudflare.config.ts has no D1 database id for the DB binding'
  return null
}

/** Keep the webhook private and scope Workers Builds overrides to the connected Worker. */
export function childEnvironment(env, { assets }) {
  const child = { ...env }
  delete child.DISCORD_WEBHOOK_URL
  if (assets) {
    delete child.WRANGLER_CI_OVERRIDE_NAME
    delete child.WRANGLER_CI_MATCH_TAG
    delete child.CLOUDFLARE_CI_OVERRIDE_WORKER_NAME
    delete child.CLOUDFLARE_CI_MATCH_WORKER_TAG
  }
  return child
}
