import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { accounts, decks, externalSlides } from '../db/schema'
import { notHidden } from '../publication/takedown-store'

/** Keep a hidden claim distinguishable from absence so /view cannot fall back to a listing. */
export async function readClaimedDocument(
  database: D1Database,
  exact: string,
  normalized: string,
  handle?: string,
) {
  const visible = and(
    isNotNull(externalSlides.published_at),
    isNull(decks.paused_at),
    notHidden,
  )
  const row = await drizzle(database)
    .select({
      id: decks.id,
      owner: decks.owner_user_id,
      slug: decks.slug,
      handle: accounts.handle,
      title: externalSlides.title,
      source: externalSlides.source_url,
      key: externalSlides.normalized_url,
      refusal: externalSlides.frame_refusal,
      coverImage: externalSlides.cover_image_url,
      coverExpires: externalSlides.cover_expires_at,
      visible: sql<number>`${visible}`,
    })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .where(
      and(
        handle === undefined ? undefined : eq(accounts.handle, handle),
        isNull(externalSlides.released_at),
        isNull(decks.deleted_at),
        inArray(externalSlides.normalized_url, [exact, normalized]),
      ),
    )
    .orderBy(desc(eq(externalSlides.normalized_url, exact)))
    .limit(1)
    .get()
  if (!row) return { kind: 'missing' } as const
  if (!row.visible || row.slug === null) return { kind: 'unavailable' } as const
  return { kind: 'public', document: { ...row, slug: row.slug } } as const
}
