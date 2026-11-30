import { and, eq, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  communityLinks,
  communities,
  communityAdmins,
  communityFeedEvents,
  relatedLinks,
  relatedLinkEvents,
  events,
  externalTalks,
  lumaEventAliases,
} from '../db/schema'
import { linkHostOf } from '../links/gather'
import { linkTargetOf, type LinkTarget } from '../links/link-address'
import { shownEventKey } from '../links/link-page-store'
import { inCommunity, onPublicDeck } from './store'

// The stored meeting URL is a serialized HTTP(S) URL without credentials.
// Community link hosts are DNS names. Keep www. and group labels, drop a port or final dot.
const afterScheme = sql`substr(${externalTalks.meeting_url}, instr(${externalTalks.meeting_url}, '//') + 2)`
const authority = sql`substr(${afterScheme}, 1, instr(${afterScheme}, '/') - 1)`
export const meetingHost = sql<string>`rtrim(substr(${authority}, 1, instr(${authority} || ':', ':') - 1), '.')`

/** The written event takes precedence over the event at F45's redirect destination. */
function meetingKey(
  database: D1Database,
  target: LinkTarget,
  canonical: string | null,
  luma: boolean,
) {
  const { eventKey, gatherKey } = target
  if (luma)
    return sql<string>`coalesce((SELECT ${lumaEventAliases.event_key} FROM ${lumaEventAliases}
    WHERE ${lumaEventAliases.alias_key} = ${eventKey}), ${eventKey})`
  if (target.eventShaped) return sql<string>`${eventKey ?? gatherKey}`
  const choices = []
  for (const key of new Set([eventKey, canonical])) {
    if (key === gatherKey) break
    if (key !== null)
      choices.push(sql`coalesce((${shownEventKey(database, key).getSQL()}),
        (SELECT ${externalTalks.gather_key} FROM ${externalTalks}
         WHERE ${externalTalks.gather_key} = ${key}
           AND ${meetingInCommunity(externalTalks.community_id, meetingHost, sql<string>`${key}`)}
         LIMIT 1))`)
  }
  if (!choices.length) return sql<string>`${gatherKey}`
  return sql<string>`coalesce(${sql.join(choices, sql`, `)}, ${gatherKey})`
}

/** Resolve the current page and the keys of its saved talks in the statement that uses them. */
export function externalMeeting(database: D1Database, url: string) {
  const target = linkTargetOf(url)
  const canonical = linkTargetOf(`https://${target.rest}`).eventKey
  const luma = target.eventShaped && target.rest.startsWith('luma.com/')
  const key = meetingKey(database, target, canonical, luma)
  const page = drizzle(database)
    .select({ key: key.as('external_meeting_key') })
    .from(sql`(SELECT 1)`)
    .as('meeting')
  const pageKey = sql<string>`${page.key}`
  const keys = [sql`SELECT ${pageKey}`]
  if (luma) {
    keys.push(
      sql`SELECT ${lumaEventAliases.alias_key} FROM ${lumaEventAliases} WHERE ${lumaEventAliases.event_key} = ${pageKey}`,
    )
  } else if (canonical && canonical !== target.gatherKey) {
    // A root event and the gathered page used before publication can differ by a final slash.
    keys.push(
      sql`SELECT ${target.gatherKey} WHERE ${pageKey} = ${canonical}`,
      sql`SELECT ${canonical} WHERE ${pageKey} = ${target.gatherKey}`,
    )
  }
  const gathering = sql`${externalTalks.gather_key} IN (${sql.join(keys, sql` UNION ALL `)})`
  return { page, key: pageKey, gathering }
}

/** A matching address or calendar also admits a meeting before the first local talk. */
export const meetingInCommunity = (
  communityId: number | AnyColumn,
  host: string | SQL<string>,
  key: SQL<string>,
) =>
  sql`(EXISTS (SELECT 1 FROM ${communityLinks}
    LEFT JOIN ${communityFeedEvents} ON ${communityFeedEvents.link_id} = ${communityLinks.id}
    WHERE ${communityLinks.community_id} = ${communityId}
      AND (${communityLinks.host} = ${host} OR ${communityFeedEvents.event_key} = ${key}))
    OR EXISTS (SELECT 1 FROM ${events} WHERE ${events.key} = ${key} AND ${inCommunity(communityId)})
    OR EXISTS (SELECT 1 FROM ${relatedLinks} JOIN ${communityLinks}
      ON ${relatedLinks.link_host} = ${communityLinks.host}
      WHERE ${communityLinks.community_id} = ${communityId} AND ${relatedLinks.gather_key} = ${key}
        AND NOT EXISTS (SELECT 1 FROM ${relatedLinkEvents} WHERE ${relatedLinkEvents.link_id} = ${relatedLinks.id})
        AND ${onPublicDeck(relatedLinks.id)}))`

export const externalTalkDestinations = (
  database: D1Database,
  userId: string,
  url: string,
) => {
  const { page, key } = externalMeeting(database, url)
  return drizzle(database)
    .select({ id: communities.id, name: communities.name })
    .from(communities)
    .crossJoin(page)
    .innerJoin(
      communityAdmins,
      eq(communityAdmins.community_id, communities.id),
    )
    .where(
      and(
        eq(communityAdmins.user_id, userId),
        meetingInCommunity(communities.id, linkHostOf(url), key),
      ),
    )
    .orderBy(communities.id)
    .all()
}
