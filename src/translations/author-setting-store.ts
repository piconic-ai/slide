import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks } from '../db/schema'
import { notHidden } from '../publication/takedown-store'

/** Whether the author lets the service translate their slides (F50-AC29). */
export async function readTranslationAllowed(
  db: D1Database,
  ownerUserId: string,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS stopped FROM translation_opt_outs WHERE user_id = ?')
    .bind(ownerUserId)
    .first()
  return row === null
}

export async function setTranslationAllowed(
  db: D1Database,
  ownerUserId: string,
  allowed: boolean,
  now: number,
): Promise<void> {
  const statement = allowed
    ? db
        .prepare('DELETE FROM translation_opt_outs WHERE user_id = ?')
        .bind(ownerUserId)
    : db
        .prepare(
          'INSERT OR IGNORE INTO translation_opt_outs (user_id, created_at) VALUES (?, ?)',
        )
        .bind(ownerUserId, now)
  const visibleDeck = drizzle(db)
    .select({ id: decks.id })
    .from(decks)
    .where(
      and(
        eq(decks.owner_user_id, ownerUserId),
        isNotNull(decks.public_deployment_id),
        notHidden,
      ),
    )
    .toSQL()
  await db.batch([
    statement,
    db
      .prepare(
        `UPDATE public_home_generation
         SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
         WHERE id = 1 AND changes() > 0 AND EXISTS (${visibleDeck.sql})`,
      )
      .bind(...visibleDeck.params),
    // Pictures that hold a translation go with the permission (F50-AC299).
    ...(allowed
      ? []
      : [
          db
            .prepare(
              `DELETE FROM translated_shots
               WHERE deck_id IN (SELECT id FROM decks WHERE owner_user_id = ?)`,
            )
            .bind(ownerUserId),
        ]),
  ])
}
