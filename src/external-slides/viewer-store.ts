import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { accounts, decks, externalSlides, profiles } from '../db/schema'
import { notHidden } from '../publication/takedown-store'
import { claimOutcome } from './claim'

function documentQuery(database: D1Database) {
  const published = and(
    isNotNull(externalSlides.published_at),
    isNull(decks.paused_at),
  )
  const visible = and(published, notHidden)
  return drizzle(database)
    .select({
      id: decks.id,
      owner: decks.owner_user_id,
      slug: decks.slug,
      handle: accounts.handle,
      authorName: profiles.name,
      title: externalSlides.title,
      // The author's description, else what the page said; an empty saved one hides it.
      description: sql<
        string | null
      >`CASE WHEN ${decks.manual_description} IS NULL THEN ${externalSlides.original_description} ELSE nullif(${decks.manual_description}, '') END`,
      source: externalSlides.source_url,
      key: externalSlides.normalized_url,
      colours: decks.colours,
      refusal: externalSlides.frame_refusal,
      coverImage: externalSlides.cover_image_url,
      coverExpires: externalSlides.cover_expires_at,
      published: sql<number>`${published}`,
      visible: sql<number>`${visible}`,
      takenDown: sql<number>`${decks.hidden_at} IS NOT NULL`,
      // Readers once saw it: stopping it makes it paused, not a draft.
      everPublished: sql<number>`${decks.first_published_at} IS NOT NULL OR ${decks.paused_at} IS NOT NULL`,
      revision: decks.revision,
    })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, decks.owner_user_id))
}

/**
 * Keep a withheld claim distinguishable from absence so /view cannot fall back
 * to a listing; a draft or paused one lets it (F47-AC47).
 */
export async function readClaimedDocument(
  database: D1Database,
  exact: string,
  normalized: string,
  handle?: string,
) {
  const row = await documentQuery(database)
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
  const outcome = claimOutcome(
    row ? { published: !!row.published, listable: !!row.visible } : null,
  )
  if (outcome === 'organizer')
    return { kind: row ? 'draft' : 'missing' } as const
  if (outcome === 'withheld' || row?.slug == null)
    // Else its author was suspended.
    return { kind: 'unavailable', takenDown: !!row?.takenDown } as const
  return { kind: 'public', document: { ...row, slug: row.slug } } as const
}

/** The editor checks the owner and may preview the article of an unpublished slide. */
export async function ownDocumentForPreview(
  database: D1Database,
  deckId: string,
  owner: string,
) {
  const row = await documentQuery(database)
    .where(
      and(
        notHidden,
        eq(decks.id, deckId),
        eq(decks.owner_user_id, owner),
        isNull(decks.deleted_at),
        isNull(externalSlides.released_at),
      ),
    )
    .get()
  return row && row.slug !== null ? { ...row, slug: row.slug } : null
}

/**
 * The author's own slide that readers cannot open now, a draft or paused, at
 * its address (F47-AC61); null for anyone else, and when an operator hid it
 * or suspended its author.
 */
export async function readOwnUnpublishedDocument(
  database: D1Database,
  input: Readonly<{
    exact: string
    normalized: string
    handle: string
    owner: string
  }>,
) {
  const row = await documentQuery(database)
    .where(
      and(
        notHidden,
        eq(accounts.handle, input.handle),
        eq(decks.owner_user_id, input.owner),
        isNull(externalSlides.released_at),
        isNull(decks.deleted_at),
        inArray(externalSlides.normalized_url, [input.exact, input.normalized]),
      ),
    )
    .orderBy(desc(eq(externalSlides.normalized_url, input.exact)))
    .limit(1)
    .get()
  if (!row || row.published || row.slug === null) return null
  return {
    document: { ...row, slug: row.slug },
    state: row.everPublished ? ('paused' as const) : ('draft' as const),
  }
}
