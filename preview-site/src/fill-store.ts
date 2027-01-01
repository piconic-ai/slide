import { randomToken } from '../../src/auth/owner-session'
import type { Sample } from '../sample/sample'

/** What this place keeps about itself, beside the tables of the service. */
const OWN = 'preview_site'
/**
 * How long one request may take to fill the place before another takes over. It takes a few
 * seconds; only a file that hangs for longer than this could still land on a later one.
 */
const CLAIM_MS = 60_000
const PAUSE_MS = 500

type Stores = Pick<Env, 'DB' | 'UPLOADS'>

/**
 * Makes sure the place holds this sample, or a later one, and answers with the secret that
 * signs its sessions. The secret is made here once and outlives the samples, so nobody has
 * to set one. One request fills the place; those that come meanwhile wait for it.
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
  let failed: Readonly<{ error: unknown }> | null = null
  for (;;) {
    const { results } = await DB.prepare(`SELECT name, value FROM ${OWN}`).all<{
      name: string
      value: string
    }>()
    const own = new Map(results.map(({ name, value }) => [name, value]))
    // While a new version comes up, one of the version before may still answer: it leaves
    // the later sample alone.
    if (Number(own.get('made_at') ?? 0) >= sample.madeAt)
      return own.get('secret')!
    // One that took too long has lost its claim, and finds the place filled by another.
    if (failed) throw failed.error
    const now = Date.now()
    if (!(await claim(DB, sample, now))) {
      await new Promise((done) => setTimeout(done, PAUSE_MS))
      continue
    }
    try {
      await fill(stores, sample, now)
    } catch (error) {
      failed = { error }
    }
  }
}

/** The claim is when it was made: whoever holds it writes, unless it is too old. */
async function claim(DB: D1Database, { madeAt }: Sample, now: number) {
  const { meta } = await DB.prepare(
    `INSERT INTO ${OWN} SELECT 'claim', ?1
      WHERE NOT EXISTS (SELECT 1 FROM ${OWN} WHERE name = 'made_at' AND CAST(value AS INTEGER) >= ?2)
      ON CONFLICT (name) DO UPDATE SET value = excluded.value WHERE CAST(value AS INTEGER) < ?3`,
  )
    .bind(String(now), madeAt, now - CLAIM_MS)
    .run()
  return meta.changes === 1
}

/**
 * Puts the sample in place of all that the place holds: its files, then its tables in one
 * transaction. When it is cut short, the sample is not in, and the next request starts over.
 */
async function fill({ DB, UPLOADS }: Stores, sample: Sample, claimed: number) {
  const claimedAt = String(claimed)
  try {
    await Promise.all(
      sample.files.map((file) =>
        UPLOADS.put(
          file.key,
          'text' in file ? file.text : Buffer.from(file.base64, 'base64'),
          { httpMetadata: { contentType: file.type } },
        ),
      ),
    )
    await sweep(UPLOADS, sample, claimed)
    const { results } = await DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name <> ? ORDER BY rowid DESC",
    )
      .bind(OWN)
      .all<{ name: string }>()
    const left = results.filter(({ name }) => !/^(?:sqlite|_cf)_/.test(name))
    await DB.batch([
      // Undoes the whole transaction when another has taken over: no value may be NULL.
      DB.prepare(
        `INSERT INTO ${OWN} SELECT 'lost', NULL WHERE NOT EXISTS (SELECT 1 FROM ${OWN} WHERE name = 'claim' AND value = ?)`,
      ).bind(claimedAt),
      DB.prepare('PRAGMA defer_foreign_keys = on'),
      ...left.map(({ name }) => DB.prepare(`DROP TABLE "${name}"`)),
      ...sample.statements.map((statement) => DB.prepare(statement)),
      DB.prepare(`INSERT OR REPLACE INTO ${OWN} VALUES ('made_at', ?)`).bind(
        String(sample.madeAt),
      ),
    ])
  } finally {
    await DB.prepare(`DELETE FROM ${OWN} WHERE name = 'claim' AND value = ?`)
      .bind(claimedAt)
      .run()
  }
}

/** Takes away every file but the sample's own, and what came after the claim. */
async function sweep(bucket: R2Bucket, sample: Sample, claimed: number) {
  const own = new Set(sample.files.map(({ key }) => key))
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor })
    const old = page.objects.filter(
      ({ key, uploaded }) => !own.has(key) && uploaded.getTime() < claimed,
    )
    if (old.length > 0) await bucket.delete(old.map(({ key }) => key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
}
