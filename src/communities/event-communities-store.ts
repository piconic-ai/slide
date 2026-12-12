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

/**
 * The community a link that is no event is shown with (F45-AC17): of those
 * holding one of the hosts the link was written with on public slides, the
 * one whose link was added first. Null when none holds any (F30-AC65).
 */
export async function findHostCommunity(
  database: D1Database,
  hosts: readonly string[],
): Promise<EventCommunityView | null> {
  if (hosts.length === 0) return null
  const first = await drizzle(database)
    .select({ communityId: communityLinks.community_id })
    .from(communityLinks)
    .where(inArray(communityLinks.host, hosts.slice(0, MAX_EVENTS_ASKED)))
    .orderBy(communityLinks.id)
    .get()
  if (!first) return null
  return (
    (await readViews(database, [first.communityId])).get(first.communityId) ??
    null
  )
}

/** Match each host to the community whose matching link was added first. */
export async function listHostCommunities(
  database: D1Database,
  hosts: readonly string[],
): Promise<ReadonlyMap<string, EventCommunityView>> {
  if (hosts.length === 0) return new Map()
  const matches = await drizzle(database)
    .select({
      host: communityLinks.host,
      communityId: communityLinks.community_id,
    })
    .from(communityLinks)
    .where(
      inArray(
        communityLinks.host,
        [...new Set(hosts)].slice(0, MAX_EVENTS_ASKED),
      ),
    )
    .orderBy(communityLinks.id)
    .all()
  const first = new Map<string, number>()
  for (const { host, communityId } of matches) {
    if (host !== null && !first.has(host)) first.set(host, communityId)
  }
  const views = await readViews(database, [...new Set(first.values())])
  const result = new Map<string, EventCommunityView>()
  for (const [host, id] of first) {
    const community = views.get(id)
    if (community) result.set(host, community)
  }
  return result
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
