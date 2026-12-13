import type { Reservation } from './limits'

/**
 * Counts one new translation, if the month, the author's month and the
 * author's window still have room. Counting and adding are one statement, so
 * two requests at once cannot both take the last room. False when there was
 * no room: the caller then makes no new translation.
 */
export async function reserveTranslation(
  db: D1Database,
  reservation: Reservation,
): Promise<boolean> {
  // A page without characters is no translation to pay for.
  if (reservation.chars <= 0) return false
  const result = await db
    .prepare(
      `INSERT INTO translation_usage (owner_user_id, chars, created_at)
       SELECT ?1, ?2, ?3
       WHERE (SELECT COALESCE(SUM(chars), 0) FROM translation_usage
               WHERE created_at >= ?4) + ?2 <= ?5
         AND (SELECT COUNT(*) FROM translation_usage
               WHERE owner_user_id = ?1 AND created_at > ?6) < ?7
         AND (SELECT COALESCE(SUM(chars), 0) FROM translation_usage
               WHERE owner_user_id = ?1 AND created_at >= ?4) + ?2 <= ?8`,
    )
    .bind(
      reservation.ownerUserId,
      reservation.chars,
      reservation.now,
      reservation.monthStart,
      reservation.monthlyChars,
      reservation.windowStart,
      reservation.pagesPerWindow,
      reservation.authorMonthlyChars,
    )
    .run()
  return result.meta.changes > 0
}
