import { and, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { notBlockedBy } from '../blocks/store'
import { accounts, decks, deployments, externalSlides } from '../db/schema'
import { deckSlugSchema } from '../decks/deck-id'
import { notMutedBy } from '../mutes/store'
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
const page = z.object({
  key: z.string(),
  communityId: z.number().nullable(),
  /** Null in the one row of a page with no slide to see. */
  deckId: z.string().nullable(),
})
const gathered = z
  .object({
    deckId: z.string(),
    handle: handleSchema,
    slug: deckSlugSchema,
    title: z.string().nullable(),
    publishedAt: z.number(),
  })
  .and(listedSourceSchema)
export type GatheredDeck = z.infer<typeof gathered>

/** Read the slides linked to each requested page, the newest first, and the
 * community that holds one of its links. Event pages also list ordinary links
 * carried under the gathered keys of their public event links. */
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
    ), public AS MATERIALIZED (
      SELECT m.key, ${decks.id} AS id, ${accounts.handle} AS handle, ${decks.slug} AS slug,
        ${listedTitle} AS title, ${listedSince} AS publishedAt, ${deployments.id} AS deploymentId,
        ${deployments.cover_path} AS coverPath, ${externalSlides.normalized_url} AS externalUrl,
        l.link_host AS host, l.repo_url AS repoUrl,
        ${and(notMutedBy(viewer), notBlockedBy(viewer)) ?? sql`1`} AS visible
      FROM members m JOIN related_links l ON l.id = m.id ${linkedDeck} WHERE ${isListed}
    ), slides AS (
      SELECT DISTINCT key, id, handle, slug, title, publishedAt, deploymentId, coverPath, externalUrl
      FROM public WHERE visible
    )
    SELECT p.key, s.id AS deckId, s.handle, s.slug, s.title, s.publishedAt, s.deploymentId, s.coverPath, s.externalUrl,
      (SELECT community_id FROM (
        SELECT c.community_id, 0 AS source, c.id FROM public a JOIN community_links c ON c.host = a.host
        WHERE p.eventId IS NULL AND a.key = p.key
        UNION ALL
        SELECT cr.community_id, 1, cr.id FROM public a JOIN community_repo_links cr ON cr.url = a.repoUrl
        WHERE p.eventId IS NULL AND a.key = p.key
      ) ORDER BY source, id LIMIT 1) AS communityId
    FROM pages p LEFT JOIN slides s ON s.key = p.key
    ORDER BY s.publishedAt DESC, s.slug, s.id`)
  const slides = new Map<
    string,
    { decks: GatheredDeck[]; communityId: number | null }
  >()
  for (const row of rows) {
    const { key, communityId, deckId } = page.parse(row)
    const item = slides.get(key) ?? { decks: [], communityId }
    if (deckId !== null) item.decks.push(gathered.parse(row))
    slides.set(key, item)
  }
  return slides
}
