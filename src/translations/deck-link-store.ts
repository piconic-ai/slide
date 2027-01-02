import { and, eq, inArray, notInArray, sql, type SQL } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import {
  decks,
  deckTranslations,
  deployments,
  pageTranslations,
  slideTranslations,
  translatedShots,
} from '../db/schema'
import { visibleSharedDeployment } from '../share/listed-source-store'
import type { PageKey } from './page-key'
import { findPageTranslation, sentences, type StoredTranslation } from './store'

/** Whether the deck is public now, and with this version of it, where one is named. */
const visible = (deckId: string, deploymentId?: string) => sql`EXISTS (
  SELECT 1 FROM ${decks}
  INNER JOIN ${deployments} ON ${visibleSharedDeployment}
  WHERE ${and(
    eq(decks.id, deckId),
    deploymentId === undefined ? undefined : eq(deployments.id, deploymentId),
  )}
)`

const keyValues = (key: PageKey) =>
  sql`${key.pageHash}, ${key.sourceLang}, ${key.targetLang}, ${key.version}`

const keyColumns = (table: typeof pageTranslations | typeof deckTranslations) =>
  sql`${table.page_hash}, ${table.source_lang}, ${table.target_lang}, ${table.version}`

function link(db: DrizzleD1Database, deckId: string, key: PageKey) {
  // Select from the cache so a concurrent release cannot leave a dangling link.
  return db
    .insert(deckTranslations)
    .select(sql`
      SELECT ${deckId}, ${keyColumns(pageTranslations)}
      FROM ${pageTranslations}
      WHERE (${keyColumns(pageTranslations)}) = (${keyValues(key)})
        AND ${visible(deckId)}
    `)
    .onConflictDoNothing()
}

/** The version of the slides that a reader had on the screen, and pages of it. */
export type SeenAs = Readonly<{
  deploymentId: string
  pages: readonly number[]
}>

/**
 * Anybody may send any words as any page of some slides. So what is known of a page
 * has an end, and one page cannot take the room of another. A page has several words
 * where it goes in steps. What finds no room is asked for as before.
 */
const MOST_OF_A_PAGE = 20
const LAST_PAGE = 500

/**
 * Pages of the slides were read by this translation. They are added to what is known
 * of the version that is public: the same words may be on several.
 */
function seePages(
  db: DrizzleD1Database,
  deckId: string,
  key: PageKey,
  { deploymentId, pages }: SeenAs,
) {
  const known = slideTranslations
  return db
    .insert(known)
    .select(sql`
      SELECT ${deploymentId}, seen.value, ${keyColumns(pageTranslations)}, ${deckId}
      FROM ${pageTranslations}, json_each(${JSON.stringify(pages)}) AS seen
      WHERE (${keyColumns(pageTranslations)}) = (${keyValues(key)})
        AND ${visible(deckId, deploymentId)}
        AND seen.value <= ${LAST_PAGE}
        AND (
          SELECT count(*) FROM ${known}
          WHERE ${known.deployment_id} = ${deploymentId}
            AND ${known.page} = seen.value
            AND ${known.target_lang} = ${key.targetLang}
            AND ${known.version} = ${key.version}
        ) < ${MOST_OF_A_PAGE}
    `)
    .onConflictDoNothing()
}

export async function findLinkedTranslation(
  db: D1Database,
  deckId: string,
  key: PageKey,
  seen?: SeenAs,
): Promise<StoredTranslation | null> {
  const translation = await findPageTranslation(db, key)
  const orm = drizzle(db)
  if (translation)
    await orm.batch([
      link(orm, deckId, key),
      ...(seen ? [seePages(orm, deckId, key, seen)] : []),
    ])
  return translation
}

export async function saveLinkedTranslation(
  db: D1Database,
  input: Readonly<{
    deckId: string
    key: PageKey
    translation: StoredTranslation
    now: number
    seen?: SeenAs
  }>,
): Promise<void> {
  const { deckId, key, translation, now, seen } = input
  if (
    translation.kind === 'translated' &&
    !sentences.safeParse(translation.texts).success
  )
    throw new Error('A translation must hold at least one non-empty text')

  const texts =
    translation.kind === 'translated' ? JSON.stringify(translation.texts) : null
  const orm = drizzle(db)
  await orm.batch([
    orm
      .insert(pageTranslations)
      .select(sql`
        SELECT ${keyValues(key)}, ${translation.kind}, ${texts}, ${now}
        WHERE ${visible(deckId)}
      `)
      .onConflictDoNothing(),
    link(orm, deckId, key),
    ...(seen ? [seePages(orm, deckId, key, seen)] : []),
  ])
}

// Delete cache rows while their links still identify them. Later chunks
// see earlier link removals, so the last user can be in any chunk.
function releaseSteps(db: DrizzleD1Database, selected: SQL) {
  return [
    db.delete(pageTranslations).where(sql`
      (${keyColumns(pageTranslations)}) IN (
        SELECT ${keyColumns(deckTranslations)} FROM ${deckTranslations}
        WHERE ${selected}
      ) AND NOT EXISTS (
        SELECT 1 FROM ${deckTranslations}
        WHERE (${keyColumns(deckTranslations)}) = (${keyColumns(pageTranslations)})
          AND NOT (${selected})
      )
    `),
    db.delete(deckTranslations).where(selected),
  ] as const
}

// Evaluate visibility after the write in the same batch.
export function releaseInvisibleDeckTranslationSteps(
  db: DrizzleD1Database,
  ofTarget: SQL,
) {
  const invisible = db
    .select({ id: decks.id })
    .from(decks)
    .where(
      and(
        ofTarget,
        sql`NOT EXISTS (SELECT 1 FROM ${deployments} WHERE ${visibleSharedDeployment})`,
      ),
    )
  const targets = db.select({ id: decks.id }).from(decks).where(ofTarget)
  const shown = db
    .select({ id: deployments.id })
    .from(decks)
    .innerJoin(deployments, visibleSharedDeployment)
    .where(ofTarget)
  return [
    ...releaseSteps(db, inArray(deckTranslations.deck_id, invisible)),
    // Pages of a version that was replaced are of no more use than those of a deck
    // that nobody can open, and neither are their pictures.
    db
      .delete(slideTranslations)
      .where(
        and(
          inArray(slideTranslations.deck_id, targets),
          notInArray(slideTranslations.deployment_id, shown),
        ),
      ),
    db
      .delete(translatedShots)
      .where(
        and(
          inArray(translatedShots.deck_id, targets),
          notInArray(translatedShots.deployment_id, shown),
        ),
      ),
  ] as const
}

// Each ID is bound twice in the first delete. D1 allows 100 parameters.
const chunkSize = 50

export async function releaseDeckTranslations(
  db: D1Database,
  deckIds: readonly string[],
): Promise<void> {
  const orm = drizzle(db)
  const statements = []
  for (let i = 0; i < deckIds.length; i += chunkSize) {
    const ids = deckIds.slice(i, i + chunkSize)
    statements.push(
      ...releaseSteps(orm, inArray(deckTranslations.deck_id, ids)),
      orm
        .delete(slideTranslations)
        .where(inArray(slideTranslations.deck_id, ids)),
      orm.delete(translatedShots).where(inArray(translatedShots.deck_id, ids)),
    )
  }
  const [first, ...rest] = statements
  if (first) await orm.batch([first, ...rest])
}
