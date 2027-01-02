import { and, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { notBlockedBy } from '../blocks/store'
import {
  accounts,
  decks,
  deployments,
  externalSlides,
  profilePictures,
  profiles,
} from '../db/schema'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { deckSlugSchema } from '../decks/deck-id'
import { firstEventId } from '../events/first-event-store'
import { notMutedBy } from '../mutes/store'
import { authorAvatar } from '../profile/face'
import { notHidden } from '../publication/takedown-store'
import { handleSchema } from '../share/handle'
import { listedSourceSchema } from '../share/listed-source'
import {
  hasListedSource,
  listedAt,
  listedTitle,
  publishedExternalSource,
  readyListedVersion,
} from '../share/listed-source-store'

/** Join a related link aliased l to its deck and the source it is public by:
 * a version here, or a registration on another site. */
export const linkedDeck = sql`
  JOIN ${decks} ON ${decks.id} = l.deck_id AND ${notHidden}
  JOIN ${accounts} ON ${accounts.user_id} = ${decks.owner_user_id}
  LEFT JOIN ${deployments} ON ${readyListedVersion}
  LEFT JOIN ${externalSlides} ON ${publishedExternalSource}`

/** For a row of `linkedDeck`: whether it is public, and since when. */
export const isListed = sql`${hasListedSource}`
export const listedSince = sql<number>`coalesce(${decks.first_published_at}, ${listedAt})`

export type GatheringPage = Readonly<{
  key: string
  gatherKey: string
  eventId: number | null
}>
const gathered = z
  .object({
    /** The page it is on. */
    key: z.string(),
    deckId: z.string(),
    handle: handleSchema,
    authorName: z.string().nullable(),
    firstEventId: z.number().int().nullable(),
    slug: deckSlugSchema,
    title: z.string().nullable(),
    publishedAt: z.number(),
    colours: chosenColoursSchema,
  })
  .and(listedSourceSchema)
  .and(authorAvatar)
export type GatheredDeck = z.infer<typeof gathered>

/** Read the slides linked to each requested page, the newest first. Event pages
 * also list ordinary links carried under the gathered keys of their public
 * event links. */
export async function gatheringSlides(
  database: D1Database,
  pages: readonly GatheringPage[],
  viewer: string | null,
) {
  const rows = await drizzle(database).all(sql`
    WITH pages AS MATERIALIZED (
      SELECT value ->> 'key' AS key, value ->> 'eventId' AS eventId, value ->> 'gatherKey' AS gatherKey
      FROM json_each(${JSON.stringify(pages.map(({ key, gatherKey, eventId }) => ({ key, gatherKey, eventId })))})
    ), direct AS MATERIALIZED (
      SELECT p.key, l.gather_key, l.id FROM pages p
      JOIN related_link_events e ON e.event_id = p.eventId
      JOIN related_links l ON l.id = e.link_id ${linkedDeck} WHERE ${isListed}
    ), gathered AS (
      SELECT key, gatherKey FROM pages WHERE eventId IS NULL
      UNION SELECT key, gather_key FROM direct
    ), members AS (
      SELECT key, id FROM direct UNION ALL
      SELECT g.key, l.id FROM gathered g JOIN related_links l ON l.gather_key = g.gatherKey
      WHERE NOT EXISTS (SELECT 1 FROM related_link_events e WHERE e.link_id = l.id)
    )
    SELECT DISTINCT m.key, ${decks.id} AS deckId, ${accounts.handle} AS handle, ${decks.slug} AS slug,
      ${listedTitle} AS title, ${listedSince} AS publishedAt, ${deployments.id} AS deploymentId,
      ${deployments.cover_path} AS coverPath, ${externalSlides.normalized_url} AS externalUrl,
      ${profiles.name} AS authorName, ${firstEventId} AS firstEventId, ${decks.colours} AS colours,
      ${accounts.user_id} AS authorUserId, ${profilePictures.uploaded_at} AS uploadedAt,
      ${profiles.use_gravatar} AS useGravatar, ${profiles.gravatar_at} AS gravatarAt,
      ${profiles.gravatar_found} AS gravatarFound
    FROM members m JOIN related_links l ON l.id = m.id ${linkedDeck}
    LEFT JOIN ${profiles} ON ${profiles.user_id} = ${accounts.user_id}
    LEFT JOIN ${profilePictures} ON ${profilePictures.user_id} = ${accounts.user_id}
    WHERE ${and(isListed, notMutedBy(viewer), notBlockedBy(viewer))}
    ORDER BY publishedAt DESC, slug, deckId`)
  return Map.groupBy(gathered.array().parse(rows), ({ key }) => key)
}
