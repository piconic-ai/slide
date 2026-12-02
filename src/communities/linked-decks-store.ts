import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { authorFaceFields } from '../profile/author-face-store'
import { authorAvatarUrl, authorFaceColumns } from '../profile/face'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { notBlockedBy } from '../blocks/store'
import {
  accounts,
  decks,
  deployments,
  profilePictures,
  profiles,
} from '../db/schema'
import { deckSlugSchema } from '../decks/deck-id'
import { notMutedBy } from '../mutes/store'
import { notHidden } from '../publication/takedown-store'
import { handleSchema } from '../share/handle'

const row = z.object({
  deckId: z.string(),
  deploymentId: z.string(),
  coverPath: z.string().nullable(),
  avatarUrl: authorFaceColumns.transform(authorAvatarUrl),
  title: z.string().nullable(),
  slug: deckSlugSchema,
  handle: handleSchema,
  publishedAt: z.number(),
})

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
      title: deployments.title,
      slug: decks.slug,
      handle: accounts.handle,
      publishedAt: sql<number>`coalesce(${decks.first_published_at}, ${deployments.ready_at})`,
    })
    .from(decks)
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .leftJoin(profiles, eq(profiles.user_id, accounts.user_id))
    .leftJoin(profilePictures, eq(profilePictures.user_id, accounts.user_id))
    .innerJoin(
      deployments,
      and(
        eq(deployments.id, decks.public_deployment_id),
        eq(deployments.deck_id, decks.id),
        eq(deployments.state, 'ready'),
      ),
    )
    .where(
      and(
        sql`${decks.id} IN (SELECT value FROM json_each(${JSON.stringify([...new Set(ids)])}))`,
        isNotNull(accounts.handle),
        notHidden,
        notBlockedBy(viewer),
        notMutedBy(viewer),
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
