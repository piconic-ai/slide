import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { authorFaceFields } from '../profile/author-face-store'
import { authorAvatarUrl, authorFaceColumns } from '../profile/face'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { listedSourceSchema } from '../share/listed-source'
import {
  hasListedSource,
  listedAt,
  listedDeckVisibleTo,
  listedTitle,
  publishedExternalSource,
  readyListedVersion,
} from '../share/listed-source-store'
import {
  accounts,
  decks,
  deployments,
  externalSlides,
  profilePictures,
  profiles,
} from '../db/schema'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { firstEventId } from '../events/first-event-store'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'

const row = z
  .object({
    deckId: z.string(),
    avatarUrl: authorFaceColumns.transform(authorAvatarUrl),
    authorName: z.string().nullable(),
    firstEventId: z.number().int().nullable(),
    title: z.string().nullable(),
    slug: deckSlugSchema,
    handle: handleSchema,
    publishedAt: z.number(),
    colours: chosenColoursSchema,
  })
  .and(listedSourceSchema)

export async function linkedDecks(
  database: D1Database,
  ids: readonly string[],
  viewer: string | null,
) {
  if (!ids.length) return new Map<string, z.infer<typeof row>>()
  const rows = await drizzle(database)
    .select({
      deckId: decks.id,
      deploymentId: deployments.id,
      coverPath: deployments.cover_path,
      avatarUrl: authorFaceFields,
      authorName: profiles.name,
      firstEventId,
      title: listedTitle,
      externalUrl: externalSlides.normalized_url,
      slug: decks.slug,
      handle: accounts.handle,
      publishedAt: sql<number>`coalesce(${decks.first_published_at}, ${listedAt})`,
      colours: decks.colours,
    })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .leftJoin(profilePictures, eq(profilePictures.user_id, accounts.user_id))
    .leftJoin(deployments, readyListedVersion)
    .leftJoin(externalSlides, publishedExternalSource)
    .where(
      and(
        sql`${decks.id} IN (SELECT value FROM json_each(${JSON.stringify([...new Set(ids)])}))`,
        isNotNull(accounts.handle),
        hasListedSource,
        listedDeckVisibleTo(viewer),
      ),
    )
    .all()
  return new Map(
    row
      .array()
      .parse(rows)
      .map((deck) => [deck.deckId, deck]),
  )
}
