import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { externalSlides } from '../db/schema'
import { coverExpiresAt } from '../communities/external-oembed'

export async function saveSlideCover(
  database: D1Database,
  id: string,
  source: string,
  image: string | null,
  now: number,
) {
  const updated = await drizzle(database)
    .update(externalSlides)
    .set({
      cover_image_url: image,
      cover_expires_at: coverExpiresAt(now, image),
    })
    .where(
      and(
        eq(externalSlides.deck_id, id),
        eq(externalSlides.source_url, source),
        isNull(externalSlides.released_at),
        isNotNull(externalSlides.published_at),
      ),
    )
  return updated.meta.changes === 1
}
