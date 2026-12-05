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
  previousExpiry: number | null,
) {
  await drizzle(database)
    .update(externalSlides)
    .set({
      cover_image_url: image,
      cover_expires_at: coverExpiresAt(now, image),
    })
    .where(
      and(
        previousExpiry === null
          ? isNull(externalSlides.cover_expires_at)
          : eq(externalSlides.cover_expires_at, previousExpiry),
        eq(externalSlides.deck_id, id),
        eq(externalSlides.source_url, source),
        isNull(externalSlides.released_at),
        isNotNull(externalSlides.published_at),
      ),
    )
}
