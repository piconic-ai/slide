import { and, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { logoPath } from '../communities/community'
import { listFollowedCommunities } from '../communities/list-store'
import {
  accounts,
  articles,
  decks,
  deployments,
  externalSlides,
  profiles,
} from '../db/schema'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { deckSlugSchema } from '../decks/deck-id'
import { listNotedPresentedAt } from '../events/store'
import { listFollowedPeople } from '../follows/store'
import { handleSchema } from '../share/handle'
import { listedSourceSchema } from '../share/listed-source'
import {
  hasListedSource,
  listedAt,
  listedDeckVisibleTo,
  listedTitle,
  publishedExternalSource,
  readyListedVersion,
} from '../share/listed-source-store'
import { listedDeck } from '../site/listed-slide'
import { listStickyNotesOfUser } from '../sticky-notes/list-store'
import type { Followed, PublishedSlide } from './activity'

const publishedRow = z
  .object({
    deckId: z.string(),
    at: z.number().int(),
    articleAt: z.number().int().nullable(),
    handle: handleSchema,
    authorName: z.string().nullable(),
    slug: deckSlugSchema,
    title: z.string().nullable(),
    colours: chosenColoursSchema,
  })
  .and(listedSourceSchema)

/**
 * The slides of a person that everybody can see now, with when each was first
 * published, as other lists say it, and when its article was, if that can be
 * seen as well (F54-AC6).
 */
async function listOwnPublished(
  database: D1Database,
  userId: string,
): Promise<PublishedSlide[]> {
  const rows = await drizzle(database)
    .select({
      deckId: decks.id,
      at: sql<number>`coalesce(${decks.first_published_at}, ${listedAt})`,
      articleAt: articles.first_published_at,
      handle: accounts.handle,
      authorName: profiles.name,
      slug: decks.slug,
      title: listedTitle,
      colours: decks.colours,
      deploymentId: deployments.id,
      coverPath: deployments.cover_path,
      externalUrl: externalSlides.normalized_url,
    })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, decks.owner_user_id))
    .leftJoin(deployments, readyListedVersion)
    .leftJoin(externalSlides, publishedExternalSource)
    .leftJoin(
      articles,
      and(eq(articles.deck_id, decks.id), eq(articles.status, 'published')),
    )
    .where(
      and(
        eq(decks.owner_user_id, userId),
        listedDeckVisibleTo(null),
        hasListedSource,
      ),
    )
  return publishedRow
    .array()
    .parse(rows)
    .map(({ at, articleAt, ...deck }) => ({
      deckId: deck.deckId,
      at,
      articleAt,
      handle: deck.handle,
      slide: listedDeck(deck),
    }))
}

async function listFollowed(
  database: D1Database,
  userId: string,
): Promise<Followed[]> {
  const [people, communities] = await Promise.all([
    listFollowedPeople(database, userId),
    listFollowedCommunities(database, userId),
  ])
  return [
    ...people.map(({ since, name, handle, avatarUrl }) => ({
      kind: 'person' as const,
      at: since,
      name: name || handle,
      handle,
      picture: avatarUrl,
    })),
    ...communities.map(({ id, since, name, handle, logoAt }) => ({
      kind: 'community' as const,
      at: since,
      name,
      handle,
      picture: logoAt === null ? null : logoPath(id, logoAt),
    })),
  ]
}

/**
 * All that a person did, and where the slides that they noted were presented. A
 * day is made of all of it, so it is read whole, as the list of notes was.
 */
export async function readDeeds(
  database: D1Database,
  { userId, origin }: Readonly<{ userId: string; origin: string }>,
) {
  const [notes, slides, follows, presentedAt] = await Promise.all([
    listStickyNotesOfUser(database, userId, origin),
    listOwnPublished(database, userId),
    listFollowed(database, userId),
    listNotedPresentedAt(database, userId),
  ])
  return { deeds: { notes, slides, follows }, presentedAt }
}
