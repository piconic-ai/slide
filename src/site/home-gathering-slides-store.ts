import { and, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { notBlockedBy } from '../blocks/store'
import { notMutedBy } from '../mutes/store'
import { notHidden } from '../publication/takedown-store'

/** Join a related link aliased l to its readable public deployment. */
export const publicLinkedDeck = sql`
  JOIN decks ON decks.id = l.deck_id AND ${notHidden}
  JOIN accounts ON accounts.user_id = decks.owner_user_id
  JOIN deployments d ON d.id = decks.public_deployment_id AND d.deck_id = decks.id AND d.state = 'ready'`

export type GatheringPage = Readonly<{
  key: string
  gatherKey: string
  eventId: number | null
}>
const summary = z.object({
  key: z.string(),
  count: z.number(),
  title: z.string().nullable(),
  communityId: z.number().nullable(),
})

/** Read at most two titles and one count per requested page. Event pages also
 * list ordinary links carried under the gathered keys of their public event links. */
export async function gatheringSlides(
  database: D1Database,
  pages: readonly GatheringPage[],
  viewer: string | null,
) {
  const result = await drizzle(database).all(sql`
    WITH pages AS MATERIALIZED (
      SELECT value ->> 'key' AS key, value ->> 'eventId' AS eventId, value ->> 'gatherKey' AS gatherKey
      FROM json_each(${JSON.stringify(pages.map(({ key, gatherKey, eventId }) => ({ key, gatherKey, eventId })))})
    ), direct AS MATERIALIZED (
      SELECT p.key, l.gather_key, l.id FROM pages p
      JOIN related_link_events e ON e.event_id = p.eventId
      JOIN related_links l ON l.id = e.link_id ${publicLinkedDeck}
    ), gathered AS (
      SELECT key, gatherKey FROM pages WHERE eventId IS NULL
      UNION SELECT key, gather_key FROM direct
    ), members AS (
      SELECT key, id FROM direct UNION ALL
      SELECT g.key, l.id FROM gathered g JOIN related_links l ON l.gather_key = g.gatherKey
      WHERE NOT EXISTS (SELECT 1 FROM related_link_events e WHERE e.link_id = l.id)
    ), public AS MATERIALIZED (
      SELECT m.key, decks.id, coalesce(d.title, decks.slug) AS title, decks.slug,
        coalesce(decks.first_published_at, d.ready_at) AS publishedAt, l.link_host AS host, l.repo_url AS repoUrl,
        ${and(notMutedBy(viewer), notBlockedBy(viewer)) ?? sql`1`} AS visible
      FROM members m JOIN related_links l ON l.id = m.id ${publicLinkedDeck}
    ), slides AS (
      SELECT DISTINCT key, id, title, slug, publishedAt FROM public WHERE visible
    ), ranked AS (
      SELECT key, title, count(*) OVER (PARTITION BY key) AS total,
        row_number() OVER (PARTITION BY key ORDER BY publishedAt DESC, slug, id) AS position FROM slides
    )
    SELECT p.key, coalesce(r.total, 0) AS count, r.title,
      (SELECT community_id FROM (
        SELECT c.community_id, 0 AS source, c.id FROM public a JOIN community_links c ON c.host = a.host
        WHERE p.eventId IS NULL AND a.key = p.key
        UNION ALL
        SELECT cr.community_id, 1, cr.id FROM public a JOIN community_repo_links cr ON cr.url = a.repoUrl
        WHERE p.eventId IS NULL AND a.key = p.key
      ) ORDER BY source, id LIMIT 1) AS communityId
    FROM pages p LEFT JOIN ranked r ON r.key = p.key AND r.position <= 2 ORDER BY r.position`)
  const slides = new Map<
    string,
    { count: number; titles: string[]; communityId: number | null }
  >()
  for (const row of summary.array().parse(result)) {
    const item = slides.get(row.key) ?? {
      count: row.count,
      titles: [],
      communityId: row.communityId,
    }
    if (row.title !== null) item.titles.push(row.title)
    slides.set(row.key, item)
  }
  return slides
}
