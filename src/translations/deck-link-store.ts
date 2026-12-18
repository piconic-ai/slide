import { and, inArray, sql, type SQL } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import {
  decks,
  deckTranslations,
  deployments,
  pageTranslations,
} from '../db/schema'
import { visibleSharedDeployment } from '../share/listed-source-store'
import type { PageKey } from './page-key'
import { findPageTranslation, sentences, type StoredTranslation } from './store'

const visible = (deckId: string) => sql`EXISTS (
  SELECT 1 FROM ${decks}
  INNER JOIN ${deployments} ON ${visibleSharedDeployment}
  WHERE ${decks.id} = ${deckId}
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

export async function findLinkedTranslation(
  db: D1Database,
  deckId: string,
  key: PageKey,
): Promise<StoredTranslation | null> {
  const translation = await findPageTranslation(db, key)
  if (translation) await link(drizzle(db), deckId, key)
  return translation
}

export async function saveLinkedTranslation(
  db: D1Database,
  input: Readonly<{
    deckId: string
    key: PageKey
    translation: StoredTranslation
    now: number
  }>,
): Promise<void> {
  const { deckId, key, translation, now } = input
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
  return releaseSteps(db, inArray(deckTranslations.deck_id, invisible))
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
    )
  }
  const [first, ...rest] = statements
  if (first) await orm.batch([first, ...rest])
}
