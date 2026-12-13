// What `scripts/db-export-without-email.mjs` does, decided from data: which
// tables it leaves out, what its arguments mean, where it may write, and
// whether what it wrote still holds one of the left-out tables (F43-AC14).
// Pure: no file system, no processes.
import { isAbsolute, relative, resolve } from 'node:path'

/**
 * The tables to leave out of a copy: every table that has a column holding a
 * subscriber's address, as the declaration lists them. Sorted, once each.
 */
export const tablesToLeave = (columns) =>
  [
    ...new Set(
      columns
        .filter((column) => column.kind === 'subscriber')
        .map((column) => column.table),
    ),
  ].toSorted()

/** The tables of a database that a copy takes: all but the ones to leave. */
export const tablesToTake = (tables, columns) => {
  const leave = new Set(tablesToLeave(columns))
  return tables.filter((table) => !leave.has(table)).toSorted()
}

const USAGE =
  'Usage: node scripts/db-export-without-email.mjs --output <file.sql> [--persist-to <state directory>]\n       node scripts/db-export-without-email.mjs --list [--persist-to <state directory>]'

const isRemote = (argument) =>
  argument === '--remote' || argument.startsWith('--remote=')

/**
 * Reads the argument at `index` into `found`. Returns how many arguments it
 * took, or a message when it is not one this script knows.
 */
function take(argv, index, found) {
  const argument = argv[index]
  if (argument === '--list') {
    found.list = true
    return 1
  }
  if (argument !== '--output' && argument !== '--persist-to')
    return `Unknown argument ${JSON.stringify(argument)}. ${USAGE}`
  const value = argv[index + 1]
  if (value === undefined || value === '' || value.startsWith('--'))
    return `${argument} needs a value. ${USAGE}`
  found[argument === '--output' ? 'output' : 'persistTo'] = value
  return 2
}

/**
 * The meaning of the arguments. There is no way to name a remote database: the
 * script reads the local one only, and `--remote` is refused by name so that
 * the refusal says why.
 */
export function parseArgs(argv) {
  if (argv.some(isRemote))
    return {
      kind: 'error',
      message: `--remote is not accepted: this script reads the local database only, so that no copy of production is made with the tables that hold addresses. See docs/dev/deploy.md. ${USAGE}`,
    }
  const found = { persistTo: null, output: null, list: false }
  for (let index = 0; index < argv.length;) {
    const taken = take(argv, index, found)
    if (typeof taken === 'string') return { kind: 'error', message: taken }
    index += taken
  }
  if (found.list && found.output !== null)
    return {
      kind: 'error',
      message: `--list and --output cannot be given together. ${USAGE}`,
    }
  if (found.list) return { kind: 'list', persistTo: found.persistTo }
  if (found.output === null)
    return { kind: 'error', message: `--output is needed. ${USAGE}` }
  return { kind: 'export', persistTo: found.persistTo, output: found.output }
}

/**
 * Whether a copy may be written there: outside the repository, or under its
 * ignored `.cloudflare` folder, so that no copy is committed by mistake.
 */
export function mayWriteTo(root, output) {
  const inside = relative(resolve(root), resolve(root, output))
  if (inside === '..' || inside.startsWith('../') || isAbsolute(inside))
    return true
  return inside === '.cloudflare' || inside.startsWith(`.cloudflare/`)
}

const escape = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The tables to leave that the SQL of a copy still creates, fills or indexes. */
export function leftOver(sql, leave) {
  return leave.filter((table) =>
    new RegExp(
      `\\b(?:INSERT\\s+INTO|CREATE\\s+TABLE(?:\\s+IF\\s+NOT\\s+EXISTS)?|ON)\\s+["'\`\\[]?${escape(table)}["'\`\\]]?[\\s(]`,
      'i',
    ).test(sql),
  )
}

export function sqlLiteral(value) {
  if (value === null) return 'NULL'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Non-finite number')
    const literal = String(value)
    // Exponential notation is read as a floating-point literal by SQLite.
    if (
      Number.isInteger(value) &&
      !Number.isSafeInteger(value) &&
      !literal.includes('e')
    )
      throw new Error('Unsafe integer')
    return literal
  }
  if (typeof value === 'string') {
    if (value.includes('\0')) throw new Error('NUL in string')
    return "'" + value.replaceAll("'", "''") + "'"
  }
  throw new Error(
    `Unsupported SQL literal type: ${Array.isArray(value) ? 'array' : typeof value}`,
  )
}

export function quoteIdentifier(name) {
  if (typeof name !== 'string' || !name || name.includes('\0'))
    throw new Error('Invalid SQL identifier')
  return '"' + name.replaceAll('"', '""') + '"'
}

export function insertStatement(table, columns, row) {
  if (!columns.length || columns.length !== row.length)
    throw new Error('Expected a non-empty column list matching the row length')
  return `INSERT INTO ${quoteIdentifier(table)} (${columns.map(quoteIdentifier).join(',')}) VALUES (${row.map(sqlLiteral).join(',')});`
}

const schemaTypes = ['table', 'index', 'trigger']

/**
 * The names of schema objects a copy has no way to write: views, whose
 * `tbl_name` is their own name so they could not be matched to a table, and
 * virtual tables, whose shadow tables would come out as plain ones. Refused
 * by name, so that one added later is not left out in silence.
 */
export const unsupportedObjects = (objects) =>
  objects
    .filter(
      ({ type, sql }) =>
        type === 'view' ||
        (typeof sql === 'string' &&
          /^\s*CREATE\s+VIRTUAL\s+TABLE\b/i.test(sql)),
    )
    .map(({ name }) => name)

export function schemaObjectsToTake(objects, takenTables) {
  const taken = new Set(takenTables)
  return objects.filter(
    ({ type, name, tbl_name, sql }) =>
      taken.has(tbl_name) &&
      typeof sql === 'string' &&
      sql.trim() !== '' &&
      !name.startsWith('sqlite_') &&
      !name.startsWith('_cf_') &&
      schemaTypes.includes(type),
  )
}

function definitions(objects, type) {
  return objects
    .filter((object) => object.type === type)
    .map(({ sql }) => (sql.trimEnd().endsWith(';') ? sql : sql.trimEnd() + ';'))
}

export function dumpSql({ objects, tables }) {
  return [
    // Rows that refer to a left-out table (a session of a user, say) stay in
    // the copy, and a pair of tables refer to each other, so the references
    // are not checked while the copy is read in.
    'PRAGMA foreign_keys=OFF;',
    ...definitions(objects, 'table'),
    ...tables.flatMap(({ name, columns, rows }) =>
      rows.map((row) => insertStatement(name, columns, row)),
    ),
    ...schemaTypes.slice(1).flatMap((type) => definitions(objects, type)),
    '',
  ].join('\n')
}
