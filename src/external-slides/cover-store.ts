import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { externalSlides } from '../db/schema'
import { coverExpiresAt } from '../communities/external-oembed'

export type PageText = Readonly<{
  title: string | null
  description: string | null
}>

/**
 * What the page says now. A page that no longer gives a title keeps the
 * one it gave before (or the address), so readers never get an empty title.
 * The slide's shown title follows through a trigger unless the author saved one.
 */
const pageTextColumns = (text: PageText) => ({
  original_title: sql`coalesce(${text.title}, ${externalSlides.original_title})`,
  original_description: text.description,
})

/** Records what the page said when the slide was registered. */
export async function saveRegisteredPageText(
  database: D1Database,
  id: string,
  text: PageText,
) {
  await drizzle(database)
    .update(externalSlides)
    .set(pageTextColumns(text))
    .where(
      and(eq(externalSlides.deck_id, id), isNull(externalSlides.released_at)),
    )
}

export async function saveSlideCover(
  database: D1Database,
  id: string,
  source: string,
  image: string | null,
  now: number,
  previousExpiry: number | null,
  text: PageText | null = null,
) {
  await drizzle(database)
    .update(externalSlides)
    .set({
      cover_image_url: image,
      cover_expires_at: coverExpiresAt(now, image),
      ...(text && pageTextColumns(text)),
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
