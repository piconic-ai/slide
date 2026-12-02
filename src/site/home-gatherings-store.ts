import { and, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  readViews,
  listEventCommunities,
} from '../communities/event-communities-store'
import {
  communityTalkKey,
  visibleStoredTalk,
} from '../communities/external-membership-store'
import { readMeetingHeadings } from '../communities/meeting-headings-store'
import { listMeetingTalksByPage } from '../communities/external-talk-store'
import {
  gatheredPageKey,
  isDistinctEventKey,
  linkTargetOf,
  parseLinkPath,
  eventPagePath,
  linkPagePath,
} from '../links/link-address'
import { notBlockedBy } from '../blocks/store'
import { notMutedBy } from '../mutes/store'
import { headingOf } from '../links/link-heading'
import {
  gatheringSlides,
  publicLinkedDeck,
} from './home-gathering-slides-store'
import type { DiscoverGathering } from './home-discover'

const candidate = z.object({
  key: z.string(),
  firstAt: z.number(),
  hosted: z.number(),
})
type Candidate = z.infer<typeof candidate>

/** Event-shaped URLs saved before their kind was inferred still qualify on their own.
 * Current writes create the event tie, so this only examines untied service URLs. */
async function untiedEventKeys(database: D1Database) {
  const rows = await drizzle(database).all<{ key: string }>(sql`
    SELECT DISTINCT l.gather_key AS key FROM related_links l
    WHERE (l.gather_key LIKE 'https://connpass.com/event/%'
      OR l.gather_key LIKE 'https://%.doorkeeper.jp/events/%' OR l.gather_key LIKE 'https://luma.com/%')
      AND NOT EXISTS (SELECT 1 FROM related_link_events e WHERE e.link_id = l.id)`)
  return rows.flatMap(({ key }) => {
    if (parseLinkPath(key).kind !== 'address') return []
    const target = linkTargetOf(key)
    return target.eventShaped && key === target.gatherKey ? [key] : []
  })
}

/** Rank paths by the earliest surviving evidence that qualified them for a public page.
 * A later talk changes the count but does not move that page to the front. */
function rankedGatherings(viewer: string | null, legacy: readonly string[]) {
  return sql`
    WITH local AS MATERIALIZED (
      SELECT coalesce(events.key, l.gather_key) AS key, decks.owner_user_id AS author,
        max(coalesce(decks.first_published_at, d.ready_at), l.created_at) AS linkedAt,
        e.created_at AS eventAt, c.created_at AS communityAt, l.gather_key AS gatherKey,
        ${and(notMutedBy(viewer), notBlockedBy(viewer)) ?? sql`1`} AS visible
      FROM related_links l ${publicLinkedDeck}
      LEFT JOIN related_link_events e ON e.link_id = l.id
      LEFT JOIN events ON events.id = e.event_id
      LEFT JOIN community_links c ON c.host = l.link_host
      WHERE NOT EXISTS (SELECT 1 FROM luma_event_aliases a WHERE a.alias_key = coalesce(events.key,l.gather_key))
    ), authors AS (
      SELECT key, min(linkedAt) AS firstAt,
        row_number() OVER (PARTITION BY key ORDER BY min(linkedAt), author) AS position
      FROM local WHERE eventAt IS NULL GROUP BY key, author
    ), qualified AS (
      SELECT key, max(linkedAt, eventAt) AS at FROM local WHERE eventAt IS NOT NULL
      UNION ALL SELECT key, max(linkedAt, communityAt) FROM local WHERE eventAt IS NULL AND communityAt IS NOT NULL
      UNION ALL SELECT key, linkedAt FROM local WHERE eventAt IS NULL AND key IN (SELECT value FROM json_each(${JSON.stringify(legacy)}))
      UNION ALL SELECT key, firstAt FROM authors WHERE position = 2
    ), sources AS (
      SELECT key, min(at) AS at, 1 AS hosted,
        key IN (SELECT key FROM local WHERE visible
          UNION SELECT key FROM local WHERE eventAt IS NOT NULL AND gatherKey IN
            (SELECT gatherKey FROM local WHERE eventAt IS NULL AND visible)) AS visible
      FROM qualified GROUP BY key
      UNION ALL SELECT ${communityTalkKey}, min(external_talks.created_at), 0, 1 FROM external_talks
        LEFT JOIN luma_event_aliases ON luma_event_aliases.alias_key = external_talks.gather_key
        WHERE ${visibleStoredTalk(communityTalkKey)} GROUP BY ${communityTalkKey}
    )
    SELECT CASE WHEN instr(substr(key, 9), '/') = 0 AND instr(key, '?') = 0 THEN key || '/' ELSE key END AS pageKey,
      min(at) AS firstAt, max(hosted) AS hosted FROM sources WHERE key IS NOT NULL GROUP BY pageKey HAVING max(visible)`
}

/** Resolve the shortlisted keys in batches, using the same headings, meeting
 * membership and visibility rules as their public pages. */
async function readCards(
  database: D1Database,
  candidates: readonly Candidate[],
  viewer: string | null,
) {
  const readable = candidates.filter(
    ({ key }) => parseLinkPath(key).kind === 'address',
  )
  const externals = await listMeetingTalksByPage(
    database,
    readable.map(({ key }) => key),
  )
  const headings = await readMeetingHeadings(
    database,
    readable.map(({ key }) => ({
      page: key,
      firstExternalKey: externals.get(key)?.[0]?.key,
    })),
  )
  const pages = readable.flatMap(({ key, hosted }) => {
    const heading = headings.get(key)
    const external = externals.get(key) ?? []
    if (!heading || (!hosted && !external.length)) return []
    const target = linkTargetOf(key)
    const revived =
      !!external[0] &&
      isDistinctEventKey(target, external[0].key) &&
      heading.url === target.eventKey
    const event = heading.eventId !== null || revived
    // A gathered spelling which normalizes to a different key does not expose its own links.
    if (
      !event &&
      !external.length &&
      new URL(target.gatherKey).href !== new URL(key).href
    )
      return []
    return [
      {
        key,
        eventId: heading.eventId,
        gatherKey: gatheredPageKey(target, revived),
        title: headingOf(heading),
        href: event ? eventPagePath(heading.url) : linkPagePath(key),
        external,
      },
    ]
  })
  const [hosted, eventCommunities] = await Promise.all([
    gatheringSlides(database, pages, viewer),
    listEventCommunities(
      database,
      pages.flatMap(({ eventId }) => eventId ?? []),
    ),
  ])
  const fallbackId = (page: (typeof pages)[number]) =>
    hosted.get(page.key)?.communityId ?? page.external[0]?.communityId
  const communities = await readViews(database, [
    ...new Set(pages.flatMap((page) => fallbackId(page) ?? [])),
  ])
  return pages.flatMap((page) => {
    const local = hosted.get(page.key)!
    const slideCount = local.count + page.external.length
    if (!slideCount) return []
    const id = fallbackId(page)
    const community =
      (page.eventId === null ? null : eventCommunities.get(page.eventId)) ??
      (id === undefined ? null : communities.get(id))
    return [
      {
        title: page.title,
        href: page.href,
        communityName: community?.name ?? null,
        slideCount,
        sampleTitles: [
          ...local.titles,
          ...page.external
            .slice(0, 2 - local.titles.length)
            .map((t) => t.title),
        ],
      },
    ]
  })
}

export async function listNewGatherings(
  database: D1Database,
  viewer: string | null,
  limit: number,
): Promise<readonly DiscoverGathering[]> {
  const legacy = await untiedEventKeys(database)
  const cards = new Map<string, DiscoverGathering>()
  let after: Candidate | undefined
  while (cards.size < limit) {
    const cursor = after
      ? sql`WHERE firstAt < ${after.firstAt} OR (firstAt = ${after.firstAt} AND pageKey > ${after.key})`
      : sql``
    const rows = await drizzle(database)
      .all(sql`SELECT pageKey AS key, firstAt, hosted FROM (${rankedGatherings(viewer, legacy)}) ${cursor}
      ORDER BY firstAt DESC, pageKey LIMIT ${limit}`)
    const candidates = candidate.array().parse(rows)
    if (!candidates.length) break
    for (const card of await readCards(database, candidates, viewer)) {
      cards.set(card.href, card)
      if (cards.size === limit) break
    }
    if (candidates.length < limit) break
    after = candidates.at(-1)
  }
  return [...cards.values()]
}
