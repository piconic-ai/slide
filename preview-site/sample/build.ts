import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pictureKey } from '../../src/profile/picture-store'
import type { Sample } from './sample'
import { PEOPLE } from './people'
import { sampleRows } from './rows'
import { rowsSql, runningOrder } from './sql'

const HERE = import.meta.dirname
const MIGRATIONS = join(HERE, '../../migrations')

/** The schema as the migrations leave it, in a database in memory. */
function emptyDatabase() {
  const database = new DatabaseSync(':memory:')
  const names = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql'))
  for (const name of names.toSorted())
    database.exec(readFileSync(join(MIGRATIONS, name), 'utf8'))
  return database
}

/**
 * The sample with the schema of this checkout: what the Worker puts in place of all that
 * its database and its bucket hold. Dates count back from `now`.
 */
export function buildSample(origin: string, now = Date.now()): Sample {
  const database = emptyDatabase()
  const { queries, files } = sampleRows({
    now: Math.floor(now / 1000),
    origin,
  })
  for (const { sql, params } of queries)
    database.prepare(sql).run(...(params as (string | number | null)[]))
  const objects = database
    .prepare(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
    )
    .all() as { type: string; name: string; sql: string }[]
  const rows = objects
    .filter(({ type }) => type === 'table')
    .flatMap(({ name }) =>
      rowsSql(name, database.prepare(`SELECT * FROM "${name}"`).all()),
    )
  database.close()
  return {
    madeAt: now,
    statements: runningOrder(objects, rows),
    files: [
      ...files,
      ...PEOPLE.filter(({ face }) => face).map(({ id, handle }) => ({
        key: pictureKey(id),
        type: 'image/png',
        base64: readFileSync(join(HERE, `faces/${handle}.png`), 'base64'),
      })),
    ],
  }
}
