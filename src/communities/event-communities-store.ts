import { and, eq, inArray, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import {
  communities,
  communityFeedEvents,
  communityLinks,
  communityRepoLinks,
  events,
  handles,
  relatedLinkEvents,
  relatedLinks,
} from '../db/schema'
import { handleSchema } from '../share/handle'
import { COMMUNITY_COLORS } from '../site/cover-pattern'
import type { EventCommunityView } from './community'
import { onPublicDeck } from './store'

/** D1 binds at most 100 values a statement; the lists asked for are short. */
const MAX_EVENTS_ASKED = 40

/**
 * Which communities each of the events is in, by the link that brings it:
 * only links on decks readers can open count (`onPublicDeck`).
 */
async function listMatches(database: D1Database, eventIds: readonly number[]) {
  const ids = [...new Set(eventIds)].slice(0, MAX_EVENTS_ASKED)
  if (ids.length === 0) return []
  const list = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )
  return drizzle(database).all<{
    eventId: number
    communityId: number
    source: number
    linkId: number
  }>(
    sql`SELECT ${relatedLinkEvents.event_id} AS eventId,
        ${communityLinks.community_id} AS communityId, ${communityLinks.id} AS linkId
        , 0 AS source
      FROM ${relatedLinkEvents}
      JOIN ${communityLinks} ON ${communityLinks.host} = ${relatedLinkEvents.host}
      WHERE ${relatedLinkEvents.event_id} IN (${list})
        AND ${onPublicDeck(relatedLinkEvents.link_id)}
    UNION
    SELECT ${events.id}, ${communityLinks.community_id}, ${communityLinks.id}
        , 0
      FROM ${events}
      JOIN ${communityFeedEvents} ON ${communityFeedEvents.event_key} = ${events.key}
      JOIN ${communityLinks} ON ${communityLinks.id} = ${communityFeedEvents.link_id}
      WHERE ${events.id} IN (${list})
    UNION
    SELECT repo_tie.event_id, repo.community_id, repo.id, 1
      FROM ${relatedLinkEvents} AS repo_tie
      JOIN ${relatedLinks} AS repo_link ON repo_link.id = repo_tie.link_id
      JOIN ${communityRepoLinks} AS repo ON repo.url = repo_link.repo_url
      WHERE repo_tie.event_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
        AND ${onPublicDeck(sql.raw('repo_tie.link_id'))}`,
  )
}

const viewRow = z.object({
  id: z.number().int(),
  handle: handleSchema,
  name: z.string(),
  color: z.enum(COMMUNITY_COLORS),
  logoAt: z.number().int().nullable(),
  coverAt: z.number().int().nullable(),
})

/**
 * The community each event is shown with, by the event's number: of the
 * communities it is in, prefer a host or feed match, then the earliest
 * matching link within that source. An
 * event in none has no entry.
 */
export async function listEventCommunities(
  database: D1Database,
  eventIds: readonly number[],
): Promise<ReadonlyMap<number, EventCommunityView>> {
  const matches = await listMatches(database, eventIds)
  const first = new Map<number, (typeof matches)[number]>()
  for (const match of matches) {
    const kept = first.get(match.eventId)
    if (
      !kept ||
      match.source < kept.source ||
      (match.source === kept.source && match.linkId < kept.linkId)
    )
      first.set(match.eventId, match)
  }
  const byId = await readViews(database, [
    ...new Set([...first.values()].map((m) => m.communityId)),
  ])
  return new Map(
    [...first.entries()].flatMap(([eventId, { communityId }]) => {
      const community = byId.get(communityId)
      return community ? [[eventId, community] as const] : []
    }),
  )
}

type LinkKeys = Readonly<{
  hosts: readonly string[]
  repoUrls: readonly string[]
}>

function boundKeys(keys: readonly string[]) {
  return sql.join(
    [...new Set(keys)].slice(0, MAX_EVENTS_ASKED).map((key) => sql`${key}`),
    sql`, `,
  )
}

/** Prefer the first host match, then the first repository match (F30-AC94, F45-AC17, F45-AC45). */
export async function findLinkCommunity(
  database: D1Database,
  links: LinkKeys,
): Promise<EventCommunityView | null> {
  if (!links.hosts.length && !links.repoUrls.length) return null
  const first = await drizzle(database).get<{ community_id: number }>(sql`
    SELECT community_id, 0 AS source, id FROM community_links WHERE host IN (${boundKeys(links.hosts)})
    UNION ALL
    SELECT community_id, 1, id FROM community_repo_links WHERE url IN (${boundKeys(links.repoUrls)})
    ORDER BY source, id LIMIT 1`)
  if (!first) return null
  return (
    (await readViews(database, [first.community_id])).get(first.community_id) ??
    null
  )
}

/** Match viewer links by host or repository (F30-AC94, F45-AC17, F45-AC45). */
export async function listLinkCommunities(
  database: D1Database,
  links: LinkKeys,
): Promise<
  Readonly<{
    byHost: ReadonlyMap<string, EventCommunityView>
    byRepo: ReadonlyMap<string, EventCommunityView>
  }>
> {
  const byHost = new Map<string, EventCommunityView>()
  const byRepo = new Map<string, EventCommunityView>()
  if (!links.hosts.length && !links.repoUrls.length) return { byHost, byRepo }
  const matches = await drizzle(database).all<{
    community_id: number
    source: number
    key: string
  }>(sql`
    SELECT community_id, 0 AS source, host AS key, id FROM community_links WHERE host IN (${boundKeys(links.hosts)})
    UNION ALL
    SELECT community_id, 1, url, id FROM community_repo_links WHERE url IN (${boundKeys(links.repoUrls)})
    ORDER BY source, id`)
  const views = await readViews(database, [
    ...new Set(matches.map((row) => row.community_id)),
  ])
  for (const { community_id, source, key } of matches) {
    const map = source === 0 ? byHost : byRepo
    const view = views.get(community_id)
    if (view && !map.has(key)) map.set(key, view)
  }
  return { byHost, byRepo }
}

/** The communities of the numbers as they are shown, those that stand. */
export async function readViews(
  database: D1Database,
  communityIds: readonly number[],
): Promise<ReadonlyMap<number, EventCommunityView>> {
  if (communityIds.length === 0) return new Map()
  const rows = await drizzle(database)
    .select({
      id: communities.id,
      handle: handles.handle,
      name: communities.name,
      color: communities.color,
      logoAt: communities.logo_at,
      coverAt: communities.cover_at,
    })
    .from(communities)
    .innerJoin(
      handles,
      and(
        eq(handles.owner_kind, 'community'),
        eq(handles.owner_id, sql`CAST(${communities.id} AS TEXT)`),
      ),
    )
    .where(inArray(communities.id, [...communityIds]))
    .all()
  return new Map(
    viewRow
      .array()
      .parse(rows)
      .map((row) => [row.id, row]),
  )
}
