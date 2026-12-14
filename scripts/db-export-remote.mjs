// Writes production D1 out as SQL without the tables that hold a subscriber's
// address, via the Cloudflare REST export API. The operator runs this script;
// agents never touch production. Set CLOUDFLARE_ACCOUNT_ID and supply
// CLOUDFLARE_API_TOKEN with D1 Write permission through the environment only.
// The token is never printed. Requests go to
// https://api.cloudflare.com/client/v4/accounts/<account>/d1/database/<id>/export
// and the HTTPS signed URL returned by that API.
//
//   node scripts/db-export-remote.mjs --persist-to <state directory> --output <file.sql> [--dry-run]
//
// SLIDE_PERSIST_TO supplies the local state directory when --persist-to is omitted.
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { parseArgs, promisify } from 'node:util'
import { ADDRESS_COLUMNS } from '../src/privacy/email-exposure.ts'
import { mayWriteTo, tablesToLeave } from './db-export-plan.mjs'
import { exportBody, pollExport } from './db-export-remote-plan.mjs'
import { checkOutput, writeCopy } from './db-export-remote-write.mjs'
import { databaseIdOf, stateDirectoryOf } from './local-d1-plan.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const leave = tablesToLeave(ADDRESS_COLUMNS)
const run = promisify(execFile)
// One request must answer within a minute; the download may take ten.
const POST_TIMEOUT_MS = 60_000
const DOWNLOAD_TIMEOUT_MS = 600_000

async function listTables(state) {
  // The child reads the local database only: it gets no token and no account.
  const {
    CLOUDFLARE_API_TOKEN: _token,
    CLOUDFLARE_ACCOUNT_ID: _account,
    ...env
  } = process.env
  const { stdout } = await run(
    process.execPath,
    [
      resolve(ROOT, 'scripts/db-export-without-email.mjs'),
      '--list',
      '--persist-to',
      state,
    ],
    { env },
  )
  return stdout.trimEnd().split(/\r?\n/).filter(Boolean)
}

async function exportUrl(account) {
  const { default: config } = await import('../cloudflare.config.ts')
  const id = databaseIdOf(
    await config({ mode: 'production', command: 'build' }),
  )
  return `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/export`
}

async function download(url, tables, token) {
  const post = async (body) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(POST_TIMEOUT_MS),
    })
    try {
      return await response.json()
    } catch {
      throw new Error(`Invalid JSON from export API (HTTP ${response.status}).`)
    }
  }
  const result = await pollExport({
    post,
    sleep: () => setTimeout(2000),
    tables,
    leave,
    maxPolls: 150,
  })
  // The signed URL is the one place the response may send us; it is not followed anywhere else.
  const response = await fetch(result.url, {
    redirect: 'error',
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  })
  if (!response.ok)
    throw new Error(`Download returned HTTP ${response.status}.`)
  return await response.text()
}

const USAGE =
  'Usage: node scripts/db-export-remote.mjs --persist-to <state directory> --output <file.sql> [--dry-run]'

/** The options of the command line, or null when they do not fit the usage. */
function readOptions(argv) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        output: { type: 'string' },
        'persist-to': { type: 'string' },
        'dry-run': { type: 'boolean' },
      },
    })
    return values.output ? values : null
  } catch {
    return null
  }
}

/** The name of the environment variable a real run is missing, if any. */
const missingVariable = (account, token) =>
  [
    ['CLOUDFLARE_ACCOUNT_ID', account],
    ['CLOUDFLARE_API_TOKEN', token],
  ].find(([, value]) => !value)?.[0]

async function main() {
  const options = readOptions(process.argv.slice(2))
  if (!options) {
    console.error(USAGE)
    return 2
  }
  const output = resolve(options.output)
  if (!mayWriteTo(ROOT, output)) {
    console.error(
      `Not writing to ${options.output}: it is inside the repository, where a copy could be committed. Write it outside, or under .cloudflare/.`,
    )
    return 2
  }
  const account = process.env.CLOUDFLARE_ACCOUNT_ID
  const token = process.env.CLOUDFLARE_API_TOKEN
  const missing = options['dry-run']
    ? undefined
    : missingVariable(account, token)
  if (missing) {
    console.error(`${missing} is not set.`)
    return 2
  }
  let state
  try {
    state = stateDirectoryOf(
      options['persist-to'],
      process.env.SLIDE_PERSIST_TO,
    )
  } catch (error) {
    console.error(error.message)
    return 2
  }
  checkOutput(output)
  const tables = await listTables(state)
  const url = await exportUrl(
    account ? encodeURIComponent(account) : '<CLOUDFLARE_ACCOUNT_ID>',
  )
  if (options['dry-run']) {
    console.log(
      JSON.stringify({
        method: 'POST',
        url,
        body: exportBody({ tables, leave }),
        output,
      }),
    )
  } else {
    const sql = await download(url, tables, token)
    writeCopy(output, sql, leave)
    console.log(`Wrote ${output} (${Buffer.byteLength(sql)} bytes).`)
  }
  return 0
}

process.exitCode = await main().catch((error) => {
  let message = String(error.stderr ?? error.message).replace(
    /^export failed: /,
    '',
  )
  for (const secret of [
    process.env.CLOUDFLARE_API_TOKEN,
    process.env.CLOUDFLARE_ACCOUNT_ID,
  ]) {
    if (secret) message = message.replaceAll(secret, '[redacted]')
  }
  console.error(
    'export failed: ' + message.replace(/https?:\/\/\S+/gi, '[redacted]'),
  )
  return 1
})
