import { randomToken } from '../../src/auth/owner-session'
import type { Sample } from '../sample/sample'

/** What this place keeps about itself, beside the tables of the service. */
const OWN = 'preview_site'

type Stores = Pick<Env, 'DB' | 'UPLOADS'>

/**
 * Makes sure the place holds this sample, or a later one, and answers with the secret that
 * signs its sessions. The secret is made here once and outlives the samples, so nobody has
 * to set one.
 */
export async function standReady(
  stores: Stores,
  sample: Sample,
): Promise<string> {
  const { DB } = stores
  await DB.batch([
    DB.prepare(
      `CREATE TABLE IF NOT EXISTS ${OWN} (name TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)`,
    ),
    DB.prepare(`INSERT OR IGNORE INTO ${OWN} VALUES ('secret', ?)`).bind(
      randomToken(),
    ),
  ])
  const { results } = await DB.prepare(`SELECT name, value FROM ${OWN}`).all<{
    name: string
    value: string
  }>()
  const own = new Map(results.map(({ name, value }) => [name, value]))
  // While a new version comes up, one of the version before may still answer: it leaves the
  // later sample alone.
  if (Number(own.get('made_at') ?? 0) < sample.madeAt)
    await fill(stores, sample)
  return own.get('secret')!
}

/**
 * Puts the sample in place of all that the place holds. The tables change in one
 * transaction, after the files they name are there; a fill that is cut short starts over
 * at the next request.
 */
async function fill({ DB, UPLOADS }: Stores, sample: Sample) {
  await Promise.all(
    sample.files.map((file) =>
      UPLOADS.put(
        file.key,
        'text' in file ? file.text : Buffer.from(file.base64, 'base64'),
        { httpMetadata: { contentType: file.type } },
      ),
    ),
  )
  const { results } = await DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name <> ? ORDER BY rowid DESC",
  )
    .bind(OWN)
    .all<{ name: string }>()
  const left = results.filter(({ name }) => !/^(?:sqlite|_cf)_/.test(name))
  await DB.batch([
    DB.prepare('PRAGMA defer_foreign_keys = on'),
    ...left.map(({ name }) => DB.prepare(`DROP TABLE "${name}"`)),
    ...sample.statements.map((statement) => DB.prepare(statement)),
    DB.prepare(`INSERT OR REPLACE INTO ${OWN} VALUES ('made_at', ?)`).bind(
      String(sample.madeAt),
    ),
  ])
  await sweep(UPLOADS, new Set(sample.files.map(({ key }) => key)))
}

/** Takes away the files that no row names any more. */
async function sweep(bucket: R2Bucket, kept: ReadonlySet<string>) {
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor })
    const gone = page.objects.map(({ key }) => key).filter((k) => !kept.has(k))
    if (gone.length > 0) await bucket.delete(gone)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
}
