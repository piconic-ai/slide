// Writes the local D1 out as SQL without the tables that hold a subscriber's
// email address (F43-AC14). The tables are the ones the declaration in
// src/privacy/email-exposure.ts says hold one, so a table added there is left
// out of the copy as well. It reads the local database only (the one the dev
// server uses, in the state directory) and never the remote one; it makes no
// network call. See docs/dev/deploy.md, "本番のデータを手元に写すときの決まり".
//
//   node scripts/db-export-without-email.mjs --output <file.sql> [--persist-to <state directory>]
//   node scripts/db-export-without-email.mjs --list [--persist-to <state directory>]
//
// The state directory is `--persist-to`, or SLIDE_PERSIST_TO when it is not
// given. `--list` prints the tables a copy takes, one a line, from the local
// schema: the list the operator takes to a copy of production by hand.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ADDRESS_COLUMNS } from '../src/privacy/email-exposure.ts'
import {
  dumpSql,
  leftOver,
  mayWriteTo,
  parseArgs,
  quoteIdentifier,
  schemaObjectsToTake,
  tablesToLeave,
  tablesToTake,
  unsupportedObjects,
} from './db-export-plan.mjs'
import {
  databaseIdOf,
  rawArguments,
  stateDirectoryOf,
} from './local-d1-plan.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CF = join(ROOT, 'node_modules/.bin/cf')
const run = promisify(execFile)
// How many tables are read at once: `cf` starts once for each, and it is slow to start.
const PARALLEL = 4

/** Runs one read-only statement against the local database; returns its rows. */
async function select(target, sql) {
  const { stdout } = await run(CF, rawArguments({ ...target, chunk: sql }), {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  })
  const { columns, rows } = JSON.parse(stdout)[0].results
  return { columns, rows }
}

/** `fn` over `items`, `PARALLEL` at a time, the results in the order of the items. */
async function inBatches(items, fn) {
  const results = []
  for (let at = 0; at < items.length; at += PARALLEL)
    results.push(...(await Promise.all(items.slice(at, at + PARALLEL).map(fn))))
  return results
}

/** The rows of a statement as objects keyed by column name. */
const records = ({ columns, rows }) =>
  rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])))

/** What the schema holds: tables, indexes, triggers and views, with their SQL. */
const schemaObjects = async (target) =>
  records(
    await select(
      target,
      'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY rowid',
    ),
  )

/** The target database: the id the config declares, in the state directory. */
async function targetOf(persistTo) {
  const { default: config } = await import('../cloudflare.config.ts')
  return {
    databaseId: databaseIdOf(
      await config({ mode: 'production', command: 'build' }),
    ),
    persistTo: stateDirectoryOf(persistTo, process.env.SLIDE_PERSIST_TO),
  }
}

/** Reads every row of the tables a copy takes. */
const readTables = (target, names) =>
  inBatches(names, async (name) => ({
    name,
    ...(await select(target, `SELECT * FROM ${quoteIdentifier(name)}`)),
  }))

/** Writes the copy, then looks at it once more; a copy that holds a table to leave is deleted. */
function writeCopy(output, sql) {
  // Owner only, and only a file made here: a mode is set when a file is made,
  // so a file that was there already would keep the readers it had.
  writeFileSync(output, sql, { mode: 0o600, flag: 'wx' })
  // A table to leave out that is in the copy is a copy not to keep.
  const found = leftOver(
    readFileSync(output, 'utf8'),
    tablesToLeave(ADDRESS_COLUMNS),
  )
  if (found.length === 0) return 0
  rmSync(output)
  console.error(
    `The copy held ${found.join(', ')}, which hold email addresses; it was deleted.`,
  )
  return 1
}

async function main(argv) {
  const parsed = parseArgs(argv)
  if (parsed.kind === 'error') {
    console.error(parsed.message)
    return 2
  }
  if (parsed.kind === 'export' && !mayWriteTo(ROOT, resolve(parsed.output))) {
    console.error(
      `Not writing to ${parsed.output}: it is inside the repository, where a copy could be committed. Write it outside, or under .cloudflare/.`,
    )
    return 2
  }
  if (parsed.kind === 'export' && existsSync(parsed.output)) {
    console.error(
      `Not writing to ${parsed.output}: it exists already, and a copy is never written over a file (its readers would stay). Remove it, or name another.`,
    )
    return 2
  }
  const target = await targetOf(parsed.persistTo)
  const objects = await schemaObjects(target)
  const unsupported = unsupportedObjects(objects)
  if (unsupported.length > 0) {
    console.error(
      `The schema holds ${unsupported.join(', ')}, which a copy has no way to write yet; extend scripts/db-export-plan.mjs first.`,
    )
    return 1
  }
  const tables = tablesToTake(
    objects
      .filter((o) => o.type === 'table' && !/^(sqlite_|_cf_)/.test(o.name))
      .map((o) => o.name),
    ADDRESS_COLUMNS,
  )
  if (tables.length === 0) {
    // An empty database is what a state directory with no migrations gives.
    console.error(
      `No tables in ${target.persistTo}: apply the migrations there first (node scripts/local-migrate.mjs ${target.persistTo}).`,
    )
    return 1
  }
  if (parsed.kind === 'list') {
    console.log(tables.join('\n'))
    return 0
  }
  const sql = dumpSql({
    objects: schemaObjectsToTake(objects, tables),
    tables: await readTables(target, tables),
  })
  const code = writeCopy(parsed.output, sql)
  if (code !== 0) return code
  console.log(
    `Wrote ${parsed.output} without ${tablesToLeave(ADDRESS_COLUMNS).join(', ')}.`,
  )
  return existsSync(parsed.output) ? 0 : 1
}

process.exitCode = await main(process.argv.slice(2)).catch((error) => {
  // A state directory that is not given is a mistake in the call; the rest is a failure.
  console.error(error instanceof Error ? error.message : String(error))
  return /SLIDE_PERSIST_TO is not set/.test(String(error?.message)) ? 2 : 1
})
