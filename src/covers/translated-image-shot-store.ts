import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, deployments, translationOptOuts } from '../db/schema'
import { deckIdSchema, type DeckId } from '../decks/deck-id'
import { notHidden } from '../publication/takedown-store'
import { readyListedVersion } from '../share/listed-source-store'
import type { Reservation } from '../translations/limits'
import type { ShotTarget } from './shot'

export type TranslatedImageShotEligibility =
  | Readonly<{ eligibility: 'eligible'; ownerUserId: string; deckId: DeckId }>
  | Readonly<{ eligibility: 'not-found' }>
  | Readonly<{ eligibility: 'denied' }>

export async function translatedImageShotEligibility(
  db: D1Database,
  // The caller has already normalized deploymentId to lowercase.
  target: ShotTarget,
): Promise<TranslatedImageShotEligibility> {
  const row = await drizzle(db)
    .select({
      ownerUserId: decks.owner_user_id,
      deckId: decks.id,
      coverPath: deployments.cover_path,
      stoppedTranslation: translationOptOuts.user_id,
    })
    .from(decks)
    .innerJoin(deployments, readyListedVersion)
    .leftJoin(
      translationOptOuts,
      eq(translationOptOuts.user_id, decks.owner_user_id),
    )
    .where(and(eq(deployments.id, target.deploymentId), notHidden))
    .get()
  // A picture of the author's own stands for the cover, but for no page.
  if (!row || (target.kind === 'cover' && row.coverPath !== null))
    return { eligibility: 'not-found' }
  if (row.stoppedTranslation !== null) return { eligibility: 'denied' }
  return {
    eligibility: 'eligible',
    ownerUserId: row.ownerUserId,
    deckId: deckIdSchema.parse(row.deckId),
  }
}

// Only translatePage reserves the actual charge after checking for a saved translation.
export async function hasShotBudget(
  db: D1Database,
  minimum: Reservation,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 WHERE
       (SELECT COALESCE(SUM(chars), 0) FROM translation_usage
         WHERE created_at >= ?1) + ?2 <= ?3
       AND (SELECT COUNT(*) FROM translation_usage
         WHERE owner_user_id = ?4 AND created_at > ?5) < ?6
       AND (SELECT COALESCE(SUM(chars), 0) FROM translation_usage
         WHERE owner_user_id = ?4 AND created_at >= ?1) + ?2 <= ?7`,
    )
    .bind(
      minimum.monthStart,
      minimum.chars,
      minimum.monthlyChars,
      minimum.ownerUserId,
      minimum.windowStart,
      minimum.pagesPerWindow,
      minimum.authorMonthlyChars,
    )
    .first()
  return row !== null
}
