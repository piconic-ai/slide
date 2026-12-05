import { and, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { coverExpiresAt } from './external-oembed'
import { externalTalks } from '../db/schema'

/** Discard a lookup that finished after the source was edited or hidden. */
export async function saveExternalCover(
  database: D1Database,
  id: number,
  source: string,
  image: string | null,
  now: number,
) {
  const result = await drizzle(database)
    .update(externalTalks)
    .set({
      cover_source_url: source,
      cover_image_url: image,
      cover_expires_at: coverExpiresAt(now, image),
    })
    .where(
      and(
        eq(externalTalks.id, id),
        eq(externalTalks.url, source),
        isNull(externalTalks.hidden_at),
      ),
    )
  return result.meta.changes === 1
}
