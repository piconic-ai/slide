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
import { linkedDecks } from '../communities/linked-decks-store'
import { readMeetingHeadings } from '../communities/meeting-headings-store'
import { listMeetingTalksByPage } from '../communities/external-talk-store'
import { gatheredSlides } from '../links/gathered-slides'
import { linkTargetOf, parseLinkPath } from '../links/link-address'
import { notBlockedBy } from '../blocks/store'
import { notMutedBy } from '../mutes/store'
import { headingOf } from '../links/link-heading'
import {
  gatheringSlides,
  isListed,
  linkedDeck,
  listedSince,
} from './home-gathering-slides-store'
import type { DiscoverGathering } from './home-discover'
import {
  byNewest,
  posterOf,
  type Gathering,
  type GatheringAfter,
  type Posters,
} from './home-posters'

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

/** Find each page's earliest hosted qualification and the bounds of its first
 * readable material. External URLs are validated when their cards are read. */
function rankedGatherings(viewer: string | null, legacy: readonly string[]) {
  return sql`
    WITH local AS MATERIALIZED (
      SELECT coalesce(events.key, l.gather_key) AS key, decks.owner_user_id AS author,
        max(${listedSince}, l.created_at) AS linkedAt,
        e.created_at AS eventAt, coalesce(min(c.created_at, cr.created_at), c.created_at, cr.created_at) AS communityAt, l.gather_key AS gatherKey,
        ${and(notMutedBy(viewer), notBlockedBy(viewer)) ?? sql`1`} AS visible
      FROM related_links l ${linkedDeck}
      LEFT JOIN related_link_events e ON e.link_id = l.id
      LEFT JOIN events ON events.id = e.event_id
      LEFT JOIN community_links c ON c.host = l.link_host
      LEFT JOIN community_repo_links cr ON cr.url = l.repo_url
      WHERE ${isListed}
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
      SELECT key, min(at) AS at, min(at) AS lowAt, 1 AS hosted,
        key IN (SELECT key FROM local WHERE visible
          UNION SELECT key FROM local WHERE eventAt IS NOT NULL AND gatherKey IN
            (SELECT gatherKey FROM local WHERE eventAt IS NULL AND visible)) AS visible
      FROM qualified
      WHERE NOT EXISTS (SELECT 1 FROM luma_event_aliases a WHERE a.alias_key = qualified.key)
      GROUP BY key
      UNION ALL SELECT ${communityTalkKey}, max(external_talks.created_at), min(external_talks.created_at), 0, 1 FROM external_talks
        LEFT JOIN luma_event_aliases ON luma_event_aliases.alias_key = external_talks.gather_key
        WHERE ${listedStoredTalk(communityTalkKey, viewer)} GROUP BY ${communityTalkKey}
    )
    SELECT CASE WHEN instr(substr(key, 9), '/') = 0 AND instr(key, '?') = 0 THEN key || '/' ELSE key END AS pageKey,
      min(at) FILTER (WHERE hosted) AS hostedAt,
      coalesce(min(at) FILTER (WHERE hosted), max(at)) AS upperAt, min(lowAt) AS lowerAt
    FROM sources WHERE key IS NOT NULL GROUP BY pageKey HAVING max(visible)`
}

/** Resolve the shortlisted keys in batches, using the same headings, meeting
 * membership, slides and visibility rules as their public pages. */
async function readGatherings(
  database: D1Database,
  candidates: readonly Candidate[],
  viewer: string | null,
): Promise<Gathering[]> {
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
        at: Math.min(hostedAt ?? Infinity, external[0]?.createdAt ?? Infinity),
        external,
      },
    ]
  })
  const [hosted, listed] = await Promise.all([
    gatheringSlides(database, pages, viewer),
    linkedDecks(
      database,
      pages.flatMap(({ external }) =>
        external.flatMap(({ linkedDeckId }) => linkedDeckId ?? []),
      ),
      viewer,
    ),
  ])
  return pages.map(({ key, at, title, href, eventId, external }) => {
    const local = hosted.get(key)!
    return {
      key,
      at,
      title,
      href,
      eventId,
      communityId: local.communityId ?? external[0]?.communityId ?? null,
      ...gatheredSlides(local.decks, external, listed),
    }
  })
}

/** Two keys can lead to one page, which stands where the newer one does. */
function oncePerPage(gatherings: readonly Gathering[]) {
  const seen = new Set<string>()
  return gatherings.filter(({ href }) => {
    if (seen.has(href)) return false
    seen.add(href)
    return true
  })
}

/** The earliest valid external talk is known after validating stored URLs. A
 * gathering cannot be newer than its hosted qualification, or (without one)
 * its last external addition. Only read candidates that could still make the
 * cut, and none that is sure to come before the ones asked for. */
async function listGatherings(
  database: D1Database,
  viewer: string | null,
  wanted: Readonly<{
    limit: number
    /** The fewest slides that make one. */
    least: number
    after?: GatheringAfter | null
  }>,
): Promise<readonly Gathering[]> {
  const { limit, least, after = null } = wanted
  // Of those with more slides to have, fewer candidates make the cut.
  const step = limit * least
  const begin = after ? sql`lowerAt <= ${after.at}` : sql`1`
  const legacy = await untiedEventKeys(database)
  const read: Gathering[] = []
  let top: readonly Gathering[] = []
  let last: Candidate | undefined
  do {
    const unread = last
      ? sql`(upperAt < ${last.upperAt} OR (upperAt = ${last.upperAt} AND pageKey > ${last.key}))`
      : sql`1`
    const rows = await drizzle(database).all(
      sql`SELECT pageKey AS key, upperAt, hostedAt FROM (${rankedGatherings(viewer, legacy)})
        WHERE ${begin} AND ${unread} ORDER BY upperAt DESC, pageKey LIMIT ${step}`,
    )
    const candidates = candidate.array().parse(rows)
    if (!candidates.length) break
    const gatherings = await readGatherings(database, candidates, viewer)
    read.push(
      ...gatherings.filter(
        ({ decks, talks }) => decks.length + talks.length >= least,
      ),
    )
    top = oncePerPage(read.sort(byNewest))
      .filter((gathering) => after === null || byNewest(after, gathering) < 0)
      .slice(0, limit)
    last = candidates.at(-1)!
    if (candidates.length < step) break
  } while (!settled(top[limit - 1], last))
  return top
}

/** Whether no candidate that is still unread can come before the last one. */
const settled = (end: Gathering | undefined, { upperAt, key }: Candidate) =>
  end !== undefined && byNewest(end, { at: upperAt, key }) <= 0

export async function listNewGatherings(
  database: D1Database,
  viewer: string | null,
  limit: number,
): Promise<readonly DiscoverGathering[]> {
  const gatherings = await listGatherings(database, viewer, { limit, least: 1 })
  const [ofEvents, communities] = await Promise.all([
    listEventCommunities(
      database,
      gatherings.flatMap(({ eventId }) => eventId ?? []),
    ),
    readViews(database, [
      ...new Set(gatherings.flatMap(({ communityId }) => communityId ?? [])),
    ]),
  ])
  return gatherings.map(({ eventId, communityId, ...gathering }) => {
    const { title, href, slides } = posterOf(gathering)
    const community =
      (eventId === null ? null : ofEvents.get(eventId)) ??
      (communityId === null ? null : communities.get(communityId))
    return {
      title,
      href,
      communityName: community?.name ?? null,
      slideCount: slides.length,
      sampleTitles: slides.slice(0, 2).map((slide) => slide.title),
    }
  })
}

/**
 * The gatherings with two slides or more for this reader to see, the newest
 * first (F44-AC38, F44-AC39), and where the ones after them begin.
 */
export async function listPosters(
  database: D1Database,
  viewer: string | null,
  { limit, after }: Readonly<{ limit: number; after: GatheringAfter | null }>,
): Promise<Posters> {
  const gatherings = await listGatherings(database, viewer, {
    limit: limit + 1,
    least: 2,
    after,
  })
  const shown = gatherings.slice(0, limit)
  const last = shown.at(-1)
  return {
    posters: shown.map(posterOf),
    next:
      last && gatherings.length > limit ? { at: last.at, key: last.key } : null,
  }
}
