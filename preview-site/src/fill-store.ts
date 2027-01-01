import { randomToken } from '../../src/auth/owner-session'
import type { Sample } from '../sample/sample'

/** What this place keeps about itself, beside the tables of the service. */
const OWN = 'preview_site'
const TRIES = 3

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
  for (let tried = 0; ; tried += 1) {
    const { results } = await DB.prepare(`SELECT name, value FROM ${OWN}`).all<{
      name: string
      value: string
    }>()
    const own = new Map(results.map(({ name, value }) => [name, value]))
    // While a new version comes up, one of the version before may still answer: it leaves
    // the later sample alone.
    if (Number(own.get('made_at') ?? 0) >= sample.madeAt)
      return own.get('secret')!
    try {
      await fill(stores, sample)
    } catch (error) {
      // Another request, or another version, may have filled the place meanwhile.
      if (tried + 1 === TRIES) throw error
    }
  }
}

/**
 * Puts the sample in place of all that the place holds. The tables change in one
 * transaction, after the files they name are there; a fill that is cut short leaves them
 * as they were.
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
  const madeAt = String(sample.madeAt)
  await DB.batch([
    // Undoes the whole transaction when a sample as late as this one got here first: no
    // value may be NULL.
    DB.prepare(
      `INSERT INTO ${OWN} SELECT name || '?', NULL FROM ${OWN} WHERE name = 'made_at' AND CAST(value AS INTEGER) >= CAST(? AS INTEGER)`,
    ).bind(madeAt),
    DB.prepare('PRAGMA defer_foreign_keys = on'),
    ...left.map(({ name }) => DB.prepare(`DROP TABLE "${name}"`)),
    ...sample.statements.map((statement) => DB.prepare(statement)),
    DB.prepare(`INSERT OR REPLACE INTO ${OWN} VALUES ('made_at', ?)`).bind(
      madeAt,
    ),
  ])
  await sweep(UPLOADS, sample.madeAt)
}

/** Takes away the files that were here before the sample was made; its own came after. */
async function sweep(bucket: R2Bucket, madeAt: number) {
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor })
    const old = page.objects.filter((file) => file.uploaded.getTime() < madeAt)
    if (old.length > 0) await bucket.delete(old.map(({ key }) => key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
}
