import {
  and,
  asc,
  eq,
  exists,
  isNotNull,
  isNull,
  lte,
  notExists,
  sql,
} from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  decks,
  deployments,
  translatedShotLeftovers as leftovers,
  translatedShots as shots,
  translationOptOuts,
} from '../db/schema'
import type { DeckId } from '../decks/deck-id'
import { visibleSharedDeployment } from '../share/listed-source-store'
import { nextHomeGeneration } from '../site/home-generation-store'
import type { Lang } from '../site/i18n'
import { isFlatShot, type ShotTarget } from './shot'
import { NEEDLESS, type Needless } from './translated-image-shot'

/** Where the objects lie. The backup leaves them out (src/backups/keys.ts). */
const PREFIX = 'translated-shots/'

export type KeptShot =
  | Readonly<{ kind: 'shot'; bytes: Uint8Array<ArrayBuffer> }>
  | Readonly<{ kind: 'not-needed'; reason: Needless }>

type Named = Readonly<{
  target: ShotTarget
  key: Readonly<{ language: Lang; tag: string }>
}>

type Stores = Pick<Env, 'DB' | 'UPLOADS'>

const pageOf = (target: ShotTarget) =>
  target.kind === 'cover' ? 0 : target.page

/** Where the pictures of one page in one language lie. */
const folderOf = ({ target, key }: Named) =>
  `${PREFIX}${target.deploymentId}/${key.language}/${pageOf(target)}/`

const outcome = z.enum(['shot', ...NEEDLESS])

/** Its bytes; null when they have gone, cannot be read now, or show nothing. */
async function readObject(bucket: R2Bucket, key: string) {
  try {
    const object = await bucket.get(key)
    if (!object || isFlatShot(object.size)) return null
    return new Uint8Array(await object.arrayBuffer())
  } catch (error) {
    console.warn('A translated picture could not be read', error)
    return null
  }
}

/**
 * What is kept of a picture in another language: its bytes, or that the slides need
 * none. Null where it is to be taken, also when its object is not to be had.
 */
export async function readKeptShot(
  { DB, UPLOADS }: Stores,
  named: Named,
): Promise<KeptShot | null> {
  const { target, key } = named
  const row = await drizzle(DB)
    .select({ outcome: shots.outcome, objectKey: shots.object_key })
    .from(shots)
    .where(
      and(
        eq(shots.deployment_id, target.deploymentId),
        eq(shots.page, pageOf(target)),
        eq(shots.language, key.language),
        eq(shots.tag, key.tag),
      ),
    )
    .get()
  if (!row) return null
  const { data: said } = outcome.safeParse(row.outcome)
  // One that a later version of the service has kept is not known here.
  if (!said) return null
  if (said !== 'shot') return { kind: 'not-needed', reason: said }
  // The bucket holds the files of authors too, which this must never show.
  if (!row.objectKey?.startsWith(folderOf(named))) return null
  const bytes = await readObject(UPLOADS, row.objectKey)
  return bytes && { kind: 'shot', bytes }
}

/**
 * Which of these covers are kept in a language, each asked for by its version and by
 * what a picture of today is called. That a row is there says that the slides are public
 * and may be translated (F50-AC299).
 */
export const keptCovers = (
  db: DrizzleD1Database,
  asked: readonly (readonly string[])[],
  language: Lang,
) =>
  db
    .select({ id: shots.deployment_id })
    .from(sql`json_each(${JSON.stringify(asked)}) AS asked`)
    .innerJoin(
      shots,
      and(
        eq(shots.deployment_id, sql`asked.value ->> 0`),
        eq(shots.tag, sql`asked.value ->> 1`),
        eq(shots.page, 0),
        eq(shots.language, language),
        isNotNull(shots.object_key),
      ),
    )

/** Public now, with this version, by an author who lets the service translate it. */
const stillTranslated = (deckId: DeckId, deploymentId: string) => sql`
  FROM ${decks}
  INNER JOIN ${deployments} ON ${visibleSharedDeployment}
  LEFT JOIN ${translationOptOuts}
    ON ${eq(translationOptOuts.user_id, decks.owner_user_id)}
  WHERE ${and(
    eq(decks.id, deckId),
    eq(deployments.id, deploymentId),
    isNull(translationOptOuts.user_id),
  )}`

/**
 * Keeps a picture, or that the slides need none, for as long as this version is public.
 * An object is named among the leftovers before it is written, and by its row after, so
 * that one which was written for nothing is swept.
 */
export async function keepShot(
  { DB, UPLOADS }: Stores,
  named: Named & Readonly<{ deckId: DeckId }>,
  kept: KeptShot,
  now: number,
): Promise<void> {
  const { target, key, deckId } = named
  const db = drizzle(DB)
  const { deploymentId } = target
  const page = pageOf(target)
  let objectKey: string | null = null
  if (kept.kind === 'shot') {
    objectKey = `${folderOf(named)}${crypto.randomUUID()}.jpg`
    await db.insert(leftovers).values({ object_key: objectKey, since: now })
    await UPLOADS.put(objectKey, kept.bytes, {
      httpMetadata: { contentType: 'image/jpeg' },
    })
  }
  const said = kept.kind === 'shot' ? 'shot' : kept.reason
  await db.batch([
    db
      .insert(shots)
      .select(sql`
        SELECT ${deploymentId}, ${page}, ${key.language}, ${key.tag}, ${said},
          ${objectKey}, ${deckId}, ${now}
        ${stillTranslated(deckId, deploymentId)}
      `)
      .onConflictDoUpdate({
        target: [shots.deployment_id, shots.page, shots.language],
        set: {
          tag: sql`excluded.tag`,
          outcome: sql`excluded.outcome`,
          object_key: sql`excluded.object_key`,
          kept_at: sql`excluded.kept_at`,
        },
      }),
    // The top page, which visitors share, has this cover from the start now (F50-AC300).
    ...(page === 0 && objectKey ? [nextHomeGeneration(db)] : []),
    db
      .delete(leftovers)
      .where(
        and(
          eq(leftovers.object_key, objectKey ?? ''),
          exists(
            db
              .select({ page: shots.page })
              .from(shots)
              .where(eq(shots.object_key, leftovers.object_key)),
          ),
        ),
      ),
  ])
}

/** Longer than anything that writes an object may take. */
const GRACE_SECONDS = 60 * 60
/** What R2 deletes in one call, and how often one run calls it. */
const SWEPT_AT_ONCE = 1000
const ROUNDS = 10

/** Deletes the objects that no row has named for an hour (F50-AC299). */
export async function sweepShotLeftovers(
  { DB, UPLOADS }: Stores,
  now: number,
): Promise<{ deleted: number }> {
  const db = drizzle(DB)
  const named = db
    .select({ page: shots.page })
    .from(shots)
    .where(eq(shots.object_key, leftovers.object_key))
  let deleted = 0
  for (let round = 0; round < ROUNDS; round++) {
    const rows = await db
      .select({ key: leftovers.object_key })
      .from(leftovers)
      .where(
        and(
          lte(leftovers.since, now - GRACE_SECONDS),
          // The bucket holds the files of authors too, which are none of its business.
          sql`${leftovers.object_key} GLOB ${PREFIX + '*'}`,
          notExists(named),
        ),
      )
      .orderBy(asc(leftovers.since))
      .limit(SWEPT_AT_ONCE)
      .all()
    if (!rows.length) break
    const keys = rows.map(({ key }) => key)
    await UPLOADS.delete(keys)
    // The rows go only after the objects, so that a failed delete is found again.
    await db
      .delete(leftovers)
      .where(
        sql`${leftovers.object_key} IN (SELECT value FROM json_each(${JSON.stringify(keys)}))`,
      )
    deleted += keys.length
  }
  return { deleted }
}
