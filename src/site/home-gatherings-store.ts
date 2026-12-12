import { and, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  readViews,
  listEventCommunities,
} from '../communities/event-communities-store'
import {
  communityTalkKey,
  listedStoredTalk,
} from '../communities/external-membership-store'
import { readMeetingHeadings } from '../communities/meeting-headings-store'
import { listMeetingTalksByPage } from '../communities/external-talk-store'
import { linkTargetOf, parseLinkPath } from '../links/link-address'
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
  upperAt: z.number(),
  hostedAt: z.number().nullable(),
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

/** Find each page's earliest hosted qualification and an upper bound on its
 * first readable material. External URLs are validated when their cards are read. */
function rankedGatherings(viewer: string | null, legacy: readonly string[]) {
  return sql`
    WITH local AS MATERIALIZED (
      SELECT coalesce(events.key, l.gather_key) AS key, decks.owner_user_id AS author,
        max(coalesce(decks.first_published_at, d.ready_at), l.created_at) AS linkedAt,
        e.created_at AS eventAt, coalesce(min(c.created_at, cr.created_at), c.created_at, cr.created_at) AS communityAt, l.gather_key AS gatherKey,
        ${and(notMutedBy(viewer), notBlockedBy(viewer)) ?? sql`1`} AS visible
      FROM related_links l ${publicLinkedDeck}
      LEFT JOIN related_link_events e ON e.link_id = l.id
      LEFT JOIN events ON events.id = e.event_id
      LEFT JOIN community_links c ON c.host = l.link_host
      LEFT JOIN community_repo_links cr ON cr.url = l.repo_url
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
      FROM qualified
      WHERE NOT EXISTS (SELECT 1 FROM luma_event_aliases a WHERE a.alias_key = qualified.key)
      GROUP BY key
      UNION ALL SELECT ${communityTalkKey}, max(external_talks.created_at), 0, 1 FROM external_talks
        LEFT JOIN luma_event_aliases ON luma_event_aliases.alias_key = external_talks.gather_key
        WHERE ${listedStoredTalk(communityTalkKey, viewer)} GROUP BY ${communityTalkKey}
    )
    SELECT CASE WHEN instr(substr(key, 9), '/') = 0 AND instr(key, '?') = 0 THEN key || '/' ELSE key END AS pageKey,
      min(at) FILTER (WHERE hosted) AS hostedAt,
      coalesce(min(at) FILTER (WHERE hosted), max(at)) AS upperAt
    FROM sources WHERE key IS NOT NULL GROUP BY pageKey HAVING max(visible)`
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
    viewer,
  )
  const headings = await readMeetingHeadings(
    database,
    readable.map(({ key }) => ({
      page: key,
      firstExternalKey: externals.get(key)?.[0]?.key,
    })),
  )
  const pages = readable.flatMap(({ key, hostedAt }) => {
    const resolution = headings.get(key)
    const external = externals.get(key) ?? []
    if (!resolution || (hostedAt === null && !external.length)) return []
    const { heading, storedEvent, gatherKey, href } = resolution
    // The gathered key must be reachable through its own URL.
    if (
      !storedEvent &&
      !external.length &&
      new URL(gatherKey).href !== new URL(key).href
    )
      return []
    return [
      {
        key,
        eventId: heading.eventId,
        gatherKey,
        title: headingOf(heading),
        href,
        firstAt: Math.min(
          hostedAt ?? Infinity,
          external[0]?.createdAt ?? Infinity,
        ),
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
        key: page.key,
        firstAt: page.firstAt,
        card: {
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
      },
    ]
  })
}

type RankedCard = Awaited<ReturnType<typeof readCards>>[number]
const byNewest = (a: RankedCard, b: RankedCard) =>
  b.firstAt - a.firstAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** The earliest valid external talk is known after validating stored URLs. A
 * gathering cannot be newer than its hosted qualification, or (without one)
 * its last external addition. Only read candidates that could still make the cut. */
export async function listNewGatherings(
  database: D1Database,
  viewer: string | null,
  limit: number,
): Promise<readonly DiscoverGathering[]> {
  const legacy = await untiedEventKeys(database)
  let top: RankedCard[] = []
  let after: Candidate | undefined
  do {
    const cursor = after
      ? sql`WHERE upperAt < ${after.upperAt} OR (upperAt = ${after.upperAt} AND pageKey > ${after.key})`
      : sql``
    const rows = await drizzle(database).all(
      sql`SELECT pageKey AS key, upperAt, hostedAt FROM (${rankedGatherings(viewer, legacy)}) ${cursor} ORDER BY upperAt DESC, pageKey LIMIT ${limit}`,
    )
    const candidates = candidate.array().parse(rows)
    if (!candidates.length) break
    const ranked = [
      ...top,
      ...(await readCards(database, candidates, viewer)),
    ].sort(byNewest)
    const seen = new Set<string>()
    top = ranked
      .filter(({ card }) => {
        if (seen.has(card.href)) return false
        seen.add(card.href)
        return true
      })
      .slice(0, limit)
    after = candidates.at(-1)!
    if (candidates.length < limit) break
  } while (!rankingSettled(top, limit, after))
  return top.map(({ card }) => card)
}

function rankingSettled(
  top: readonly RankedCard[],
  limit: number,
  after: Candidate,
) {
  const last = top[limit - 1]
  return (
    last !== undefined &&
    (last.firstAt > after.upperAt ||
      (last.firstAt === after.upperAt && last.key <= after.key))
  )
}
